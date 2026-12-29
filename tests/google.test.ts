import { expect, test } from "vitest";
import { GoogleImport, photosScope } from "../packages/server/src/google.ts";
import { PhotoStore } from "../packages/server/src/store.ts";
import { createHash } from "node:crypto";
import { mkdtemp, writeFile, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
async function fixture(fn: (store: PhotoStore, configPath: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), "pm-google-test-"));
  const store = await PhotoStore.create({ limits: { minFreeBytes: 0 } });
  const configPath = join(dir, "credentials.json");
  await writeFile(
    configPath,
    JSON.stringify({
      web: {
        client_id: "test.apps.googleusercontent.com",
        client_secret: "synthetic-secret",
        redirect_uris: ["http://localhost:8765/auth/google/callback"],
      },
    }),
  );
  try {
    await fn(store, configPath);
  } finally {
    await store.close();
    await rm(dir, { recursive: true, force: true });
  }
}
async function wait(g: GoogleImport) {
  for (let i = 0; i < 200; i++) {
    const s = g.status();
    if (["done", "error", "cancelled"].includes(s.phase)) return s;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw Error("timeout");
}
test("Photos: PKCE, one-time state, scope, pagination, allowed download, rejected URL, duplicate and delete", async () => {
  await fixture(async (store, configPath) => {
    const image = await sharp({
      create: { width: 50, height: 50, channels: 3, background: "#ffffff" },
    })
      .png()
      .toBuffer();
    let deleted = false;
    let polls = 0;
    let challenge = "";
    const item = {
      type: "PHOTO",
      mediaFile: {
        baseUrl: "https://lh3.googleusercontent.com/image",
        filename: "example.png",
        mimeType: "image/png",
      },
    };
    const fetcher: typeof fetch = async (input, init) => {
      const url = new URL(String(input));
      expect(init?.redirect).toBe("error");
      if (url.hostname === "oauth2.googleapis.com") {
        const form = init?.body as URLSearchParams;
        expect(createHash("sha256").update(form.get("code_verifier")!).digest("base64url")).toBe(
          challenge,
        );
        return Response.json({ access_token: "test-token", scope: photosScope });
      }
      expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer test-token");
      if (url.hostname === "lh3.googleusercontent.com") {
        expect(url.pathname).toBe("/image=d");
        return new Response(new Uint8Array(image), {
          headers: { "content-length": String(image.length) },
        });
      }
      expect(url.hostname).toBe("photospicker.googleapis.com");
      if (init?.method === "DELETE") {
        deleted = true;
        return new Response(null, { status: 204 });
      }
      if (url.pathname === "/v1/sessions")
        return Response.json({
          id: "session",
          pickerUri: "https://photos.google.com/picker/test",
          pollingConfig: { pollInterval: "1s", timeoutIn: "30s" },
        });
      if (url.pathname === "/v1/sessions/session") {
        polls++;
        return Response.json({ mediaItemsSet: true });
      }
      if (url.searchParams.get("pageToken") === "next")
        return Response.json({
          mediaItems: [
            item,
            {
              ...item,
              mediaFile: { ...item.mediaFile, baseUrl: "https://attacker.invalid/steal" },
            },
            { type: "VIDEO" },
          ],
        });
      return Response.json({ mediaItems: [item], nextPageToken: "next" });
    };
    const g = new GoogleImport(store, { configPath, fetcher, pollDelayMs: 1 });
    const start = await g.start(8765);
    const u = new URL(start.authUrl!);
    challenge = u.searchParams.get("code_challenge")!;
    expect(u.searchParams.get("scope")).toBe(photosScope);
    expect(g.callback("wrong", "code", false)).toBe(false);
    expect(g.callback(u.searchParams.get("state")!, "code", false)).toBe(true);
    expect(g.callback(u.searchParams.get("state")!, "code", false)).toBe(false);
    const result = await wait(g);
    expect(result).toMatchObject({ phase: "done", selected: 3, failed: 1, duplicates: 1 });
    expect(deleted).toBe(true);
    expect(polls).toBe(1);
    expect(store.list()).toHaveLength(1);
    expect(await readFile(store.sourcePath(result.ids[0]))).toEqual(image);
    expect(JSON.stringify(result)).not.toContain("test-token");
    expect(result.authUrl).toBeUndefined();
    expect(result.pickerUrl).toBeUndefined();
  });
});
test("Google rejects excess scope, invalid config and cancelled jobs without any download", async () => {
  await fixture(async (store, configPath) => {
    let requests = 0;
    const g = new GoogleImport(store, {
      configPath,
      fetcher: async () => {
        requests++;
        return Response.json({ access_token: "bad", scope: "unexpected" });
      },
    });
    await expect(g.start(1234)).rejects.toThrow("Configurer");
    const a = await g.start(8765);
    await expect(g.start(8765)).rejects.toThrow("déjà");
    expect(g.callback(new URL(a.authUrl!).searchParams.get("state")!, "code", false)).toBe(true);
    expect((await wait(g)).phase).toBe("error");
    expect(requests).toBe(1);
    await g.start(8765);
    expect((await g.cancel()).phase).toBe("cancelled");
    expect(requests).toBe(1);
    expect(store.list()).toHaveLength(0);
  });
});

test("Drive selection is single-use, minimal scope, only explicit files, rejects folder/checksum mismatch", async () => {
  await fixture(async (store, configPath) => {
    const { driveScope } = await import("../packages/server/src/drive.ts");
    const image = await sharp({
      create: { width: 50, height: 35, channels: 3, background: "#ad8030" },
    })
      .png()
      .toBuffer();
    const sha = createHash("sha256").update(image).digest("hex");
    const requests: string[] = [];
    const fetcher: typeof fetch = async (input, init) => {
      const url = new URL(String(input));
      requests.push(url.href);
      if (url.hostname === "oauth2.googleapis.com")
        return Response.json({ access_token: "drive-token", scope: driveScope });
      expect(url.hostname).toBe("www.googleapis.com");
      expect(url.pathname).toMatch(/^\/drive\/v3\/files\/(good|bad|folder|nocheck|wrongsize)$/);
      const id = url.pathname.split("/").pop()!;
      expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer drive-token");
      if (id === "good")
        expect((init?.headers as Record<string, string>)["X-Goog-Drive-Resource-Keys"]).toBe(
          "good/resource",
        );
      if (url.searchParams.get("alt") === "media") return new Response(new Uint8Array(image));
      return Response.json({
        id,
        name: id + ".png",
        mimeType: id === "folder" ? "application/vnd.google-apps.folder" : "image/png",
        size: String(image.length),
        capabilities: { canDownload: true },
        imageMediaMetadata: { width: id === "wrongsize" ? 51 : 50, height: 35, rotation: 0 },
        ...(id === "nocheck" ? {} : { sha256Checksum: id === "bad" ? "0".repeat(64) : sha }),
      });
    };
    const g = new GoogleImport(store, {
      configPath,
      fetcher,
      driveKey: "synthetic-key-123",
      driveApp: "1234567",
      pollDelayMs: 1,
    });
    const start = await g.start(8765, "drive");
    const u = new URL(start.authUrl!);
    expect(u.searchParams.get("scope")).toBe(driveScope);
    expect(g.callback(u.searchParams.get("state")!, "code", false)).toBe(true);
    for (let i = 0; i < 100 && !g.status().pickerUrl; i++)
      await new Promise((r) => setTimeout(r, 5));
    const pick = new URL(g.status().pickerUrl!);
    expect(pick.origin).toBe("http://localhost:8765");
    const cap = pick.searchParams.get("cap");
    expect(g.pickerConfig("wrong")).toBeNull();
    expect(g.pickerConfig(cap)?.token).toBe("drive-token");
    expect(g.selectDrive(cap, { docs: [{ id: "bad/id" }] })).toBe(false);
    expect(g.selectDrive(cap, { docs: [{ id: "good" }, { id: "good" }] })).toBe(false);
    expect(
      g.selectDrive(cap, {
        docs: [
          { id: "good", resourceKey: "resource" },
          { id: "bad" },
          { id: "folder" },
          { id: "nocheck" },
          { id: "wrongsize" },
        ],
      }),
    ).toBe(true);
    expect(g.pickerConfig(cap)).toBeNull();
    expect(g.selectDrive(cap, { docs: [] })).toBe(false);
    const result = await wait(g);
    expect(result).toMatchObject({
      phase: "done",
      selected: 5,
      failed: 3,
      verified: 1,
      unverified: 1,
      duplicates: 1,
    });
    expect(store.list()).toHaveLength(1);
    expect(await readFile(store.sourcePath(result.ids[0]))).toEqual(image);
    expect(requests.some((r) => r.includes("folder?alt"))).toBe(false);
    expect(result.pickerUrl).toBeUndefined();
    expect(JSON.stringify(result)).not.toContain("drive-token");
  });
});

test("localhost Picker origin cannot obtain atelier token or submit cross-origin selections", async () => {
  const { createLocalServer } = await import("../packages/server/src/http.ts");
  const { app, token } = await createLocalServer({
    limits: { minFreeBytes: 0 },
    webRoot: "packages/web/dist",
  });
  try {
    await app.listen({ host: "127.0.0.1", port: 0 });
    const port = (app.server.address() as import("node:net").AddressInfo).port;
    const host = "localhost:" + port;
    const root = await app.inject({ method: "GET", url: "/", headers: { host } });
    expect(root.statusCode).toBe(403);
    expect(root.body).not.toContain(token);
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/api/photos",
          headers: { host, "X-Photo-Mosaic-Token": token },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/google/drive-selection",
          headers: { host, origin: "https://evil.invalid", "content-type": "application/json" },
          payload: { docs: [] },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/google/drive-picker?cap=wrong",
          headers: { host },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/google/start",
          headers: {
            host: "127.0.0.1:" + port,
            "X-Photo-Mosaic-Token": token,
            "content-type": "application/json",
          },
          payload: { kind: "invalid" },
        })
      ).statusCode,
    ).toBe(400);
  } finally {
    await app.close();
  }
});
