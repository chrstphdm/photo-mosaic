import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Readable } from "node:stream";
import sharp from "sharp";
import { expect, it } from "vitest";
import {
  decode,
  FaceDetector,
  mergeFaces,
  SIZE,
  type Detector,
} from "../packages/server/src/faces.ts";
import { modelPath } from "../packages/server/src/model.ts";
import { PhotoStore } from "../packages/server/src/store.ts";
import { plan, initialScene, type Photo } from "../packages/core/src/scene.ts";

it("decodes synthetic YuNet outputs, clips outer edges and suppresses duplicate boxes", () => {
  const outputs: Record<string, { data: Float32Array }> = {};
  for (const stride of [8, 16, 32]) {
    const n = (SIZE / stride) ** 2;
    outputs["cls_" + stride] = { data: new Float32Array(n) };
    outputs["obj_" + stride] = { data: new Float32Array(n) };
    outputs["bbox_" + stride] = { data: new Float32Array(n * 4) };
  }
  const i = 20 * 80 + 20;
  outputs.cls_8.data[i] = 0.95;
  outputs.obj_8.data[i] = 0.95;
  outputs.bbox_8.data[i * 4 + 2] = Math.log(5);
  outputs.bbox_8.data[i * 4 + 3] = Math.log(5);
  const win = { x: 0, y: 0, w: 640, h: 640 };
  const faces = decode(outputs, win, 640, 640, 0, 0, 640, 640);
  expect(faces).toHaveLength(1);
  expect(faces[0].x).toBeCloseTo(140 / 640);
  expect(faces[0].w).toBeCloseTo(40 / 640);
  expect(mergeFaces([...faces, { ...faces[0], x: faces[0].x + 0.001, score: 0.8 }])).toHaveLength(
    1,
  );
  expect(() => decode({}, win, 640, 640, 0, 0, 640, 640)).toThrow("Sorties YuNet");
});

it("keeps unknown analysis explicit and defaults to whole-image placement", () => {
  const photo: Photo = {
    id: "p",
    name: "test",
    width: 1000,
    height: 1000,
    faces: [],
    analysis: "unavailable",
    sha256: "fixture",
  };
  const cell = { id: "p", x: 0, y: 0, w: 800, h: 400 };
  const p = plan(photo, cell, initialScene);
  expect(p.fallback).toBe(true);
  expect(p.draw.w).toBe(400);
  expect(p.analysis).toBe("unavailable");
});

it("isolates detector failure from import, caches exact duplicates and preserves source bytes", async () => {
  let calls = 0;
  const detector: Detector = {
    status: { available: true, message: "test" },
    async detect() {
      calls++;
      throw Error("synthetic failure");
    },
  };
  const store = await PhotoStore.create({ detector, limits: { minFreeBytes: 0 } });
  try {
    const b = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#446688" } })
      .png()
      .toBuffer();
    const p = await store.import("image.png", Readable.from([b]));
    expect(p.photo.analysis).toBe("error");
    expect(await readFile(store.sourcePath(p.photo.id))).toEqual(b);
    expect((await store.import("same.png", Readable.from([b]))).duplicate).toBe(true);
    expect(calls).toBe(1);
  } finally {
    await store.close();
  }
});

it("rejects invalid model bytes without preventing use of the app", async () => {
  const dir = await mkdtemp(join(tmpdir(), "pm-model-test-"));
  const d = new FaceDetector();
  try {
    await sharp({ create: { width: 10, height: 10, channels: 3, background: "#333" } })
      .png()
      .toFile(join(dir, "wrong.png"));
    await d.load(join(dir, "wrong.png"));
    expect(d.status.available).toBe(false);
  } finally {
    await d.close();
    await rm(dir, { recursive: true, force: true });
  }
});

it.skipIf(!existsSync(modelPath()))(
  "runs the real pinned CPU model on a four-person synthetic group and a blank image",
  async () => {
    const d = new FaceDetector();
    const dir = await mkdtemp(join(tmpdir(), "pm-face-test-"));
    try {
      await d.load();
      expect(d.status.available).toBe(true);
      const group = "tests/fixtures/synthetic-group.jpg";
      const faces = await d.detect(group, 418, 313);
      expect(faces).toHaveLength(4);
      for (const f of faces) {
        expect(f.x).toBeGreaterThanOrEqual(0);
        expect(f.y).toBeGreaterThanOrEqual(0);
        expect(f.x + f.w).toBeLessThanOrEqual(1.00001);
        expect(f.y + f.h).toBeLessThanOrEqual(1.00001);
      }
      const smallGroup = join(dir, "small-group.jpg");
      const smallTile = await sharp(group).resize(200, 150).jpeg().toBuffer();
      await sharp({ create: { width: 800, height: 600, channels: 3, background: "#dce7eb" } })
        .composite([{ input: smallTile, left: 600, top: 450 }])
        .jpeg()
        .toFile(smallGroup);
      const smallFaces = await d.detect(smallGroup, 800, 600);
      expect(smallFaces).toHaveLength(4);
      expect(smallFaces.every((f) => f.x > 0.75 && f.y > 0.75)).toBe(true);
      const blank = join(dir, "blank.png");
      await sharp({ create: { width: 640, height: 480, channels: 3, background: "#8899aa" } })
        .png()
        .toFile(blank);
      expect(await d.detect(blank, 640, 480)).toEqual([]);
      const store = await PhotoStore.create({ detector: d, limits: { minFreeBytes: 0 } });
      try {
        const result = await store.import("group.jpg", Readable.from([await readFile(group)]));
        expect(result.photo.analysis).toBe("ready");
        expect(result.photo.faces).toHaveLength(4);
        const p = plan(
          result.photo,
          { id: result.photo.id, x: 0, y: 0, w: 800, h: 200 },
          initialScene,
        );
        expect(p.faceCut).toBe(0);
        expect(p.marginCut).toBe(0);
      } finally {
        await store.close();
      }
    } finally {
      await d.close();
      await rm(dir, { recursive: true, force: true });
    }
  },
  20_000,
);
