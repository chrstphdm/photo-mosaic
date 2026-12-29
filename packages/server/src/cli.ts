import { openAsBlob } from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";

export async function* localFiles(path: string): AsyncGenerator<string> {
  const st = await lstat(path);
  // Never follow symbolic links; only the files explicitly selected locally.
  if (st.isSymbolicLink()) return;
  if (st.isFile()) yield path;
  else if (st.isDirectory()) {
    for (const entry of (await readdir(path)).sort()) yield* localFiles(join(path, entry));
  }
}

const invoked = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

async function main() {
  const token = process.env.PHOTO_MOSAIC_TOKEN;
  const port = Number(process.env.PHOTO_MOSAIC_PORT ?? "8765");
  const selected = process.argv.slice(2);
  if (!token || !selected.length || !Number.isInteger(port) || port < 1 || port > 65535) {
    console.error("Usage : PHOTO_MOSAIC_TOKEN=… npm run import:local -- fichier-ou-dossier [...]");
    process.exitCode = 1;
    return;
  }
  let added = 0,
    duplicates = 0,
    failed = 0;
  for (const path of selected) {
    try {
      for await (const file of localFiles(path)) {
        const name = basename(file);
        try {
          const body = await openAsBlob(file, { type: "application/octet-stream" });
          const response = await fetch(`http://127.0.0.1:${port}/api/photos`, {
            method: "POST",
            headers: {
              "Content-Type": "application/octet-stream",
              "X-Photo-Mosaic-Token": token,
              "X-Photo-Mosaic-Filename": encodeURIComponent(name),
            },
            body,
          });
          const result = (await response.json()) as {
            duplicate?: boolean;
            message?: string;
            photo?: { width: number; height: number };
          };
          if (!response.ok) throw new Error(result.message ?? `HTTP ${response.status}`);
          if (result.duplicate) duplicates++;
          else added++;
          console.log(
            name,
            result.duplicate ? "DÉJÀ IMPORTÉE" : "OK",
            `${result.photo?.width} × ${result.photo?.height}`,
          );
        } catch (error) {
          failed++;
          console.error(name, error instanceof Error ? error.message : "Import impossible");
        }
      }
    } catch {
      failed++;
      console.error("Sélection locale non accessible :", basename(path));
    }
  }
  console.log({ added, duplicates, failed });
  if (failed) process.exitCode = 1;
}

if (invoked) await main();
