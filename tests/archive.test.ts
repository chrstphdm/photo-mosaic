import { expect, test } from "vitest";
import { PhotoStore } from "../packages/server/src/store.ts";
import { importArchive, saveProject } from "../packages/server/src/archive.ts";
import { initialScene } from "@photo-mosaic/core";
import { ZipFile } from "yazl";
import { openPromise } from "yauzl";
import sharp from "sharp";
import { Readable } from "node:stream";
import { readFile, mkdtemp, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
async function bytes(stream: NodeJS.ReadableStream) {
  const parts: Buffer[] = [];
  for await (const c of stream) parts.push(Buffer.from(c));
  return Buffer.concat(parts);
}
async function zip(files: Record<string, Buffer>) {
  const z = new ZipFile();
  for (const [name, b] of Object.entries(files)) z.addBuffer(b, name, { compress: false });
  z.end();
  return bytes(z.outputStream);
}
const img = (bg: string) =>
  sharp({ create: { width: 400, height: 300, channels: 3, background: bg } })
    .png()
    .toBuffer();
test("ZIP safely imports nested photos and ignores unrelated files; rejects invalid batch without partial imports", async () => {
  const store = await PhotoStore.create({
    limits: { minFreeBytes: 0, maxSessionBytes: 16 * 1024 * 1024 },
  });
  try {
    const a = await img("#aabbcc"),
      b = await img("#aaccbb");
    const archive = await zip({
      "nested/one.png": a,
      "nested/two.png": b,
      "notes.txt": Buffer.from("note"),
    });
    const result = await importArchive(store, Readable.from([archive]), archive.length, false);
    expect(result.photos).toHaveLength(2);
    expect(store.list()).toHaveLength(2);
    const dupe = await importArchive(store, Readable.from([archive]), archive.length, false);
    expect(dupe.photos.every((p) => p.duplicate)).toBe(true);
    const bad = await zip({
      "fresh.png": await img("#aabbdd"),
      "bad.png": Buffer.from("not image"),
    });
    await expect(importArchive(store, Readable.from([bad]), bad.length, false)).rejects.toThrow();
    expect(store.list()).toHaveLength(2);
    const path = Buffer.from(archive); // mutate both local and central filename to a forbidden path, without changing length
    const name = Buffer.from("nested/one.png"),
      evil = Buffer.from("../evilxxx.png");
    for (let i = path.indexOf(name); i !== -1; i = path.indexOf(name, i + name.length))
      evil.copy(path, i);
    await expect(importArchive(store, Readable.from([path]), path.length, false)).rejects.toThrow();
    expect(store.list()).toHaveLength(2);
  } finally {
    await store.close();
  }
}, 30000);
test("project round trip preserves SHA-256, original bytes and scene including exclusions; corrupt manifest source rejected", async () => {
  const first = await PhotoStore.create({
      limits: { minFreeBytes: 0, maxSessionBytes: 16 * 1024 * 1024 },
    }),
    second = await PhotoStore.create({
      limits: { minFreeBytes: 0, maxSessionBytes: 16 * 1024 * 1024 },
    });
  const dir = await mkdtemp(join(tmpdir(), "archive-test-"));
  try {
    const a = await img("#f1a64c"),
      b = await img("#1166bb");
    const p = (await first.import("one.png", Readable.from([a]))).photo,
      q = (await first.import("two.png", Readable.from([b]))).photo;
    const scene = {
      ...initialScene,
      ids: [p.id],
      importance: { [p.id]: 5 },
      caption: { text: "test", color: "#203b49" },
      manualZones: { [p.id]: [{ x: 0.1, y: 0.1, w: 0.2, h: 0.2 }] },
    };
    const stored = await saveProject(first, scene),
      archive = await bytes(stored.stream);
    const result = await importArchive(second, Readable.from([archive]), archive.length, true);
    expect(result.photos).toHaveLength(2);
    expect(result.scene?.ids).toEqual([result.photos[0].photo.id]);
    expect(result.scene?.caption).toEqual(scene.caption);
    expect(result.scene?.importance[result.photos[0].photo.id]).toBe(5);
    expect(result.scene?.manualZones?.[result.photos[0].photo.id]).toEqual(scene.manualZones[p.id]);
    expect(result.photos.map((p) => p.photo.sha256)).toEqual([p.sha256, q.sha256]);
    expect(await readFile(second.sourcePath(result.photos[0].photo.id))).toEqual(a);
    expect(await readFile(second.sourcePath(result.photos[1].photo.id))).toEqual(b);
    const f = join(dir, "read.zip");
    await writeFile(f, archive);
    const z = await openPromise(f, { lazyEntries: true, autoClose: false });
    const files: Record<string, Buffer> = {};
    try {
      for await (const e of z.eachEntry())
        files[e.fileName] = await bytes(await z.openReadStreamPromise(e));
    } finally {
      z.close();
    }
    const manifest = JSON.parse(files["manifest.json"].toString());
    manifest.sources[0].sha256 = "0".repeat(64);
    files["manifest.json"] = Buffer.from(JSON.stringify(manifest));
    const invalid = await zip(files);
    await expect(
      importArchive(second, Readable.from([invalid]), invalid.length, true),
    ).rejects.toThrow("Intégrité");
    expect(second.list()).toHaveLength(2);
  } finally {
    await first.close();
    await second.close();
    await rm(dir, { recursive: true, force: true });
  }
}, 30000);
