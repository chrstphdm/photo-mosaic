import { randomBytes, timingSafeEqual } from "node:crypto";
import type { AddressInfo } from "node:net";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import Fastify, { type FastifyInstance } from "fastify";
import { ImportError, PhotoStore, type ImportLimits } from "./store.ts";
import { importArchive, saveProject } from "./archive.ts";
import { drivePage } from "./drive.ts";
import { GoogleImport, type GoogleOptions } from "./google.ts";
import type { Detector } from "./faces.ts";
import { validateExport, renderExport, exportDimensions, exportWarnings } from "./render.ts";

export type LocalServer = { app: FastifyInstance; store: PhotoStore; token: string };

export async function createLocalServer(
  options: {
    tempParent?: string;
    limits?: Partial<ImportLimits>;
    detector?: Detector;
    webRoot?: string;
    google?: GoogleOptions;
  } = {},
): Promise<LocalServer> {
  const store = await PhotoStore.create(options);
  const google = new GoogleImport(store, options.google);
  const token = randomBytes(32).toString("hex");
  const tokenBuffer = Buffer.from(token);
  const app = Fastify({
    logger: false,
    requestTimeout: 120_000,
    bodyLimit: store.limits.maxFileBytes,
  });

  // Reject arbitrary DNS hostnames and cross-origin browser requests; no CORS.
  app.addHook("onRequest", async (req, reply) => {
    reply.header("Cache-Control", "no-store").header("X-Content-Type-Options", "nosniff");
    const address = app.server.address() as AddressInfo | null;
    const port = address?.port;
    const host = req.headers.host;
    if (!port || (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`))
      return reply.code(403).send({ code: "INVALID_HOST", message: "Accès local uniquement." });
    if (req.headers.origin !== undefined && req.headers.origin !== `http://${host}`)
      return reply.code(403).send({ code: "INVALID_ORIGIN", message: "Origine non autorisée." });
    if (host === `localhost:${port}`) {
      if (
        req.method === "GET" &&
        (req.url.startsWith("/auth/google/callback?") ||
          req.url.startsWith("/google/drive-picker?"))
      )
        return;
      if (
        req.method === "POST" &&
        req.url === "/google/drive-selection" &&
        req.headers.origin === `http://localhost:${port}` &&
        req.headers["content-type"] === "application/json"
      )
        return;
      if (req.method === "GET" && req.url === "/health") return;
      return reply
        .code(403)
        .send({ code: "ISOLATED_ORIGIN", message: "Ouvrez l’atelier sur 127.0.0.1." });
    }
    if (
      req.method === "GET" &&
      (req.url === "/health" ||
        (options.webRoot &&
          (req.url === "/" || /^\/assets\/[A-Za-z0-9_-]+\.(js|css)$/.test(req.url))))
    )
      return;

    const supplied = Buffer.from(
      typeof req.headers["x-photo-mosaic-token"] === "string"
        ? req.headers["x-photo-mosaic-token"]
        : "",
    );
    if (supplied.length !== tokenBuffer.length || !timingSafeEqual(supplied, tokenBuffer))
      return reply.code(401).send({ code: "UNAUTHORIZED", message: "Session non autorisée." });
    // Browser File/Blob uploads have a known byte length. Reject unbounded bodies
    // and JSON/multipart before Fastify attempts to buffer them.
    if (
      req.method === "POST" &&
      [
        "/api/export",
        "/api/export/preview",
        "/api/projects/save",
        "/api/google/start",
        "/api/google/cancel",
      ].includes(req.url)
    ) {
      if (
        req.headers["content-type"] !== "application/json" ||
        Number(req.headers["content-length"] ?? 0) > 65536
      )
        return reply
          .code(415)
          .send({ code: "INVALID_EXPORT", message: "Requête JSON d’export invalide." });
    } else if (req.method === "POST") {
      if (req.headers["content-type"] !== "application/octet-stream")
        return reply
          .code(415)
          .send({ code: "UNSUPPORTED_TYPE", message: "Un fichier binaire est requis." });
      const length = req.headers["content-length"];
      if (!length || !/^\d+$/.test(length))
        return reply
          .code(411)
          .send({ code: "LENGTH_REQUIRED", message: "Taille du fichier requise." });
      const n = Number(length);
      if (
        !Number.isSafeInteger(n) ||
        n <= 0 ||
        n >
          (["/api/zip", "/api/projects/open"].includes(req.url)
            ? store.limits.maxSessionBytes + 1024 * 1024
            : store.limits.maxFileBytes)
      )
        return reply.code(413).send({ code: "BYTE_LIMIT", message: "Limite d’import dépassée." });
    } else if (req.headers["transfer-encoding"] || Number(req.headers["content-length"] ?? 0) > 0) {
      return reply
        .code(400)
        .send({ code: "INVALID_REQUEST", message: "Corps de requête inattendu." });
    }
  });
  app.addContentTypeParser("application/octet-stream", (_req, payload, done) => {
    done(null, payload);
  });
  app.setErrorHandler((error, _req, reply) => {
    if (error instanceof ImportError)
      return reply.code(error.status).send({ code: error.code, message: error.message });
    const status = (error as { statusCode?: number }).statusCode;
    if (status === 413)
      return reply.code(413).send({ code: "BYTE_LIMIT", message: "Limite d’import dépassée." });
    if (status === 415)
      return reply
        .code(415)
        .send({ code: "UNSUPPORTED_TYPE", message: "Type de contenu non pris en charge." });
    if (status === 400)
      return reply.code(400).send({ code: "INVALID_REQUEST", message: "Requête invalide." });
    return reply
      .code(500)
      .send({ code: "IMPORT_FAILED", message: "Erreur locale lors de l'opération." });
  });

  if (options.webRoot) {
    const webRoot = options.webRoot;
    app.get("/", async (_req, reply) => {
      reply.header(
        "Content-Security-Policy",
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      );
      reply
        .header("X-Frame-Options", "DENY")
        .header("Cross-Origin-Resource-Policy", "same-origin")
        .header("Referrer-Policy", "no-referrer");
      try {
        const html = await readFile(join(webRoot, "index.html"), "utf8");
        return reply
          .type("text/html; charset=utf-8")
          .send(
            html.replace(
              'name="photo-mosaic-token" content=""',
              'name="photo-mosaic-token" content="' + token + '"',
            ),
          );
      } catch {
        return reply
          .code(503)
          .type("text/plain")
          .send("Atelier non compilé. Exécutez npm run build.");
      }
    });
    app.get<{ Params: { file: string } }>("/assets/:file", async (req, reply) => {
      const file = req.params.file;
      if (!/^[A-Za-z0-9_-]+\.(js|css)$/.test(file)) return reply.code(404).send();
      try {
        return reply
          .header("Cross-Origin-Resource-Policy", "same-origin")
          .type(file.endsWith(".js") ? "application/javascript" : "text/css")
          .send(await readFile(join(webRoot, "assets", file)));
      } catch {
        return reply.code(404).send();
      }
    });
  }
  app.get<{ Querystring: { state?: string; code?: string; error?: string } }>(
    "/auth/google/callback",
    async (req, reply) => {
      const { state, code, error } = req.query;
      const ok =
        typeof state === "string" &&
        google.callback(state, typeof code === "string" ? code : "", typeof error === "string");
      return reply
        .code(ok ? 200 : 400)
        .header("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
        .header("Referrer-Policy", "no-referrer")
        .type("text/plain; charset=utf-8")
        .send(
          ok
            ? "Réponse Google reçue. Revenez dans l’atelier Photo Mosaic."
            : "Réponse OAuth invalide ou expirée.",
        );
    },
  );
  app.post("/api/google/start", { bodyLimit: 1024 }, async (req) => {
    const kind = (req.body as { kind?: unknown } | null)?.kind ?? "photos";
    if (kind !== "photos" && kind !== "drive")
      throw new ImportError("INVALID_SOURCE", "Source inconnue.", 400);
    return google.start((app.server.address() as AddressInfo).port, kind);
  });
  app.get<{ Querystring: { cap?: string } }>("/google/drive-picker", async (req, reply) => {
    const config = google.pickerConfig(req.query.cap);
    if (!config || !req.headers.host?.startsWith("localhost:")) return reply.code(403).send();
    const page = drivePage(config);
    return reply
      .header(
        "Content-Security-Policy",
        `default-src 'none'; script-src 'nonce-${page.nonce}' https://apis.google.com https://*.gstatic.com; style-src 'unsafe-inline'; frame-src https://*.google.com https://*.googleusercontent.com; connect-src 'self' https://*.google.com https://*.googleapis.com https://*.gstatic.com; img-src https: data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
      )
      .header("X-Frame-Options", "DENY")
      .header("Referrer-Policy", "strict-origin")
      .type("text/html; charset=utf-8")
      .send(page.html);
  });
  app.post("/google/drive-selection", { bodyLimit: 65536 }, async (req, reply) => {
    if (
      !req.headers.host?.startsWith("localhost:") ||
      !google.selectDrive(req.headers["x-photo-mosaic-selection"], req.body)
    )
      return reply.code(403).send({ message: "Sélection invalide ou expirée." });
    return { ok: true };
  });
  app.get("/api/google/status", async () => google.status());
  app.post("/api/google/cancel", { bodyLimit: 1024 }, async () => google.cancel());
  app.get("/health", async (_req, reply) =>
    reply.header("X-Photo-Mosaic", "1").send({ status: "ok" }),
  );
  app.get("/api/analysis", async () => store.analysisStatus());
  app.get("/api/photos", async () => ({ photos: store.list() }));
  app.post("/api/photos", async (req, reply) => {
    const filename = req.headers["x-photo-mosaic-filename"];
    if (typeof filename !== "string" || !(req.body instanceof Readable))
      throw new ImportError("INVALID_REQUEST", "Un fichier binaire et son nom sont requis.", 400);
    let name: string;
    try {
      name = decodeURIComponent(filename);
    } catch {
      throw new ImportError("INVALID_NAME", "Nom de fichier invalide.", 400);
    }
    const size = req.headers["content-length"];
    const result = await store.import(
      name,
      req.body,
      size === undefined ? undefined : Number(size),
    );
    return reply.code(result.duplicate ? 200 : 201).send(result);
  });
  app.get<{ Params: { id: string } }>("/api/photos/:id/thumbnail", async (req, reply) =>
    reply.type("image/jpeg").send(await store.thumbnail(req.params.id)),
  );
  app.delete<{ Params: { id: string } }>("/api/photos/:id", async (req, reply) => {
    await store.remove(req.params.id);
    return reply.code(204).send();
  });
  let archiveBusy = false;
  for (const [route, project] of [
    ["/api/zip", false],
    ["/api/projects/open", true],
  ] as const) {
    app.post(route, { bodyLimit: store.limits.maxSessionBytes + 1024 * 1024 }, async (req) => {
      if (!(req.body instanceof Readable))
        throw new ImportError("INVALID_REQUEST", "Archive binaire requise.", 400);
      if (archiveBusy) throw new ImportError("BUSY", "Une archive est déjà en cours.", 409);
      archiveBusy = true;
      try {
        return await importArchive(store, req.body, Number(req.headers["content-length"]), project);
      } finally {
        archiveBusy = false;
      }
    });
  }
  app.post("/api/projects/save", { bodyLimit: 65536 }, async (req, reply) => {
    const data = await saveProject(store, req.body);
    return reply
      .type("application/zip")
      .header("Content-Disposition", 'attachment; filename="mosaic.pmosaic"')
      .header("Content-Length", data.size)
      .send(data.stream);
  });
  app.post("/api/export/preview", { bodyLimit: 65536 }, async (req) => {
    const photos = store.list(),
      params = validateExport(req.body, photos);
    const [w, h] = exportDimensions(params);
    return { w, h, warnings: exportWarnings(params, photos) };
  });
  app.post("/api/export", { bodyLimit: 65536 }, async (req, reply) => {
    return await store.withSources(async (sources) => {
      const params = validateExport(req.body, sources),
        result = await renderExport(params, sources);
      const ext = params.format === "jpeg" ? "jpg" : params.format;
      return reply
        .header("Content-Disposition", `attachment; filename="mosaic.${ext}"`)
        .header("X-Export-Width", result.w)
        .header("X-Export-Height", result.h)
        .header("X-Export-Quality", result.quality)
        .type(params.format === "pdf" ? "application/pdf" : `image/${params.format}`)
        .send(result.data);
    });
  });
  app.addHook("onClose", async () => {
    try {
      await google.close();
      await store.close();
    } finally {
      await options.detector?.close?.();
    }
  });
  return { app, store, token };
}
