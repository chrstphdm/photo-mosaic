import { createHash, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, rm, statfs } from "node:fs/promises";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import sharp from "sharp";
import type { PhotoStore } from "./store.ts";

export const driveScope = "https://www.googleapis.com/auth/drive.file";
export type DriveItem = { id: string; resourceKey?: string };
export type DriveConfig = { token: string; key: string; appId: string; capability: string };
const safeId = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z0-9_-]{1,200}$/.test(v);
export function parseDriveSelection(value: unknown): DriveItem[] {
  if (
    !value ||
    typeof value !== "object" ||
    !("docs" in value) ||
    !Array.isArray(value.docs) ||
    value.docs.length > 100
  )
    throw Error();
  const ids = new Set<string>();
  return value.docs.map((d) => {
    if (!d || !safeId(d.id) || ids.has(d.id) || (d.resourceKey != null && !safeId(d.resourceKey)))
      throw Error();
    ids.add(d.id);
    return { id: d.id, ...(d.resourceKey ? { resourceKey: d.resourceKey } : {}) };
  });
}
export type DriveRequest = (
  url: string,
  init: RequestInit,
  signal?: AbortSignal,
) => Promise<Response>;
export async function downloadDrive(
  store: PhotoStore,
  request: DriveRequest,
  token: string,
  item: DriveItem,
  signal: AbortSignal,
) {
  const base = "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(item.id);
  const headers: Record<string, string> = { Authorization: "Bearer " + token };
  if (item.resourceKey) headers["X-Goog-Drive-Resource-Keys"] = item.id + "/" + item.resourceKey;
  const meta = (await (
    await request(
      base +
        "?supportsAllDrives=true&fields=id,name,mimeType,size,sha256Checksum,md5Checksum,capabilities(canDownload),trashed,imageMediaMetadata(width,height,rotation)",
      { headers },
      signal,
    )
  ).json()) as {
    id?: string;
    name?: string;
    mimeType?: string;
    size?: string;
    sha256Checksum?: string;
    md5Checksum?: string;
    capabilities?: { canDownload?: boolean };
    trashed?: boolean;
    imageMediaMetadata?: { width?: number; height?: number; rotation?: number };
  };
  if (
    meta.id !== item.id ||
    meta.trashed ||
    !meta.mimeType?.startsWith("image/") ||
    !meta.capabilities?.canDownload ||
    typeof meta.name !== "string" ||
    typeof meta.size !== "string" ||
    !/^\d+$/.test(meta.size)
  )
    throw Error();
  const size = Number(meta.size);
  if (
    !Number.isSafeInteger(size) ||
    size <= 0 ||
    size > store.limits.maxFileBytes ||
    size > store.limits.maxSessionBytes
  )
    throw Error();
  if (meta.sha256Checksum !== undefined && !/^[a-f0-9]{64}$/i.test(meta.sha256Checksum))
    throw Error();
  if (meta.md5Checksum !== undefined && !/^[a-f0-9]{32}$/i.test(meta.md5Checksum)) throw Error();
  const disk = await statfs(store.root);
  if (disk.bavail * disk.bsize < store.limits.minFreeBytes + size * 2 + 2 * 1024 * 1024)
    throw Error();
  const dir = await mkdtemp(join(store.root, "drive-"));
  const file = join(dir, "source");
  try {
    const r = await request(base + "?alt=media&supportsAllDrives=true", { headers }, signal);
    if (!r.body) throw Error();
    let bytes = 0;
    const sha = createHash("sha256"),
      md5 = createHash("md5");
    const verify = new Transform({
      transform(chunk: Buffer, _enc, callback) {
        bytes += chunk.length;
        if (bytes > size) {
          callback(Error("size mismatch"));
          return;
        }
        sha.update(chunk);
        md5.update(chunk);
        callback(null, chunk);
      },
    });
    await pipeline(
      Readable.from(r.body as unknown as AsyncIterable<Uint8Array>),
      verify,
      createWriteStream(file, { flags: "wx", mode: 0o600 }),
      { signal },
    );
    const digest = sha.digest("hex"),
      md5Digest = md5.digest("hex");
    if (
      bytes !== size ||
      (meta.sha256Checksum && digest !== meta.sha256Checksum.toLowerCase()) ||
      (meta.md5Checksum && md5Digest !== meta.md5Checksum.toLowerCase())
    )
      throw Error();
    const dims = meta.imageMediaMetadata;
    if (dims?.width && dims.height) {
      const decoded = await sharp(file, { limitInputPixels: store.limits.maxPixels }).metadata();
      const rawMatches = decoded.width === dims.width && decoded.height === dims.height;
      const swapped = decoded.width === dims.height && decoded.height === dims.width;
      const oriented = (decoded.orientation ?? 1) >= 5 || Math.abs(dims.rotation ?? 0) % 2 === 1;
      if (!rawMatches && !(swapped && oriented)) throw Error("Drive image dimensions mismatch");
    }
    if (signal.aborted) throw Error();
    const result = await store.import(meta.name, createReadStream(file), size);
    return { result, verified: Boolean(meta.sha256Checksum || meta.md5Checksum) };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
// Runs on the isolated localhost origin, never on the atelier's 127.0.0.1 origin.
export function drivePage(config: DriveConfig) {
  const nonce = randomBytes(18).toString("base64");
  const json = JSON.stringify(config)
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("&", "\\u0026");
  return {
    nonce,
    html: `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Photo Mosaic — Google Drive</title>
  <style>body{font:16px system-ui;color:#203b49;max-width:640px;margin:48px auto;padding:24px}button{font:inherit;padding:12px 18px;margin:12px 0;background:#19475e;color:white;border:0;border-radius:6px;cursor:pointer}button:disabled{opacity:.5}p{line-height:1.55}</style>
  <h1>Choisir les photos dans Drive</h1><p>Ouvrez un dossier puis sélectionnez les fichiers eux-mêmes. Sélectionner un dossier ne donne pas accès à son contenu.</p>
  <button id="open" disabled>Ouvrir le sélecteur</button><button id="cancel">Annuler</button><p id="status" role="status">Chargement du sélecteur…</p>
  <script nonce="${nonce}" src="https://apis.google.com/js/api.js"></script>
  <script nonce="${nonce}">const cfg=${json};const status=document.getElementById('status'),open=document.getElementById('open'),cancel=document.getElementById('cancel');let finished=false;
  async function submit(docs){if(finished)return;open.disabled=true;cancel.disabled=true;try{const r=await fetch('/google/drive-selection',{method:'POST',headers:{'Content-Type':'application/json','X-Photo-Mosaic-Selection':cfg.capability},body:JSON.stringify({docs})});if(!r.ok)throw Error();finished=true;cfg.token='';status.textContent='Sélection reçue. Revenez dans l’atelier ; vous pouvez fermer cet onglet.';}catch{status.textContent='Sélection refusée ou expirée. Revenez dans l’atelier.';}}
  cancel.onclick=()=>submit([]);open.onclick=()=>{try{const P=google.picker;const view=new P.DocsView(P.ViewId.DOCS).setMode(P.DocsViewMode.LIST).setIncludeFolders(true).setSelectFolderEnabled(false);new P.PickerBuilder().addView(view).enableFeature(P.Feature.MULTISELECT_ENABLED).setOAuthToken(cfg.token).setDeveloperKey(cfg.key).setAppId(cfg.appId).setOrigin(location.origin).setTitle('Sélectionner les photos').setCallback(data=>{if(data.action===P.Action.PICKED)void submit(data.docs.map(d=>({id:d.id,resourceKey:d.resourceKey||null})));if(data.action===P.Action.CANCEL)status.textContent='Sélection annulée. Vous pouvez réessayer.';}).build().setVisible(true);}catch{status.textContent='Impossible d’ouvrir Google Picker.';}};
  if(window.gapi)gapi.load('picker',{callback:()=>{open.disabled=false;status.textContent='Sélecteur prêt.';},onerror:()=>status.textContent='Google Picker indisponible.',timeout:20000,ontimeout:()=>status.textContent='Chargement expiré.'});else status.textContent='Google Picker indisponible.';
  </script></html>`,
  };
}
