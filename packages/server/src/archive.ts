import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, rm, readFile, statfs, stat } from "node:fs/promises";
import { join, basename } from "node:path";
import { Transform, Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createHash } from "node:crypto";
import { crc32 } from "node:zlib";
import { openPromise, type Entry } from "yauzl";
import { ZipFile } from "yazl";
import { PhotoStore, ImportError, type ImportedPhoto } from "./store.ts";
import { validateExport } from "./render.ts";
import { type Scene } from "@photo-mosaic/core";

const MiB = 1024 * 1024;
const MAX_ENTRIES = 500,
  MANIFEST_LIMIT = 256 * 1024;
const invalid = (message: string): never => {
  throw new ImportError("INVALID_ARCHIVE", message, 422);
};
const allowed = /\.(jpe?g|png|webp|tiff?|heic|heif|avif)$/i;
type Item = { key: string; name: string; path: string; bytes: number; sha256: string };
type Manifest = {
  version: 1;
  type: "photo-mosaic";
  sources: { key: string; id: string; name: string; bytes: number; sha256: string }[];
  scene: Scene;
};

function safePath(entry: Entry) {
  const name = entry.fileName;
  if (
    name.length > 1024 ||
    name.startsWith("/") ||
    name.includes("\\") ||
    /^[A-Za-z]:|[\u0000-\u001f]/.test(name) ||
    name
      .replace(/\/$/, "")
      .split("/")
      .some((p) => !p || p === "." || p === "..")
  )
    invalid("Chemin ZIP non autorisé.");
  const type = (entry.externalFileAttributes >>> 16) & 0xf000;
  if (type && type !== 0x8000 && type !== 0x4000) invalid("Liens et fichiers spéciaux interdits.");
  if (entry.isEncrypted() || ![0, 8].includes(entry.compressionMethod))
    invalid("Compression ZIP non prise en charge.");
  return name;
}
async function spool(
  input: Readable,
  path: string,
  max: number,
  expected?: number,
  expectedCrc?: number,
) {
  let bytes = 0,
    crc = 0;
  const digest = createHash("sha256");
  const count = new Transform({
    transform(chunk: Buffer, _e, cb) {
      bytes += chunk.length;
      if (bytes > max)
        return cb(new ImportError("ARCHIVE_LIMIT", "Archive trop volumineuse.", 413));
      digest.update(chunk);
      crc = crc32(chunk, crc);
      cb(null, chunk);
    },
  });
  await pipeline(input, count, createWriteStream(path, { flags: "wx", mode: 0o600 }));
  if (expected !== undefined && bytes !== expected) invalid("Taille ZIP incohérente.");
  if (expectedCrc !== undefined && crc !== expectedCrc) invalid("CRC ZIP invalide.");
  return { bytes, sha256: digest.digest("hex") };
}
const validateScene = (scene: unknown, photos: Pick<ImportedPhoto, "id">[]) =>
  validateExport(
    {
      scene,
      profile: "custom",
      format: "png",
      quality: 95,
      density: 300,
      maxSide: 1600,
      budget: null,
      lossless: true,
      acceptWarnings: true,
    },
    photos as ImportedPhoto[],
  ).scene;
const remapScene = (s: Scene, ids: Map<string, string>): Scene => {
  const remap = <T>(r: Record<string, T> | undefined) =>
    r === undefined
      ? undefined
      : Object.fromEntries(
          Object.entries(r).flatMap(([k, v]) => (ids.has(k) ? [[ids.get(k)!, v]] : [])),
        );
  return {
    ...s,
    ids: s.ids.map((id) => ids.get(id)!),
    importance: remap(s.importance) ?? {},
    adjustments: remap(s.adjustments) ?? {},
    freeCells: remap(s.freeCells),
    manualZones: remap(s.manualZones),
  };
};
export async function importArchive(
  store: PhotoStore,
  input: Readable,
  bytes: number,
  project: boolean,
) {
  const max = store.limits.maxSessionBytes;
  const dir = await mkdtemp(join(store.root, "zip-"));
  try {
    const disk = await statfs(dir),
      free = disk.bavail * disk.bsize - store.limits.minFreeBytes;
    if (free < bytes + max + 2 * MiB)
      throw new ImportError(
        "DISK_LIMIT",
        "Espace disque insuffisant pour ouvrir l’archive en sécurité.",
        507,
      );
    const path = join(dir, "input.zip");
    await spool(input, path, max + MiB, bytes);
    const zip = await openPromise(path, {
      lazyEntries: true,
      autoClose: false,
      strictFileNames: true,
      validateEntrySizes: true,
    });
    const names = new Set<string>(),
      items: Item[] = [];
    let total = 0,
      manifestPath: string | undefined;
    try {
      if (zip.entryCount > MAX_ENTRIES) invalid("Trop d’entrées dans l’archive.");
      for await (const entry of zip.eachEntry()) {
        const key = safePath(entry);
        if (names.has(key.toLowerCase())) invalid("Noms ZIP dupliqués.");
        names.add(key.toLowerCase());
        if (
          !Number.isSafeInteger(entry.uncompressedSize) ||
          entry.uncompressedSize < 0 ||
          !Number.isSafeInteger(entry.compressedSize) ||
          entry.compressedSize < 0
        )
          invalid("Taille ZIP invalide.");
        total += entry.uncompressedSize;
        if (
          total > max ||
          entry.uncompressedSize > store.limits.maxFileBytes ||
          entry.uncompressedSize > Math.max(1, entry.compressedSize) * 250
        )
          invalid("Limite de décompression dépassée.");
        if (key.endsWith("/")) {
          if (entry.uncompressedSize !== 0) invalid("Dossier ZIP invalide.");
          continue;
        }
        const isManifest = key === "manifest.json";
        if (project && !isManifest && !/^sources\/[0-9]{4}\.bin$/.test(key))
          invalid("Entrée de projet inconnue.");
        if (!project && !allowed.test(key)) continue;
        if (isManifest && entry.uncompressedSize > MANIFEST_LIMIT)
          invalid("Manifeste trop volumineux.");
        const dest = join(dir, "entry-" + items.length + (isManifest ? "-manifest" : ""));
        const info = await spool(
          await zip.openReadStreamPromise(entry),
          dest,
          Math.min(store.limits.maxFileBytes, entry.uncompressedSize),
          entry.uncompressedSize,
          entry.crc32,
        );
        if (isManifest) manifestPath = dest;
        else items.push({ key, name: basename(key), path: dest, ...info });
      }
    } finally {
      zip.close();
    }
    if (!items.length) invalid("Aucune photo dans l’archive.");
    if (!project) return { photos: await store.importBatch(items), scene: null };
    if (!manifestPath) invalid("Manifeste du projet absent.");
    let manifest: Manifest;
    try {
      manifest = JSON.parse(await readFile(manifestPath!, "utf8")) as Manifest;
    } catch {
      return invalid("Manifeste illisible.");
    }
    if (
      !manifest ||
      manifest.version !== 1 ||
      manifest.type !== "photo-mosaic" ||
      !Array.isArray(manifest.sources) ||
      manifest.sources.length !== items.length ||
      manifest.sources.length > 100
    )
      invalid("Version ou manifeste non pris en charge.");
    const lookup = new Map(items.map((item) => [item.key, item])),
      keys = new Set<string>(),
      ids = new Set<string>(),
      hashes = new Set<string>();
    const ordered = manifest.sources.map((source) => {
      if (
        !source ||
        typeof source.id !== "string" ||
        !/^[-a-zA-Z0-9_]{1,80}$/.test(source.id) ||
        ["__proto__", "constructor", "prototype"].includes(source.id) ||
        ids.has(source.id) ||
        keys.has(source.key) ||
        hashes.has(source.sha256) ||
        typeof source.name !== "string" ||
        !source.name ||
        source.name.length > 255 ||
        /[\u0000-\u001f/\\]/.test(source.name) ||
        source.name === "." ||
        source.name === ".."
      )
        return invalid("Source de manifeste invalide.");
      const item = lookup.get(source.key);
      if (!item || item.bytes !== source.bytes || item.sha256 !== source.sha256)
        return invalid("Intégrité d'une source incorrecte.");
      ids.add(source.id);
      keys.add(source.key);
      hashes.add(source.sha256);
      return { ...item, name: source.name };
    });
    const scene = validateScene(manifest.scene, manifest.sources);
    const photos = await store.importBatch(ordered);
    const map = new Map(manifest.sources.map((s, i) => [s.id, photos[i].photo.id]));
    return { photos, scene: remapScene(scene, map) };
  } catch (e) {
    if (e instanceof ImportError) throw e;
    throw new ImportError("INVALID_ARCHIVE", "Archive ZIP illisible ou endommagée.", 422);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function saveProject(store: PhotoStore, sceneValue: unknown) {
  const dir = await mkdtemp(join(store.root, "project-"));
  try {
    const file = join(dir, "project.zip");
    await store.withSources(async (sources) => {
      if (sources.length > 100) invalid("100 sources maximum pour sauvegarder ce projet.");
      const scene = validateScene(sceneValue, sources);
      const manifest: Manifest = {
        version: 1,
        type: "photo-mosaic",
        scene,
        sources: sources.map((p, i) => ({
          key: `sources/${String(i + 1).padStart(4, "0")}.bin`,
          id: p.id,
          name: p.name,
          bytes: p.bytes,
          sha256: p.sha256,
        })),
      };
      const disk = await statfs(dir);
      if (
        disk.bavail * disk.bsize - store.limits.minFreeBytes <
        sources.reduce((sum, p) => sum + p.bytes, 0) + MiB
      )
        throw new ImportError("DISK_LIMIT", "Espace disque insuffisant.", 507);
      const zip = new ZipFile();
      const writing = pipeline(
        zip.outputStream as Readable,
        createWriteStream(file, { flags: "wx", mode: 0o600 }),
      );
      zip.on("error", (error) => (zip.outputStream as Readable).destroy(error));
      for (let i = 0; i < sources.length; i++)
        zip.addFile(sources[i].file, manifest.sources[i].key, { compress: false, mode: 0o100600 });
      zip.addBuffer(Buffer.from(JSON.stringify(manifest)), "manifest.json", {
        compress: false,
        mode: 0o100600,
      });
      zip.end();
      await writing;
    });
    const size = (await stat(file)).size;
    const stream = createReadStream(file);
    stream.once("close", () => void rm(dir, { recursive: true, force: true }).catch(() => {}));
    return { stream, size };
  } catch (e) {
    await rm(dir, { recursive: true, force: true });
    throw e;
  }
}
