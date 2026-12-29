import { useEffect, useRef, useState } from "react";
import { formatSpec, type Scene } from "@photo-mosaic/core";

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
type Settings = {
  quality: number;
  density: number;
  maxSide: number;
  budget: number;
  lossless: boolean;
};
type SavedProfile = { name: string; profile: Profile; formats: Format[]; settings: Settings };
const profileKey = "photo-mosaic-export-profiles-v1";
function loadProfiles(): SavedProfile[] {
  try {
    const values = JSON.parse(localStorage.getItem(profileKey) ?? "[]");
    return Array.isArray(values)
      ? values
          .filter(
            (p) =>
              p &&
              typeof p.name === "string" &&
              p.name.length <= 60 &&
              Object.hasOwn(presets, p.profile) &&
              Array.isArray(p.formats) &&
              p.formats.length &&
              p.formats.every((f: Format) => types.includes(f)) &&
              p.settings &&
              Number.isInteger(p.settings.quality) &&
              p.settings.quality >= 1 &&
              p.settings.quality <= 100 &&
              Number.isInteger(p.settings.density) &&
              p.settings.density >= 72 &&
              p.settings.density <= 600 &&
              Number.isInteger(p.settings.maxSide) &&
              p.settings.maxSide >= 200 &&
              p.settings.maxSide <= 8000 &&
              Number.isInteger(p.settings.budget) &&
              p.settings.budget >= 0 &&
              p.settings.budget <= 100000000 &&
              typeof p.settings.lossless === "boolean",
          )
          .slice(0, 12)
      : [];
  } catch {
    return [];
  }
}
type Result = { url: string; name: string; bytes: number; dimensions: string; quality: string };
export function ExportPanel({
  scene,
  token,
  onClose,
}: {
  scene: Scene;
  token: string;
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
  const [saved, setSaved] = useState<SavedProfile[]>(loadProfiles),
    [profileName, setProfileName] = useState("");
  const [accept, setAccept] = useState(false),
    [busy, setBusy] = useState(false),
    [status, setStatus] = useState(""),
    [results, setResults] = useState<Result[]>([]);
  type Preflight = {
    w: number;
    h: number;
    warnings: {
      faces: number;
      margins: number;
      unverified: number;
      upscaled: number;
      maxUpscale: number;
    };
  };
  const [checked, setChecked] = useState<{ key: string; data: Preflight } | null>(null),
    [preError, setPreError] = useState("");
  const preKey = JSON.stringify({ scene, profile, selected, settings });
  const preflight = checked?.key === preKey ? checked.data : null;
  const needsConsent = !!preflight && Object.values(preflight.warnings).some((n) => n > 0);
  useEffect(() => {
    const controller = new AbortController();
    setAccept(false);
    setPreError("");
    if (!selected.length) return () => controller.abort();
    void fetch("/api/export/preview", {
      method: "POST",
      headers: { "X-Photo-Mosaic-Token": token, "Content-Type": "application/json" },
      body: JSON.stringify({
        scene,
        profile,
        format: selected[0],
        ...settings,
        budget: settings.budget || null,
        acceptWarnings: false,
      }),
      signal: controller.signal,
    })
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw Error(data.message ?? "Contrôle impossible");
        if (!controller.signal.aborted) setChecked({ key: preKey, data });
      })
      .catch((e) => {
        if (!controller.signal.aborted) setPreError(e.message);
      });
    return () => controller.abort();
  }, [preKey, token]);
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
    if (!selected.length || busy || !preflight || (needsConsent && !accept)) return;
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
  const f = formatSpec(scene);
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
            <select
              aria-label="Profil"
              value={profile}
              onChange={(e) => selectProfile(e.target.value as Profile)}
            >
              {Object.entries(presets).map(([id, p]) => (
                <option key={id} value={id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <details>
            <summary>Mes profils enregistrés</summary>
            <div className="detail">
              <label className="field">
                Charger un profil
                <select
                  value=""
                  onChange={(e) => {
                    const p = saved.find((x) => x.name === e.target.value);
                    if (p) {
                      setProfile(p.profile);
                      setSettings(p.settings);
                      setSelected(p.formats);
                      setProfileName(p.name);
                    }
                  }}
                >
                  <option value="">Choisir…</option>
                  {saved.map((p) => (
                    <option key={p.name}>{p.name}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                Nom du profil
                <input
                  maxLength={60}
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                />
              </label>
              <div className="row wrap">
                <button
                  disabled={
                    !profileName.trim() ||
                    (!saved.some((p) => p.name === profileName.trim()) && saved.length >= 12) ||
                    !preflight
                  }
                  onClick={() => {
                    const name = profileName.trim(),
                      next = [
                        ...saved.filter((p) => p.name !== name),
                        { name, profile, formats: [...selected], settings: { ...settings } },
                      ];
                    try {
                      localStorage.setItem(profileKey, JSON.stringify(next));
                      setSaved(next);
                      setStatus("Profil enregistré sur cet appareil.");
                    } catch {
                      setStatus("Enregistrement local indisponible.");
                    }
                  }}
                >
                  Enregistrer
                </button>
                <button
                  disabled={!saved.some((p) => p.name === profileName.trim())}
                  onClick={() => {
                    const next = saved.filter((p) => p.name !== profileName.trim());
                    try {
                      localStorage.setItem(profileKey, JSON.stringify(next));
                      setSaved(next);
                      setProfileName("");
                    } catch {
                      setStatus("Suppression locale indisponible.");
                    }
                  }}
                >
                  Supprimer
                </button>
              </div>
            </div>
          </details>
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
            {f.label} · {scene.ids.length} photo(s)
            {preflight ? ` · ${preflight.w} × ${preflight.h} px` : ""} · {settings.density} ppp
            {settings.budget ? ` · max. ${(settings.budget / 1e6).toFixed(2)} Mo` : ""}. Les
            fichiers sont générés depuis les originaux, sans repères de diagnostic.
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
          {preError ? (
            <p className="alert" role="alert">
              {preError}
            </p>
          ) : !preflight ? (
            <p className="subtle">Contrôle de la composition…</p>
          ) : needsConsent ? (
            <div className="export-warning">
              <strong>Points à vérifier</strong>
              <ul>
                {!!preflight.warnings.faces && (
                  <li>{preflight.warnings.faces} visage(s) rogné(s)</li>
                )}
                {!!preflight.warnings.margins && (
                  <li>{preflight.warnings.margins} marge(s) rognée(s)</li>
                )}
                {!!preflight.warnings.unverified && (
                  <li>{preflight.warnings.unverified} photo(s) non analysée(s)</li>
                )}
                {!!preflight.warnings.upscaled && (
                  <li>
                    {preflight.warnings.upscaled} photo(s) agrandie(s), jusqu’à ×
                    {preflight.warnings.maxUpscale.toFixed(2)}
                  </li>
                )}
              </ul>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={accept}
                  onChange={(e) => setAccept(e.target.checked)}
                />{" "}
                Autoriser les avertissements affichés pour cet export.
              </label>
            </div>
          ) : (
            <p className="subtle">
              Aucun problème de cadrage détecté ni agrandissement nécessaire.
            </p>
          )}
        </fieldset>
        <button
          className="primary"
          disabled={busy || !selected.length || !preflight || (needsConsent && !accept)}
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
