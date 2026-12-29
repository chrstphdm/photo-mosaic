import { useEffect, useState } from "react";
type Status = {
  phase: string;
  message: string;
  authUrl?: string;
  pickerUrl?: string;
  ids: string[];
  selected: number;
  failed: number;
  duplicates: number;
};
export function GooglePanel({
  token,
  onComplete,
  onClose,
}: {
  token: string;
  onComplete: (ids: string[], message: string) => void;
  onClose: () => void;
}) {
  const [status, setStatus] = useState<Status>(),
    [error, setError] = useState("");
  useEffect(() => {
    let alive = true,
      started = false;
    const request = async (path: string, method = "GET") => {
      const r = await fetch("/api/google/" + path, {
        method,
        headers: {
          "X-Photo-Mosaic-Token": token,
          ...(method === "POST" ? { "Content-Type": "application/json" } : {}),
        },
        ...(method === "POST" ? { body: "{}" } : {}),
      });
      const data = await r.json();
      if (!r.ok) throw Error(data.message);
      return data as Status;
    };
    void request("start", "POST")
      .then((s) => {
        if (alive) {
          started = true;
          setStatus(s);
        }
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    const interval = setInterval(() => {
      if (!started) return;
      void request("status")
        .then((s) => {
          if (alive && s.phase !== "idle") setStatus(s);
        })
        .catch(() => {});
    }, 1000);
    return () => {
      alive = false;
      clearInterval(interval);
    };
  }, [token]);
  const terminal = status && ["done", "error", "cancelled"].includes(status.phase);
  const cancel = async () => {
    try {
      const r = await fetch("/api/google/cancel", {
        method: "POST",
        headers: { "X-Photo-Mosaic-Token": token, "Content-Type": "application/json" },
        body: "{}",
      });
      if (r.ok) setStatus(await r.json());
      else setError("Annulation impossible.");
    } catch {
      setError("Annulation impossible.");
    }
  };
  return (
    <section className="google-panel" aria-label="Importer Google Photos">
      <strong>Google Photos</strong>
      <p className="subtle">
        Sélection explicite ; les fichiers récupérés peuvent être recompressés par Google. Les
        albums partagés peuvent être absents.
      </p>
      <p role="status">{error || status?.message || "Préparation…"}</p>
      {status?.authUrl && !error && (
        <a className="button-link" href={status.authUrl} target="_blank" rel="noopener noreferrer">
          Se connecter à Google
        </a>
      )}
      {status?.pickerUrl && !error && (
        <a
          className="button-link"
          href={status.pickerUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          Choisir les photos
        </a>
      )}
      {terminal ? (
        <button className="primary" onClick={() => onComplete(status.ids, status.message)}>
          Revenir à l’atelier
        </button>
      ) : error && !status ? (
        <button onClick={onClose}>Fermer</button>
      ) : (
        <button onClick={() => void cancel()} disabled={!status}>
          Annuler l’import
        </button>
      )}
    </section>
  );
}
