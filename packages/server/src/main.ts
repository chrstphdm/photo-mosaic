import { createLocalServer } from "./http.ts";
import { FaceDetector } from "./faces.ts";
import { resolve } from "node:path";

const port = Number(process.env.PHOTO_MOSAIC_PORT ?? "8765");
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Port invalide.");

const detector = new FaceDetector();
await detector.load();
console.log(detector.status.message);
const { app, token } = await createLocalServer({ detector, webRoot: resolve("packages/web/dist") });
try {
  const address = await app.listen({ host: "127.0.0.1", port });
  console.log(`Photo Mosaic — API locale : ${address}`);
  console.log("Ouvrez cette adresse dans votre navigateur. Jeton CLI local :");
  console.log(token);
} catch (error) {
  await app.close();
  throw error;
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void app.close().catch(() => {
      process.exitCode = 1;
    });
  });
}
