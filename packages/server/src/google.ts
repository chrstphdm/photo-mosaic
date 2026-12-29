import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";
import {
  driveScope,
  downloadDrive,
  parseDriveSelection,
  type DriveConfig,
  type DriveItem,
} from "./drive.ts";
import { ImportError, type PhotoStore } from "./store.ts";

export const photosScope = "https://www.googleapis.com/auth/photospicker.mediaitems.readonly";
const photosApi = "https://photospicker.googleapis.com/v1";
const secret = () => randomBytes(32).toString("base64url");
const equal = (a: string, b: string) => {
  const x = Buffer.from(a),
    y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
const durations = (v: unknown, fallback: number) =>
  typeof v === "string" && /^\d+(\.\d+)?s$/.test(v) ? Number(v.slice(0, -1)) * 1000 : fallback;
type Kind = "photos" | "drive";
type Phase =
  "idle" | "authorize" | "connecting" | "pick" | "download" | "done" | "error" | "cancelled";
type Status = {
  phase: Phase;
  message: string;
  authUrl?: string;
  pickerUrl?: string;
  ids: string[];
  selected: number;
  failed: number;
  duplicates: number;
  cleanupFailed?: boolean;
  verified?: number;
  unverified?: number;
};
type Client = { client_id: string; client_secret: string; redirect_uris: string[] };
type Job = {
  kind: Kind;
  drive?: DriveConfig;
  selection?: DriveItem[];
  driveKey?: string;
  driveApp?: string;
  state: string;
  verifier: string;
  client: Client;
  callback: string;
  controller: AbortController;
  status: Status;
  deadline: number;
  timer?: ReturnType<typeof setTimeout>;
  task?: Promise<void>;
};
type Session = {
  id?: string;
  pickerUri?: string;
  mediaItemsSet?: boolean;
  expireTime?: string;
  pollingConfig?: { pollInterval?: string; timeoutIn?: string };
};
type Media = {
  type?: string;
  mediaFile?: { baseUrl?: string; filename?: string; mimeType?: string };
};
export type GoogleOptions = {
  configPath?: string;
  fetcher?: typeof fetch;
  pollDelayMs?: number;
  driveKey?: string;
  driveApp?: string;
};
export class GoogleImport {
  private job?: Job;
  private fetcher: typeof fetch;
  private store: PhotoStore;
  private options: GoogleOptions;
  constructor(store: PhotoStore, options: GoogleOptions = {}) {
    this.store = store;
    this.options = options;
    this.fetcher = options.fetcher ?? fetch;
  }
  status(): Status {
    return this.job
      ? structuredClone(this.job.status)
      : { phase: "idle", message: "", ids: [], selected: 0, failed: 0, duplicates: 0 };
  }
  private active() {
    return (
      this.job && ["authorize", "connecting", "pick", "download"].includes(this.job.status.phase)
    );
  }
  async start(port: number, kind: Kind = "photos") {
    if (this.active())
      throw new ImportError("GOOGLE_BUSY", "Une importation Google est déjà en cours.", 409);
    const driveKey = this.options.driveKey ?? process.env.GOOGLE_PICKER_API_KEY;
    const driveApp = this.options.driveApp ?? process.env.GOOGLE_CLOUD_PROJECT_NUMBER;
    if (
      kind === "drive" &&
      (!driveKey ||
        !/^[A-Za-z0-9_-]{10,100}$/.test(driveKey) ||
        !driveApp ||
        !/^\d{5,20}$/.test(driveApp))
    )
      throw new ImportError(
        "DRIVE_CONFIG",
        "Configurer GOOGLE_PICKER_API_KEY et GOOGLE_CLOUD_PROJECT_NUMBER (voir docs/GOOGLE.md).",
        422,
      );
    const callback = `http://localhost:${port}/auth/google/callback`;
    let client: Client;
    try {
      const file =
        this.options.configPath ??
        process.env.PHOTO_MOSAIC_OAUTH_CONFIG ??
        join(homedir(), ".config", "photo-mosaic", "oauth-client.json");
      const data = JSON.parse(await readFile(file, "utf8"));
      client = data.web;
      if (
        !client ||
        typeof client.client_id !== "string" ||
        !client.client_id.endsWith(".apps.googleusercontent.com") ||
        typeof client.client_secret !== "string" ||
        !client.client_secret ||
        !Array.isArray(client.redirect_uris) ||
        !client.redirect_uris.includes(callback)
      )
        throw Error();
    } catch {
      throw new ImportError(
        "GOOGLE_CONFIG",
        `Configurer un client OAuth Web Google avec le callback ${callback} (voir docs/GOOGLE.md).`,
        422,
      );
    }
    // A second concurrent start must not replace the first state after file I/O.
    if (this.active())
      throw new ImportError("GOOGLE_BUSY", "Une importation Google est déjà en cours.", 409);
    const state = secret(),
      verifier = secret(),
      controller = new AbortController();
    const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    u.search = new URLSearchParams({
      client_id: client.client_id,
      redirect_uri: callback,
      response_type: "code",
      scope: kind === "drive" ? driveScope : photosScope,
      state,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
      access_type: "online",
      include_granted_scopes: "false",
    }).toString();
    const job: Job = {
      kind,
      driveKey,
      driveApp,
      state,
      verifier,
      client,
      callback,
      controller,
      deadline: Date.now() + 15 * 60_000,
      status: {
        phase: "authorize",
        message: "Connectez-vous à Google.",
        authUrl: u.href,
        ids: [],
        selected: 0,
        failed: 0,
        duplicates: 0,
      },
    };
    this.job = job;
    job.timer = setTimeout(() => {
      if (job.status.phase === "authorize") {
        job.status.phase = "error";
        job.status.message = "Connexion expirée.";
        delete job.status.authUrl;
        job.controller.abort();
        job.verifier = "";
        job.client.client_secret = "";
      }
    }, 5 * 60_000).unref();
    return this.status();
  }
  callback(state: string, code: string, denied: boolean) {
    const job = this.job;
    if (
      !job ||
      job.status.phase !== "authorize" ||
      !equal(state, job.state) ||
      state.length > 128 ||
      code.length > 4096
    )
      return false;
    clearTimeout(job.timer);
    delete job.status.authUrl;
    if (denied || !code) {
      job.status.phase = "error";
      job.status.message = "Autorisation refusée ou interrompue.";
      job.verifier = "";
      job.client.client_secret = "";
      return true;
    }
    job.status.phase = "connecting";
    job.status.message = "Préparation de Google…";
    job.task = this.run(job, code);
    return true;
  }
  async cancel() {
    const job = this.job;
    if (!job || !this.active()) return this.status();
    clearTimeout(job.timer);
    job.controller.abort();
    delete job.status.authUrl;
    delete job.status.pickerUrl;
    if (job.task) await job.task;
    else {
      job.status.phase = "cancelled";
      job.status.message = "Import annulé.";
      job.verifier = "";
      job.client.client_secret = "";
    }
    return this.status();
  }
  async close() {
    await this.cancel();
  }
  private async request(url: string, init: RequestInit, signal?: AbortSignal) {
    const timeout = AbortSignal.timeout(90_000);
    const r = await this.fetcher(url, {
      ...init,
      redirect: "error",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!r.ok) {
      await r.body?.cancel();
      throw Error("Google request failed");
    }
    return r;
  }
  pickerConfig(cap: unknown) {
    const job = this.job;
    if (
      typeof cap !== "string" ||
      cap.length > 128 ||
      !job?.drive ||
      job.status.phase !== "pick" ||
      !equal(cap, job.drive.capability)
    )
      return null;
    return job.drive;
  }
  selectDrive(cap: unknown, value: unknown) {
    const job = this.job;
    if (!job || !this.pickerConfig(cap) || job.selection !== undefined) return false;
    try {
      job.selection = parseDriveSelection(value);
      delete job.drive;
      delete job.status.pickerUrl;
      job.status.phase = "download";
      return true;
    } catch {
      return false;
    }
  }
  private async runDrive(job: Job, token: string) {
    const s = job.status,
      signal = job.controller.signal;
    job.drive = { token, key: job.driveKey!, appId: job.driveApp!, capability: secret() };
    s.phase = "pick";
    s.message = "Ouvrez Google Drive, sélectionnez les fichiers et revenez ici.";
    s.pickerUrl = new URL(
      "/google/drive-picker?cap=" + encodeURIComponent(job.drive.capability),
      job.callback,
    ).href;
    while (job.selection === undefined) {
      if (Date.now() > job.deadline) throw Error();
      await sleep(this.options.pollDelayMs ?? 250, undefined, { signal });
    }
    const items = job.selection;
    s.selected = items.length;
    s.verified = 0;
    s.unverified = 0;
    for (const item of items) {
      if (signal.aborted) throw Error();
      try {
        const { result, verified } = await downloadDrive(
          this.store,
          (...args) => this.request(...args),
          token,
          item,
          signal,
        );
        s.ids.push(result.photo.id);
        if (result.duplicate) s.duplicates++;
        if (verified) s.verified++;
        else s.unverified++;
      } catch {
        s.failed++;
      }
    }
    if (signal.aborted) throw Error();
    s.message = `${s.ids.length} récupérée(s), ${s.verified} vérifiée(s) par empreinte Drive, ${s.unverified} sans empreinte Drive, ${s.failed} échec(s), ${s.duplicates} doublon(s).`;
  }
  private async run(job: Job, code: string) {
    const s = job.status,
      signal = job.controller.signal;
    let token = "",
      sessionId = "";
    let outcome: Phase = "done";
    try {
      const response = await this.request(
        "https://oauth2.googleapis.com/token",
        {
          method: "POST",
          body: new URLSearchParams({
            client_id: job.client.client_id,
            client_secret: job.client.client_secret,
            code,
            code_verifier: job.verifier,
            redirect_uri: job.callback,
            grant_type: "authorization_code",
          }),
        },
        signal,
      );
      const auth = (await response.json()) as { access_token?: string; scope?: string };
      if (
        typeof auth.access_token !== "string" ||
        !auth.access_token ||
        (auth.scope && auth.scope !== (job.kind === "drive" ? driveScope : photosScope))
      )
        throw Error();
      token = auth.access_token;
      if (job.kind === "drive") {
        await this.runDrive(job, token);
        return;
      }
      const headers = { Authorization: "Bearer " + token };
      const get = async <T>(path: string, method = "GET") =>
        (await (
          await this.request(
            photosApi + path,
            {
              method,
              headers: {
                ...headers,
                ...(method === "POST" ? { "Content-Type": "application/json" } : {}),
              },
              ...(method === "POST" ? { body: "{}" } : {}),
            },
            signal,
          )
        ).json()) as T;
      let session = await get<Session>("/sessions", "POST");
      if (typeof session.id !== "string" || !session.id) throw Error();
      sessionId = session.id;
      const picker = new URL(session.pickerUri ?? "");
      if (
        picker.protocol !== "https:" ||
        picker.hostname !== "photos.google.com" ||
        picker.username ||
        picker.password ||
        picker.port
      )
        throw Error();
      s.phase = "pick";
      s.message = "Sélectionnez des photos, confirmez dans Google Photos, puis revenez ici.";
      s.pickerUrl = picker.href;
      const deadline = Math.min(
        job.deadline,
        Date.now() + durations(session.pollingConfig?.timeoutIn, 15 * 60_000),
        Date.parse(session.expireTime ?? "") || Infinity,
      );
      while (!session.mediaItemsSet) {
        const delay =
          this.options.pollDelayMs ??
          Math.max(1000, durations(session.pollingConfig?.pollInterval, 3000));
        if (Date.now() + delay >= deadline || durations(session.pollingConfig?.timeoutIn, -1) === 0)
          throw Error();
        await sleep(delay, undefined, { signal });
        session = await get<Session>("/sessions/" + encodeURIComponent(sessionId));
      }
      delete s.pickerUrl;
      s.phase = "download";
      s.message = "Récupération des photos sélectionnées…";
      const items: Media[] = [];
      const seen = new Set<string>();
      let next = "";
      do {
        const q = new URLSearchParams({ sessionId, pageSize: "100" });
        if (next) q.set("pageToken", next);
        const page = await get<{ mediaItems?: Media[]; nextPageToken?: string }>(
          "/mediaItems?" + q,
        );
        if (!Array.isArray(page.mediaItems ?? [])) throw Error();
        items.push(...(page.mediaItems ?? []));
        next = page.nextPageToken ?? "";
        if (items.length > 100 || seen.has(next) || seen.size >= 10) throw Error();
        seen.add(next);
      } while (next);
      const photos = items.filter(
        (i) => i.type === "PHOTO" && i.mediaFile?.mimeType?.startsWith("image/"),
      );
      s.selected = photos.length;
      for (const item of photos) {
        if (signal.aborted) throw Error();
        try {
          const f = item.mediaFile!;
          const url = new URL(f.baseUrl ?? "");
          if (
            url.protocol !== "https:" ||
            !url.hostname.endsWith(".googleusercontent.com") ||
            url.username ||
            url.password ||
            url.port ||
            url.search ||
            url.hash
          )
            throw Error();
          const r = await this.request(url.href + "=d", { headers }, signal);
          if (!r.body) throw Error();
          const length = r.headers.get("content-length");
          const stream = Readable.from(r.body as unknown as AsyncIterable<Uint8Array>);
          let result;
          try {
            result = await this.store.import(
              f.filename ?? "",
              stream,
              length && !r.headers.get("content-encoding") ? Number(length) : undefined,
            );
          } finally {
            if (!stream.destroyed) stream.destroy();
          }

          s.ids.push(result.photo.id);
          if (result.duplicate) s.duplicates++;
        } catch {
          s.failed++;
        }
      }
      if (signal.aborted) throw Error();
      s.message = `${s.ids.length} récupérée(s), ${s.duplicates} doublon(s), ${s.failed} échec(s), ${items.length - photos.length} autre(s) média(s) ignoré(s). Google Photos ne garantit pas des fichiers identiques aux originaux.`;
    } catch {
      outcome = signal.aborted ? "cancelled" : "error";
      s.message = signal.aborted
        ? "Import annulé. Les photos déjà importées sont conservées."
        : "Import Google interrompu ou expiré. Réessayez ; les photos déjà importées sont conservées.";
    } finally {
      if (sessionId && token)
        try {
          await this.request(photosApi + "/sessions/" + encodeURIComponent(sessionId), {
            method: "DELETE",
            headers: { Authorization: "Bearer " + token },
          });
        } catch {
          s.cleanupFailed = true;
          s.message += " Nettoyage de la session Google non confirmé.";
        }
      delete job.drive;
      delete job.selection;
      delete s.authUrl;
      delete s.pickerUrl;
      job.verifier = "";
      job.client.client_secret = "";
      s.phase = outcome;
    }
  }
}
