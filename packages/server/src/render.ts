import sharp, { type OverlayOptions } from "sharp";
import { PDFDocument } from "pdf-lib";
import {
  plans,
  formats,
  formatSpec,
  validFreeCells,
  contentHeight,
  captionSize,
  variants,
  right,
  bottom,
  clamp,
  type Photo,
  type Scene,
  type Rect,
} from "@photo-mosaic/core";
import { ImportError } from "./store.ts";

export type ExportProfile = "print" | "screen" | "email" | "archive" | "custom";
export type ExportFormat = "jpeg" | "png" | "webp" | "tiff" | "pdf";
export type ExportRequest = {
  scene: Scene;
  profile: ExportProfile;
  format: ExportFormat;
  quality: number;
  density: number;
  maxSide: number;
  budget: number | null;
  lossless: boolean;
  acceptWarnings: boolean;
};
export type Source = Photo & { file: string };
const invalid = (message: string): never => {
  throw new ImportError("INVALID_EXPORT", message, 400);
};
const object = (x: unknown): Record<string, unknown> => {
  if (!x || typeof x !== "object" || Array.isArray(x)) invalid("Paramètres invalides.");
  return x as Record<string, unknown>;
};
const num = (x: unknown, min: number, max: number, integer = false) => {
  if (
    typeof x !== "number" ||
    !Number.isFinite(x) ||
    x < min ||
    x > max ||
    (integer && !Number.isInteger(x))
  )
    return invalid("Valeur numérique invalide.");
  return x;
};
const choice = <T extends string>(x: unknown, choices: readonly T[]): T => {
  if (!choices.includes(x as T)) return invalid("Option d'export inconnue.");
  return x as T;
};
const bool = (x: unknown) => (typeof x === "boolean" ? x : invalid("Option booléenne invalide."));
export function validateExport(value: unknown, photos: Photo[]): ExportRequest {
  const r = object(value),
    raw = object(r.scene);
  const known = new Set(photos.map((p) => p.id));
  const arr = raw.ids;
  if (
    !Array.isArray(arr) ||
    arr.length < 1 ||
    arr.length > 100 ||
    arr.some((id) => typeof id !== "string" || !known.has(id)) ||
    new Set(arr).size !== arr.length
  )
    return invalid("La sélection doit contenir 1 à 100 photos distinctes importées.");
  const ids = arr as string[];
  const importance: Scene["importance"] = {},
    adjustments: Scene["adjustments"] = {};
  const weights = object(raw.importance),
    edits = object(raw.adjustments);
  for (const id of ids) {
    if (Object.hasOwn(weights, id)) importance[id] = num(weights[id], 1, 5, true);
    if (Object.hasOwn(edits, id)) {
      const a = object(edits[id]),
        rotation = num(a.rotation, 0, 270, true);
      if (![0, 90, 180, 270].includes(rotation)) invalid("Rotation invalide.");
      adjustments[id] = {
        x: num(a.x, -2, 2),
        y: num(a.y, -2, 2),
        zoom: num(a.zoom, 0.01, 3),
        rotation: rotation as 0 | 90 | 180 | 270,
        locked: bool(a.locked),
      };
    }
  }
  if (typeof raw.bg !== "string" || !/^#[0-9a-f]{6}$/i.test(raw.bg))
    return invalid("Couleur de fond invalide.");
  const scene: Scene = {
    ids,
    importance,
    adjustments,
    bg: raw.bg,
    format: choice(raw.format, Object.keys(formats) as Scene["format"][]),
    layout: choice(
      raw.layout,
      variants.map((v) => v[0]),
    ),
    crop: choice(raw.crop, ["smart", "contain", "cover"]),
    gap: num(raw.gap, 0, 30),
    margin: num(raw.margin, 0, 50),
  };
  if (raw.customSize !== undefined) {
    const c = object(raw.customSize);
    const width = num(c.width, 1, 1000),
      height = num(c.height, 1, 1000);
    if (width / height < 0.25 || width / height > 4) invalid("Ratio entre 1:4 et 4:1 requis.");
    scene.customSize = { width, height, unit: choice(c.unit, ["mm", "ratio"]) };
  }
  const rect = (v: unknown): Rect => {
    const q = object(v);
    const r = {
      x: num(q.x, 0, 1),
      y: num(q.y, 0, 1),
      w: num(q.w, 0.005, 1),
      h: num(q.h, 0.005, 1),
    };
    if (r.x + r.w > 1.000001 || r.y + r.h > 1.000001) invalid("Zone hors image.");
    return r;
  };
  if (raw.freeCells !== undefined) {
    const cells = object(raw.freeCells);
    scene.freeCells = Object.fromEntries(ids.map((id) => [id, rect(cells[id])]));
    if (!validFreeCells(ids, scene.freeCells)) invalid("Cadres superposés ou invalides.");
  }
  if (raw.manualZones !== undefined) {
    const zones = object(raw.manualZones);
    scene.manualZones = {};
    for (const id of ids)
      if (Object.hasOwn(zones, id)) {
        const a = zones[id];
        if (!Array.isArray(a) || a.length > 20) invalid("Trop de zones.");
        scene.manualZones[id] = (a as unknown[]).map(rect);
      }
  }
  const color = (x: unknown) =>
    typeof x === "string" && /^#[0-9a-f]{6}$/i.test(x) ? x : invalid("Couleur invalide.");
  if (raw.border !== undefined) {
    const b = object(raw.border);
    scene.border = { width: num(b.width, 0, 20), color: color(b.color) };
  }
  if (raw.caption !== undefined) {
    const c = object(raw.caption);
    if (typeof c.text !== "string" || c.text.length > 120 || /[\u0000-\u001f]/.test(c.text))
      invalid("Texte invalide.");
    scene.caption = { text: c.text as string, color: color(c.color) };
  }
  if (raw.transparent !== undefined) scene.transparent = bool(raw.transparent);
  return {
    scene,
    profile: choice(r.profile, ["print", "screen", "email", "archive", "custom"]),
    format: choice(r.format, ["jpeg", "png", "webp", "tiff", "pdf"]),
    quality: num(r.quality, 1, 100, true),
    density: num(r.density, 72, 600, true),
    maxSide: num(r.maxSide, 200, 8000, true),
    budget: r.budget === null ? null : num(r.budget, 10_000, 100_000_000, true),
    lossless: bool(r.lossless),
    acceptWarnings: bool(r.acceptWarnings),
  };
}

export function exportDimensions(r: ExportRequest): [number, number] {
  const f = formatSpec(r.scene);
  const size: [number, number] =
    r.profile === "print" && f.mm
      ? [Math.round((f.mm[0] * r.density) / 25.4), Math.round((f.mm[1] * r.density) / 25.4)]
      : f.ratio >= 1
        ? [r.maxSide, Math.round(r.maxSide / f.ratio)]
        : [Math.round(r.maxSide * f.ratio), r.maxSide];
  if (size[0] * size[1] > 36e6 || Math.max(...size) > 8000)
    invalid("Dimensions trop importantes (36 Mpx maximum).");
  return size;
}

// The canonical preview geometry is scaled to output dimensions; layout and crops
// are not re-optimized at export time.
function geometry(scene: Scene, photos: Photo[], w: number, h: number) {
  const width = 1000,
    height = Math.round(width / formatSpec(scene).ratio);
  const sx = w / width,
    sy = h / height;
  const scale = (r: Rect): Rect => ({ x: r.x * sx, y: r.y * sy, w: r.w * sx, h: r.h * sy });
  return plans(width, height, photos, scene).map((p) => ({
    ...p,
    c: { ...scale(p.c), id: p.c.id },
    frame: { ...scale(p.frame), id: p.frame.id },
    draw: scale(p.draw),
  }));
}
export function exportWarnings(r: ExportRequest, photos: Photo[]) {
  const [w, h] = exportDimensions(r),
    pp = geometry(r.scene, photos, w, h);
  if (
    pp.some(
      (p) => p.c.w < 1 || p.c.h < 1 || !Number.isFinite(p.draw.w) || p.draw.w <= 0 || p.draw.h <= 0,
    )
  )
    invalid("Disposition trop serrée : réduisez l'espacement.");
  return {
    faces: pp.reduce((s, p) => s + p.faceCut, 0),
    margins: pp.reduce((s, p) => s + p.marginCut, 0),
    unverified: pp.filter((p) => p.analysis !== "ready").length,
    upscaled: pp.filter((p) => p.draw.w > p.iw + 0.5 || p.draw.h > p.ih + 0.5).length,
    maxUpscale: Math.max(
      0,
      ...pp
        .filter((p) => p.draw.w > p.iw + 0.5 || p.draw.h > p.ih + 0.5)
        .map((p) => Math.max(p.draw.w / p.iw, p.draw.h / p.ih)),
    ),
  };
}
export async function renderMaster(s: Scene, sources: Source[], w: number, h: number) {
  const map = new Map(sources.map((p) => [p.id, p]));
  const parts: OverlayOptions[] = [];
  for (const p of geometry(s, sources, w, h)) {
    const c = p.c,
      d = p.draw,
      source = map.get(c.id)!;
    if (s.border?.width) {
      const f = p.frame,
        left = Math.round(f.x),
        top = Math.round(f.y),
        width = Math.round(right(f)) - left,
        height = Math.round(bottom(f)) - top;
      if (width > 0 && height > 0)
        parts.push({
          input: await sharp({ create: { width, height, channels: 3, background: s.border.color } })
            .png()
            .toBuffer(),
          left,
          top,
        });
    }
    const left = Math.round(Math.max(c.x, d.x)),
      top = Math.round(Math.max(c.y, d.y)),
      r = Math.round(Math.min(right(c), right(d))),
      b = Math.round(Math.min(bottom(c), bottom(d)));
    if (r <= left || b <= top) continue;
    // Orientation, colour conversion and user rotation before extraction.
    const oriented = await sharp(source.file, { limitInputPixels: 50e6 })
      .autoOrient()
      .toColourspace("srgb")
      .flatten({ background: s.bg })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const rotated = p.rotation
      ? await sharp(oriented.data, {
          raw: {
            width: oriented.info.width,
            height: oriented.info.height,
            channels: oriented.info.channels,
          },
        })
          .rotate(p.rotation)
          .raw()
          .toBuffer({ resolveWithObject: true })
      : oriented;
    const sx = clamp(
        Math.round(((left - d.x) / d.w) * rotated.info.width),
        0,
        rotated.info.width - 1,
      ),
      sy = clamp(Math.round(((top - d.y) / d.h) * rotated.info.height), 0, rotated.info.height - 1);
    const ex = clamp(
        Math.round(((r - d.x) / d.w) * rotated.info.width),
        sx + 1,
        rotated.info.width,
      ),
      ey = clamp(Math.round(((b - d.y) / d.h) * rotated.info.height), sy + 1, rotated.info.height);
    const tile = await sharp(rotated.data, {
      raw: {
        width: rotated.info.width,
        height: rotated.info.height,
        channels: rotated.info.channels,
      },
    })
      .extract({ left: sx, top: sy, width: ex - sx, height: ey - sy })
      .resize(r - left, b - top, { fit: "fill", kernel: "lanczos3" })
      .raw()
      .toBuffer({ resolveWithObject: true });
    parts.push({
      input: tile.data,
      raw: { width: tile.info.width, height: tile.info.height, channels: tile.info.channels },
      left,
      top,
    });
  }
  if (s.caption?.text) {
    const esc = (t: string) =>
      t.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    const top = Math.round(contentHeight(h, s)),
      height = h - top,
      size = captionSize(w, h, s.caption.text);
    parts.push({
      input: Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${height}"><text x="${w / 2}" y="${height * 0.67}" font-family="sans-serif" font-size="${size}" fill="${s.caption.color}" text-anchor="middle">${esc(s.caption.text)}</text></svg>`,
      ),
      left: 0,
      top,
    });
  }
  const master = sharp({
    create: {
      width: w,
      height: h,
      channels: s.transparent ? 4 : 3,
      background: s.transparent ? { r: 0, g: 0, b: 0, alpha: 0 } : s.bg,
    },
  });
  const result = parts.length ? master.composite(parts) : master;
  return (s.transparent ? result.ensureAlpha() : result.removeAlpha()).raw().toBuffer();
}
export async function renderExport(req: ExportRequest, sources: Source[]) {
  const [w, h] = exportDimensions(req),
    warnings = exportWarnings(req, sources);
  if (!req.acceptWarnings && Object.values(warnings).some((n) => n > 0))
    throw new ImportError(
      "EXPORT_WARNINGS",
      "Des zones, analyses ou résolutions nécessitent votre confirmation.",
      409,
    );
  const master = await renderMaster(req.scene, sources, w, h);
  const pipeline = () =>
    sharp(master, { raw: { width: w, height: h, channels: req.scene.transparent ? 4 : 3 } })
      .withMetadata({ density: req.density })
      .withIccProfile("srgb");
  let quality = req.quality;
  const encode = async (): Promise<Buffer> => {
    if (req.format === "png") return pipeline().png({ compressionLevel: 6 }).toBuffer();
    if (req.format === "tiff") return pipeline().tiff({ compression: "lzw" }).toBuffer();
    if (req.format === "webp")
      return pipeline().webp({ quality, lossless: req.lossless }).toBuffer();
    if (req.format === "jpeg")
      return pipeline()
        .flatten({ background: req.scene.bg })
        .jpeg({ quality, chromaSubsampling: "4:4:4" })
        .toBuffer();
    const jpeg = await pipeline()
      .flatten({ background: req.scene.bg })
      .jpeg({ quality, chromaSubsampling: "4:4:4" })
      .toBuffer();
    const doc = await PDFDocument.create(),
      f = formatSpec(req.scene),
      mm =
        req.profile === "print" && f.mm
          ? f.mm
          : [(w / req.density) * 25.4, (h / req.density) * 25.4];
    const page = doc.addPage([(mm[0] / 25.4) * 72, (mm[1] / 25.4) * 72]),
      image = await doc.embedJpg(jpeg);
    page.drawImage(image, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });
    return Buffer.from(await doc.save());
  };
  let data = await encode();
  if (
    req.budget !== null &&
    ["jpeg", "webp", "pdf"].includes(req.format) &&
    !(req.format === "webp" && req.lossless)
  ) {
    const minQuality = Math.min(45, quality);
    while (data.length > req.budget && quality > minQuality) {
      quality = Math.max(minQuality, quality - 5);
      data = await encode();
    }
  }
  if (req.budget !== null && data.length > req.budget)
    throw new ImportError(
      "EXPORT_BUDGET",
      "Poids cible non atteint sans dégradation supplémentaire. Modifiez le format, la définition ou le budget.",
      422,
    );
  return { data, w, h, quality, warnings };
}
