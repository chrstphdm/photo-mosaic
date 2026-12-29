import { randomBytes, timingSafeEqual } from "node:crypto";
import type { AddressInfo } from "node:net";
import { Readable } from "node:stream";
import Fastify, { type FastifyInstance } from "fastify";
import { ImportError, PhotoStore, type ImportLimits } from "./store.ts";
import type { Detector } from "./faces.ts";

export type LocalServer = { app: FastifyInstance; store: PhotoStore; token: string };

export async function createLocalServer(
  options: { tempParent?: string; limits?: Partial<ImportLimits>; detector?: Detector } = {},
): Promise<LocalServer> {
  const store = await PhotoStore.create(options);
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
    if (req.url === "/health" && req.method === "GET") return;
    const supplied = Buffer.from(
      typeof req.headers["x-photo-mosaic-token"] === "string"
        ? req.headers["x-photo-mosaic-token"]
        : "",
    );
    if (supplied.length !== tokenBuffer.length || !timingSafeEqual(supplied, tokenBuffer))
      return reply.code(401).send({ code: "UNAUTHORIZED", message: "Session non autorisée." });
    // Browser File/Blob uploads have a known byte length. Reject unbounded bodies
    // and JSON/multipart before Fastify attempts to buffer them.
    if (req.method === "POST") {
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
      if (!Number.isSafeInteger(n) || n <= 0 || n > store.limits.maxFileBytes)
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

  app.get("/health", async () => ({ status: "ok" }));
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
  app.addHook("onClose", async () => {
    try {
      await store.close();
    } finally {
      await options.detector?.close?.();
    }
  });
  return { app, store, token };
}
