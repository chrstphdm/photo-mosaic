import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { MODEL_BYTES, MODEL_URL, modelPath, readModel, verifyModel } from "./model.ts";

const path = modelPath();
try {
  await readModel(path);
  console.log("YuNet : modèle déjà présent et vérifié.");
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  const response = await fetch(MODEL_URL, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok || !response.body)
    throw new Error(`Téléchargement YuNet impossible (HTTP ${response.status}).`);
  const data = new Uint8Array(MODEL_BYTES);
  const reader = response.body.getReader();
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (bytes + value.length > MODEL_BYTES) throw new Error("Taille YuNet inattendue.");
      data.set(value, bytes);
      bytes += value.length;
    }
  } finally {
    await reader.cancel();
  }
  if (bytes !== MODEL_BYTES) throw new Error("Téléchargement YuNet incomplet.");
  verifyModel(data);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, data, { flag: "wx", mode: 0o600 });
  console.log("YuNet : modèle téléchargé, SHA-256 vérifié.");
}
