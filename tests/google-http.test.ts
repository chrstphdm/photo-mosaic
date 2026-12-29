import { test, expect } from "vitest";
import { createHash } from "node:crypto";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { createLocalServer } from "../packages/server/src/http.ts";
import { photosScope } from "../packages/server/src/google.ts";
import { driveScope } from "../packages/server/src/drive.ts";

type Status = {
  phase: string;
  authUrl?: string;
  pickerUrl?: string;
  ids: string[];
  selected: number;
  failed: number;
};
test.each(["photos", "drive"] as const)(
  "integrated %s OAuth HTTP callback, isolated picker, download and session cleanup",
  async (kind) => {
    const dir = await mkdtemp(join(tmpdir(), "pm-oauth-http-"));
    const configPath = join(dir, "client.json");
    const image = await sharp({
      create: { width: 80, height: 45, channels: 3, background: "#be831c" },
    })
      .jpeg()
      .toBuffer();
    const digest = createHash("sha256").update(image).digest("hex");
    const scope = kind === "photos" ? photosScope : driveScope;
    const oauthToken = "synthetic-oauth-token";
    const calls: string[] = [];
    let challenge = "";
    let callback = "";
    const fetcher: typeof fetch = async (input, init) => {
      const url = new URL(String(input));
      calls.push(url.href);
      expect(init?.redirect).toBe("error");
      if (url.hostname === "oauth2.googleapis.com") {
        expect(init?.method).toBe("POST");
        const form = init?.body as URLSearchParams;
        expect(form.get("redirect_uri")).toBe(callback);
        expect(form.get("code")).toBe("synthetic-code");
        expect(createHash("sha256").update(form.get("code_verifier")!).digest("base64url")).toBe(
          challenge,
        );
        return Response.json({ access_token: oauthToken, scope });
      }
      expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer " + oauthToken);
      if (kind === "photos") {
        if (url.hostname === "lh3.googleusercontent.com" && url.pathname === "/photo=d")
          return new Response(new Uint8Array(image), {
            headers: { "content-length": String(image.length) },
          });
        expect(url.hostname).toBe("photospicker.googleapis.com");
        if (url.pathname === "/v1/sessions" && init?.method === "POST")
          return Response.json({
            id: "session",
            pickerUri: "https://photos.google.com/picker/demo",
            pollingConfig: { pollInterval: "1s", timeoutIn: "30s" },
          });
        if (url.pathname === "/v1/sessions/session") {
          if (init?.method === "DELETE") return new Response(null, { status: 204 });
          return Response.json({ mediaItemsSet: true });
        }
        expect(url.pathname).toBe("/v1/mediaItems");
        return Response.json({
          mediaItems: [
            {
              type: "PHOTO",
              mediaFile: {
                baseUrl: "https://lh3.googleusercontent.com/photo",
                filename: "sample.jpg",
                mimeType: "image/jpeg",
              },
            },
          ],
        });
      }
      expect(url.hostname).toBe("www.googleapis.com");
      expect(url.pathname).toBe("/drive/v3/files/selected");
      expect((init?.headers as Record<string, string>)["X-Goog-Drive-Resource-Keys"]).toBe(
        "selected/resource",
      );
      return url.searchParams.get("alt") === "media"
        ? new Response(new Uint8Array(image))
        : Response.json({
            id: "selected",
            name: "sample.jpg",
            mimeType: "image/jpeg",
            size: String(image.length),
            capabilities: { canDownload: true },
            sha256Checksum: digest,
            imageMediaMetadata: { width: 80, height: 45, rotation: 0 },
          });
    };
    const { app, store, token } = await createLocalServer({
      limits: { minFreeBytes: 0 },
      google: {
        configPath,
        fetcher,
        driveKey: "synthetic-key-123",
        driveApp: "1234567",
        pollDelayMs: 1,
      },
    });
    try {
      const address = await app.listen({ host: "127.0.0.1", port: 0 });
      const port = new URL(address).port;
      const pickerHost = "localhost:" + port;
      const pickerOrigin = "http://" + pickerHost;
      callback = pickerOrigin + "/auth/google/callback";
      await writeFile(
        configPath,
        JSON.stringify({
          web: {
            client_id: "example.apps.googleusercontent.com",
            client_secret: "synthetic-config",
            redirect_uris: [callback],
          },
        }),
      );
      const headers = { "X-Photo-Mosaic-Token": token, "Content-Type": "application/json" };
      async function status(): Promise<Status> {
        const response = await fetch(address + "/api/google/status", { headers });
        expect(response.status).toBe(200);
        const body = await response.text();
        expect(body).not.toContain(oauthToken);
        expect(body).not.toContain("synthetic-config");
        return JSON.parse(body);
      }
      async function until(predicate: (s: Status) => boolean, timeout = 4000) {
        const deadline = Date.now() + timeout;
        while (Date.now() < deadline) {
          const s = await status();
          if (predicate(s)) return s;
          if (s.phase === "error" || s.phase === "cancelled")
            throw Error("Unexpected terminal state");
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
        throw Error("OAuth HTTP test timed out");
      }
      expect((await fetch(address + "/api/google/status")).status).toBe(401);
      const start = await fetch(address + "/api/google/start", {
        method: "POST",
        headers,
        body: JSON.stringify({ kind }),
      });
      expect(start.status).toBe(200);
      const state = (await start.json()) as Status;
      expect(state.phase).toBe("authorize");
      const auth = new URL(state.authUrl!);
      expect(auth.searchParams.get("scope")).toBe(scope);
      expect(auth.searchParams.get("redirect_uri")).toBe(callback);
      challenge = auth.searchParams.get("code_challenge")!;
      const oauthCallback = new URL(callback);
      oauthCallback.searchParams.set("state", auth.searchParams.get("state")!);
      oauthCallback.searchParams.set("code", "synthetic-code");
      const query = oauthCallback.pathname + oauthCallback.search;
      expect(
        (
          await app.inject({
            method: "GET",
            url: "/auth/google/callback?state=wrong&code=synthetic-code",
            headers: { host: pickerHost },
          })
        ).statusCode,
      ).toBe(400);
      expect(
        (await app.inject({ method: "GET", url: query, headers: { host: pickerHost } })).statusCode,
      ).toBe(200);
      expect(
        (await app.inject({ method: "GET", url: query, headers: { host: pickerHost } })).statusCode,
      ).toBe(400);
      if (kind === "drive") {
        const s = await until((s) => s.phase === "pick");
        const picker = new URL(s.pickerUrl!);
        expect(picker.origin).toBe(pickerOrigin);
        const path = picker.pathname + picker.search;
        const cap = picker.searchParams.get("cap")!;
        const page = await app.inject({ method: "GET", url: path, headers: { host: pickerHost } });
        expect(page.statusCode).toBe(200);
        expect(page.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
        expect(page.headers["cache-control"]).toBe("no-store");
        expect(page.body).toContain(oauthToken);
        expect(page.body).not.toContain(token);
        expect(
          (
            await app.inject({
              method: "GET",
              url: path,
              headers: { host: "127.0.0.1:" + port, "X-Photo-Mosaic-Token": token },
            })
          ).statusCode,
        ).toBe(403);
        const post = (origin: string, capability: string) =>
          app.inject({
            method: "POST",
            url: "/google/drive-selection",
            headers: {
              host: pickerHost,
              origin,
              "content-type": "application/json",
              "x-photo-mosaic-selection": capability,
            },
            payload: { docs: [{ id: "selected", resourceKey: "resource" }] },
          });
        expect((await post("https://evil.invalid", cap)).statusCode).toBe(403);
        expect((await post(pickerOrigin, "invalid")).statusCode).toBe(403);
        expect((await post(pickerOrigin, cap)).statusCode).toBe(200);
        expect((await post(pickerOrigin, cap)).statusCode).toBe(403);
      }
      const result = await until((s) => s.phase === "done");
      expect(result).toMatchObject({ selected: 1, failed: 0, ids: [expect.any(String)] });
      expect(result.authUrl).toBeUndefined();
      expect(result.pickerUrl).toBeUndefined();
      const list = (await (await fetch(address + "/api/photos", { headers })).json()) as {
        photos: { id: string; sha256: string; width: number; height: number }[];
      };
      expect(list.photos).toMatchObject([
        { id: result.ids[0], sha256: digest, width: 80, height: 45 },
      ]);
      expect(await readFile(store.sourcePath(result.ids[0]))).toEqual(image);
      if (kind === "photos")
        expect(calls.filter((s) => s.endsWith("/v1/sessions/session"))).toHaveLength(2);
    } finally {
      await app.close();
      await rm(dir, { recursive: true, force: true });
    }
  },
  15000,
);
