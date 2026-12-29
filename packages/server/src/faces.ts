import sharp from "sharp";
import type * as Ort from "onnxruntime-node";
import { clamp, right, bottom, type Rect, type Face } from "@photo-mosaic/core";
import { modelPath, readModel } from "./model.ts";

export const SIZE = 640;
export const THRESHOLD = 0.65;
export const NMS = 0.3;
type Candidate = Rect & { score: number };
type Output = Record<string, { data: ArrayLike<number> }>;
export type DetectorStatus = { available: boolean; message: string };
export type Detector = {
  status: DetectorStatus;
  detect(path: string, width: number, height: number): Promise<Face[]>;
  close?(): Promise<void>;
};

export function decode(
  outputs: Output,
  win: Rect,
  sw: number,
  sh: number,
  ox: number,
  oy: number,
  W: number,
  H: number,
) {
  const candidates: Candidate[] = [];
  for (const stride of [8, 16, 32]) {
    const cls = outputs["cls_" + stride]?.data;
    const obj = outputs["obj_" + stride]?.data;
    const bbox = outputs["bbox_" + stride]?.data;
    const cols = SIZE / stride,
      n = cols * cols;
    if (!cls || !obj || !bbox || cls.length !== n || obj.length !== n || bbox.length !== 4 * n)
      throw new Error("Sorties YuNet incompatibles.");
    for (let i = 0; i < n; i++) {
      const score = Math.sqrt(clamp(cls[i], 0, 1) * clamp(obj[i], 0, 1));
      if (!Number.isFinite(score) || score < THRESHOLD) continue;
      const cx = ((i % cols) + bbox[4 * i]) * stride,
        cy = (Math.floor(i / cols) + bbox[4 * i + 1]) * stride;
      const bw = Math.exp(bbox[4 * i + 2]) * stride,
        bh = Math.exp(bbox[4 * i + 3]) * stride;
      if (
        ![cx, cy, bw, bh].every(Number.isFinite) ||
        bw <= 0 ||
        bh <= 0 ||
        cx < ox ||
        cy < oy ||
        cx > ox + sw ||
        cy > oy + sh
      )
        continue;
      const sx = win.w / sw,
        sy = win.h / sh;
      const x1 = win.x + (cx - bw / 2 - ox) * sx,
        y1 = win.y + (cy - bh / 2 - oy) * sy;
      const x2 = win.x + (cx + bw / 2 - ox) * sx,
        y2 = win.y + (cy + bh / 2 - oy) * sy;
      if (
        (win.x > 0 && x1 < win.x + 2) ||
        (win.y > 0 && y1 < win.y + 2) ||
        (right(win) < W && x2 > right(win) - 2) ||
        (bottom(win) < H && y2 > bottom(win) - 2)
      )
        continue;
      const x = clamp(x1, 0, W),
        y = clamp(y1, 0, H),
        r = clamp(x2, 0, W),
        b = clamp(y2, 0, H);
      if (r - x < 3 || b - y < 3) continue;
      candidates.push({ x: x / W, y: y / H, w: (r - x) / W, h: (b - y) / H, score });
    }
  }
  return candidates;
}

export function mergeFaces(candidates: Candidate[]): Face[] {
  const kept: Candidate[] = [];
  for (const b of [...candidates].sort((a, b) => b.score - a.score)) {
    if (
      !kept.some((a) => {
        const i =
          Math.max(0, Math.min(right(a), right(b)) - Math.max(a.x, b.x)) *
          Math.max(0, Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y));
        return i / (a.w * a.h + b.w * b.h - i) > NMS;
      })
    )
      kept.push(b);
  }
  return kept.map(({ x, y, w, h }) => ({ x, y, w, h }));
}

export class FaceDetector implements Detector {
  status: DetectorStatus = {
    available: false,
    message: "Modèle YuNet absent. Exécutez npm run setup:model.",
  };
  private runtime?: typeof Ort;
  private session?: Ort.InferenceSession;

  async load(path = modelPath()) {
    if (this.session) return;
    try {
      const data = await readModel(path);
      this.runtime = await import("onnxruntime-node");
      this.session = await this.runtime.InferenceSession.create(data, {
        executionProviders: ["cpu"],
        intraOpNumThreads: 2,
        interOpNumThreads: 1,
      });
      this.status = { available: true, message: "YuNet CPU prêt." };
    } catch (error) {
      this.status = {
        available: false,
        message:
          (error as NodeJS.ErrnoException).code === "ENOENT"
            ? "Modèle YuNet absent. Exécutez npm run setup:model."
            : "Modèle YuNet non vérifié ou moteur CPU indisponible.",
      };
    }
  }

  async detect(file: string, width: number, height: number): Promise<Face[]> {
    if (!this.session || !this.runtime) throw new Error(this.status.message);
    const { data, info } = await sharp(file, { limitInputPixels: 50_000_000 })
      .autoOrient()
      .toColourspace("srgb")
      .flatten({ background: "#ffffff" })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const W = info.width,
      H = info.height;
    if (info.channels !== 3 || W !== width || H !== height)
      throw new Error("Dimensions orientées inattendues.");
    const tw = Math.ceil(W * 0.65),
      th = Math.ceil(H * 0.65);
    const windows = [
      { x: 0, y: 0, w: W, h: H },
      { x: 0, y: 0, w: tw, h: th },
      { x: W - tw, y: 0, w: tw, h: th },
      { x: 0, y: H - th, w: tw, h: th },
      { x: W - tw, y: H - th, w: tw, h: th },
    ];
    const candidates: Candidate[] = [];
    for (const win of windows) {
      const f = SIZE / Math.max(win.w, win.h),
        sw = Math.max(1, Math.round(win.w * f)),
        sh = Math.max(1, Math.round(win.h * f)),
        ox = Math.floor((SIZE - sw) / 2),
        oy = Math.floor((SIZE - sh) / 2);
      const rgb = await sharp(data, { raw: { width: W, height: H, channels: 3 } })
        .extract({ left: win.x, top: win.y, width: win.w, height: win.h })
        .resize(sw, sh, { fit: "fill" })
        .raw()
        .toBuffer();
      const plane = SIZE * SIZE,
        tensor = new Float32Array(plane * 3);
      for (let y = 0; y < sh; y++)
        for (let x = 0; x < sw; x++) {
          const i = (y * sw + x) * 3,
            j = (y + oy) * SIZE + x + ox;
          tensor[j] = rgb[i + 2];
          tensor[plane + j] = rgb[i + 1];
          tensor[2 * plane + j] = rgb[i];
        }
      const input = new this.runtime.Tensor("float32", tensor, [1, 3, SIZE, SIZE]);
      const outputs = await this.session.run({ [this.session.inputNames[0]]: input });
      const numeric: Output = {};
      for (const [key, value] of Object.entries(outputs)) {
        if (value.data instanceof Float32Array) numeric[key] = { data: value.data };
      }
      candidates.push(...decode(numeric, win, sw, sh, ox, oy, W, H));
    }
    return mergeFaces(candidates);
  }

  async close() {
    await this.session?.release();
    this.session = undefined;
    this.runtime = undefined;
    this.status = { available: false, message: "Détecteur arrêté." };
  }
}
