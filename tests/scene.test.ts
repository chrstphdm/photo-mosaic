import { describe, expect, it } from "vitest";
import {
  formats,
  variants,
  layout,
  plans,
  plan,
  contains,
  defaultAdjustment,
  initialScene,
  importance,
  type Cell,
  type Photo,
  type Scene,
  type Rect,
} from "../packages/core/src/scene.ts";

const makePhotos = (n: number): Photo[] =>
  Array.from({ length: n }, (_, i) => ({
    id: "synthetic-" + i,
    name: "Fixture " + i,
    width: [3648, 2736, 4000, 1600][i % 4],
    height: [2736, 3648, 1000, 2400][i % 4],
    faces: [],
    analysis: "ready",
    sha256: "fixture-" + i,
  }));
const scene = (photos: Photo[], patch: Partial<Scene> = {}): Scene => ({
  ...initialScene,
  ids: photos.map((p) => p.id),
  ...patch,
});
const overlap = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const checkGeometry = (cells: Cell[], photos: Photo[], w: number, h: number) => {
  expect(cells).toHaveLength(photos.length);
  expect(new Set(cells.map((c) => c.id))).toEqual(new Set(photos.map((p) => p.id)));
  for (const c of cells) {
    expect(c.w).toBeGreaterThan(0);
    expect(c.h).toBeGreaterThan(0);
    expect(contains({ x: 0, y: 0, w, h }, c)).toBe(true);
  }
  for (let i = 0; i < cells.length; i++)
    for (let j = i + 1; j < cells.length; j++)
      expect(overlap(cells[i], cells[j])).toBeLessThan(1e-5);
};
describe("Scène partagée", () => {
  it("ne crée aucune cellule sans photo", () =>
    expect(layout(1000, 700, [], initialScene)).toEqual([]));
  it("conserve chaque source une fois dans 720 combinaisons", () => {
    for (const n of [1, 2, 3, 7, 12, 30])
      for (const [format, f] of Object.entries(formats))
        for (const [type] of variants)
          for (const [gap, margin] of [
            [0, 0],
            [8, 12],
            [30, 50],
          ]) {
            const photos = makePhotos(n),
              w = 1000,
              h = w / f.ratio,
              s = scene(photos, { format: format as Scene["format"], layout: type, gap, margin });
            checkGeometry(layout(w, h, photos, s), photos, w, h);
          }
  });
  it("respecte les cinq niveaux dans les cadres pondérés", () => {
    for (const n of [2, 3, 7, 12, 30])
      for (let seed = 0; seed < 8; seed++)
        for (const f of Object.values(formats))
          for (const [gap, margin] of [
            [0, 0],
            [8, 12],
            [30, 50],
          ]) {
            const photos = makePhotos(n),
              s = scene(photos, {
                layout: "weighted",
                gap,
                margin,
                importance: Object.fromEntries(
                  photos.map((p, i) => [p.id, 1 + ((i * 7 + seed * 3) % 5)]),
                ),
              });
            const cells = layout(1000, 1000 / f.ratio, photos, s);
            for (const a of cells)
              for (const b of cells)
                if (importance(s, a.id) > importance(s, b.id))
                  expect(a.w * a.h).toBeGreaterThan(b.w * b.h);
          }
  });
  it("met plusieurs dominantes en avant et conserve tous les identifiants", () => {
    const photos = makePhotos(12),
      s = scene(photos, { layout: "hero", importance: { [photos[2].id]: 5, [photos[8].id]: 5 } }),
      cells = layout(1000, 700, photos, s);
    const dominant = cells.filter((c) => importance(s, c.id) === 5),
      other = cells.filter((c) => importance(s, c.id) !== 5);
    expect(Math.min(...dominant.map((c) => c.w * c.h))).toBeGreaterThan(
      Math.max(...other.map((c) => c.w * c.h)),
    );
  });
  it("protège une zone décentrée et replie sur une photo entière si nécessaire", () => {
    const p = {
        ...makePhotos(1)[0],
        width: 1000,
        height: 1000,
        faces: [{ x: 0.43, y: 0.02, w: 0.12, h: 0.12 }],
      },
      c = { id: p.id, x: 0, y: 0, w: 800, h: 400 },
      s = scene([p]);
    expect(plan(p, c, s).faceCut).toBe(0);
    expect(plan(p, c, s).marginCut).toBe(0);
    p.faces.push({ x: 0.75, y: 0.8, w: 0.12, h: 0.16 });
    const result = plan(p, c, s);
    expect(result.faceCut).toBe(0);
    expect(result.marginCut).toBe(0);
    expect(result.draw.w).toBeCloseTo(400);
  });
  it("signale les exceptions manuelles et conserve le verrouillage", () => {
    const p = {
        ...makePhotos(1)[0],
        width: 1000,
        height: 1000,
        faces: [{ x: 0.4, y: 0.02, w: 0.15, h: 0.15 }],
      },
      c = { id: p.id, x: 0, y: 0, w: 800, h: 400 },
      s = scene([p], {
        adjustments: { [p.id]: { ...defaultAdjustment, locked: true, zoom: 1.2 } },
      });
    expect(plan(p, c, s).faceCut).toBeGreaterThan(0);
    expect(s.adjustments[p.id].locked).toBe(true);
  });
  it("adapte les boîtes à la rotation et garde les zones protégées", () => {
    const p = { ...makePhotos(1)[0], faces: [{ x: 0.1, y: 0.15, w: 0.1, h: 0.2 }] },
      s = scene([p], { adjustments: { [p.id]: { ...defaultAdjustment, rotation: 90 } } });
    const result = plans(1000, 700, [p], s)[0];
    expect(result.rotation).toBe(90);
    expect(result.iw).toBe(p.height);
    expect(result.faceCut).toBe(0);
    expect(result.marginCut).toBe(0);
  });
});
