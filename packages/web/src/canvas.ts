import {
  plans,
  contentHeight,
  captionSize,
  type Photo,
  type Scene,
  type Layout,
  type Rect,
} from "@photo-mosaic/core";

export type Images = Record<string, HTMLImageElement>;

export function renderMosaic(
  canvas: HTMLCanvasElement,
  photos: Photo[],
  scene: Scene,
  images: Images,
  options: { selected?: string; diagnostics?: boolean; layout?: Layout } = {},
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const w = canvas.width,
    h = canvas.height;
  const pp = plans(w, h, photos, scene, options.layout);
  ctx.clearRect(0, 0, w, h);
  if (!scene.transparent) {
    ctx.fillStyle = scene.bg;
    ctx.fillRect(0, 0, w, h);
  }
  for (const p of pp) {
    const c = p.c,
      d = p.draw,
      img = images[c.id];
    if (scene.border?.width) {
      ctx.fillStyle = scene.border.color;
      ctx.fillRect(p.frame.x, p.frame.y, p.frame.w, p.frame.h);
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(c.x, c.y, c.w, c.h);
    ctx.clip();
    if (img) {
      ctx.save();
      ctx.translate(d.x + d.w / 2, d.y + d.h / 2);
      ctx.rotate((p.rotation * Math.PI) / 180);
      const turn = p.rotation % 180 !== 0;
      const dw = turn ? d.h : d.w,
        dh = turn ? d.w : d.h;
      ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
      ctx.restore();
    } else {
      ctx.fillStyle = "#cbd9df";
      ctx.fillRect(c.x, c.y, c.w, c.h);
    }
    if (options.diagnostics) {
      const cut = (r: Rect) =>
        r.x < c.x - 0.001 ||
        r.y < c.y - 0.001 ||
        r.x + r.w > c.x + c.w + 0.001 ||
        r.y + r.h > c.y + c.h + 0.001;
      ctx.lineWidth = Math.max(1, w / 500);
      p.margins.forEach((r) => {
        ctx.strokeStyle = cut(r) ? "#f59e0b" : "#e7d399";
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(r.x, r.y, r.w, r.h);
      });
      ctx.setLineDash([]);
      p.faces.forEach((r) => {
        ctx.strokeStyle = cut(r) ? "#dc263f" : "#3fce8a";
        ctx.strokeRect(r.x, r.y, r.w, r.h);
      });
    }
    ctx.restore();
    if (options.diagnostics && (p.faceCut || p.marginCut || p.analysis !== "ready")) {
      ctx.fillStyle = p.faceCut ? "#a52232" : "#8d4a08";
      const r = Math.min(c.w, c.h, 27);
      ctx.fillRect(c.x + c.w - r, c.y, r, r);
      ctx.fillStyle = "#fff";
      ctx.font = "bold " + Math.max(7, r * 0.65) + "px system-ui";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("!", c.x + c.w - r / 2, c.y + r / 2);
    }
    if (options.selected === c.id) {
      ctx.strokeStyle = "#19475e";
      ctx.lineWidth = Math.max(2, w / 300);
      ctx.strokeRect(p.frame.x, p.frame.y, p.frame.w, p.frame.h);
    }
  }
  if (scene.caption?.text) {
    ctx.fillStyle = scene.caption.color;
    ctx.font = `${captionSize(w, h, scene.caption.text)}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(
      scene.caption.text,
      w / 2,
      contentHeight(h, scene) + (h - contentHeight(h, scene)) * 0.67,
      w * 0.98,
    );
  }
}
