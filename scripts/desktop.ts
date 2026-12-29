import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { lstat, mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { get } from "node:http";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";

export const APP_URL = "http://127.0.0.1:8765";
const marker = "X-Photo-Mosaic-Managed=true";
const root = fileURLToPath(new URL("../", import.meta.url));

export function desktopArg(value: string) {
  if (!isAbsolute(value) || /[\x00-\x1f\x7f]/.test(value))
    throw new Error("Chemin de lancement invalide.");
  // Exec quoting + desktop value escaping, including literal percent.
  const quoted = value.replace(/%/g, "%%").replace(/["`$\\]/g, "\\$&");
  return '"' + quoted.replaceAll("\\", "\\\\") + '"';
}

export function desktopEntry(node: string, script: string) {
  return [
    "[Desktop Entry]",
    "Type=Application",
    "Name=Photo Mosaic",
    "Comment=Atelier local de composition photographique",
    "Exec=" + desktopArg(node) + " " + desktopArg(script) + " launch",
    "Icon=applications-graphics",
    "Categories=Graphics;Photography;",
    "Terminal=false",
    marker,
    "",
  ].join("\n");
}

export async function installEntry(path: string, content: string) {
  await mkdir(dirname(path), { recursive: true });
  try {
    await writeFile(path, content, { mode: 0o644, flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    if (
      !(await lstat(path)).isFile() ||
      !(await readFile(path, "utf8")).split("\n").includes(marker)
    )
      throw new Error("Une entrée de lanceur non gérée existe déjà ; elle n'a pas été modifiée.");
    // Reinstall idempotently (also lets the user move the repository).
    await writeFile(path, content, { mode: 0o644 });
  }
}

export type Health = "ready" | "free" | "occupied";

export function probeHealth(url: string): Promise<Health> {
  return new Promise((resolve) => {
    // No pooled sockets or redirects; only a refused direct TCP connection means free.
    const request = get(url + "/health", { agent: false }, (response) => {
      const good = response.statusCode === 200 && response.headers["x-photo-mosaic"] === "1";
      response.destroy();
      resolve(good ? "ready" : "occupied");
    });
    request.setTimeout(1500, () => request.destroy(new Error("timeout")));
    request.once("error", (error: NodeJS.ErrnoException) =>
      resolve(error.code === "ECONNREFUSED" ? "free" : "occupied"),
    );
  });
}

type LaunchServices = {
  probe: () => Promise<Health>;
  start: () => Promise<void>;
  open: () => Promise<void>;
  delay: () => Promise<void>;
};

export async function launchAtelier(services: LaunchServices, attempts = 30) {
  const status = await services.probe();
  if (status === "ready") {
    await services.open();
    return "reused";
  }
  if (status !== "free") throw new Error("Le port 8765 est déjà occupé ou ne répond pas.");
  await services.start();
  for (let i = 0; i < attempts; i++) {
    await services.delay();
    const status = await services.probe();
    if (status === "ready") {
      await services.open();
      return "started";
    }
    if (status === "occupied") throw new Error("Le port 8765 ne répond pas comme Photo Mosaic.");
  }
  throw new Error("Photo Mosaic n'a pas démarré. Vérifiez l'installation avec npm start.");
}

const configKeys = {
  pickerApiKey: "GOOGLE_PICKER_API_KEY",
  cloudProjectNumber: "GOOGLE_CLOUD_PROJECT_NUMBER",
  oauthConfig: "PHOTO_MOSAIC_OAUTH_CONFIG",
} as const;

export async function localGoogleEnv(file: string) {
  let stat;
  try {
    stat = await lstat(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
  if (!stat.isFile() || (stat.mode & 0o077) !== 0 || stat.size > 8192)
    throw new Error("Configuration de lancement non privée ou invalide (chmod 600).");
  const parsed: unknown = JSON.parse(await readFile(file, "utf8"));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    throw new Error("Configuration de lancement invalide.");
  const env: Record<string, string> = {};
  for (const [k, value] of Object.entries(parsed)) {
    if (
      !Object.hasOwn(configKeys, k) ||
      typeof value !== "string" ||
      !value ||
      /[\x00-\x1f\x7f]/.test(value) ||
      (k === "cloudProjectNumber" && !/^\d+$/.test(value)) ||
      (k === "pickerApiKey" && !/^[A-Za-z0-9_-]+$/.test(value)) ||
      (k === "oauthConfig" && !isAbsolute(value))
    )
      throw new Error("Configuration de lancement invalide.");
    env[configKeys[k as keyof typeof configKeys]] = value;
  }
  return env;
}

async function startDetached(
  command: string,
  args: string[],
  env?: NodeJS.ProcessEnv,
  checkExit = false,
) {
  const child: ChildProcess = spawn(command, args, {
    cwd: root,
    env,
    detached: true,
    stdio: "ignore",
  });
  await once(child, "spawn");
  child.unref();
  if (checkExit) {
    // xdg-open can hand off instantly or remain attached to a browser. Catch immediate failure.
    const result = await Promise.race([once(child, "exit"), sleep(1500).then(() => null)]);
    if (result && result[0] !== 0)
      throw new Error("Impossible d'ouvrir le navigateur. Ouvrez http://127.0.0.1:8765.");
  }
}

async function main() {
  if (process.platform !== "linux") throw new Error("Lanceur disponible uniquement sous Linux.");
  const mode = process.argv[2];
  if (mode === "install") {
    await lstat(join(root, "packages/web/dist/index.html"));
    const dataHome = process.env.XDG_DATA_HOME || join(homedir(), ".local/share");
    if (!isAbsolute(dataHome)) throw new Error("XDG_DATA_HOME doit être absolu.");
    const file = join(dataHome, "applications", "photo-mosaic.desktop");
    await installEntry(file, desktopEntry(process.execPath, fileURLToPath(import.meta.url)));
    console.log("Lanceur Photo Mosaic installé dans le menu Applications Linux.");
    return;
  }
  if (mode !== "launch") throw new Error("Utilisez install ou launch.");
  const result = await launchAtelier({
    probe: () => probeHealth(APP_URL),
    start: async () => {
      await lstat(join(root, "packages/web/dist/index.html"));
      const google = await localGoogleEnv(join(homedir(), ".config/photo-mosaic/launcher.json"));
      await startDetached(process.execPath, [join(root, "packages/server/src/main.ts")], {
        ...process.env,
        ...google,
        PHOTO_MOSAIC_PORT: "8765",
      });
    },
    open: () => startDetached("xdg-open", [APP_URL], undefined, true),
    delay: () => sleep(1000),
  });
  console.log(result === "reused" ? "Atelier déjà actif." : "Atelier démarré.");
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    await main();
  } catch (error) {
    // Do not leak configuration JSON, file paths, tokens or exception internals.
    const message =
      error instanceof SyntaxError
        ? "Configuration JSON de lancement invalide."
        : error instanceof Error && !("code" in error)
          ? error.message
          : "Lancement impossible. Vérifiez npm run build, xdg-open et Node.js 24.";
    console.error(message);
    if (process.argv[2] === "launch")
      await startDetached("notify-send", ["Photo Mosaic", message]).catch(() => undefined);
    process.exitCode = 1;
  }
}
