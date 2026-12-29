export type Rect = { x: number; y: number; w: number; h: number };
export type Face = Rect;
export type Photo = {
  id: string;
  name: string;
  width: number;
  height: number;
  faces: Face[];
  analysis: "ready" | "unavailable" | "error";
  sha256: string;
};
export type Adjustment = {
  x: number;
  y: number;
  zoom: number;
  rotation: 0 | 90 | 180 | 270;
  locked: boolean;
};
export const defaultAdjustment: Adjustment = { x: 0, y: 0, zoom: 1, rotation: 0, locked: false };
export const variants = [
  ["justified", "Rangées"],
  ["grid", "Grille"],
  ["columns", "Colonnes"],
  ["hero", "Dominante"],
  ["heroTop", "Dominante haute"],
  ["bands", "Bandeaux"],
  ["asymmetric", "Alternée"],
  ["weighted", "Pondérée"],
] as const;
export type Layout = (typeof variants)[number][0];
export const formats = {
  a4: { ratio: 297 / 210, label: "A4 paysage", mm: [297, 210] },
  portrait: { ratio: 210 / 297, label: "A4 portrait", mm: [210, 297] },
  square: { ratio: 1, label: "Carré", mm: null },
  screen: { ratio: 16 / 9, label: "Écran 16:9", mm: null },
  card: { ratio: 1.5, label: "Carte 15 × 10 cm", mm: [150, 100] },
  custom: { ratio: 1, label: "Personnalisé", mm: null },
} as const;
export type Scene = {
  ids: string[];
  format: keyof typeof formats;
  layout: Layout;
  crop: "smart" | "cover" | "contain";
  gap: number;
  margin: number;
  bg: string;
  importance: Record<string, number>;
  adjustments: Record<string, Adjustment>;
  customSize?: { width: number; height: number; unit: "mm" | "ratio" };
  freeCells?: Record<string, Rect>;
  manualZones?: Record<string, Rect[]>;
  border?: { width: number; color: string };
  caption?: { text: string; color: string };
  transparent?: boolean;
};
export const initialScene: Scene = {
  ids: [],
  format: "a4",
  layout: "justified",
  crop: "smart",
  gap: 8,
  margin: 12,
  bg: "#ffffff",
  importance: {},
  adjustments: {},
};
export type Cell = Rect & { id: string };
export const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
export const right = (r: Rect) => r.x + r.w,
  bottom = (r: Rect) => r.y + r.h;
export const contains = (a: Rect, b: Rect) =>
  b.x >= a.x - 1e-5 &&
  b.y >= a.y - 1e-5 &&
  right(b) <= right(a) + 1e-5 &&
  bottom(b) <= bottom(a) + 1e-5;
export const importance = (s: Scene, id: string) => s.importance[id] ?? 3;
const weights = [0, 0.55, 0.77, 1, 1.65, 2.7];
function automaticLayout(w: number, h: number, photos: Photo[], s: Scene, type = s.layout): Cell[] {
  const n = photos.length;
  if (!n) return [];
  const m = Math.min(Math.min(w, h) * 0.15, (s.margin * w) / 1000),
    g = Math.min((s.gap * w) / 1000, (Math.min(w, h) * 0.45) / Math.max(1, Math.sqrt(n))),
    x = m,
    y = m,
    W = w - 2 * m,
    H = h - 2 * m,
    cells: Cell[] = [];
  if (n === 1) return [{ id: photos[0].id, x, y, w: W, h: H }];
  const regular = (items: Photo[], x: number, y: number, W: number, H: number, cols: number) => {
    const rows = Math.ceil(items.length / cols),
      rh = (H - g * (rows - 1)) / rows;
    let off = 0;
    for (let j = 0; j < rows; j++) {
      const c = Math.min(cols, items.length - off),
        cw = (W - g * (c - 1)) / c;
      for (let k = 0; k < c; k++)
        cells.push({ id: items[off++].id, x: x + k * (cw + g), y: y + j * (rh + g), w: cw, h: rh });
    }
  };
  if (type === "hero" || type === "heroTop" || type === "weighted") {
    const marked = photos.filter((p) => importance(s, p.id) === 5),
      selected = new Set((marked.length ? marked : photos.slice(0, 1)).map((p) => p.id)),
      k = selected.size;
    const items = photos
      .map((p) => ({
        p,
        weight:
          type === "weighted"
            ? weights[importance(s, p.id)]
            : selected.has(p.id)
              ? k === n
                ? 1
                : Math.max(2.6, (0.42 * (n - k)) / (0.58 * k))
              : weights[importance(s, p.id)],
      }))
      .sort((a, b) => b.weight - a.weight);
    const tile = (items: { p: Photo; weight: number }[], a: Rect, root = false) => {
      if (items.length === 1) {
        const cap = type === "weighted" ? 0.05 : 0.32,
          pad = Math.min(g / 2, a.w * cap, a.h * cap),
          l = a.x > x + 1e-6 ? pad : 0,
          t = a.y > y + 1e-6 ? pad : 0,
          r = right(a) < x + W - 1e-6 ? pad : 0,
          b = bottom(a) < y + H - 1e-6 ? pad : 0;
        cells.push({ id: items[0].p.id, x: a.x + l, y: a.y + t, w: a.w - l - r, h: a.h - t - b });
        return;
      }
      const sum = items.reduce((z, o) => z + o.weight, 0);
      let prefix = 0,
        best = Infinity,
        split = 1,
        bestPrefix = items[0].weight;
      for (let i = 1; i < items.length; i++) {
        prefix += items[i - 1].weight;
        let d = Math.abs(sum / 2 - prefix);
        if (d < best) {
          best = d;
          split = i;
          bestPrefix = prefix;
        }
      }
      const share = bestPrefix / sum,
        left = items.slice(0, split),
        remaining = items.slice(split);
      if (a.w >= a.h && !(root && type === "heroTop")) {
        const z = a.w * share;
        tile(left, { ...a, w: z });
        tile(remaining, { ...a, x: a.x + z, w: a.w - z });
      } else {
        const z = a.h * share;
        tile(left, { ...a, h: z });
        tile(remaining, { ...a, y: a.y + z, h: a.h - z });
      }
    };
    tile(items, { x, y, w: W, h: H }, true);
    return cells;
  }
  if (type === "columns") {
    const count = clamp(Math.round(Math.sqrt((n * W) / H)), 1, n),
      cw = (W - g * (count - 1)) / count;
    let off = 0;
    for (let j = 0; j < count; j++) {
      let k = Math.ceil((n - off) / (count - j)),
        items = photos.slice(off, off + k),
        ws = items.map((p) => clamp(p.height / p.width, 0.35, 3)),
        sum = ws.reduce((a, b) => a + b, 0),
        top = y;
      items.forEach((p, i) => {
        const ch = ((H - g * (k - 1)) * ws[i]) / sum;
        cells.push({ id: p.id, x: x + j * (cw + g), y: top, w: cw, h: ch });
        top += ch + g;
      });
      off += k;
    }
    return cells;
  }
  if (type === "asymmetric") {
    const rows = clamp(Math.round(Math.sqrt((n * H) / W)), 1, Math.ceil(n / 3)),
      rh = (H - g * (rows - 1)) / rows;
    let off = 0;
    for (let j = 0; j < rows; j++) {
      const k = Math.ceil((n - off) / (rows - j)),
        row = photos.slice(off, off + k),
        top = y + j * (rh + g);
      if (k < 3) regular(row, x, top, W, rh, k);
      else {
        const bw = (W - g) * 0.43,
          sw = W - g - bw,
          left = j % 2 === 0;
        cells.push({ id: row[0].id, x: left ? x : x + sw + g, y: top, w: bw, h: rh });
        regular(
          row.slice(1),
          left ? x + bw + g : x,
          top,
          sw,
          rh,
          Math.max(1, Math.ceil((k - 1) / 2)),
        );
      }
      off += k;
    }
    return cells;
  }
  const cols = clamp(Math.round(Math.sqrt((n * W) / H) * (type === "bands" ? 0.48 : 1)), 1, n);
  if (type === "grid" || type === "bands") {
    regular(photos, x, y, W, H, cols);
    return cells;
  }
  const rows = Math.ceil(n / cols),
    rh = (H - g * (rows - 1)) / rows;
  let off = 0;
  for (let j = 0; j < rows; j++) {
    const k = Math.ceil((n - off) / (rows - j)),
      row = photos.slice(off, off + k),
      ws = row.map((p) => clamp(p.width / p.height, 0.35, 3)),
      sum = ws.reduce((a, b) => a + b, 0);
    let left = x;
    row.forEach((p, i) => {
      const cw = ((W - g * (k - 1)) * ws[i]) / sum;
      cells.push({ id: p.id, x: left, y: y + j * (rh + g), w: cw, h: rh });
      left += cw + g;
    });
    off += k;
  }
  return cells;
}
export function formatSpec(s: Scene): {
  ratio: number;
  label: string;
  mm: readonly [number, number] | null;
} {
  const size = s.customSize;
  if (s.format === "custom" && size)
    return {
      ratio: clamp(size.width / size.height, 0.25, 4),
      label: `Personnalisé ${size.width} × ${size.height}${size.unit === "mm" ? " mm" : ""}`,
      mm: size.unit === "mm" ? [size.width, size.height] : null,
    };
  return formats[s.format];
}
export const contentHeight = (h: number, s: Scene) => (s.caption?.text ? h * 0.88 : h);
export const captionSize = (w: number, h: number, text: string) =>
  Math.min(h * 0.065, (w * 1.5) / Math.max(4, Array.from(text).length));
export const overlap = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(right(a), right(b)) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y));
export function validFreeCells(ids: string[], cells: Record<string, Rect> | undefined) {
  if (!cells || ids.some((id) => !Object.hasOwn(cells, id))) return false;
  const rs = ids.map((id) => cells[id]);
  return (
    rs.every(
      (r) =>
        Object.values(r).every(Number.isFinite) &&
        r.w >= 0.005 &&
        r.h >= 0.005 &&
        contains({ x: 0, y: 0, w: 1, h: 1 }, r),
    ) && rs.every((r, i) => rs.slice(i + 1).every((b) => overlap(r, b) < 1e-8))
  );
}
export function layout(w: number, h: number, photos: Photo[], s: Scene, type = s.layout): Cell[] {
  const ch = contentHeight(h, s);
  if (
    type === s.layout &&
    validFreeCells(
      photos.map((p) => p.id),
      s.freeCells,
    )
  )
    return photos.map((p) => {
      const r = s.freeCells![p.id];
      return { id: p.id, x: r.x * w, y: r.y * ch, w: r.w * w, h: r.h * ch };
    });
  return automaticLayout(w, ch, photos, s, type);
}
export function freezeCells(w: number, h: number, photos: Photo[], s: Scene) {
  const ch = contentHeight(h, s);
  return Object.fromEntries(
    layout(w, h, photos, s).map((c) => [
      c.id,
      { x: c.x / w, y: c.y / ch, w: c.w / w, h: c.h / ch },
    ]),
  );
}
export function editCell(s: Scene, id: string, patch: Partial<Rect>): Scene {
  if (!s.freeCells || !Object.hasOwn(s.freeCells, id)) return s;
  const r = { ...s.freeCells[id], ...patch };
  r.w = clamp(r.w, 0.005, 1);
  r.h = clamp(r.h, 0.005, 1);
  r.x = clamp(r.x, 0, 1 - r.w);
  r.y = clamp(r.y, 0, 1 - r.h);
  const next = { ...s.freeCells, [id]: r };
  return validFreeCells(s.ids, next) ? { ...s, freeCells: next } : s;
}
export function swapCells(s: Scene, a: string, b: string): Scene {
  if (!s.freeCells?.[a] || !s.freeCells?.[b]) return s;
  return { ...s, freeCells: { ...s.freeCells, [a]: s.freeCells[b], [b]: s.freeCells[a] } };
}
export function rankLayouts(photos: Photo[], s: Scene) {
  const w = 1000,
    h = Math.round(w / formatSpec(s).ratio);
  return variants
    .map(([id, label]) => {
      const pp = plans(w, h, photos, { ...s, freeCells: undefined }, id);
      const cuts = pp.reduce((v, p) => v + p.faceCut + p.marginCut, 0);
      const crop =
        pp.reduce(
          (v, p) => v + 1 - Math.min(1, p.c.w / p.draw.w) * Math.min(1, p.c.h / p.draw.h),
          0,
        ) / Math.max(1, pp.length);
      const coverage =
        pp.reduce((v, p) => v + Math.min(p.c.w, p.draw.w) * Math.min(p.c.h, p.draw.h), 0) /
        (w * contentHeight(h, s));
      return {
        id,
        label,
        cuts,
        crop,
        coverage,
        score: cuts * 100 + crop * 10 + (1 - coverage) * 4,
      };
    })
    .sort((a, b) => a.score - b.score);
}
export function rotateBox(f: Rect, rotation: number): Rect {
  switch (rotation) {
    case 90:
      return { x: 1 - f.y - f.h, y: f.x, w: f.h, h: f.w };
    case 180:
      return { x: 1 - f.x - f.w, y: 1 - f.y - f.h, w: f.w, h: f.h };
    case 270:
      return { x: f.y, y: 1 - f.x - f.w, w: f.h, h: f.w };
    default:
      return f;
  }
}
export const protectBox = (f: Rect): Rect => {
  const x = Math.max(0, f.x - 0.2 * f.w),
    y = Math.max(0, f.y - 0.3 * f.h);
  return {
    x,
    y,
    w: Math.min(1, right(f) + 0.2 * f.w) - x,
    h: Math.min(1, bottom(f) + 0.2 * f.h) - y,
  };
};
export function plan(p: Photo, c: Cell, s: Scene, width = 1000) {
  const frame = { ...c };
  const b = Math.min(((s.border?.width ?? 0) * width) / 1000, c.w * 0.2, c.h * 0.2);
  if (b > 0) c = { ...c, x: c.x + b, y: c.y + b, w: c.w - 2 * b, h: c.h - 2 * b };
  const a = s.adjustments[p.id] ?? defaultAdjustment,
    turn = a.rotation % 180 !== 0,
    iw = turn ? p.height : p.width,
    ih = turn ? p.width : p.height;
  const faces = p.faces.map((f) => rotateBox(f, a.rotation)),
    margins = [...p.faces.map(protectBox), ...(s.manualZones?.[p.id] ?? [])].map((f) =>
      rotateBox(f, a.rotation),
    );
  const manual = a.locked || a.zoom !== 1 || a.x !== 0 || a.y !== 0;
  const unverified = p.analysis !== "ready";
  let fallback = s.crop === "smart" && !manual && unverified;
  let factor =
      (s.crop === "contain" || fallback ? Math.min : Math.max)(c.w / iw, c.h / ih) * a.zoom,
    dw = iw * factor,
    dh = ih * factor;
  let ox = c.x + (c.w - dw) / 2 + a.x * c.w,
    oy = c.y + (c.h - dh) / 2 + a.y * c.h;
  const bound = () => {
    ox = dw >= c.w ? clamp(ox, c.x + c.w - dw, c.x) : c.x + (c.w - dw) / 2;
    oy = dh >= c.h ? clamp(oy, c.y + c.h - dh, c.y) : c.y + (c.h - dh) / 2;
  };
  bound();
  if (s.crop === "smart" && !manual && margins.length) {
    const xmin = Math.max(c.x + c.w - dw, ...margins.map((f) => c.x - f.x * dw)),
      xmax = Math.min(c.x, ...margins.map((f) => right(c) - right(f) * dw)),
      ymin = Math.max(c.y + c.h - dh, ...margins.map((f) => c.y - f.y * dh)),
      ymax = Math.min(c.y, ...margins.map((f) => bottom(c) - bottom(f) * dh));
    if (xmin <= xmax && ymin <= ymax) {
      ox = clamp(ox, xmin, xmax);
      oy = clamp(oy, ymin, ymax);
    } else {
      fallback = true;
      factor = Math.min(c.w / iw, c.h / ih);
      dw = iw * factor;
      dh = ih * factor;
      ox = c.x + (c.w - dw) / 2;
      oy = c.y + (c.h - dh) / 2;
    }
  }
  const project = (f: Rect): Rect => ({
    x: ox + f.x * dw,
    y: oy + f.y * dh,
    w: f.w * dw,
    h: f.h * dh,
  });
  const projected = faces.map(project),
    protectedBoxes = margins.map(project),
    faceCut = projected.filter((f) => !contains(c, f)).length,
    marginCut = protectedBoxes.filter((f) => !contains(c, f)).length;
  return {
    c,
    frame,
    draw: { x: ox, y: oy, w: dw, h: dh },
    faces: projected,
    margins: protectedBoxes,
    faceCut,
    marginCut,
    rotation: a.rotation,
    fallback,
    analysis: p.analysis,
    iw,
    ih,
    scale: factor,
  };
}
export function plans(w: number, h: number, photos: Photo[], s: Scene, type = s.layout) {
  const map = new Map(photos.map((p) => [p.id, p])),
    selected = s.ids.map((id) => map.get(id)).filter((p): p is Photo => !!p);
  return layout(w, h, selected, s, type).map((c) => plan(map.get(c.id)!, c, s, w));
}
