import sharp from "sharp";
import { Readable } from "node:stream";
import { PhotoStore } from "../packages/server/src/store.ts";
import { FaceDetector } from "../packages/server/src/faces.ts";
import { renderExport, type ExportRequest } from "../packages/server/src/render.ts";
import { initialScene } from "@photo-mosaic/core";

// Synthetic textures only. No private inputs, no permanent outputs.
// Measures the process RSS sampled every 100 ms, including generation/import.
const model = new FaceDetector();
await model.load();
const store = await PhotoStore.create({ detector: model });
const begin = performance.now();
let peak = 0;
const timer = setInterval(() => (peak = Math.max(peak, process.memoryUsage().rss)), 100);
try {
  for (let i = 0; i < 30; i++) {
    const w = i % 3 === 0 ? 2700 : 3600,
      h = i % 3 === 0 ? 3600 : 2700;
    const raw = Buffer.alloc(w * h * 3);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const q = (y * w + x) * 3;
        raw[q] = (Math.floor(x / 16) + i * 13 + (y % 43)) % 256;
        raw[q + 1] = (Math.floor(y / 10) + i * 9 + (x % 37)) % 256;
        raw[q + 2] = (Math.floor((x + y) / 15) + i * 5) % 256;
      }
    const jpg = await sharp(raw, { raw: { width: w, height: h, channels: 3 } })
      .jpeg({ quality: 93 })
      .toBuffer();
    await store.import("synthetic-" + i + ".jpg", Readable.from([jpg]), jpg.length);
  }
  const imp = performance.now() - begin;
  const photos = store.list();
  const scene = { ...initialScene, ids: photos.map((p) => p.id), layout: "justified" as const };
  const params: ExportRequest = {
    scene,
    profile: "print",
    format: "jpeg",
    quality: 95,
    density: 300,
    maxSide: 3508,
    budget: null,
    lossless: false,
    acceptWarnings: true,
  };
  const jobs: ExportRequest[] = [
    params,
    { ...params, format: "png" },
    { ...params, format: "webp", profile: "screen", maxSide: 1920, quality: 90 },
    { ...params, profile: "email", maxSide: 1600, budget: 1000000, density: 72 },
  ];
  const rows = [];
  for (const p of jobs) {
    const t = performance.now();
    const result = await store.withSources((s) => renderExport(p, s));
    rows.push({
      profile: p.profile,
      format: p.format,
      w: result.w,
      h: result.h,
      bytes: result.data.length,
      quality: result.quality,
      time_ms: Math.round(performance.now() - t),
      warning: result.warnings,
    });
  }
  console.log(
    JSON.stringify(
      {
        detector: model.status,
        photos: photos.length,
        mp: photos.reduce((s, p) => s + p.width * p.height, 0) / 1e6,
        sourceMiB: photos.reduce((s, p) => s + p.bytes, 0) / 1048576,
        importMs: Math.round(imp),
        totalMs: Math.round(performance.now() - begin),
        sampledPeakRSSMiB: Math.round(peak / 1048576),
        rows,
      },
      null,
      2,
    ),
  );
} finally {
  clearInterval(timer);
  await store.close();
  await model.close();
}
