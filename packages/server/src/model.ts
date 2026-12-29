import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";

export const MODEL_SHA = "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4";
export const MODEL_BYTES = 232589;
export const MODEL_URL =
  "https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx";
export const modelPath = () => resolve(process.env.PHOTO_MOSAIC_YUNET_MODEL ?? "models/yunet.onnx");

export function verifyModel(data: Uint8Array) {
  if (
    data.byteLength !== MODEL_BYTES ||
    createHash("sha256").update(data).digest("hex") !== MODEL_SHA
  )
    throw new Error("Empreinte YuNet incorrecte.");
}
export async function readModel(path: string) {
  if ((await stat(path)).size !== MODEL_BYTES) throw new Error("Taille YuNet incorrecte.");
  const data = await readFile(path);
  verifyModel(data);
  return data;
}
