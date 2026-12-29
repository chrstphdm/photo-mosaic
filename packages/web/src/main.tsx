import React, { useEffect, useRef, useState, useMemo, type PointerEvent } from "react";
import { createRoot } from "react-dom/client";
import {
  initialScene,
  formats,
  formatSpec,
  contentHeight,
  freezeCells,
  editCell,
  swapCells,
  rankLayouts,
  validFreeCells,
  type Rect,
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
import { GooglePanel } from "./google-panel.tsx";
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
    if (ref.current)
      renderMosaic(ref.current, photos, { ...scene, freeCells: undefined }, images, {
        layout: variant,
      });
  }, [photos, scene, images, variant]);
  return (
    <canvas
      ref={ref}
      width={156}
      height={Math.round(156 / formatSpec(scene).ratio)}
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
  const [googleOpen, setGoogleOpen] = useState<"photos" | "drive" | null>(null);
  const [inspect, setInspect] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [moveFrames, setMoveFrames] = useState(false),
    [ranked, setRanked] = useState(false);
  const frameDrag = useRef<{
    id: string;
    startX: number;
    startY: number;
    original: Rect;
    scene: Scene;
    latest: Scene;
  } | null>(null);
  const zoneStart = useRef<{ x: number; y: number } | null>(null);
  const [zoneMode, setZoneMode] = useState(false);
  const [zoneDraft, setZoneDraft] = useState<Rect | null>(null);
  const [zoneFields, setZoneFields] = useState({ x: 10, y: 10, w: 20, h: 20 });
  const zipInput = useRef<HTMLInputElement>(null),
    projectInput = useRef<HTMLInputElement>(null);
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
  const commit = (next: Scene) => {
    if (next.freeCells && !validFreeCells(next.ids, next.freeCells))
      next = { ...next, freeCells: undefined };
    setHistory((h) =>
      JSON.stringify(next) === JSON.stringify(h.now)
        ? h
        : { past: [...h.past.slice(-49), h.now], now: next, future: [] },
    );
  };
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
  const ratio = formatSpec(scene).ratio,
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
          now: {
            ...h.now,
            freeCells: undefined,
            ids: [...h.now.ids, ...imported.map((p) => p.id)],
          },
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
  const importZip = async (file: File, project: boolean) => {
    if (busy) return;
    setBusy(true);
    setStatus(project ? "Ouverture du projet…" : "Import ZIP…");
    try {
      const data = await api<{
        photos: { photo: LocalPhoto; duplicate: boolean }[];
        scene: Scene | null;
      }>(project ? "/api/projects/open" : "/api/zip", {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: file,
      });
      const all = await api<{ photos: LocalPhoto[] }>("/api/photos");
      setPhotos(all.photos);
      await Promise.all(all.photos.map(refreshImage));
      if (data.scene) {
        commit(data.scene);
        setSelected(data.scene.ids[0]);
        setMoveFrames(false);
      } else {
        const ids = [...new Set([...scene.ids, ...data.photos.map((p) => p.photo.id)])];
        commit({ ...scene, ids, freeCells: undefined });
        setSelected(data.photos[0]?.photo.id);
      }
      setStatus(
        project
          ? `Projet ouvert · ${data.photos.length} source(s)`
          : `ZIP importé · ${data.photos.length} photo(s), dont ${data.photos.filter((p) => p.duplicate).length} doublon(s)`,
      );
    } catch (e) {
      setStatus((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const saveProject = async () => {
    if (busy || !scene.ids.length) return;
    setBusy(true);
    setStatus("Préparation du projet autonome…");
    try {
      const r = await fetch("/api/projects/save", {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify(scene),
      });
      if (!r.ok) {
        const e = await r.json();
        throw Error(e.message ?? "Sauvegarde impossible.");
      }
      const blob = await r.blob(),
        url = URL.createObjectURL(blob),
        a = document.createElement("a");
      a.href = url;
      a.download = "mosaic.pmosaic";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      setStatus(`Projet sauvegardé · ${(blob.size / 1e6).toFixed(2)} Mo`);
    } catch (e) {
      setStatus((e as Error).message);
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
        (p) =>
          xy.x >= p.frame.x &&
          xy.x <= p.frame.x + p.frame.w &&
          xy.y >= p.frame.y &&
          xy.y <= p.frame.y + p.frame.h,
      );
    if (!p || clean) return;
    setSelected(p.c.id);
    if (moveFrames && scene.freeCells?.[p.c.id]) {
      frameDrag.current = {
        id: p.c.id,
        startX: xy.x,
        startY: xy.y,
        original: scene.freeCells[p.c.id],
        scene: history.now,
        latest: history.now,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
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
    const fd = frameDrag.current;
    if (fd) {
      const xy = point(e);
      fd.latest = editCell(fd.scene, fd.id, {
        x: fd.original.x + (xy.x - fd.startX) / w,
        y: fd.original.y + (xy.y - fd.startY) / contentHeight(h, fd.scene),
      });
      setDraft(fd.latest);
      if (fd.latest === fd.scene && Math.hypot(xy.x - fd.startX, xy.y - fd.startY) > 5)
        setStatus("Déplacement bloqué : réduisez le cadre ou échangez les photos.");
      return;
    }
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
    if (frameDrag.current) {
      commit(frameDrag.current.latest);
      frameDrag.current = null;
      setDraft(null);
      return;
    }
    const d = drag.current;
    if (d?.changed) commit(d.latest);
    drag.current = null;
    setDraft(null);
  };
  const cancel = () => {
    frameDrag.current = null;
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
      <input
        type="file"
        ref={zipInput}
        hidden
        accept=".zip,application/zip"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void importZip(file, false);
          e.target.value = "";
        }}
      />
      <input
        type="file"
        ref={projectInput}
        hidden
        accept=".pmosaic,.zip"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void importZip(file, true);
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
          <div className="archive-actions">
            <button disabled={busy} onClick={() => zipInput.current?.click()}>
              Archive ZIP
            </button>
            <details>
              <summary>Projet</summary>
              <div className="detail">
                <button disabled={busy || !scene.ids.length} onClick={() => void saveProject()}>
                  Sauvegarder le projet
                </button>
                <button disabled={busy} onClick={() => projectInput.current?.click()}>
                  Ouvrir un projet
                </button>
                <p className="subtle">
                  Le projet contient les sources et la composition. L’ouverture remplace la scène
                  active, sans effacer les photos déjà importées.
                </p>
              </div>
            </details>
          </div>
          <div className="import-actions cloud-actions">
            <button
              disabled={busy || !!googleOpen}
              onClick={() => {
                setBusy(true);
                setGoogleOpen("photos");
              }}
            >
              Google Photos
            </button>
            <button
              disabled={busy || !!googleOpen}
              onClick={() => {
                setBusy(true);
                setGoogleOpen("drive");
              }}
            >
              Google Drive
            </button>
          </div>
          {googleOpen && (
            <GooglePanel
              kind={googleOpen}
              token={token}
              onClose={() => {
                setGoogleOpen(null);
                setBusy(false);
              }}
              onComplete={async (ids, message) => {
                try {
                  const all = await api<{ photos: LocalPhoto[] }>("/api/photos");
                  setPhotos(all.photos);
                  await Promise.all(all.photos.map(refreshImage));
                  if (ids.length) {
                    commit({
                      ...scene,
                      ids: [...new Set([...scene.ids, ...ids])],
                      freeCells: undefined,
                    });
                    setSelected(ids[0]);
                  }
                  setStatus(message);
                } catch (e) {
                  setStatus((e as Error).message);
                } finally {
                  setGoogleOpen(null);
                  setBusy(false);
                }
              }}
            />
          )}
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
                <span className="fit-caption">
                  {formatSpec(scene).label} ·{" "}
                  {scene.freeCells
                    ? moveFrames
                      ? "Déplacer les cadres"
                      : "Disposition libre · recadrer les photos"
                    : "aperçu"}
                </span>
                <div className="canvas-wrap" style={{ width: displayWidth }}>
                  <canvas
                    ref={canvas}
                    width={w}
                    height={h}
                    tabIndex={0}
                    style={{ cursor: moveFrames && scene.freeCells ? "move" : undefined }}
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
                      if (
                        v[e.key] &&
                        moveFrames &&
                        selected &&
                        scene.freeCells?.[selected] &&
                        !clean
                      ) {
                        e.preventDefault();
                        const r = scene.freeCells[selected];
                        commit(
                          editCell(scene, selected, {
                            x: r.x + v[e.key][0] / 3,
                            y: r.y + v[e.key][1] / 3,
                          }),
                        );
                        return;
                      }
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
              <strong>{formatSpec(scene).label}</strong>
              <span>{scene.ids.length} photo(s)</span>
              <span>
                {formatSpec(scene).mm
                  ? formatSpec(scene)
                      .mm!.map((v) => Math.round((v / 25.4) * 300))
                      .join(" × ") + " px · 300 ppp"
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
              <button aria-pressed={ranked} onClick={() => setRanked(!ranked)}>
                {ranked ? "Ordre conseillé" : "Classer par qualité"}
              </button>
            </div>
            <div className="variant-list">
              {(ranked
                ? rankLayouts(photos, scene).map((item) => [item.id, item.label] as const)
                : variants
              ).map(([v, title]) => (
                <button
                  className={"variant " + (scene.layout === v && !scene.freeCells ? "chosen" : "")}
                  key={v}
                  onClick={() => {
                    setMoveFrames(false);
                    update({ layout: v, freeCells: undefined });
                  }}
                  aria-pressed={scene.layout === v && !scene.freeCells}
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
                  onChange={(e) =>
                    update({
                      format: e.target.value as Scene["format"],
                      customSize: scene.customSize ?? { width: 3, height: 2, unit: "ratio" },
                      freeCells: undefined,
                    })
                  }
                >
                  {Object.entries(formats).map(([v, f]) => (
                    <option key={v} value={v}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </label>
              {scene.format === "custom" && (
                <div className="custom-grid">
                  <label className="field">
                    Unité
                    <select
                      value={scene.customSize?.unit ?? "ratio"}
                      onChange={(e) =>
                        update({
                          customSize: {
                            ...(scene.customSize ?? { width: 3, height: 2 }),
                            unit: e.target.value as "ratio" | "mm",
                          },
                        })
                      }
                    >
                      <option value="ratio">Proportions</option>
                      <option value="mm">Millimètres</option>
                    </select>
                  </label>
                  {(["width", "height"] as const).map((key, i) => (
                    <label className="field" key={key}>
                      {i ? "Hauteur" : "Largeur"}
                      <input
                        type="number"
                        min={1}
                        max={1000}
                        value={scene.customSize?.[key] ?? (i ? 2 : 3)}
                        onChange={(e) => {
                          const value = +e.target.value;
                          if (value >= 1 && value <= 1000)
                            update({
                              customSize: {
                                ...(scene.customSize ?? { width: 3, height: 2, unit: "ratio" }),
                                [key]: value,
                              },
                              freeCells: undefined,
                            });
                        }}
                      />
                    </label>
                  ))}
                  {scene.customSize &&
                    (scene.customSize.width / scene.customSize.height < 0.25 ||
                      scene.customSize.width / scene.customSize.height > 4) && (
                      <p className="alert">Ratio pris en charge : 1:4 à 4:1.</p>
                    )}
                </div>
              )}
              <button
                disabled={!scene.ids.length}
                onClick={() => {
                  const included = photos.filter((p) => scene.ids.includes(p.id));
                  const ratio = Math.exp(
                    included.reduce((z, p) => z + Math.log(p.width / p.height), 0) /
                      included.length,
                  );
                  update({
                    format: "custom",
                    customSize: {
                      width: Math.round(Math.max(0.25, Math.min(4, ratio)) * 100),
                      height: 100,
                      unit: "ratio",
                    },
                    freeCells: undefined,
                  });
                }}
              >
                Proposer un format automatique
              </button>
              <details>
                <summary>Cadres, texte et transparence</summary>
                <div className="detail">
                  <label className="checkbox">
                    <input
                      type="checkbox"
                      checked={scene.transparent ?? false}
                      onChange={(e) => update({ transparent: e.target.checked })}
                    />{" "}
                    Fond transparent
                  </label>
                  <label className="field range">
                    <span>
                      Bordure <output>{scene.border?.width ?? 0}</output>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={20}
                      value={scene.border?.width ?? 0}
                      onChange={(e) =>
                        update({
                          border: {
                            width: +e.target.value,
                            color: scene.border?.color ?? "#ffffff",
                          },
                        })
                      }
                    />
                  </label>
                  <label className="color-field">
                    Couleur des bordures
                    <input
                      type="color"
                      value={scene.border?.color ?? "#ffffff"}
                      onChange={(e) =>
                        update({
                          border: { width: scene.border?.width ?? 0, color: e.target.value },
                        })
                      }
                    />
                  </label>
                  <label className="field">
                    Texte sous les photos
                    <input
                      maxLength={120}
                      value={scene.caption?.text ?? ""}
                      onChange={(e) =>
                        update({
                          caption: {
                            text: e.target.value,
                            color: scene.caption?.color ?? "#203b49",
                          },
                        })
                      }
                    />
                  </label>
                  <label className="color-field">
                    Couleur du texte
                    <input
                      type="color"
                      value={scene.caption?.color ?? "#203b49"}
                      onChange={(e) =>
                        update({
                          caption: { text: scene.caption?.text ?? "", color: e.target.value },
                        })
                      }
                    />
                  </label>
                </div>
              </details>
              <details>
                <summary>Disposition libre</summary>
                <div className="detail">
                  <button
                    aria-pressed={!!scene.freeCells}
                    disabled={!scene.ids.length}
                    onClick={() => {
                      if (scene.freeCells) {
                        update({ freeCells: undefined });
                        setMoveFrames(false);
                      } else {
                        update({
                          freeCells: freezeCells(
                            w,
                            h,
                            photos.filter((p) => scene.ids.includes(p.id)),
                            scene,
                          ),
                        });
                        setMoveFrames(true);
                      }
                    }}
                  >
                    {scene.freeCells
                      ? "Revenir à la disposition automatique"
                      : "Personnaliser les cadres"}
                  </button>
                  {scene.freeCells && (
                    <>
                      <label className="checkbox">
                        <input
                          type="checkbox"
                          checked={moveFrames}
                          onChange={(e) => setMoveFrames(e.target.checked)}
                        />{" "}
                        Déplacer les cadres (sinon recadrer les photos)
                      </label>
                      {selected && scene.freeCells[selected] && (
                        <>
                          <div className="custom-grid">
                            {(["x", "y", "w", "h"] as const).map((key, i) => (
                              <label className="field" key={key}>
                                {["X (%)", "Y (%)", "Largeur (%)", "Hauteur (%)"][i]}
                                <input
                                  type="number"
                                  min={0}
                                  max={100}
                                  step={0.1}
                                  value={+(scene.freeCells![selected][key] * 100).toFixed(2)}
                                  onChange={(e) => {
                                    const next = editCell(scene, selected, {
                                      [key]: +e.target.value / 100,
                                    });
                                    if (next === scene)
                                      setStatus("Le cadre ne peut pas recouvrir une autre photo.");
                                    else commit(next);
                                  }}
                                />
                              </label>
                            ))}
                          </div>
                          <label className="field">
                            Échanger avec
                            <select
                              value=""
                              onChange={(e) => {
                                if (e.target.value)
                                  commit(swapCells(scene, selected, e.target.value));
                              }}
                            >
                              <option value="">Choisir une photo…</option>
                              {photos
                                .filter((p) => scene.ids.includes(p.id) && p.id !== selected)
                                .map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.name}
                                  </option>
                                ))}
                            </select>
                          </label>
                        </>
                      )}
                    </>
                  )}
                </div>
              </details>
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
                  disabled={!!scene.freeCells}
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
                  disabled={!!scene.freeCells}
                  onChange={(e) => update({ margin: +e.target.value })}
                />
              </label>
              {scene.freeCells && (
                <p className="subtle">
                  Espacement et marge s’appliquent aux propositions automatiques.
                </p>
              )}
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
                  <button onClick={() => update({ layout: "weighted", freeCells: undefined })}>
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
        <ExportPanel scene={scene} token={token} onClose={() => setExportOpen(false)} />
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
                  style={{
                    pointerEvents: zoneMode ? "auto" : "none",
                    touchAction: zoneMode ? "none" : undefined,
                    cursor: zoneMode ? "crosshair" : undefined,
                  }}
                  onPointerDown={(e) => {
                    if (!zoneMode) return;
                    const b = e.currentTarget.getBoundingClientRect();
                    zoneStart.current = {
                      x: (e.clientX - b.left) / b.width,
                      y: (e.clientY - b.top) / b.height,
                    };
                    e.currentTarget.setPointerCapture(e.pointerId);
                  }}
                  onPointerMove={(e) => {
                    const a = zoneStart.current;
                    if (!a || !zoneMode) return;
                    const b = e.currentTarget.getBoundingClientRect();
                    const x = Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)),
                      y = Math.max(0, Math.min(1, (e.clientY - b.top) / b.height));
                    setZoneDraft({
                      x: Math.min(a.x, x),
                      y: Math.min(a.y, y),
                      w: Math.abs(a.x - x),
                      h: Math.abs(a.y - y),
                    });
                  }}
                  onPointerCancel={() => {
                    zoneStart.current = null;
                    setZoneDraft(null);
                  }}
                  onPointerUp={(e) => {
                    setZoneDraft(null);
                    const a = zoneStart.current;
                    zoneStart.current = null;
                    if (!a || !zoneMode) return;
                    const b = e.currentTarget.getBoundingClientRect();
                    const x = Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)),
                      y = Math.max(0, Math.min(1, (e.clientY - b.top) / b.height));
                    const r = {
                      x: Math.min(a.x, x),
                      y: Math.min(a.y, y),
                      w: Math.abs(a.x - x),
                      h: Math.abs(a.y - y),
                    };
                    if (r.w >= 0.005 && r.h >= 0.005) {
                      const old = scene.manualZones?.[photo.id] ?? [];
                      if (old.length < 20)
                        update({ manualZones: { ...scene.manualZones, [photo.id]: [...old, r] } });
                    }
                  }}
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
                  {zoneDraft && (
                    <rect
                      x={zoneDraft.x * 1000}
                      y={zoneDraft.y * 1000}
                      width={zoneDraft.w * 1000}
                      height={zoneDraft.h * 1000}
                      stroke="#8b5cf6"
                      fill="#8b5cf633"
                      vectorEffect="non-scaling-stroke"
                      strokeWidth="2"
                    />
                  )}
                  {(scene.manualZones?.[photo.id] ?? []).map((r, i) => (
                    <rect
                      key={"manual" + i}
                      x={r.x * 1000}
                      y={r.y * 1000}
                      width={r.w * 1000}
                      height={r.h * 1000}
                      stroke="#8b5cf6"
                      strokeDasharray="9 5"
                      fill="none"
                      vectorEffect="non-scaling-stroke"
                      strokeWidth="3"
                    />
                  ))}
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
              <div className="row wrap">
                <button aria-pressed={zoneMode} onClick={() => setZoneMode(!zoneMode)}>
                  {zoneMode ? "Terminer le tracé" : "Tracer une zone à protéger"}
                </button>
                <button
                  disabled={!scene.manualZones?.[photo.id]?.length}
                  onClick={() =>
                    update({
                      manualZones: {
                        ...scene.manualZones,
                        [photo.id]: (scene.manualZones?.[photo.id] ?? []).slice(0, -1),
                      },
                    })
                  }
                >
                  Retirer la dernière zone
                </button>
              </div>
              <details>
                <summary>Définir une zone au clavier</summary>
                <div className="detail custom-grid">
                  {(["x", "y", "w", "h"] as const).map((k, i) => (
                    <label className="field" key={k}>
                      {["Zone X (%)", "Zone Y (%)", "Largeur zone (%)", "Hauteur zone (%)"][i]}
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={zoneFields[k]}
                        onChange={(e) => setZoneFields((v) => ({ ...v, [k]: +e.target.value }))}
                      />
                    </label>
                  ))}
                  <button
                    disabled={
                      zoneFields.x < 0 ||
                      zoneFields.y < 0 ||
                      zoneFields.w < 0.5 ||
                      zoneFields.h < 0.5 ||
                      zoneFields.x + zoneFields.w > 100 ||
                      zoneFields.y + zoneFields.h > 100 ||
                      (scene.manualZones?.[photo.id]?.length ?? 0) >= 20
                    }
                    onClick={() =>
                      update({
                        manualZones: {
                          ...scene.manualZones,
                          [photo.id]: [
                            ...(scene.manualZones?.[photo.id] ?? []),
                            {
                              x: zoneFields.x / 100,
                              y: zoneFields.y / 100,
                              w: zoneFields.w / 100,
                              h: zoneFields.h / 100,
                            },
                          ],
                        },
                      })
                    }
                  >
                    Ajouter la zone
                  </button>
                </div>
              </details>
              <div className="legend">
                <span>Vert : visage préservé</span>
                <span>Rouge : visage rogné</span>
                <span>Pointillé : marge</span>
                <span>Violet : zone manuelle (comptée dans les marges)</span>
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
