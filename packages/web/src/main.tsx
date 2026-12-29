import React, { useEffect, useRef, useState, useMemo, type PointerEvent } from "react";
import { createRoot } from "react-dom/client";
import {
  initialScene,
  formats,
  variants,
  plans,
  defaultAdjustment,
  protectBox,
  rotateBox,
  type Photo,
  type Scene,
  type Layout,
  type Adjustment,
} from "@photo-mosaic/core";
import { renderMosaic, type Images } from "./canvas.ts";
import "./style.css";
import { ExportPanel } from "./export-panel.tsx";

const token =
  document.querySelector<HTMLMetaElement>('meta[name="photo-mosaic-token"]')?.content ?? "";
const headers = { "X-Photo-Mosaic-Token": token };
async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, { ...init, headers: { ...headers, ...init.headers } });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw Error(data.message ?? `Erreur HTTP ${response.status}`);
  }
  if (response.status === 204) return undefined as T;
  return response.json();
}
type LocalPhoto = Photo & { bytes: number; format: string; orientation: number };
type History = { past: Scene[]; now: Scene; future: Scene[] };
const fresh = (): Scene => structuredClone(initialScene);
const label = (p: Photo) =>
  p.analysis === "ready"
    ? `${p.faces.length} visage(s) détecté(s)`
    : p.analysis === "error"
      ? "Analyse en erreur"
      : "Non analysée";
function Icon({ name }: { name: string }) {
  const paths: Record<string, React.ReactNode> = {
    plus: <path d="M12 5v14M5 12h14" />,
    image: (
      <>
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <circle cx="8.5" cy="8.5" r="1.5" />
        <path d="m3 17 5-5 4 4 4-5 5 5" />
      </>
    ),
    undo: <path d="m9 14-5-5 5-5M4 9h10a6 6 0 0 1 0 12h-2" />,
    redo: <path d="m15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h2" />,
    left: (
      <>
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="M9 4v16" />
      </>
    ),
    right: (
      <>
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="M15 4v16" />
      </>
    ),
    star: (
      <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-2.9-5.6 2.9 1.1-6.2L3 9.6l6.2-.9L12 3Z" />
    ),
    check: <path d="m5 12 4 4L19 6" />,
    folder: <path d="M3 6h7l2 3h9v10H3Z" />,
    warning: (
      <>
        <path d="m12 3 10 18H2Z" />
        <path d="M12 9v5m0 3v.1" />
      </>
    ),
    scan: (
      <>
        <rect x="4" y="4" width="16" height="16" rx="3" />
        <path d="M8 9h.01M16 9h.01M9 15q3 3 6 0" />
      </>
    ),
    rotate: <path d="M4 11a8 8 0 1 1 3 7M4 5v6h6" />,
    minus: <path d="M5 12h14" />,
    eye: (
      <>
        <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z" />
        <circle cx="12" cy="12" r="3" />
      </>
    ),
  };
  return (
    <svg
      className="icon"
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[name]}
    </svg>
  );
}
function Preview({
  photos,
  scene,
  images,
  variant,
}: {
  photos: Photo[];
  scene: Scene;
  images: Images;
  variant: Layout;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current) renderMosaic(ref.current, photos, scene, images, { layout: variant });
  }, [photos, scene, images, variant]);
  return (
    <canvas
      ref={ref}
      width={156}
      height={Math.round(156 / formats[scene.format].ratio)}
      aria-hidden="true"
    />
  );
}

function App() {
  const [photos, setPhotos] = useState<LocalPhoto[]>([]);
  const [images, setImages] = useState<Images>({});
  const urls = useRef<Record<string, string>>({});
  const [history, setHistory] = useState<History>({ past: [], now: fresh(), future: [] });
  const [draft, setDraft] = useState<Scene | null>(null);
  const scene = draft ?? history.now;
  const [selected, setSelected] = useState<string>();
  const [diag, setDiag] = useState(true),
    [clean, setClean] = useState(false),
    [left, setLeft] = useState(true),
    [right, setRight] = useState(true);
  const [viewZoom, setViewZoom] = useState(1);
  const [status, setStatus] = useState(""),
    [busy, setBusy] = useState(false);
  const [analysis, setAnalysis] = useState<{ available: boolean; message: string }>();
  const [inspect, setInspect] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null),
    folderInput = useRef<HTMLInputElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null),
    stage = useRef<HTMLDivElement>(null),
    dialog = useRef<HTMLDialogElement>(null);
  const [stageSize, setStageSize] = useState({ w: 800, h: 540 });
  const drag = useRef<{
    id: string;
    startX: number;
    startY: number;
    cellW: number;
    cellH: number;
    adj: Adjustment;
    base: Scene;
    latest: Scene;
    changed: boolean;
  } | null>(null);
  const commit = (next: Scene) =>
    setHistory((h) =>
      JSON.stringify(next) === JSON.stringify(h.now)
        ? h
        : { past: [...h.past.slice(-49), h.now], now: next, future: [] },
    );
  const undo = () =>
    setHistory((h) =>
      h.past.length
        ? { past: h.past.slice(0, -1), now: h.past.at(-1)!, future: [h.now, ...h.future] }
        : h,
    );
  const redo = () =>
    setHistory((h) =>
      h.future.length
        ? { past: [...h.past, h.now], now: h.future[0], future: h.future.slice(1) }
        : h,
    );
  const update = (patch: Partial<Scene>) => commit({ ...history.now, ...patch });
  const adjustment = (patch: Partial<Adjustment>) =>
    selected &&
    update({
      adjustments: {
        ...scene.adjustments,
        [selected]: { ...(scene.adjustments[selected] ?? defaultAdjustment), ...patch },
      },
    });
  const photo = photos.find((p) => p.id === selected),
    adj = selected ? (scene.adjustments[selected] ?? defaultAdjustment) : defaultAdjustment;
  const ratio = formats[scene.format].ratio,
    w = 1000,
    h = Math.round(w / ratio);
  const pp = useMemo(() => plans(w, h, photos, scene), [h, photos, scene]);
  const selectedPlan = pp.find((p) => p.c.id === selected);
  // Freeze the actual automatic crop before hand-editing or locking it.
  function effectiveAdjustment(p: (typeof pp)[number], a: Adjustment): Adjustment {
    const base = (scene.crop === "contain" ? Math.min : Math.max)(p.c.w / p.iw, p.c.h / p.ih);
    return {
      ...a,
      zoom: p.scale / base,
      x: (p.draw.x - (p.c.x + (p.c.w - p.draw.w) / 2)) / p.c.w,
      y: (p.draw.y - (p.c.y + (p.c.h - p.draw.h) / 2)) / p.c.h,
    };
  }

  const warnings = {
    faces: pp.reduce((s, p) => s + p.faceCut, 0),
    margins: pp.reduce((s, p) => s + p.marginCut, 0),
    unverified: pp.filter((p) => p.analysis !== "ready").length,
  };
  const problems = pp.filter((p) => p.faceCut || p.marginCut || p.analysis !== "ready");
  const warningText =
    [
      warnings.faces ? `${warnings.faces} visage(s) rogné(s)` : "",
      warnings.margins ? `${warnings.margins} marge(s) rognée(s)` : "",
      warnings.unverified ? `${warnings.unverified} photo(s) non analysée(s)` : "",
    ]
      .filter(Boolean)
      .join(" · ") || "Aucun rognage détecté";
  const refreshImage = async (p: LocalPhoto) => {
    if (urls.current[p.id]) return;
    const res = await fetch("/api/photos/" + p.id + "/thumbnail", { headers });
    if (!res.ok) throw Error("Aperçu indisponible");
    const url = URL.createObjectURL(await res.blob());
    urls.current[p.id] = url;
    const img = new Image();
    img.src = url;
    await img.decode();
    setImages((i) => ({ ...i, [p.id]: img }));
  };
  useEffect(() => {
    void Promise.all([
      api<{ photos: LocalPhoto[] }>("/api/photos"),
      api<{ available: boolean; message: string }>("/api/analysis"),
    ])
      .then(async ([data, a]) => {
        setPhotos(data.photos);
        setAnalysis(a);
        setHistory({
          past: [],
          now: { ...fresh(), ids: data.photos.map((p) => p.id) },
          future: [],
        });
        setSelected(data.photos[0]?.id);
        await Promise.all(data.photos.map(refreshImage));
      })
      .catch((e: Error) => setStatus(e.message));
    return () => {
      Object.values(urls.current).forEach(URL.revokeObjectURL);
      urls.current = {};
    };
  }, []);
  useEffect(() => {
    const e = stage.current;
    if (!e) return;
    const observer = new ResizeObserver(([entry]) =>
      setStageSize({ w: entry.contentRect.width, h: entry.contentRect.height }),
    );
    observer.observe(e);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (canvas.current)
      renderMosaic(canvas.current, photos, scene, images, {
        selected: clean ? undefined : selected,
        diagnostics: !clean && diag,
      });
  }, [photos, scene, images, selected, diag, clean]);
  useEffect(() => {
    if (inspect && !dialog.current?.open) dialog.current?.showModal();
    else if (!inspect && dialog.current?.open) dialog.current.close();
  }, [inspect]);
  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === "z" &&
        !["INPUT", "TEXTAREA"].includes((e.target as HTMLElement).tagName)
      ) {
        e.preventDefault();
        e.shiftKey ? redo() : undo();
      }
    };
    window.addEventListener("keydown", fn);
    return () => window.removeEventListener("keydown", fn);
  }, []);
  const importFiles = async (files: FileList | File[]) => {
    if (busy || !files.length) return;
    setBusy(true);
    setStatus("");
    let added = 0,
      duplicates = 0,
      failed = 0;
    const imported: LocalPhoto[] = [];
    const failures: string[] = [];
    try {
      for (const file of Array.from(files)) {
        setStatus(`Import ${added + duplicates + failed + 1}/${files.length} · ${file.name}`);
        try {
          const result = await api<{ photo: LocalPhoto; duplicate: boolean }>("/api/photos", {
            method: "POST",
            headers: {
              "Content-Type": "application/octet-stream",
              "X-Photo-Mosaic-Filename": encodeURIComponent(file.name),
            },
            body: file,
          });
          if (result.duplicate) {
            duplicates++;
            continue;
          }
          added++;
          imported.push(result.photo);
          setPhotos((p) => [...p, result.photo]);
          await refreshImage(result.photo);
        } catch (e) {
          failed++;
          failures.push(file.name + " : " + (e as Error).message);
        }
      }
      if (imported.length) {
        setHistory((h) => ({
          past: [...h.past, h.now],
          now: { ...h.now, ids: [...h.now.ids, ...imported.map((p) => p.id)] },
          future: [],
        }));
        setSelected(imported[0].id);
      }
      setStatus(
        `${added} ajoutée(s), ${duplicates} doublon(s), ${failed} échec(s)` +
          (failures.length ? " · " + failures.join(" ; ") : ""),
      );
    } finally {
      setBusy(false);
    }
  };
  const toggle = (id: string) =>
    update({
      ids: scene.ids.includes(id) ? scene.ids.filter((x) => x !== id) : [...scene.ids, id],
    });
  const priority = (id: string, level: number) =>
    update({ importance: { ...scene.importance, [id]: level } });
  const point = (e: PointerEvent<HTMLCanvasElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - b.left) * w) / b.width, y: ((e.clientY - b.top) * h) / b.height };
  };
  const begin = (e: PointerEvent<HTMLCanvasElement>) => {
    const xy = point(e),
      p = pp.find(
        (p) => xy.x >= p.c.x && xy.x <= p.c.x + p.c.w && xy.y >= p.c.y && xy.y <= p.c.y + p.c.h,
      );
    if (!p || clean) return;
    setSelected(p.c.id);
    const a = scene.adjustments[p.c.id] ?? defaultAdjustment;
    if (a.locked) return;
    const b = e.currentTarget.getBoundingClientRect(),
      base = history.now;
    drag.current = {
      id: p.c.id,
      startX: e.clientX,
      startY: e.clientY,
      cellW: (p.c.w * b.width) / w,
      cellH: (p.c.h * b.height) / h,
      adj: effectiveAdjustment(p, a),
      base,
      latest: base,
      changed: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.startX) / d.cellW,
      dy = (e.clientY - d.startY) / d.cellH;
    if (!d.changed && Math.hypot(dx, dy) < 0.005) return;
    d.changed = true;
    d.latest = {
      ...d.base,
      adjustments: {
        ...d.base.adjustments,
        [d.id]: {
          ...d.adj,
          x: Math.max(-2, Math.min(2, d.adj.x + dx)),
          y: Math.max(-2, Math.min(2, d.adj.y + dy)),
        },
      },
    };
    setDraft(d.latest);
  };
  const end = () => {
    const d = drag.current;
    if (d?.changed) commit(d.latest);
    drag.current = null;
    setDraft(null);
  };
  const cancel = () => {
    drag.current = null;
    setDraft(null);
  };
  const displayWidth =
    Math.max(100, Math.min(stageSize.w - 36, (stageSize.h - 42) * ratio)) * viewZoom;
  const panel = (side: "left" | "right", close = false) => {
    const setter = side === "left" ? setLeft : setRight;
    const compact = window.matchMedia("(max-width: 960px)").matches;
    if (close) {
      setter(false);
      requestAnimationFrame(() => document.getElementById(`toggle-${side}`)?.focus());
    } else if (compact) {
      setter(true);
      requestAnimationFrame(() => {
        const node = document.getElementById(`panel-${side}`);
        node?.focus({ preventScroll: true });
        node?.scrollIntoView({ block: "start" });
      });
    } else {
      setter((value) => !value);
    }
  };
  const showProblem = () => {
    if (problems.length) setSelected(problems[0].c.id);
    if (problems.length || selected) setInspect(true);
  };
  return (
    <>
      <header className="top">
        <div className="brand">
          <span className="brandmark">
            <Icon name="image" />
          </span>
          Photo Mosaic
        </div>
        <div className="top-actions">
          <button title="Annuler (Ctrl+Z)" disabled={!history.past.length} onClick={undo}>
            <Icon name="undo" /> <span>Annuler</span>
          </button>
          <button title="Rétablir (Ctrl+Maj+Z)" disabled={!history.future.length} onClick={redo}>
            <Icon name="redo" /> <span>Rétablir</span>
          </button>
          <button className="primary" disabled={busy} onClick={() => fileInput.current?.click()}>
            <Icon name="plus" /> Ajouter
          </button>
          <button
            className="primary"
            disabled={busy || !scene.ids.length}
            onClick={() => setExportOpen(true)}
          >
            Exporter
          </button>
        </div>
      </header>
      <input
        type="file"
        ref={fileInput}
        multiple
        accept="image/*,.heic,.heif,.tiff"
        hidden
        onChange={(e) => {
          if (e.target.files) void importFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        type="file"
        ref={folderInput}
        multiple
        {...({ webkitdirectory: "" } as Record<string, string>)}
        hidden
        onChange={(e) => {
          if (e.target.files) void importFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <div className={"shell" + (!left ? " no-left" : "") + (!right ? " no-right" : "")}>
        <aside
          id="panel-left"
          tabIndex={-1}
          className="sidebar left"
          aria-label="Photos"
          hidden={!left}
        >
          <div className="panelhead">
            <h2>
              Photos <small>{photos.length}</small>
            </h2>
            <button
              className="ghost iconbtn"
              title="Replier les photos"
              aria-label="Replier les photos"
              onClick={() => panel("left", true)}
            >
              <Icon name="left" />
            </button>
          </div>
          <div className="import-actions">
            <button className="primary" disabled={busy} onClick={() => fileInput.current?.click()}>
              <Icon name="plus" /> Fichiers
            </button>
            <button disabled={busy} onClick={() => folderInput.current?.click()}>
              <Icon name="folder" /> Dossier
            </button>
          </div>
          <div className="gallery">
            {photos.map((p) => (
              <article
                key={p.id}
                className={
                  "tile" +
                  (selected === p.id ? " selected" : "") +
                  (!scene.ids.includes(p.id) ? " excluded" : "")
                }
              >
                <button
                  className="photo-choice"
                  title={p.name + " — " + label(p)}
                  aria-label={"Sélectionner " + p.name}
                  aria-pressed={selected === p.id}
                  onClick={() => setSelected(p.id)}
                >
                  {images[p.id] ? (
                    <img src={images[p.id].src} alt={p.name} />
                  ) : (
                    <span className="placeholder" />
                  )}
                  <span>{p.name}</span>
                  {[1, 2, 4].includes(scene.importance[p.id] ?? 3) && (
                    <span
                      className="priority-badge"
                      title={`Importance ${scene.importance[p.id]} sur 5`}
                    >
                      {scene.importance[p.id]}
                    </span>
                  )}
                </button>
                <div className="tile-tools">
                  <label className="check">
                    <input
                      aria-label={"Inclure " + p.name}
                      type="checkbox"
                      checked={scene.ids.includes(p.id)}
                      onChange={() => toggle(p.id)}
                    />
                  </label>
                  <button
                    className={"star " + (scene.importance[p.id] === 5 ? "starred" : "")}
                    aria-label={"Dominante " + p.name}
                    aria-pressed={scene.importance[p.id] === 5}
                    onClick={() => priority(p.id, scene.importance[p.id] === 5 ? 3 : 5)}
                  >
                    <Icon name="star" />
                  </button>
                </div>
              </article>
            ))}
          </div>
          {photos.length > 0 && (
            <div className="gallery-footer">
              {scene.ids.length} / {photos.length} incluses
            </div>
          )}
        </aside>
        <main className="work">
          <div className="workbar">
            <div className="row">
              <button
                className="ghost iconbtn"
                id="toggle-left"
                onClick={() => panel("left")}
                aria-controls="panel-left"
                aria-label="Afficher les photos"
                aria-expanded={left}
              >
                <Icon name="left" />
              </button>
              <button
                className="ghost iconbtn"
                aria-label="Zoom arrière"
                onClick={() => setViewZoom((v) => Math.max(0.5, v - 0.25))}
              >
                <Icon name="minus" />
              </button>
              <button
                className="ghost"
                onClick={() => setViewZoom(1)}
                aria-label="Ajuster à l’écran"
              >
                {viewZoom === 1 ? "Ajusté" : Math.round(viewZoom * 100) + " %"}
              </button>
              <button
                className="ghost iconbtn"
                aria-label="Zoom avant"
                onClick={() => setViewZoom((v) => Math.min(3, v + 0.25))}
              >
                <Icon name="plus" />
              </button>
            </div>
            <div className="row">
              <button
                aria-pressed={diag && !clean}
                disabled={clean}
                className={diag && !clean ? "active" : ""}
                onClick={() => setDiag((x) => !x)}
              >
                <Icon name="scan" /> Visages
              </button>
              <button
                aria-pressed={clean}
                className={clean ? "active" : "ghost"}
                onClick={() => setClean((x) => !x)}
              >
                <Icon name="eye" /> Aperçu
              </button>
              <button
                className="ghost iconbtn"
                aria-label="Afficher les réglages"
                aria-expanded={right}
                id="toggle-right"
                onClick={() => panel("right")}
                aria-controls="panel-right"
              >
                <Icon name="right" />
              </button>
            </div>
          </div>
          <div
            className="stage"
            ref={stage}
            onDragOver={(e) => {
              e.preventDefault();
            }}
            onDrop={(e) => {
              e.preventDefault();
              void importFiles(e.dataTransfer.files);
            }}
          >
            {scene.ids.length ? (
              <>
                <span className="fit-caption">{formats[scene.format].label} · aperçu</span>
                <div className="canvas-wrap" style={{ width: displayWidth }}>
                  <canvas
                    ref={canvas}
                    width={w}
                    height={h}
                    tabIndex={0}
                    aria-label="Mosaïque. Sélectionnez une photo, déplacez-la avec la souris ou les flèches."
                    onPointerDown={begin}
                    onPointerMove={move}
                    onPointerUp={end}
                    onPointerCancel={cancel}
                    onKeyDown={(e) => {
                      const v: Record<string, [number, number]> = {
                        ArrowLeft: [-0.03, 0],
                        ArrowRight: [0.03, 0],
                        ArrowUp: [0, -0.03],
                        ArrowDown: [0, 0.03],
                      };
                      if (v[e.key] && selectedPlan && !adj.locked && !clean) {
                        e.preventDefault();
                        const effective = effectiveAdjustment(selectedPlan, adj);
                        adjustment({
                          ...effective,
                          x: Math.max(-2, Math.min(2, effective.x + v[e.key][0])),
                          y: Math.max(-2, Math.min(2, effective.y + v[e.key][1])),
                        });
                      }
                    }}
                  />
                </div>
              </>
            ) : (
              <div className="empty">
                <Icon name="image" />
                <h1>Composez votre mosaïque</h1>
                <p>
                  Ajoutez des photos ou déposez-les ici. Choisissez ensuite une disposition et
                  ajustez le cadrage.
                </p>
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => fileInput.current?.click()}
                >
                  <Icon name="plus" /> Ajouter des photos
                </button>
              </div>
            )}
          </div>
          <div className="scene-summary">
            <div className="meta">
              <strong>{formats[scene.format].label}</strong>
              <span>{scene.ids.length} photo(s)</span>
              <span>
                {formats[scene.format].mm
                  ? formats[scene.format].mm!.map((v) => Math.round((v / 25.4) * 300)).join(" × ") +
                    " px · 300 ppp"
                  : "Ratio " + ratio.toFixed(2)}
              </span>
            </div>
            {scene.ids.length > 0 && (
              <button className={problems.length ? "alert" : "good"} onClick={showProblem}>
                <Icon name={problems.length ? "warning" : "check"} />
                {warningText}
              </button>
            )}
          </div>
          {status && (
            <div className="status" role="status">
              {status}
            </div>
          )}
          <section className="variants">
            <div className="variant-head">
              <h2>Propositions</h2>
              <span>8 compositions</span>
            </div>
            <div className="variant-list">
              {variants.map(([v, title]) => (
                <button
                  className={"variant " + (scene.layout === v ? "chosen" : "")}
                  key={v}
                  onClick={() => update({ layout: v })}
                  aria-pressed={scene.layout === v}
                >
                  <Preview photos={photos} scene={scene} images={images} variant={v} />
                  <span>{title}</span>
                </button>
              ))}
            </div>
          </section>
        </main>
        <aside
          id="panel-right"
          tabIndex={-1}
          className="sidebar right"
          aria-label="Réglages"
          hidden={!right}
        >
          <div className="panelhead">
            <h2>Composition</h2>
            <button
              className="ghost iconbtn"
              aria-label="Replier les réglages"
              onClick={() => panel("right", true)}
            >
              <Icon name="right" />
            </button>
          </div>
          <div className="settings">
            <section>
              <label className="field">
                Format
                <select
                  value={scene.format}
                  onChange={(e) => update({ format: e.target.value as Scene["format"] })}
                >
                  {Object.entries(formats).map(([v, f]) => (
                    <option key={v} value={v}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                Cadrage
                <select
                  value={scene.crop}
                  onChange={(e) => update({ crop: e.target.value as Scene["crop"] })}
                >
                  <option value="smart">Protection des visages</option>
                  <option value="cover">Remplir les cadres</option>
                  <option value="contain">Photos intégrales</option>
                </select>
              </label>
              <label className="field range">
                <span>
                  Espacement <output>{scene.gap}</output>
                </span>
                <input
                  type="range"
                  min="0"
                  max="30"
                  value={scene.gap}
                  onChange={(e) => update({ gap: +e.target.value })}
                />
              </label>
              <label className="field range">
                <span>
                  Marge extérieure <output>{scene.margin}</output>
                </span>
                <input
                  type="range"
                  min="0"
                  max="50"
                  value={scene.margin}
                  onChange={(e) => update({ margin: +e.target.value })}
                />
              </label>
              <label className="color-field">
                Fond de la mosaïque{" "}
                <input
                  type="color"
                  value={scene.bg}
                  onChange={(e) => update({ bg: e.target.value })}
                />
                <span>{scene.bg}</span>
              </label>
            </section>
            <details open>
              <summary>Photo sélectionnée</summary>
              {photo ? (
                <div className="detail">
                  <div className="selected-name">{photo.name}</div>
                  <span className="subtle">
                    {photo.width} × {photo.height} · {label(photo)}
                  </span>
                  <label className="field">
                    Importance
                    <select
                      value={scene.importance[photo.id] ?? 3}
                      onChange={(e) => priority(photo.id, +e.target.value)}
                    >
                      {["Discrète", "Secondaire", "Normale", "Mise en valeur", "Dominante"].map(
                        (s, i) => (
                          <option value={i + 1} key={s}>
                            {i + 1} · {s}
                          </option>
                        ),
                      )}
                    </select>
                  </label>
                  <p className="subtle">
                    La disposition pondérée tient compte des cinq niveaux. Les dispositions
                    dominantes privilégient les photos les plus importantes.
                  </p>
                  <button onClick={() => update({ layout: "weighted" })}>
                    Disposition pondérée
                  </button>
                  <label className="field range">
                    <span>
                      Zoom photo <output>{Math.round(adj.zoom * 100)} %</output>
                    </span>
                    <input
                      type="range"
                      min="0.05"
                      max="3"
                      step=".05"
                      value={adj.zoom}
                      disabled={adj.locked}
                      onChange={(e) => adjustment({ zoom: +e.target.value })}
                    />
                  </label>
                  <div className="row wrap">
                    <button
                      disabled={adj.locked}
                      onClick={() =>
                        adjustment({
                          rotation: ((adj.rotation + 90) % 360) as Adjustment["rotation"],
                        })
                      }
                    >
                      <Icon name="rotate" /> Tourner
                    </button>
                    <button onClick={() => adjustment(defaultAdjustment)}>Réinitialiser</button>
                  </div>
                  <label className="checkbox">
                    <input
                      type="checkbox"
                      checked={adj.locked}
                      onChange={(e) =>
                        adjustment(
                          e.target.checked && selectedPlan
                            ? { ...effectiveAdjustment(selectedPlan, adj), locked: true }
                            : { locked: false },
                        )
                      }
                    />{" "}
                    Verrouiller le cadrage
                  </label>
                  <button onClick={() => setInspect(true)}>
                    <Icon name="scan" /> Inspecter les zones
                  </button>
                </div>
              ) : (
                <p className="subtle detail">
                  Sélectionnez une photo dans la galerie ou sur la mosaïque.
                </p>
              )}
            </details>
            <details>
              <summary>Réglages avancés</summary>
              <div className="detail">
                <button onClick={() => update({ importance: {} })}>
                  Réinitialiser les priorités
                </button>
                <p className="subtle">{analysis?.message ?? "Détecteur non chargé"}</p>
                <p className="subtle">
                  Une absence de détection ne garantit pas l'absence de visage.
                </p>
              </div>
            </details>
          </div>
        </aside>
      </div>
      {exportOpen && (
        <ExportPanel
          scene={scene}
          token={token}
          warning={warningText}
          onClose={() => setExportOpen(false)}
        />
      )}
      <dialog ref={dialog} aria-labelledby="inspection-title" onClose={() => setInspect(false)}>
        <form method="dialog" className="dialog-head">
          <h2 id="inspection-title">Inspection du cadrage</h2>
          <button aria-label="Fermer l’inspection">Fermer</button>
        </form>
        <div className="dialog-body">
          {photo ? (
            <>
              <label className="field">
                Photo
                <select value={selected ?? ""} onChange={(e) => setSelected(e.target.value)}>
                  {photos.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                      {problems.some((item) => item.c.id === p.id) ? " — à vérifier" : ""}
                    </option>
                  ))}
                </select>
              </label>
              {problems.length > 1 && (
                <button
                  onClick={() =>
                    setSelected(
                      problems[
                        (problems.findIndex((p) => p.c.id === selected) + 1) % problems.length
                      ].c.id,
                    )
                  }
                >
                  Prochaine photo à vérifier ({problems.length})
                </button>
              )}
              <div className="inspect-photo">
                {images[photo.id] && <img src={images[photo.id].src} alt={photo.name} />}
                <svg
                  viewBox="0 0 1000 1000"
                  preserveAspectRatio="none"
                  aria-label="Zones sur la photo entière"
                >
                  {photo.faces.map((f, i) => {
                    const m = protectBox(f);
                    const fp = selectedPlan?.faces[i],
                      mp = selectedPlan?.margins[i],
                      c = selectedPlan?.c;
                    const cut = (r: typeof fp) =>
                      !!(
                        r &&
                        c &&
                        (r.x < c.x - 0.001 ||
                          r.y < c.y - 0.001 ||
                          r.x + r.w > c.x + c.w + 0.001 ||
                          r.y + r.h > c.y + c.h + 0.001)
                      );
                    return (
                      <React.Fragment key={i}>
                        <rect
                          x={m.x * 1000}
                          y={m.y * 1000}
                          width={m.w * 1000}
                          height={m.h * 1000}
                          stroke={cut(mp) ? "#ffb11b" : "#e8c35f"}
                          strokeDasharray="12 8"
                          fill="none"
                          vectorEffect="non-scaling-stroke"
                          strokeWidth="2"
                        />
                        <rect
                          x={f.x * 1000}
                          y={f.y * 1000}
                          width={f.w * 1000}
                          height={f.h * 1000}
                          stroke={cut(fp) ? "#ef3653" : "#30d58b"}
                          fill="none"
                          vectorEffect="non-scaling-stroke"
                          strokeWidth="2"
                        />
                      </React.Fragment>
                    );
                  })}
                  {selectedPlan &&
                    (() => {
                      const { c, draw, rotation } = selectedPlan;
                      const x = Math.max(0, (c.x - draw.x) / draw.w),
                        y = Math.max(0, (c.y - draw.y) / draw.h);
                      const x2 = Math.min(1, (c.x + c.w - draw.x) / draw.w),
                        y2 = Math.min(1, (c.y + c.h - draw.y) / draw.h);
                      const r = rotateBox({ x, y, w: x2 - x, h: y2 - y }, (360 - rotation) % 360);
                      return (
                        <rect
                          x={r.x * 1000}
                          y={r.y * 1000}
                          width={r.w * 1000}
                          height={r.h * 1000}
                          fill="none"
                          stroke="#54b5ff"
                          strokeWidth="3"
                          vectorEffect="non-scaling-stroke"
                        />
                      );
                    })()}
                </svg>
              </div>
              <p>
                {label(photo)}
                {selectedPlan &&
                  ` · ${selectedPlan.faceCut} visage(s) rogné(s) · ${selectedPlan.marginCut} marge(s) rognée(s)`}
              </p>
              <div className="legend">
                <span>Vert : visage préservé</span>
                <span>Rouge : visage rogné</span>
                <span>Pointillé : marge</span>
                <span>Bleu : cadrage</span>
              </div>
              <button
                onClick={() => {
                  update({
                    crop: "smart",
                    adjustments: { ...scene.adjustments, [photo.id]: defaultAdjustment },
                  });
                }}
              >
                {scene.crop === "smart"
                  ? "Rétablir le cadrage protecteur de cette photo"
                  : "Activer la protection globale et réinitialiser cette photo"}
              </button>
            </>
          ) : (
            <p>Sélectionnez une photo.</p>
          )}
        </div>
      </dialog>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
