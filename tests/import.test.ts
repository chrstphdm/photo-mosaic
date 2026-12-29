import { createHash } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  readlink,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { request } from "node:http";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PhotoStore } from "../packages/server/src/store.ts";
import { createLocalServer } from "../packages/server/src/http.ts";
import { localFiles } from "../packages/server/src/cli.ts";

const digest = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const source = (color = "#6699cc") =>
  sharp({ create: { width: 800, height: 600, channels: 3, background: color } })
    .jpeg()
    .toBuffer();
const stream = (b: Buffer) => Readable.from([b]);
const exists = (p: string) =>
  stat(p).then(
    () => true,
    () => false,
  );

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "mosaic-test-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("import and temporary storage", () => {
  it("preserves exact bytes, computes hash, makes a bounded thumbnail, isolates names and deduplicates", async () => {
    const store = await PhotoStore.create({ tempParent: root, limits: { minFreeBytes: 0 } });
    try {
      const first = await source();
      const p1 = await store.import("Été 2027.jpeg", stream(first), first.length);
      expect(p1.duplicate).toBe(false);
      expect(p1.photo).toMatchObject({
        name: "Été 2027.jpeg",
        width: 800,
        height: 600,
        sha256: digest(first),
        analysis: "unavailable",
        faces: [],
      });
      expect(await readFile(store.sourcePath(p1.photo.id))).toEqual(first);
      expect(await sharp(await store.thumbnail(p1.photo.id)).metadata()).toMatchObject({
        width: 480,
        height: 360,
        format: "jpeg",
      });
      expect((await store.import("same.jpg", stream(first))).photo.id).toBe(p1.photo.id);
      const p2 = await store.import("Été 2027.jpeg", stream(await source("#aa3300")));
      expect(p2.photo.id).not.toBe(p1.photo.id);
      expect(store.list()).toHaveLength(2);
      await store.remove(p1.photo.id);
      expect(store.list()).toHaveLength(1);
      expect(await exists(join(store.root, p1.photo.id))).toBe(false);
    } finally {
      await store.close();
    }
    expect(await exists(store.root)).toBe(false);
  });

  it("corrects all eight EXIF orientations; does not change originals or embed EXIF in thumbnails", async () => {
    const store = await PhotoStore.create({ tempParent: root, limits: { minFreeBytes: 0 } });
    try {
      // Asymmetric, four differently colored corners.
      const raw = Buffer.alloc(80 * 48 * 3);
      for (let y = 0; y < 48; y++)
        for (let x = 0; x < 80; x++) {
          const color =
            y < 24 ? (x < 40 ? [240, 0, 0] : [0, 240, 0]) : x < 40 ? [0, 0, 240] : [230, 230, 0];
          raw.set(color, (y * 80 + x) * 3);
        }
      // Expected source corner indices for each oriented top-left corner.
      const corners = [0, 1, 3, 2, 0, 2, 3, 1];
      const rgb = [
        [240, 0, 0],
        [0, 240, 0],
        [0, 0, 240],
        [230, 230, 0],
      ];
      for (let orientation = 1; orientation <= 8; orientation++) {
        const original = await sharp(raw, { raw: { width: 80, height: 48, channels: 3 } })
          .withMetadata({ orientation })
          .jpeg({ quality: 100, chromaSubsampling: "4:4:4" })
          .toBuffer();
        const { photo } = await store.import(`orientation-${orientation}.jpg`, stream(original));
        const dims = orientation < 5 ? [80, 48] : [48, 80];
        expect([photo.width, photo.height]).toEqual(dims);
        expect(photo.orientation).toBe(orientation);
        expect(photo.hasExif).toBe(true);
        expect(await readFile(store.sourcePath(photo.id))).toEqual(original);
        const thumb = await store.thumbnail(photo.id);
        const meta = await sharp(thumb).metadata();
        expect([meta.width, meta.height]).toEqual(dims);
        expect(meta.exif).toBeUndefined();
        const pixel = await sharp(thumb)
          .extract({ left: 5, top: 5, width: 1, height: 1 })
          .raw()
          .toBuffer();
        const expected = rgb[corners[orientation - 1]];
        expect(Array.from(pixel).every((v, i) => Math.abs(v - expected[i]) < 20)).toBe(true);
      }
    } finally {
      await store.close();
    }
  });

  it("recognizes JPEG, PNG, WebP and TIFF using content rather than extension", async () => {
    const store = await PhotoStore.create({ tempParent: root, limits: { minFreeBytes: 0 } });
    try {
      for (const format of ["jpeg", "png", "webp", "tiff"] as const) {
        const buffer = await sharp({
          create: { width: 32, height: 48, channels: 3, background: "#333333" },
        })
          .toFormat(format)
          .toBuffer();
        expect((await store.import("no-extension", stream(buffer))).photo.format).toBe(format);
      }
    } finally {
      await store.close();
    }
  });

  it("rejects malformed, unsupported, unsafe names, corrupt data and oversized streams without leftovers", async () => {
    const store = await PhotoStore.create({
      tempParent: root,
      limits: { minFreeBytes: 0, maxFileBytes: 4096, maxPixels: 100_000 },
    });
    try {
      for (const name of ["../victim", "..\\victim", "bad\u0000name", "."]) {
        await expect(store.import(name, stream(await source()))).rejects.toMatchObject({
          code: "INVALID_NAME",
        });
      }
      await expect(store.import("fake.jpg", stream(Buffer.from("<svg/>")))).rejects.toMatchObject({
        code: "UNSUPPORTED_FORMAT",
      });
      await expect(
        store.import("corrupt.jpg", stream(Buffer.from([255, 216, 255, 1, 2]))),
      ).rejects.toMatchObject({ code: "INVALID_IMAGE" });
      await expect(store.import("large.jpg", stream(Buffer.alloc(4097)))).rejects.toMatchObject({
        code: "BYTE_LIMIT",
      });
      await expect(
        store.import("too-many-pixels.jpg", stream(await source())),
      ).rejects.toMatchObject({ code: "PIXEL_LIMIT" });
      await expect(store.import("empty.jpg", stream(Buffer.alloc(0)))).rejects.toMatchObject({
        code: "INCOMPLETE_UPLOAD",
      });
      await expect(store.import("partial.jpg", stream(Buffer.from("a")), 2)).rejects.toMatchObject({
        code: "INCOMPLETE_UPLOAD",
      });
      expect(store.list()).toEqual([]);
      expect(await readdir(store.root)).toEqual([]);
    } finally {
      await store.close();
    }
  });

  it("does not keep file descriptors on repeated preflight rejection or open missing sources before validation", async () => {
    const store = await PhotoStore.create({ tempParent: root, limits: { minFreeBytes: 0 } });
    const data = await source();
    const path = join(root, "source.jpg");
    await writeFile(path, data);
    // Only Linux exposes this portable-to-Crostini test of the actual open descriptors.
    const count = async () => {
      if (process.platform !== "linux") return 0;
      const links = await Promise.all(
        (await readdir("/proc/self/fd")).map((fd) =>
          readlink("/proc/self/fd/" + fd).catch(() => ""),
        ),
      );
      return links.filter((link) => link === path).length;
    };
    try {
      const before = await count();
      for (let i = 0; i < 20; i++) {
        await expect(
          store.importBatch([{ name: "x".repeat(256), path, bytes: data.length }]),
        ).rejects.toMatchObject({ code: "INVALID_NAME" });
      }
      await expect(
        store.importBatch([{ name: "", path: join(root, "missing"), bytes: 1 }]),
      ).rejects.toMatchObject({ code: "INVALID_NAME" });
      await expect(store.importFile("missing.jpg", join(root, "missing"), 1)).rejects.toMatchObject(
        {
          code: "ENOENT",
        },
      );
      // Allow pending asynchronous open/close operations to settle before the descriptor check.
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(await count()).toBe(before);
      const imported = await store.importFile("source.jpg", path, data.length);
      expect(imported.photo.sha256).toBe(digest(data));
      expect(await readFile(store.sourcePath(imported.photo.id))).toEqual(data);
      expect(await count()).toBe(before);
    } finally {
      await store.close();
    }
  });

  it("enforces disk reserve, session budget and max file count", async () => {
    const b = await source();
    const disk = await PhotoStore.create({
      tempParent: root,
      limits: { minFreeBytes: Number.MAX_SAFE_INTEGER },
    });
    try {
      await expect(disk.import("photo.jpg", stream(b))).rejects.toMatchObject({
        code: "DISK_LIMIT",
      });
    } finally {
      await disk.close();
    }
    const session = await PhotoStore.create({
      tempParent: root,
      limits: { minFreeBytes: 0, maxSessionBytes: b.length },
    });
    try {
      await expect(session.import("photo.jpg", stream(b))).rejects.toMatchObject({
        code: "BYTE_LIMIT",
      });
      expect(await readdir(session.root)).toEqual([]);
    } finally {
      await session.close();
    }
    const count = await PhotoStore.create({
      tempParent: root,
      limits: { minFreeBytes: 0, maxFiles: 1 },
    });
    try {
      await count.import("one.jpg", stream(b));
      await expect(count.import("two.jpg", stream(await source("#c44")))).rejects.toMatchObject({
        code: "FILE_COUNT_LIMIT",
      });
    } finally {
      await count.close();
    }
  });

  it("serializes heavy work and cleans only its own folder", async () => {
    const sentinel = join(root, "original.jpg");
    const b = await source();
    await writeFile(sentinel, b);
    const store = await PhotoStore.create({ tempParent: root, limits: { minFreeBytes: 0 } });
    const slow = Readable.from(
      (async function* () {
        await new Promise((resolve) => setTimeout(resolve, 50));
        yield b;
      })(),
    );
    try {
      const active = store.import("original.jpg", slow);
      await expect(store.import("other.jpg", stream(b))).rejects.toMatchObject({ code: "BUSY" });
      await active;
    } finally {
      await store.close();
    }
    expect(await readFile(sentinel)).toEqual(b);
    expect(await readdir(root)).toEqual(["original.jpg"]);
  });

  it("walks selected directories recursively, preserving distinct names and ignoring symlinks", async () => {
    const selected = join(root, "selected");
    const outside = join(root, "outside");
    await mkdir(join(selected, "sub"), { recursive: true });
    await mkdir(outside);
    await writeFile(join(selected, "one.jpg"), await source());
    await writeFile(join(selected, "sub", "two.jpg"), await source());
    await writeFile(join(outside, "private.jpg"), await source());
    await symlink(
      outside,
      join(selected, "link"),
      process.platform === "win32" ? "junction" : "dir",
    );
    const files: string[] = [];
    for await (const f of localFiles(selected)) files.push(f);
    expect(files).toEqual([join(selected, "one.jpg"), join(selected, "sub", "two.jpg")]);
  });
});

describe("loopback HTTP API", () => {
  it("lists, imports, previews, deduplicates and removes through authenticated HTTP; rejects hostile requests", async () => {
    const { app, store, token } = await createLocalServer({
      tempParent: root,
      limits: { minFreeBytes: 0, maxFileBytes: 10_000 },
    });
    try {
      const base = await app.listen({ host: "127.0.0.1", port: 0 });
      const auth = { "X-Photo-Mosaic-Token": token };
      const headers = {
        ...auth,
        "Content-Type": "application/octet-stream",
        "X-Photo-Mosaic-Filename": encodeURIComponent("Vacances été.jpg"),
      };
      const bytes = await source();
      expect((await fetch(base + "/health")).status).toBe(200);
      expect((await fetch(base + "/api/photos")).status).toBe(401);
      expect(
        (
          await fetch(base + "/api/photos", {
            headers: { ...auth, Origin: "https://example.invalid" },
          })
        ).status,
      ).toBe(403);
      await new Promise<void>((resolve, reject) => {
        const req = request(
          base + "/api/photos",
          { headers: { ...auth, Host: "attacker.invalid" } },
          (res) => {
            expect(res.statusCode).toBe(403);
            res.resume();
            res.on("end", resolve);
          },
        );
        req.on("error", reject);
        req.end();
      });
      const upload = (body: Buffer, overrides: Record<string, string> = {}) =>
        fetch(base + "/api/photos", {
          method: "POST",
          headers: { ...headers, ...overrides },
          body: new Uint8Array(body),
        });
      expect((await upload(bytes, { "X-Photo-Mosaic-Token": "wrong" })).status).toBe(401);
      expect((await upload(bytes, { "X-Photo-Mosaic-Filename": "%2E%2E%2Fevil" })).status).toBe(
        400,
      );
      expect((await upload(bytes, { "Content-Type": "application/json" })).status).toBe(415);
      expect((await upload(Buffer.alloc(10_001))).status).toBe(413);
      expect((await upload(Buffer.from("not an image"))).status).toBe(415);
      const created = await upload(bytes);
      expect(created.status).toBe(201);
      const result = (await created.json()) as {
        photo: { id: string; sha256: string; name: string };
      };
      expect(result.photo).toMatchObject({ sha256: digest(bytes), name: "Vacances été.jpg" });
      expect((await upload(bytes)).status).toBe(200);
      const listing = await fetch(base + "/api/photos", { headers: auth });
      expect(await listing.json()).toMatchObject({ photos: [{ id: result.photo.id }] });
      const thumb = await fetch(base + "/api/photos/" + result.photo.id + "/thumbnail", {
        headers: auth,
      });
      expect(thumb.headers.get("content-type")).toContain("image/jpeg");
      expect(thumb.headers.get("cache-control")).toBe("no-store");
      expect((await sharp(Buffer.from(await thumb.arrayBuffer())).metadata()).width).toBe(480);
      expect(
        (await fetch(base + "/api/photos/" + result.photo.id, { method: "DELETE", headers: auth }))
          .status,
      ).toBe(204);
      expect(
        (await fetch(base + "/api/photos/" + result.photo.id + "/thumbnail", { headers: auth }))
          .status,
      ).toBe(404);
    } finally {
      await app.close();
    }
    expect(await exists(store.root)).toBe(false);
  });
});
