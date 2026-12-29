import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, readFile, readdir, rm, stat } from "node:fs/promises";
import { tmpdir, platform, arch, availableParallelism, totalmem } from "node:os";
import { join, basename, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import sharp from "sharp";
import { PDFDocument } from "pdf-lib";
import { createLocalServer } from "../packages/server/src/http.ts";
import { FaceDetector } from "../packages/server/src/faces.ts";
import { initialScene, type Scene } from "@photo-mosaic/core";
import type { ImportedPhoto } from "../packages/server/src/store.ts";
import type { ExportRequest } from "../packages/server/src/render.ts";

const MiB = 1024 * 1024;
const sha = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");
const assert = (ok: unknown, message: string) => {
  if (!ok) throw Error(message);
};
const args = process.argv.slice(2);
const folder = args[0] ? resolve(args[0]) : undefined;
const expected = args[1] ? Number(args[1]) : undefined;
if (args.length > 2 || (folder && expected !== 12 && expected !== 30))
  throw Error("Usage : npm run qualify -- [dossier 12|30]");
const phases: { name: string; ms: number; rssMiB: number }[] = [];
const start = performance.now(),
  cpu = process.cpuUsage();
const phase = async <T>(name: string, fn: () => Promise<T>) => {
  const begin = performance.now();
  const result = await fn();
  phases.push({
    name,
    ms: Math.round(performance.now() - begin),
    rssMiB: Math.round(process.memoryUsage().rss / MiB),
  });
  return result;
};
const responseStream = (r: Response) =>
  Readable.from(r.body as unknown as AsyncIterable<Uint8Array>);
const temp = await mkdtemp(join(tmpdir(), "photo-mosaic-qualify-"));
const detector = new FaceDetector();
await detector.load();
if (!detector.status.available) {
  await rm(temp, { recursive: true, force: true });
  throw Error("Modèle YuNet réel requis : npm run setup:model.");
}
const report: unknown[] = [];
try {
  const paths = folder
    ? (await readdir(folder, { withFileTypes: true }))
        .filter((e) => e.isFile() && /\.(jpg|jpeg|png|webp|tiff?|avif|heic|heif)$/i.test(e.name))
        .map((e) => join(folder, e.name))
        .sort()
    : [];
  if (folder)
    assert(
      paths.length === expected,
      "Le dossier doit contenir exactement le nombre demandé de photos.",
    );
  for (const n of folder ? [expected!] : [12, 30]) {
    const { app, store, token } = await createLocalServer({
      detector,
      webRoot: resolve("packages/web/dist"),
    });
    // A separate detector is used for reopening: the first server owns its model.
    const destDetector = new FaceDetector();
    await destDetector.load();
    const dest = await createLocalServer({ detector: destDetector });
    const p0 = phases.length,
      sourceHashes: string[] = [],
      photos: ImportedPhoto[] = [];
    const requestHeaders = { "X-Photo-Mosaic-Token": token };
    let projectPath = "";
    try {
      const base = await app.listen({ host: "127.0.0.1", port: 0 });
      const post = (route: string, body: unknown) =>
        fetch(base + route, {
          method: "POST",
          headers: { ...requestHeaders, "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
      assert((await fetch(base + "/")).ok, "Atelier compilé indisponible.");
      assert((await fetch(base + "/api/photos")).status === 401, "API sans jeton accessible.");
      await phase(n + " imports + miniatures + détection", async () => {
        for (let i = 0; i < n; i++) {
          let data: Buffer;
          if (folder) data = await readFile(paths[i]);
          else if (i === 0) data = await readFile("tests/fixtures/synthetic-group.jpg");
          else {
            // Distinct deterministic synthetic compositions, native high-resolution varied aspects.
            const w = i % 3 === 0 ? 2736 : 3648,
              h = i % 3 === 0 ? 3648 : i % 3 === 1 ? 2736 : 2480;
            const shapes = Array.from(
              { length: 36 },
              (_, j) =>
                `<circle cx="${(i * 379 + j * 283) % w}" cy="${(i * 239 + j * 211) % h}" r="${45 + ((j * 13 + i * 29) % 235)}" fill="hsl(${(i * 57 + j * 31) % 360},70%,${30 + (j % 40)}%)"/>`,
            ).join("");
            const svg = Buffer.from(
              `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="hsl(${(i * 37) % 360},40%,55%)"/>${shapes}</svg>`,
            );
            data = await sharp(svg).jpeg({ quality: 95, chromaSubsampling: "4:4:4" }).toBuffer();
          }
          sourceHashes.push(sha(data));
          const name = folder ? basename(paths[i]) : `fixture-${i}.jpg`;
          const r = await fetch(base + "/api/photos", {
            method: "POST",
            headers: {
              ...requestHeaders,
              "Content-Type": "application/octet-stream",
              "X-Photo-Mosaic-Filename": encodeURIComponent(name),
            },
            body: new Uint8Array(data),
          });
          assert(r.status === 201, `Import ${i + 1} en échec ou doublon (HTTP ${r.status}).`);
          const { photo } = (await r.json()) as { photo: ImportedPhoto };
          assert(photo.sha256 === sourceHashes[i], "SHA source différente.");
          photos.push(photo);
          assert(
            (
              await fetch(base + "/api/photos/" + photo.id + "/thumbnail", {
                headers: requestHeaders,
              })
            ).ok,
            "Miniature inaccessible.",
          );
        }
      });
      assert(new Set(sourceHashes).size === n, "Sources non distinctes.");
      assert(
        photos.every((p) => p.analysis === "ready"),
        "Analyse non terminée.",
      );
      const scene: Scene = {
        ...initialScene,
        ids: photos.map((p) => p.id),
        layout: "justified",
        importance: { [photos[0].id]: 5 },
        bg: "#e8e4de",
      };
      const common = {
        scene,
        profile: "print",
        format: "jpeg",
        quality: 95,
        density: 300,
        maxSide: 3508,
        budget: null,
        lossless: false,
        acceptWarnings: true,
      } satisfies ExportRequest;
      const preview = await post("/api/export/preview", common);
      assert(preview.ok, "Préflight invalide.");
      const info = (await preview.json()) as {
        warnings: { faces: number; margins: number; unverified: number };
        w: number;
        h: number;
      };
      assert(
        info.w === 3508 &&
          info.h === 2480 &&
          info.warnings.faces === 0 &&
          info.warnings.margins === 0 &&
          info.warnings.unverified === 0,
        "Protection automatique non conforme.",
      );
      const exports = [];
      for (const [profile, format, maxSide, budget] of [
        ["print", "jpeg", 3508, null],
        ["print", "png", 3508, null],
        ["print", "tiff", 3508, null],
        ["print", "pdf", 3508, null],
        ["screen", "webp", 1920, null],
        ["email", "jpeg", 1600, 1_000_000],
      ] as const) {
        const result = await phase(n + " export " + profile + "/" + format, async () => {
          const r = await post("/api/export", {
            ...common,
            profile,
            format,
            maxSide,
            budget,
            lossless: format === "png" || format === "tiff",
          });
          assert(r.ok, `Export ${profile}/${format} refusé (HTTP ${r.status}).`);
          const data = Buffer.from(await r.arrayBuffer());
          if (budget) assert(data.length <= budget, "Budget e-mail non respecté.");
          if (format === "pdf") {
            const page = (await PDFDocument.load(data)).getPage(0);
            assert(
              Math.abs(page.getWidth() - (297 / 25.4) * 72) < 0.01 &&
                Math.abs(page.getHeight() - (210 / 25.4) * 72) < 0.01,
              "PDF A4 incorrect.",
            );
          } else {
            const m = await sharp(data).metadata();
            assert(m.width === maxSide && m.height && m.icc, "Dimensions/profil ICC incorrects.");
            if (profile === "print")
              assert(m.height === 2480 && m.density === 300, "Densité impression incorrecte.");
          }
          return { profile, format, bytes: data.length };
        });
        exports.push(result);
      }
      await phase(n + " projet autonome + réouverture + intégrité", async () => {
        const saved = await post("/api/projects/save", scene);
        assert(saved.ok && saved.body, "Sauvegarde impossible.");
        projectPath = join(temp, `project-${n}.pmosaic`);
        await pipeline(
          responseStream(saved),
          createWriteStream(projectPath, { flags: "wx", mode: 0o600 }),
        );
        const target = await dest.app.listen({ host: "127.0.0.1", port: 0 });
        const opened = await fetch(target + "/api/projects/open", {
          method: "POST",
          headers: {
            "X-Photo-Mosaic-Token": dest.token,
            "Content-Type": "application/octet-stream",
            "Content-Length": String((await stat(projectPath)).size),
          },
          body: createReadStream(projectPath) as unknown as BodyInit,
          duplex: "half",
        } as RequestInit);
        assert(opened.ok, `Réouverture HTTP ${opened.status}.`);
        const result = (await opened.json()) as {
          scene: Scene;
          photos: { photo: ImportedPhoto }[];
        };
        assert(
          result.scene.ids.length === n &&
            result.scene.bg === scene.bg &&
            result.scene.importance[result.scene.ids[0]] === 5,
          "Scène non restaurée.",
        );
        assert(
          result.photos.map((p) => p.photo.sha256).join() === sourceHashes.join(),
          "Empreintes du projet différentes.",
        );
        for (let i = 0; i < n; i++) {
          assert(
            sha(await readFile(store.sourcePath(photos[i].id))) === sourceHashes[i],
            "Original local altéré.",
          );
          assert(
            sha(await readFile(dest.store.sourcePath(result.photos[i].photo.id))) ===
              sourceHashes[i],
            "Original réouvert altéré.",
          );
          if (folder)
            assert(
              sha(await readFile(paths[i])) === sourceHashes[i],
              "Source utilisateur altérée.",
            );
        }
      });
      report.push({
        sources: n,
        sourceMpx:
          Math.round((photos.reduce((a, p) => a + p.width * p.height, 0) / 1e6) * 100) / 100,
        detectedFaces: photos.reduce((a, p) => a + p.faces.length, 0),
        warnings: info.warnings,
        exports,
        originalsUnchanged: true,
        projectRestored: true,
        phases: phases.slice(p0),
      });
    } finally {
      await dest.app.close();
      // Keep the first detector open across runs by creating a fresh model for each run below.
      await app.close();
    }
    // The local server closes its detector; reload before the next scenario.
    if (!folder && n === 12) await detector.load();
  }
  console.log(
    JSON.stringify(
      {
        success: true,
        synthetic: !folder,
        platform: platform(),
        arch: arch(),
        node: process.version,
        cpu: availableParallelism(),
        memoryMiB: Math.round(totalmem() / MiB),
        peakRSSMiB: Math.round(process.resourceUsage().maxRSS / 1024),
        cpuMs: Math.round((process.cpuUsage(cpu).user + process.cpuUsage(cpu).system) / 1000),
        totalMs: Math.round(performance.now() - start),
        scenarios: report,
      },
      null,
      2,
    ),
  );
} finally {
  await detector.close();
  await rm(temp, { recursive: true, force: true });
}
