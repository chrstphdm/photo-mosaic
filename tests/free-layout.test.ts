import { expect, test } from "vitest";
import {
  initialScene,
  layout,
  plans,
  freezeCells,
  editCell,
  swapCells,
  rankLayouts,
  formatSpec,
  validFreeCells,
  type Photo,
  type Scene,
} from "@photo-mosaic/core";
import { validateExport, renderExport } from "../packages/server/src/render.ts";
import { PhotoStore } from "../packages/server/src/store.ts";
import sharp from "sharp";
import { Readable } from "node:stream";
const photos: Photo[] = Array.from({ length: 3 }, (_, i) => ({
  id: "test-" + i,
  name: "Photo " + i,
  width: 800,
  height: 600,
  faces: [],
  analysis: "ready",
  sha256: "x" + i,
}));
test("custom dimensions, free geometry and safe swaps", () => {
  const s: Scene = {
    ...initialScene,
    ids: photos.map((p) => p.id),
    format: "custom",
    customSize: { width: 200, height: 100, unit: "mm" },
    margin: 10,
    gap: 12,
  };
  expect(formatSpec(s).ratio).toBe(2);
  const free = { ...s, freeCells: freezeCells(1000, 500, photos, s) };
  expect(validFreeCells(s.ids, free.freeCells)).toBe(true);
  const base = layout(1000, 500, photos, s);
  layout(1000, 500, photos, free).forEach((r, i) => {
    expect(r.id).toBe(base[i].id);
    for (const k of ["x", "y", "w", "h"] as const) expect(r[k]).toBeCloseTo(base[i][k], 8);
  });
  const smaller = editCell(free, photos[0].id, { w: free.freeCells[photos[0].id].w / 2 });
  expect(smaller).not.toBe(free);
  expect(
    editCell(smaller, photos[0].id, {
      x: free.freeCells[photos[1].id].x,
      y: free.freeCells[photos[1].id].y,
    }),
  ).toBe(smaller);
  const swapped = swapCells(smaller, photos[0].id, photos[1].id);
  expect(swapped.freeCells![photos[1].id]).toEqual(smaller.freeCells![photos[0].id]);
  expect(rankLayouts(photos, s)).toHaveLength(8);
});
test("manual protection is honoured with face protection and border inset", () => {
  const p = { ...photos[0], width: 1000, height: 1000 };
  const s: Scene = {
    ...initialScene,
    ids: [p.id],
    border: { width: 10, color: "#000000" },
    manualZones: {
      [p.id]: [
        { x: 0, y: 0, w: 0.25, h: 0.25 },
        { x: 0.75, y: 0.75, w: 0.25, h: 0.25 },
      ],
    },
  };
  const result = plans(1000, 500, [p], s)[0];
  expect(result.marginCut).toBe(0);
  expect(result.c.w).toBeLessThan(result.frame.w);
  expect(result.margins).toHaveLength(2);
});
test("free transparent PNG, caption and border render from original; JPEG is flattened", async () => {
  const store = await PhotoStore.create({ limits: { minFreeBytes: 0 } });
  try {
    const b = await sharp({
      create: { width: 800, height: 600, channels: 3, background: "#ef6132" },
    })
      .png()
      .toBuffer();
    const { photo } = await store.import("fixture.png", Readable.from([b]));
    const scene: Scene = {
      ...initialScene,
      ids: [photo.id],
      format: "custom",
      customSize: { width: 2, height: 1, unit: "ratio" },
      freeCells: { [photo.id]: { x: 0.05, y: 0.05, w: 0.7, h: 0.8 } },
      transparent: true,
      border: { width: 10, color: "#334455" },
      caption: { text: "Essai < & > 2027", color: "#203b49" },
    };
    const r = validateExport(
      {
        scene,
        profile: "custom",
        format: "png",
        quality: 95,
        density: 300,
        maxSide: 600,
        budget: null,
        lossless: true,
        acceptWarnings: true,
      },
      [photo],
    );
    const result = await store.withSources((s) => renderExport(r, s));
    const img = await sharp(result.data).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    expect([img.info.width, img.info.height, img.info.channels]).toEqual([600, 300, 4]);
    expect(img.data[3]).toBe(0);
    const caption = img.data.subarray(600 * 264 * 4);
    expect(caption.some((v, i) => i % 4 === 3 && v > 0)).toBe(true);
    const jpg = await store.withSources((s) => renderExport({ ...r, format: "jpeg" }, s));
    expect((await sharp(jpg.data).metadata()).hasAlpha).toBe(false);
    expect(() =>
      validateExport(
        {
          ...r,
          scene: { ...scene, freeCells: { [photo.id]: { x: 0.9, y: 0.9, w: 0.5, h: 0.5 } } },
        },
        [photo],
      ),
    ).toThrow();
  } finally {
    await store.close();
  }
}, 30000);
