import { useEffect, useRef, useState } from "react";
import { formats, type Scene } from "@photo-mosaic/core";

type Profile = "print" | "screen" | "email" | "archive" | "custom";
type Format = "jpeg" | "png" | "webp" | "tiff" | "pdf";
const types: Format[] = ["jpeg", "png", "webp", "tiff", "pdf"];
const presets = {
  print: {
    label: "Impression",
    format: "jpeg",
    quality: 95,
    density: 300,
    maxSide: 3508,
    budget: 0,
    lossless: false,
  },
  screen: {
    label: "Écran",
    format: "webp",
    quality: 90,
    density: 72,
    maxSide: 1920,
    budget: 0,
    lossless: false,
  },
  email: {
    label: "E-mail",
    format: "jpeg",
    quality: 95,
    density: 72,
    maxSide: 1600,
    budget: 1000000,
    lossless: false,
  },
  archive: {
    label: "Archivage",
    format: "png",
    quality: 100,
    density: 300,
    maxSide: 3508,
    budget: 0,
    lossless: true,
  },
  custom: {
    label: "Personnalisé",
    format: "jpeg",
    quality: 95,
    density: 300,
    maxSide: 2400,
    budget: 0,
    lossless: false,
  },
} as const;
type Result = { url: string; name: string; bytes: number; dimensions: string; quality: string };
export function ExportPanel({
  scene,
  token,
  warning,
  onClose,
}: {
  scene: Scene;
  token: string;
  warning: string;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null),
    urls = useRef<string[]>([]);
  const [profile, setProfile] = useState<Profile>("print"),
    [selected, setSelected] = useState<Format[]>(["jpeg"]);
  const [settings, setSettings] = useState<{
    quality: number;
    density: number;
    maxSide: number;
    budget: number;
    lossless: boolean;
  }>({ ...presets.print });
  const [accept, setAccept] = useState(false),
    [busy, setBusy] = useState(false),
    [status, setStatus] = useState(""),
    [results, setResults] = useState<Result[]>([]);
  const selectProfile = (id: Profile) => {
    setProfile(id);
    setSettings({ ...presets[id] });
    setSelected([presets[id].format]);
    setAccept(false);
  };
  useEffect(() => {
    ref.current?.showModal();
    return () => urls.current.forEach(URL.revokeObjectURL);
  }, []);
  const submit = async () => {
    if (!selected.length || busy) return;
    setBusy(true);
    setStatus("");
    setResults([]);
    urls.current.forEach(URL.revokeObjectURL);
    urls.current = [];
    let succeeded = 0;
    const errors: string[] = [];
    for (const format of selected) {
      setStatus(
        `Génération ${format.toUpperCase()} (${succeeded + errors.length + 1}/${selected.length})…`,
      );
      try {
        const response = await fetch("/api/export", {
          method: "POST",
          headers: { "X-Photo-Mosaic-Token": token, "Content-Type": "application/json" },
          body: JSON.stringify({
            scene,
            profile,
            format,
            ...settings,
            budget: settings.budget || null,
            acceptWarnings: accept,
          }),
        });
        if (!response.ok) {
          const e = await response.json();
          throw Error(e.message ?? "Export impossible");
        }
        const blob = await response.blob(),
          url = URL.createObjectURL(blob);
        urls.current.push(url);
        const result = {
          url,
          name: `mosaic-${profile}.${format === "jpeg" ? "jpg" : format}`,
          bytes: blob.size,
          dimensions: `${response.headers.get("X-Export-Width")} × ${response.headers.get("X-Export-Height")}`,
          quality: response.headers.get("X-Export-Quality") ?? "",
        };
        setResults((old) => [...old, result]);
        succeeded++;
      } catch (e) {
        errors.push(
          `${format.toUpperCase()} : ${e instanceof Error ? e.message : "Erreur locale"}`,
        );
      }
    }
    setStatus(`${succeeded}/${selected.length} fichier(s) prêt(s). ${errors.join(" · ")}`);
    setBusy(false);
  };
  const f = formats[scene.format];
  return (
    <dialog
      ref={ref}
      aria-labelledby="export-heading"
      className="export-dialog"
      onClose={onClose}
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
    >
      <div className="dialog-head">
        <h2 id="export-heading">Exporter la mosaïque</h2>
        <button disabled={busy} onClick={onClose}>
          Fermer
        </button>
      </div>
      <div className="dialog-body">
        <fieldset disabled={busy} className="export-settings">
          <label className="field">
            Profil
            <select value={profile} onChange={(e) => selectProfile(e.target.value as Profile)}>
              {Object.entries(presets).map(([id, p]) => (
                <option key={id} value={id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <div className="field">
            <span>Formats</span>
            <div className="export-formats">
              {types.map((format) => (
                <label key={format} className="checkbox">
                  <input
                    type="checkbox"
                    checked={selected.includes(format)}
                    onChange={(e) =>
                      setSelected((old) =>
                        e.target.checked ? [...old, format] : old.filter((x) => x !== format),
                      )
                    }
                  />
                  {format.toUpperCase()}
                </label>
              ))}
            </div>
          </div>
          <p className="subtle">
            {f.label} · {scene.ids.length} photo(s). Les fichiers sont générés depuis les originaux,
            sans repères de diagnostic.
          </p>
          <details>
            <summary>Dimensions et compression</summary>
            <div className="detail export-grid">
              {profile === "print" && f.mm ? (
                <p>
                  {f.mm[0]} × {f.mm[1]} mm
                </p>
              ) : (
                <label className="field">
                  Grand côté (px)
                  <input
                    type="number"
                    min={200}
                    max={8000}
                    value={settings.maxSide}
                    onChange={(e) => setSettings((s) => ({ ...s, maxSide: +e.target.value }))}
                  />
                </label>
              )}
              <label className="field">
                Densité (ppp)
                <input
                  type="number"
                  min={72}
                  max={600}
                  value={settings.density}
                  onChange={(e) => setSettings((s) => ({ ...s, density: +e.target.value }))}
                />
              </label>
              <label className="field">
                Qualité JPEG/WebP/PDF
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={settings.quality}
                  onChange={(e) => setSettings((s) => ({ ...s, quality: +e.target.value }))}
                />
              </label>
              <label className="field">
                Poids maximal (octets, 0 = libre)
                <input
                  type="number"
                  min={0}
                  step={10000}
                  max={100000000}
                  value={settings.budget}
                  onChange={(e) => setSettings((s) => ({ ...s, budget: +e.target.value }))}
                />
              </label>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={settings.lossless}
                  onChange={(e) => setSettings((s) => ({ ...s, lossless: e.target.checked }))}
                />{" "}
                WebP sans perte
              </label>
            </div>
          </details>
          <p className="subtle">
            {warning}. Le serveur contrôle aussi la résolution effective pour chaque export.
          </p>
          <label className="checkbox">
            <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} />{" "}
            Autoriser les avertissements de cadrage, d’analyse ou d’agrandissement si nécessaires.
          </label>
        </fieldset>
        <button
          className="primary"
          disabled={busy || !selected.length}
          onClick={() => void submit()}
        >
          {busy ? "Génération en cours…" : "Générer les fichiers"}
        </button>
        <p role="status">{status}</p>
        {results.map((r) => (
          <div className="export-result" key={r.name}>
            <div>
              <strong>{r.name}</strong>
              <p className="subtle">
                {r.dimensions} · {(r.bytes / 1e6).toFixed(2)} Mo · qualité {r.quality}
              </p>
            </div>
            <a href={r.url} download={r.name}>
              Télécharger
            </a>
          </div>
        ))}
      </div>
    </dialog>
  );
}
