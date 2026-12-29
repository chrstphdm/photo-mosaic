import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { chmod, mkdir, mkdtemp, open, readFile, rm, stat, statfs } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import sharp from "sharp";
import type { Photo } from "@photo-mosaic/core";
import type { Detector } from "./faces.ts";

const MiB = 1024 * 1024;

export const defaultLimits = {
  maxFileBytes: 200 * MiB,
  maxSessionBytes: 512 * MiB,
  minFreeBytes: 512 * MiB,
  maxPixels: 50_000_000,
  maxFiles: 500,
  thumbnailSize: 480,
};

export type ImportLimits = typeof defaultLimits;
export type ImportedPhoto = Photo & {
  bytes: number;
  format: string;
  orientation: number;
  hasIcc: boolean;
  hasExif: boolean;
};
export type ImportResult = { photo: ImportedPhoto; duplicate: boolean };
type Entry = { photo: ImportedPhoto; original: string; thumbnail: string; diskBytes: number };

export class ImportError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

// Conservative native memory settings, validated in the feasibility benchmarks.
sharp.concurrency(2);
sharp.cache({ memory: 64, files: 0, items: 100 });

function checkedName(name: string) {
  if (
    !name ||
    name.length > 255 ||
    name === "." ||
    name === ".." ||
    /[\u0000-\u001f\u007f/\\]/.test(name)
  ) {
    throw new ImportError("INVALID_NAME", "Nom de fichier invalide.", 400);
  }
  return name;
}

async function sniffImage(path: string) {
  const handle = await open(path, "r");
  try {
    const bytes = Buffer.alloc(32);
    const { bytesRead } = await handle.read(bytes);
    const b = bytes.subarray(0, bytesRead);
    if (b.length >= 3 && b[0] === 255 && b[1] === 216 && b[2] === 255) return "jpeg";
    if (b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "png";
    if (b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP")
      return "webp";
    if (["49492a00", "4d4d002a"].includes(b.subarray(0, 4).toString("hex"))) return "tiff";
    if (
      b.length >= 12 &&
      b.toString("ascii", 4, 8) === "ftyp" &&
      ["heic", "heix", "hevc", "hevx", "mif1", "msf1", "avif", "avis"].includes(
        b.toString("ascii", 8, 12),
      )
    )
      return "heif";
    throw new ImportError("UNSUPPORTED_FORMAT", "Format d’image non pris en charge.", 415);
  } finally {
    await handle.close();
  }
}

function decoderError(format: string) {
  return format === "heif"
    ? new ImportError(
        "HEIF_UNAVAILABLE",
        "Image HEIC/HEIF/AVIF illisible ou décodeur indisponible sur cette machine. Importez un JPEG, PNG ou WebP.",
        415,
      )
    : new ImportError("INVALID_IMAGE", "Image illisible, trop grande ou endommagée.", 422);
}

// Defer opening the descriptor until the import pipeline actually consumes it.
// Preflight checks (name, count, disk, busy session) may reject before any reads.
function fileInput(path: string) {
  return Readable.from(
    (async function* () {
      const file = createReadStream(path);
      try {
        yield* file;
      } finally {
        file.destroy();
      }
    })(),
    { objectMode: false },
  );
}

export class PhotoStore {
  readonly limits: ImportLimits;
  readonly root: string;
  private readonly entries = new Map<string, Entry>();
  private usedBytes = 0;
  private busy = false;
  private closed = false;

  private readonly detector?: Detector;

  private constructor(root: string, limits: ImportLimits, detector?: Detector) {
    this.detector = detector;
    this.root = root;
    this.limits = limits;
  }

  static async create(
    options: { tempParent?: string; limits?: Partial<ImportLimits>; detector?: Detector } = {},
  ) {
    const limits = { ...defaultLimits, ...options.limits };
    for (const [k, v] of Object.entries(limits)) {
      if (!Number.isSafeInteger(v) || v < (k === "minFreeBytes" ? 0 : 1))
        throw new Error(`Invalid import limit: ${k}`);
    }
    const root = await mkdtemp(join(options.tempParent ?? tmpdir(), "photo-mosaic-"));
    try {
      await chmod(root, 0o700);
      return new PhotoStore(root, limits, options.detector);
    } catch (error) {
      await rm(root, { recursive: true, force: true });
      throw error;
    }
  }

  analysisStatus() {
    return this.detector?.status ?? { available: false, message: "Détecteur non chargé." };
  }

  list(): ImportedPhoto[] {
    return Array.from(this.entries.values(), (entry) => structuredClone(entry.photo));
  }

  // Backend only: exports and inference will read the preserved uploaded bytes here.
  sourcePath(id: string): string {
    return this.entry(id).original;
  }

  async thumbnail(id: string) {
    return readFile(this.entry(id).thumbnail);
  }

  private entry(id: string) {
    const entry = this.entries.get(id);
    if (!entry) throw new ImportError("NOT_FOUND", "Photo introuvable.", 404);
    return entry;
  }

  private checkAvailable() {
    if (this.closed) throw new ImportError("SESSION_CLOSED", "Session terminée.", 410);
    if (this.busy) throw new ImportError("BUSY", "Import en cours, réessayez.", 409);
  }

  async import(name: string, input: Readable, declaredBytes?: number): Promise<ImportResult> {
    this.checkAvailable();
    this.busy = true;
    try {
      return await this.importOne(name, input, declaredBytes);
    } finally {
      this.busy = false;
    }
  }
  async importFile(name: string, path: string, declaredBytes?: number): Promise<ImportResult> {
    return this.import(name, fileInput(path), declaredBytes);
  }
  async importBatch(
    items: { name: string; path: string; bytes: number; sha256?: string }[],
  ): Promise<ImportResult[]> {
    this.checkAvailable();
    this.busy = true;
    const added: string[] = [],
      results: ImportResult[] = [];
    try {
      for (const item of items) {
        const result = await this.importOne(item.name, fileInput(item.path), item.bytes);
        if (!result.duplicate) added.push(result.photo.id);
        if (item.sha256 && result.photo.sha256 !== item.sha256)
          throw new ImportError("HASH_MISMATCH", "Empreinte de source incorrecte.", 422);
        results.push(result);
      }
      return results;
    } catch (e) {
      for (const id of added) {
        const entry = this.entry(id);
        await rm(join(this.root, id), { recursive: true, force: true });
        this.entries.delete(id);
        this.usedBytes -= entry.diskBytes;
      }
      throw e;
    } finally {
      this.busy = false;
    }
  }
  private async importOne(
    name: string,
    input: Readable,
    declaredBytes?: number,
  ): Promise<ImportResult> {
    checkedName(name);
    const id = randomUUID();
    const dir = join(this.root, id);
    const original = join(dir, "original");
    const thumbnail = join(dir, "thumbnail.jpg");
    let committed = false;
    try {
      if (this.entries.size >= this.limits.maxFiles)
        throw new ImportError("FILE_COUNT_LIMIT", "Nombre maximal de fichiers atteint.", 413);

      const budget = Math.min(
        this.limits.maxFileBytes,
        this.limits.maxSessionBytes - this.usedBytes,
      );
      if (
        budget <= 0 ||
        (declaredBytes !== undefined &&
          (!Number.isSafeInteger(declaredBytes) || declaredBytes <= 0 || declaredBytes > budget))
      )
        throw new ImportError(
          "BYTE_LIMIT",
          "Fichier trop volumineux, vide ou espace de session insuffisant.",
          413,
        );

      // Reserve space for the thumbnail and avoid exhausting the system volume.
      const disk = await statfs(this.root);
      const available = disk.bavail * disk.bsize - this.limits.minFreeBytes - 2 * MiB;
      const writeLimit = Math.min(budget, available);
      if (writeLimit <= 0 || (declaredBytes !== undefined && declaredBytes > writeLimit))
        throw new ImportError("DISK_LIMIT", "Espace disque insuffisant.", 507);

      await mkdir(dir, { mode: 0o700 });
      const digest = createHash("sha256");
      let bytes = 0;
      const counter = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          bytes += chunk.length;
          if (bytes > writeLimit) {
            callback(
              new ImportError(
                writeLimit < budget ? "DISK_LIMIT" : "BYTE_LIMIT",
                writeLimit < budget ? "Espace disque insuffisant." : "Limite d’import dépassée.",
                writeLimit < budget ? 507 : 413,
              ),
            );
            return;
          }
          digest.update(chunk);
          callback(null, chunk);
        },
      });
      await pipeline(input, counter, createWriteStream(original, { flags: "wx", mode: 0o600 }));
      if (!bytes || (declaredBytes !== undefined && bytes !== declaredBytes))
        throw new ImportError("INCOMPLETE_UPLOAD", "Fichier vide ou transfert incomplet.", 400);

      const sha256 = digest.digest("hex");
      const previous = [...this.entries.values()].find((e) => e.photo.sha256 === sha256);
      if (previous) return { photo: structuredClone(previous.photo), duplicate: true };

      const format = await sniffImage(original);
      let metadata: Awaited<ReturnType<ReturnType<typeof sharp>["metadata"]>>;
      try {
        metadata = await sharp(original, { limitInputPixels: this.limits.maxPixels }).metadata();
      } catch (error) {
        if (error instanceof Error && /pixel limit/i.test(error.message))
          throw new ImportError("PIXEL_LIMIT", "Résolution maximale dépassée.", 413);
        throw decoderError(format);
      }
      if (metadata.format !== format)
        throw new ImportError("UNSUPPORTED_FORMAT", "Format d’image incohérent.", 415);
      if ((metadata.pages ?? 1) !== 1)
        throw new ImportError(
          "ANIMATED_IMAGE",
          "Les images animées et multipages ne sont pas encore prises en charge.",
          415,
        );
      if (
        !metadata.width ||
        !metadata.height ||
        metadata.width * metadata.height > this.limits.maxPixels
      )
        throw new ImportError("PIXEL_LIMIT", "Résolution maximale dépassée.", 413);

      try {
        await sharp(original, { limitInputPixels: this.limits.maxPixels, failOn: "warning" })
          .autoOrient()
          .resize({
            width: this.limits.thumbnailSize,
            height: this.limits.thumbnailSize,
            fit: "inside",
            withoutEnlargement: true,
          })
          .flatten({ background: "#ffffff" })
          .toColourspace("srgb")
          .jpeg({ quality: 85 })
          .toFile(thumbnail);
      } catch {
        throw decoderError(format);
      }
      const orientation = metadata.orientation ?? 1;
      const rotateDimensions = orientation >= 5 && orientation <= 8;
      const photo: ImportedPhoto = {
        id,
        name,
        width: rotateDimensions ? metadata.height : metadata.width,
        height: rotateDimensions ? metadata.width : metadata.height,
        faces: [],
        analysis: "unavailable",
        sha256,
        bytes,
        format,
        orientation,
        hasIcc: Boolean(metadata.icc),
        hasExif: Boolean(metadata.exif),
      };
      const diskBytes = bytes + (await stat(thumbnail)).size;
      if (this.usedBytes + diskBytes > this.limits.maxSessionBytes)
        throw new ImportError("BYTE_LIMIT", "Espace de session insuffisant.", 413);
      if (this.detector?.status.available) {
        try {
          photo.faces = await this.detector.detect(original, photo.width, photo.height);
          photo.analysis = "ready";
        } catch {
          photo.analysis = "error";
        }
      }
      this.entries.set(id, { photo, original, thumbnail, diskBytes });
      this.usedBytes += diskBytes;
      committed = true;
      return { photo: structuredClone(photo), duplicate: false };
    } catch (error) {
      if ((error as NodeJS.ErrnoException | undefined)?.code === "ENOSPC")
        throw new ImportError("DISK_LIMIT", "Espace disque insuffisant.", 507);
      throw error;
    } finally {
      if (!committed) await rm(dir, { recursive: true, force: true });
    }
  }

  async withSources<T>(
    run: (sources: (ImportedPhoto & { file: string })[]) => Promise<T>,
  ): Promise<T> {
    this.checkAvailable();
    this.busy = true;
    try {
      return await run(this.list().map((photo) => ({ ...photo, file: this.sourcePath(photo.id) })));
    } finally {
      this.busy = false;
    }
  }

  async remove(id: string) {
    this.checkAvailable();
    this.busy = true;
    try {
      const entry = this.entry(id);
      await rm(join(this.root, entry.photo.id), { recursive: true, force: true });
      this.entries.delete(id);
      this.usedBytes -= entry.diskBytes;
    } finally {
      this.busy = false;
    }
  }

  async close() {
    if (this.closed) return;
    this.checkAvailable();
    this.closed = true;
    try {
      await rm(this.root, { recursive: true, force: true });
      this.entries.clear();
      this.usedBytes = 0;
    } catch (error) {
      this.closed = false;
      throw error;
    }
  }
}
