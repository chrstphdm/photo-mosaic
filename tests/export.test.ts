import sharp from "sharp";
import { PDFDocument } from "pdf-lib";
import { Readable } from "node:stream";
import { readFile } from "node:fs/promises";
import { expect, test } from "vitest";
import { createLocalServer } from "../packages/server/src/http.ts";
import { initialScene } from "@photo-mosaic/core";
import {
  renderExport,
  renderMaster,
  validateExport,
  type ExportRequest,
} from "../packages/server/src/render.ts";

test("exports five formats from preserved source, retains colour profile and exact print geometry", async () => {
  const { app, store, token } = await createLocalServer({ limits: { minFreeBytes: 0 } });
  try {
    await app.listen({ host: "127.0.0.1", port: 0 });
    const addr = app.server.address() as { port: number };
    const endpoint = `http://127.0.0.1:${addr.port}/api/export`;
    const original = await sharp({
      create: { width: 1600, height: 1200, channels: 3, background: "#918544" },
    })
      .png()
      .toBuffer();
    const imported = await store.import("test.png", Readable.from([original]));
    const photo = imported.photo;
    const input: ExportRequest = {
      scene: {
        ...initialScene,
        ids: [photo.id],
        crop: "contain",
        gap: 0,
        margin: 0,
        bg: "#ffffff",
      },
      format: "png",
      profile: "custom",
      quality: 95,
      density: 300,
      maxSide: 800,
      budget: null,
      lossless: true,
      acceptWarnings: true,
    };
    const post = (body: unknown, auth = token) =>
      fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json", "x-photo-mosaic-token": auth },
        body: JSON.stringify(body),
      });
    expect((await post(input, "invalid")).status).toBe(401);
    const preview = await fetch(endpoint + "/preview", {
      method: "POST",
      headers: { "content-type": "application/json", "x-photo-mosaic-token": token },
      body: JSON.stringify(input),
    });
    expect(await preview.json()).toMatchObject({
      w: 800,
      h: 566,
      warnings: { unverified: 1, upscaled: 0, maxUpscale: 0 },
    });

    expect((await post({ ...input, acceptWarnings: false })).status).toBe(409);
    expect(
      (await post({ ...input, scene: { ...input.scene, ids: [photo.id, photo.id] } })).status,
    ).toBe(400);
    expect((await post({ ...input, maxSide: 9000 })).status).toBe(400);
    const master = await renderMaster(
      input.scene,
      [{ ...photo, file: store.sourcePath(photo.id) }],
      800,
      566,
    );
    for (const format of ["jpeg", "png", "webp", "tiff", "pdf"] as const) {
      const params = { ...input, format };
      const response = await post(params);
      expect(response.status).toBe(200);
      const data = Buffer.from(await response.arrayBuffer());
      if (format === "pdf") {
        const page = (await PDFDocument.load(data)).getPage(0);
        expect(page.getWidth()).toBeCloseTo((800 / 300) * 72, 3);
      } else {
        const image = sharp(data),
          meta = await image.metadata();
        expect([meta.width, meta.height]).toEqual([800, 566]);
        expect(meta.icc).toBeDefined();
        if (format !== "webp") expect(meta.density).toBe(300);
        if (format !== "jpeg") expect(await image.removeAlpha().raw().toBuffer()).toEqual(master);
      }
    }
    const a4 = await renderExport({ ...input, format: "pdf", profile: "print" }, [
      { ...photo, file: store.sourcePath(photo.id) },
    ]);
    expect([a4.w, a4.h]).toEqual([3508, 2480]);
    const pg = (await PDFDocument.load(a4.data)).getPage(0);
    expect(pg.getWidth()).toBeCloseTo((297 / 25.4) * 72, 3);
    expect(pg.getHeight()).toBeCloseTo((210 / 25.4) * 72, 3);
    expect(await readFile(store.sourcePath(photo.id))).toEqual(original);
    expect(() => validateExport({ ...input, quality: 101 }, [photo])).toThrow();
    expect((await post({ ...input, budget: 10000, format: "png", maxSide: 8000 })).status).toBe(
      400,
    );
  } finally {
    await app.close();
  }
}, 30000);
