import React, { useEffect, useState } from "react";
import SessionReview from "./SessionReview.jsx";
import { stamp } from "./HomeObservatory.jsx";
import { profiles } from "./thresholds.js";

const labels = {
  active: "En curso",
  paused: "Pausada",
  complete: "Completada",
  finished: "Finalizada anticipadamente",
};
const name = (id) => `Sesión ${String(id).padStart(3, "0")}`;

export default function CollectionPanel({
  collection,
  canManage,
  onShowHistory,
  connection,
  api,
}) {
  const [selectedId, setSelectedId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preset, setPreset] = useState("100");
  const [custom, setCustom] = useState("");
  const [review, setReview] = useState(null);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 4000);
    return () => clearTimeout(timer);
  }, [notice]);
  const sessions = collection?.sessions ?? [];
  const active = sessions.find((session) => session.status === "active");
  const selected =
    sessions.find((session) => session.id === selectedId) ??
    active ??
    sessions[0];
  const limit = selected?.target ?? collection?.limit ?? 100;
  const position = sessions.findIndex(({ id }) => id === selected?.id);
  const end = selected?.status === "active" ? Date.now() : Date.parse(selected?.endedAt || selected?.pausedAt);
  const calendarMs = end - Date.parse(selected?.createdAt);
  const activeMs = Number.isFinite(selected?.activeMs)
    ? selected.activeMs + (selected.activeSince ? Math.max(0, Date.now() - Date.parse(selected.activeSince)) : 0)
    : null;
  const elapsed = (ms) => ms === null || !Number.isFinite(ms) || ms < 0 ? "Sin registro" :
    `${Math.floor(ms / 3600000)} h ${Math.floor(ms / 60000) % 60} min ${Math.floor(ms / 1000) % 60} s`;

  async function action(route, body = {}) {
    setBusy(true);
    setError("");
    try {
      const result = await api(`collection/${route}`, body);
      setSelectedId(result.id);
      setNotice(
        {
          start: "Recolección iniciada",
          pause: "Sesión pausada",
          resume: "Recolección reanudada",
          finish: "Sesión finalizada",
        }[route.split("/").at(-1)] || "Sesión actualizada",
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="panel collection-panel"
      aria-labelledby="collection-title"
    >
      <div className="section-title">
        <div>
          <h2 id="collection-title">Recolección de mediciones LoRa</h2>
          <p>
            {connection}
            {active ? ` · ${name(active.id)} en curso` : ""}
          </p>
        </div>
      </div>
      {canManage && (
        <details>
          <summary>Nueva sesión de recolección</summary>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const fields = Object.fromEntries(
                new FormData(event.currentTarget),
              );
              action("start", {
                ...fields,
                target: Number(preset === "custom" ? custom : preset),
                intervalSeconds: Number(fields.intervalSeconds),
                depth: fields.depth === "" ? null : Number(fields.depth),
              });
            }}
          >
            <div className="field-grid">
              <label>
                Cantidad objetivo
                <select
                  value={preset}
                  onChange={(event) => setPreset(event.target.value)}
                >
                  {[25, 50, 100, 200, 400, 500, 1000, 2000].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                  <option value="custom">Personalizada</option>
                </select>
              </label>
              {preset === "custom" && (
                <label>
                  Cantidad personalizada
                  <input
                    required
                    type="number"
                    min="1"
                    max={collection?.max ?? 10000}
                    step="1"
                    value={custom}
                    onChange={(event) => setCustom(event.target.value)}
                  />
                </label>
              )}
              <label>
                Intervalo mínimo (s)
                <input name="intervalSeconds" type="number" min="0" max="86400" defaultValue="0" />
              </label>
              <label>
                Fuente de OD de referencia
                <select name="referenceSource" defaultValue="sonda">
                  <option value="sonda">Sonda de referencia</option>
                  <option value="csv">CSV de OD medido</option>
                  <option value="sensor_futuro" disabled>Sensor físico (integración futura)</option>
                </select>
              </label>
              <label>
                Nombre
                <input name="name" maxLength={120} />
              </label>
              <label>
                Lugar de muestreo
                <input name="location" maxLength={120} />
              </label>
              <label>
                Profundidad (m)
                <input
                  name="depth"
                  type="number"
                  min="0"
                  max="11000"
                  step="any"
                />
              </label>
              <label>
                Tipo de ecosistema
                <select name="ecosystem">
                  <option value="">Sin especificar</option>
                  {Object.entries(profiles).map(([key, entry]) => (
                    <option key={key} value={key}>
                      {entry.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              Observaciones
              <textarea name="notes" maxLength={1000} />
            </label>
            <button
              className="primary"
              disabled={!collection || busy || !!active}
            >
              Iniciar recolección
            </button>
          </form>
        </details>
      )}
      {selected && (
        <>
          <div className="monitor-session-select">
            <button type="button" aria-label="Sesión anterior" disabled={position <= 0} onClick={() => setSelectedId(sessions[position - 1].id)}>←</button>
            <label>Sesión<select value={selected.id} onChange={(event) => { setSelectedId(Number(event.target.value)); setError(""); }}>
              {sessions.map((session) => <option key={session.id} value={session.id}>{session.name || name(session.id)} · {labels[session.status]}</option>)}
            </select></label>
            <button type="button" aria-label="Sesión siguiente" disabled={position >= sessions.length - 1} onClick={() => setSelectedId(sessions[position + 1].id)}>→</button>
          </div>
          <div className="observatory-heading"><h3>{selected.name || name(selected.id)}</h3></div>
          <p>Creada el {stamp(selected.createdAt)}{selected.location && ` · ${selected.location}`}</p>
          <dl className="monitor-session-metrics">{[
            ["Válidas / objetivo", `${selected.count} / ${limit}`], ["Estado", labels[selected.status]], ["Descartadas", selected.discarded ?? 0],
            ["Progreso", `${Math.floor(selected.count * 100 / limit)} %`],
            ["Última adquisición", selected.lastSample ? stamp(selected.lastSample) : "Pendiente"],
            ["Duración activa", elapsed(activeMs)], ["Duración calendario", elapsed(calendarMs)],
            ["Pausa acumulada", elapsed(activeMs === null ? null : Math.max(0, calendarMs - activeMs))],
          ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
          {(selected.notes || selected.ecosystem || selected.depth != null) && <details><summary>Contexto de muestreo</summary>
            <p>{profiles[selected.ecosystem]?.name || selected.ecosystem} {selected.depth != null && ` · ${selected.depth} m`}</p><p>{selected.notes}</p></details>}
          <progress
            aria-label="Mediciones registradas"
            value={selected.count}
            max={limit}
          />
          <div className="collection-actions">
            {canManage && selected.status === "active" && (
              <button
                disabled={busy}
                onClick={() => action(`${selected.id}/pause`)}
              >
                Pausar sesión
              </button>
            )}
            {canManage && selected.status === "paused" && (
              <button
                disabled={busy || !!active}
                onClick={() => action(`${selected.id}/resume`)}
              >
                Reanudar sesión
              </button>
            )}
            <button type="button" onClick={() => onShowHistory(selected.id)}>
              Ver mediciones
            </button>
            <details><summary>Exportación y otras acciones</summary>
            {canManage && ["active", "paused"].includes(selected.status) && (
              <button
                disabled={busy}
                onClick={() => {
                  if (
                    window.confirm(
                      "¿Finalizar la sesión y conservar las mediciones registradas?",
                    )
                  )
                    action(`${selected.id}/finish`);
                }}
              >
                Finalizar sesión
              </button>
            )}
            {canManage ? (
              <a
                className="collection-download"
                href={`/api/collection/${selected.id}/export.csv`}
                download
              >
                Descargar CSV{selected.status === "active" ? " parcial" : ""}
              </a>
            ) : (
              <button type="button" disabled>
                Descargar CSV
              </button>
            )}
            {selected.count > 0 && (
              <button
                onClick={() => setReview({ id: selected.id, mode: "report" })}
              >
                Reporte PDF
              </button>
            )}
            <a href="#entrenamiento">Registrar OD de referencia</a>
            </details>
            {selected.count > 0 && !["active"].includes(selected.status) && (
              <details><summary>Herramientas avanzadas</summary><p>Demostración con registros guardados.</p>
              <button
                disabled={!connection.includes("desconectado")}
                onClick={() => setReview({ id: selected.id, mode: "demo" })}
              >
                Modo demostración
              </button></details>
            )}
          </div>
          {!canManage && (
            <small>
              Inicia sesión como administrador u operador para descargar el CSV.
            </small>
          )}
        </>
      )}
      {!selected && <p>Aún no hay sesiones de adquisición. Usa Nueva sesión para crear una.</p>}
      {review && (
        <SessionReview
          api={api}
          {...review}
          disconnected={connection.includes("desconectado")}
          onClose={() => setReview(null)}
        />
      )}
      {(error || collection?.error) && (
        <p role="alert">{error || collection.error}</p>
      )}
      {notice && (
        <div className="operation-toast" role="status">
          {notice}
        </div>
      )}
    </section>
  );
}
