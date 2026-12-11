import React, { useEffect, useState } from "react";

const format = (value) => value == null ? "—" : value.toFixed(3);
const validationLabel = { experimental: "Experimental", evaluated: "Evaluado históricamente", operational: "Operativo" };
const metricsLine = (metrics) => metrics?.independent
  ? `MAE ${format(metrics.mae)} mg/L · RMSE ${format(metrics.rmse)} mg/L · R² ${format(metrics.r2)}`
  : "Métricas de evaluación independiente no disponibles.";

export function AdaptiveReading({ result, compare = false }) {
  if (!result) return <p>En espera de una lectura completa.</p>;
  return <>
    {result.warning && <p role="status">{result.warning}</p>}
    <p>Ventana analizada de {result.window} lecturas. La semejanza estadística describe las condiciones registradas.</p>
    <p>Modelo recomendado {result.recommended || "Sin candidato suficientemente respaldado"}</p>
    {result.warning && <p><a href="#sesiones">Recolectar mediciones locales con una sonda de referencia</a></p>}
    {result.selected && <p>
      {result.selected.name} · {validationLabel[result.selected.status]} ·{" "}
      {result.selected.compatibility.toFixed(1)} % de similitud ·{" "}
      {result.predictionMgL == null ? "Predicción en espera de validación de EC" : `${format(result.predictionMgL)} mg/L estimados`}
      {result.selected.ood && " · Extrapolación"}
    </p>}
    {compare && result.ranking.length > 0 && <div className="table-scroll">
      <table>
        <thead><tr><th>Modelo</th><th>Compatibilidad</th><th>Representatividad</th><th>OD estimado (mg/L)</th><th>MAE histórico (mg/L)</th><th>MAE local histórico</th></tr></thead>
        <tbody>{result.ranking.map((model) => <tr key={model.key}>
          <td>{model.name} · {validationLabel[model.status]}</td><td>{model.compatibility.toFixed(1)} %</td>
          <td>{model.ood ? "Fuera de distribución" : "Dentro del perfil"}</td>
          <td>{format(model.predictionMgL)}</td><td>{format(model.globalMae)}</td>
          <td>{model.localMae == null ? "Error local no disponible" : `${format(model.localMae)} mg/L · n=${model.localCount}`}</td>
        </tr>)}</tbody>
      </table>
    </div>}
  </>;
}

export function TrainingPanel({ api, collection }) {
  const [sessionId, setSessionId] = useState("");
  const [data, setData] = useState(null);
  const [catalog, setCatalog] = useState([]);
  const [transfer, setTransfer] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const sessions = collection?.sessions ?? [];
  const session = sessions.find((item) => String(item.id) === sessionId) ?? sessions[0];
  const route = session ? `adaptive/campaigns/${session.id}` : null;
  useEffect(() => {
    let alive = true;
    api("adaptive/models").then(({ models }) => {
      if (alive) setCatalog(models.filter((model) =>
        ["rookery_bay", "jobos_bay"].includes(model.id) && model.features?.length === 3));
    }).catch((err) => { if (alive) setError(err.message); });
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    if (!route) return;
    let alive = true;
    async function poll() {
      try {
        const result = await api(route);
        if (alive) setData({ route, ...result });
      } catch (err) {
        if (alive) setError(err.message);
      }
    }
    poll();
    const timer = setInterval(poll, 2500);
    return () => { alive = false; clearInterval(timer); };
  }, [route]);
  const records = data?.route === route ? data.records : [];
  const job = data?.route === route ? data.job : null;
  const labeled = records.filter((row) => row.od_mg_l != null);
  const groups = new Set(labeled.map((row) => row.group)).size;
  const canTransfer = groups >= 15 && labeled.length > 0 && labeled.every((row) => row.ec_status === "specific_25c");
  async function submit(suffix, body) {
    setBusy(true);
    setError("");
    try {
      await api(`${route}/${suffix}`, body);
      setData({ route, ...await api(route) });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return <section className="panel workspace-section">
    <h2>Adaptación a nuevos ecosistemas</h2>
    <p><a href="#sesiones">Recolección de datos y campañas LoRa</a></p>
    {error && <p role="alert">{error}</p>}
    {session && <>
      <label>Dataset de campaña<select value={session.id} disabled={busy} onChange={(event) => {
        setSessionId(event.target.value);
        setTransfer("");
      }}>
        {sessions.map((item) => <option key={item.id} value={item.id}>{item.name || `Sesión ${item.id}`}</option>)}
      </select></label>
      <p role="status">{records.length} válidas · {session.discarded ?? 0} descartadas · {labeled.length} con OD medido · {records.length - labeled.length} pendientes · {groups} grupos</p>
      <p>Se requieren {session.target} capturas con OD de referencia y al menos diez grupos independientes.</p>
      {!!records.length && <>
        <details><summary>Registrar OD de referencia</summary>
          <form onSubmit={(event) => {
            event.preventDefault();
            const row = Object.fromEntries(new FormData(event.currentTarget));
            submit("reference", { row });
          }}>
            <div className="field-grid">
              <label>Captura<select name="capture_id">{records.map((row) => <option key={row.capture_id} value={row.capture_id}>
                {row.at}{row.od_mg_l != null ? ` · OD ${row.od_mg_l} mg/L` : ""}
              </option>)}</select></label>
              <label>OD medido (mg/L)<input name="od_mg_l" type="number" step="any" min="0" max="50" required /></label>
              <label>Fecha de sonda (ISO 8601 con zona)<input name="observed_at" placeholder="2026-11-29T10:00:00-05:00" required /></label>
              <label>Muestra física o sesión<input name="group" required maxLength="120" /></label>
            </div>
            <button disabled={busy}>Guardar OD de sonda</button>
          </form>
        </details>
        <details><summary>Importar OD de referencia desde CSV</summary>
          <form onSubmit={async (event) => {
            event.preventDefault();
            const file = new FormData(event.currentTarget).get("csv");
            if (!file.size || file.size > 900000) { setError("Selecciona un CSV de hasta 900 kB."); return; }
            await submit("reference", { csv: await file.text() });
          }}>
            <p>Columnas <code>capture_id,od_mg_l,observed_at,group</code></p>
            <button type="button" onClick={() => {
              const escape = (value) => {
                const raw = String(value ?? "");
                const text = /^[=+@-]/.test(raw.trimStart()) ? `'${raw}` : raw;
                return `"${text.replaceAll('"', '""')}"`;
              };
              const csv = ["capture_id,od_mg_l,observed_at,group", ...records.map((row) =>
                [row.capture_id, row.od_mg_l, row.observed_at || row.at, row.group].map(escape).join(","),
              )].join("\r\n");
              const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
              const link = document.createElement("a");
              link.href = url;
              link.download = `referencias-campana-${session.id}.csv`;
              link.click();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
            }}>Exportar referencias y capturas pendientes</button>
            <label>CSV de referencias<input name="csv" type="file" accept=".csv,text/csv" required /></label>
            <button disabled={busy}>Importar OD medido</button>
          </form>
        </details>
      </>}
      {catalog.length > 0 && <label>
        Estrategia de comparación
        <select value={canTransfer ? transfer : ""} disabled={busy || !canTransfer} onChange={(event) => setTransfer(event.target.value)}>
          <option value="">CatBoost local</option>
          {catalog.map((model) => <option key={model.key} value={model.key}>CatBoost local frente a adaptación de {model.name}</option>)}
        </select>
        {!canTransfer && <small>Transferencia NOAA disponible con EC específica verificada y 15 grupos como mínimo.</small>}
      </label>}
      <button className="primary" disabled={busy || job?.status === "running" || labeled.length < session.target || groups < 10}
        onClick={() => submit("train", { transfer: canTransfer ? transfer : "" })}>Entrenar modelo</button>
      {job?.status === "running" && <p role="status">Entrenamiento y evaluación en curso…</p>}
      {job?.status === "interrupted" && <p role="status">Entrenamiento interrumpido por el reinicio. Puedes volver a iniciarlo.</p>}
      {job?.status === "error" && <p role="alert">{job.result.message}</p>}
      {job?.status === "complete" && <p role="status">
        Modelo experimental guardado · {metricsLine(job.result.metrics)} · MAE de la mediana {format(job.result.metrics.medianBaselineMae)} mg/L.{" "}
        <a href="#modelos">Consultar modelos</a>
      </p>}
      {job?.result?.metrics?.transfer && <details>
        <summary>Comparación local y adaptación NOAA</summary>
        <p>Estrategia elegida en validación {job.result.metrics.transfer.selectedByValidation === "noaa_adaptation" ? "Adaptación NOAA" : "CatBoost local"}.</p>
        <ul>{job.result.metrics.transfer.candidates.map((candidate) => <li key={candidate.strategy}>
          {candidate.strategy === "noaa_adaptation" ? "Adaptación NOAA" : "CatBoost local"} · MAE validación{" "}
          {format(candidate.validationMae)} mg/L · {metricsLine({ independent: true, ...candidate.test })}
        </li>)}</ul>
      </details>}
    </>}
  </section>;
}
