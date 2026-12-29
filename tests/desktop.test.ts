import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtemp, readFile, rm, writeFile, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, test, vi } from "vitest";
import {
  desktopArg,
  desktopEntry,
  installEntry,
  launchAtelier,
  localGoogleEnv,
  probeHealth,
} from "../scripts/desktop.ts";

describe("Linux desktop integration", () => {
  test("quotes absolute paths and refuses control characters", () => {
    const path = resolve("Photo Mosaic 50%");
    expect(desktopEntry(path, resolve("desktop.ts"))).toContain("Exec=" + desktopArg(path));
    expect(desktopArg(path)).toContain("50%%");
    expect(() => desktopArg("relative")).toThrow();
    expect(() => desktopArg(resolve("foo\nbar"))).toThrow();
  });

  test("installation is idempotent and preserves foreign entries", async () => {
    const tmp = await mkdtemp(join(tmpdir(), "pm-launcher-"));
    try {
      const file = join(tmp, "applications", "photo-mosaic.desktop");
      const content = desktopEntry(resolve("node"), resolve("desktop.ts"));
      await installEntry(file, content);
      await installEntry(file, content);
      expect(await readFile(file, "utf8")).toBe(content);
      await writeFile(file, "[Desktop Entry]\nName=Other application\n");
      await expect(installEntry(file, content)).rejects.toThrow("non gérée");
      expect(await readFile(file, "utf8")).toContain("Other application");
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  test("reuses existing atelier; starts and waits on a free port; never opens foreign port", async () => {
    const calls = {
      start: vi.fn(async () => {}),
      open: vi.fn(async () => {}),
      delay: vi.fn(async () => {}),
    };
    expect(await launchAtelier({ ...calls, probe: async () => "ready" })).toBe("reused");
    expect(calls.start).not.toHaveBeenCalled();
    const probe = vi
      .fn<() => Promise<"free" | "ready">>()
      .mockResolvedValueOnce("free")
      .mockResolvedValueOnce("free")
      .mockResolvedValue("ready");
    expect(await launchAtelier({ ...calls, probe })).toBe("started");
    expect(calls.start).toHaveBeenCalledTimes(1);
    expect(calls.open).toHaveBeenCalledTimes(2);
    await expect(launchAtelier({ ...calls, probe: async () => "occupied" })).rejects.toThrow(
      "occupé",
    );
    await expect(launchAtelier({ ...calls, probe: async () => "free" }, 1)).rejects.toThrow(
      "n'a pas démarré",
    );
    expect(calls.open).toHaveBeenCalledTimes(2);
  });

  test("identifies local service without following redirects", async () => {
    let own = false;
    const server = createServer((_req, res) => {
      if (own) res.setHeader("X-Photo-Mosaic", "1");
      else {
        res.statusCode = 302;
        res.setHeader("Location", "/own");
      }
      res.end('{"status":"ok"}');
    });
    await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
    const url = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
    try {
      expect(await probeHealth(url)).toBe("occupied");
      own = true;
      expect(await probeHealth(url)).toBe("ready");
    } finally {
      await new Promise<void>((ok, fail) => server.close((e) => (e ? fail(e) : ok())));
    }
    expect(await probeHealth(url)).toBe("free");
  });

  test.skipIf(process.platform === "win32")(
    "accepts only private allowlisted local Google configuration",
    async () => {
      const tmp = await mkdtemp(join(tmpdir(), "pm-launcher-config-"));
      const file = join(tmp, "launcher.json");
      try {
        expect(await localGoogleEnv(file)).toEqual({});
        await writeFile(
          file,
          JSON.stringify({ pickerApiKey: "synthetic-key", cloudProjectNumber: "123" }),
          { mode: 0o600 },
        );
        expect(await localGoogleEnv(file)).toEqual({
          GOOGLE_PICKER_API_KEY: "synthetic-key",
          GOOGLE_CLOUD_PROJECT_NUMBER: "123",
        });
        await chmod(file, 0o644);
        await expect(localGoogleEnv(file)).rejects.toThrow("chmod 600");
        await chmod(file, 0o600);
        await writeFile(file, JSON.stringify({ NODE_OPTIONS: "--require unknown" }));
        await expect(localGoogleEnv(file)).rejects.toThrow("invalide");
      } finally {
        await rm(tmp, { recursive: true, force: true });
      }
    },
  );
});
