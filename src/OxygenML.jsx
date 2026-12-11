import React, { useEffect, useState } from "react";
import { saveMonitorCsv, stamp, VariableArrows } from "./HomeObservatory.jsx";
import { exportOxygenJson } from "./HomeExport.jsx";
import { salinityFromSpecificConductance } from "./oxygen-conductance.js";

const hach = [
  { key: "laboratorio_hach@v3", name: "CatBoost Hach v3", version: "v3", mode: "v3" },
  { key: "laboratorio_hach@v3_calibrado", name: "CatBoost Hach v3 calibrado", version: "v3_calibrado", mode: "v3_calibrado" },
].map((model) => ({ ...model, environment: "Laboratorio Hach", enabled: true, status: "experimental",
  conductivity: "Conductividad anotada del protocolo Hach", source: "Dataset de laboratorio Hach", features: ["temperature", "ph", "conductivity", "pressure"] }));
const fields = [
  ["temperature", "temperatura_c", "Temperatura (°C)"],
  ["ph", "ph", "pH"],
  ["conductivity", "conductividad_ms_cm", "Conductividad (mS/cm)"],
  ["pressure", "presion_hpa", "Presión atmosférica (hPa)"],
];
const status = { experimental: "Experimental", evaluated: "Evaluado históricamente", operational: "Validación operativa" };
const fixed = (number) => Number.isFinite(number) ? number.toFixed(2) : "Sin dato";
const ecLabel = { specific_25c: "EC específica a 25 °C", device_provisional: "EC provisional del dispositivo" };
const environmental = (value) => value > 0 && value < .01 ? "<0,01" : fixed(value);
function readingTime(value) {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2}(?:\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})?$/.exec(value || "");
  if (!match) return null;
  const calendar = new Date(match[1] + "T00:00:00Z");
  if (!Number.isFinite(+calendar) || calendar.toISOString().slice(0, 10) !== match[1] || match[2] >= "24:00") return null;
  const time = Date.parse(match[3] ? value : value + "-05:00");
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}
const number = (value) => value == null || String(value).trim() === "" ? null : Number(value);
function EcKind({ value, onChange, readOnly }) {
  return <label>Procedencia de la conductividad<select value={value} onChange={(event) => onChange(event.target.value)} disabled={readOnly}>

      <option value="device_provisional">Provisional del dispositivo</option>
      <option value="specific_25c">Específica a 25 °C · verificada</option>
  </select></label>;
}

async function predictAdaptive(api, row, conductivity) {
  return api("adaptive/predict", { rows: [fields.map(([key]) => row[key] ?? null)], conductivity, at: row.at });
}
const laboratoryRow = (row) => Object.fromEntries(fields.map(([key, column]) => [column, row[key]]));
const identified = (row, model, candidate, conductivity, origin) => ({
  ...row, model: model.name, version: model.version, conductivityType: conductivity, origin,
  od: candidate?.predictionMgL, similarity: candidate?.compatibility, outside: candidate?.ood,
  evidence: status[model.status] || model.status,
});

function Bars({ title, rows, field, unit, maximum }) {
  return <section><h3>{title}</h3><ul className="od-bars">
    {rows.map((row) => <li key={row.key}><span>{row.name}{row.recommended && <small> · Recomendado</small>}</span>
      {Number.isFinite(row[field]) ? <><meter min="0" max={maximum} value={row[field]} title={(field === "compatibility" ? environmental(row[field]) : fixed(row[field])) + " " + unit} aria-label={row.name + " · " + title} /><b>{field === "compatibility" ? environmental(row[field]) : fixed(row[field])} {unit}</b></> : <small>{row.conductivity === "specific_25c" ? "Requiere EC a 25 °C" : "Sin resultado"}</small>}
    </li>)}
  </ul></section>;
}

export function ModelComparison({ api, catalog, onCatalog, retry, canManage, rows, operational, selection, choose }) {
  const models = [...(catalog?.models || []), ...hach];
  const [active, setActive] = useState(selection);
  const [reading, setReading] = useState("");
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const observations = rows.filter((row) => [row.temperature, row.ph, row.conductivity].every(Number.isFinite)).slice(-200).reverse();
  const selected = observations.find((row) => row.at === reading) || observations[0];
  const preferred = active === "auto" ? result?.recommended || operational?.key : active;
  const index = Math.max(0, models.findIndex((model) => model.key === preferred));
  const model = models[index];
  const candidate = result?.ranking?.find((item) => item.key === model.key);
  function browse(key) { setActive(key); choose(key); }
  async function update(body) {
    setBusy(true); setError("");
    try { onCatalog(await api("adaptive/models", body)); setResult(null); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  async function compare() {
    setError(""); setResult(null); setBusy(true);
    try {
      const adaptive = await predictAdaptive(api, selected, "device_provisional");
      setReading(selected.at);
      setResult({ ...adaptive, at: selected.at, calculatedAt: new Date().toISOString() });
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  const compared = models.map((item) => ({ ...item, ...result?.ranking?.find((candidate) => candidate.key === item.key), recommended: item.key === result?.recommended }));
  return <div className="home-dashboard od-ml">
    <section className="od-workbench">
      <div className="observatory-heading"><h2>Modelos y comparación</h2><a href="#oxigeno">Estimar OD</a></div>
      <dl className="od-model-roles">
        <div><dt>Operativo en la lectura actual</dt><dd>{operational?.name || "Sin ejecución confirmada"}</dd></div>
        <div><dt>Exploración local</dt><dd>{model.name}</dd></div>
        <div><dt>Recomendado para la lectura comparada</dt><dd>{models.find(({ key }) => key === result?.recommended)?.name || "Sin recomendación respaldada"}</dd></div>
      </dl>
      {catalog?.error ? <p role="status">Catálogo adaptativo no disponible. <button onClick={retry}>Reintentar</button></p>
        : !catalog && <p role="status">Esperando el catálogo adaptativo del servidor…</p>}
      {catalog?.errors?.map((message) => <p key={message}>{message}</p>)}
      {error && <p role="alert">{error}</p>}
      <div className="od-split">
        <div className="od-controls">
          <label>Explorar catálogo<select value={active === "auto" ? "auto" : model.key} onChange={(event) => browse(event.target.value)}>
            <option value="auto">Automático · recomendación u operativo</option>
            {models.map((entry) => <option key={entry.key} value={entry.key}>{entry.name} · {entry.version}{!entry.enabled && " · Deshabilitado"}</option>)}
          </select></label>
          <div className="od-switch"><VariableArrows options={models} value={model.key} onChange={browse} /><span>{index + 1} / {models.length}</span></div>
          <label>Lectura registrada · hora de Lima<select disabled={!selected || busy} value={selected?.at || ""} onChange={(event) => { setReading(event.target.value); setResult(null); }}>
            {!selected && <option value="">Sin lecturas disponibles</option>}
            {observations.map((row) => <option key={row.at} value={row.at}>{stamp(row.at)} · {fixed(row.temperature)} °C · pH {fixed(row.ph)}</option>)}
          </select></label>
          {selected && <p className="home-meta">Archivo de observaciones · EC provisional {fixed(selected.conductivity)} mS/cm · presión {fixed(selected.pressure)} hPa{Number.isFinite(selected.od_estimado_mg_l) && <> · OD estimado almacenado {fixed(selected.od_estimado_mg_l)} mg/L</>}</p>}
          <button className="primary" disabled={!selected || busy || !catalog?.models} onClick={compare}>{busy ? "Procesando…" : "Comparar modelos con esta lectura"}</button>
        </div>
        <section className="od-result">
          <p className="od-result-label">{model.environment} · {model.enabled ? "Disponible" : "Deshabilitado"}</p>
          <h3>{model.name} · {model.version}</h3>
          <p>{model.source}</p>
          <p>{status[model.status]} · {ecLabel[model.conductivity] || model.conductivity || "EC sin especificar"}</p>
          {model.validation && <p>{model.validation}</p>}
          {model.trainedAt && <p>Entrenamiento · {model.trainedAt}</p>}
          {result && <p>OD estimado · {fixed(candidate?.predictionMgL)}{Number.isFinite(candidate?.predictionMgL) && " mg/L"}
            {candidate?.ood && " · Fuera del perfil ambiental"}{Number.isFinite(candidate?.compatibility) && <> · Similitud ambiental {environmental(candidate.compatibility)} %</>}</p>}
          {result && !candidate && model.conductivity === "specific_25c" && <p>Incompatible con esta lectura · requiere EC específica a 25 °C.</p>}
          <p><a href="#validacion">Consultar métricas de validación científica</a></p>
          {canManage && !model.mode && <details><summary>Administración del motor</summary>
            <label>Modelo activo en el servidor<select disabled={busy} value={catalog?.manual || ""} onChange={(event) => update({ action: "select", key: event.target.value || null })}>
              <option value="">Automático</option>{models.filter((item) => item.enabled && !item.mode).map((item) => <option key={item.key} value={item.key}>{item.name}</option>)}
            </select></label>
            <button disabled={busy} onClick={() => update({ action: model.enabled ? "disable" : "enable", key: model.key })}>{model.enabled ? "Desactivar modelo" : "Activar modelo"}</button>
          </details>}
        </section>
      </div>
    </section>
    {result && <section className="od-workbench"><h2>Resultados sobre una misma lectura</h2>
      <p>Observación {stamp(result.at)} · Archivo · Nueva inferencia {stamp(result.calculatedAt)} · EC provisional. Los modelos de laboratorio requieren entradas anotadas y se ejecutan en Estimar OD.</p>
      {result.warning && <p role="status">{result.warning}</p>}
      <div className="od-scenarios">
        <Bars title="OD estimado" rows={compared} field="predictionMgL" unit="mg/L" maximum={Math.max(1, ...compared.map((item) => item.predictionMgL ?? 0))} />
        <Bars title="Similitud ambiental" rows={compared} field="compatibility" unit="%" maximum={100} />
      </div>
    </section>}
  </div>;
}

function parseCsv(text) {
  const lines = text.replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  const delimiter = lines[0]?.includes(";") ? ";" : ",";
  const separator = delimiter === ";" ? /;(?=(?:[^"]*"[^"]*")*[^"]*$)/ : /,(?=(?:[^"]*"[^"]*")*[^"]*$)/;
  const split = (line) => line.split(separator)
    .map((cell) => cell.trim().replace(/^"(.*)"$/, "$1").replaceAll('""', '"'));
  const columns = split(lines.shift() || "");
  if (["temperatura_c", "ph", "conductividad_ms_cm", "at"].some((key) => !columns.includes(key))) {
    throw new Error("El CSV requiere temperatura_c, ph, conductividad_ms_cm y at.");
  }
  if (!lines.length || lines.length > 500) throw new Error("El CSV debe contener entre 1 y 500 filas.");
  return lines.map((line, index) => {
    const values = split(line);
    const input = Object.fromEntries(columns.map((key, column) => [key, values[column]]));
    return { line: index + 2, at: readingTime(input.at), probe: number(input.od_mg_l),
      malformed: columns.length !== values.length, ...Object.fromEntries(fields.map(([key, column]) => [key, number(input[column])])) };
  });
}

function issue(row, model, kind) {
  if (!model.mode && model.conductivity && model.conductivity !== kind) return "El modelo requiere " + (ecLabel[model.conductivity] || model.conductivity);
  if (row.malformed) return "Número de columnas incorrecto";
  if (!row.at) return "Fecha de observación inválida";
  for (const [index, [key, , label]] of fields.entries()) {
    const value = row[key];
    if (value == null && index === 3 && model.features?.length !== 4) continue;
    if (!Number.isFinite(value)) return "Revisar " + label;
  }
  if (row.temperature < -55 || row.temperature > 125 || row.ph < 0 || row.ph > 14 || row.conductivity < 0 ||
      (row.pressure != null && (row.pressure < .01 || row.pressure > 2000))) return "Valores físicos inválidos";
  if (model.mode && (row.temperature < 0 || row.temperature > 40 || row.conductivity > 59.118 ||
      row.pressure < 507 || row.pressure > 1114 ||
      salinityFromSpecificConductance(row.conductivity) > 40)) return "Entradas fuera del dominio del modelo Hach";
  if (row.probe != null && (!Number.isFinite(row.probe) || row.probe < 0)) return "Revisar el OD de sonda";
  return "";
}

function ResultTable({ rows, preview = false }) {
  return <div className="observatory-table" tabIndex={0}><table>
    <thead><tr>{["Fila", "Hora de Lima", "°C", "pH", "EC (mS/cm)", "hPa", preview ? "Validación" : "OD estimado (mg/L)", ...(preview ? [] : ["Sonda (mg/L)", "Evidencia y estado"])].map((title) => <th key={title} scope="col">{title}</th>)}</tr></thead>
    <tbody>{rows.map((row) => <tr key={row.line}><th scope="row">{row.line}</th><td>{row.at ? stamp(row.at) : "Sin dato"}</td>
      <td>{fixed(row.temperature)}</td><td>{fixed(row.ph)}</td><td>{fixed(row.conductivity)}</td><td>{fixed(row.pressure)}</td>
      {preview ? <td>{row.error || "Lista"}</td> : <><td>{fixed(row.od)}</td><td>{fixed(row.probe)}</td><td>{row.error || [row.evidence, row.outside && "Extrapolación"].filter(Boolean).join(" · ")}</td></>}
    </tr>)}</tbody>
  </table></div>;
}

export function EstimateOxygen({ api, catalog, last, latest, receiving }) {
  const models = [...hach, ...(catalog?.models || []).filter((item) => item.enabled)];
  const [key, setKey] = useState(hach[1].key);
  const model = models.find((item) => item.key === key) || hach[1];
  const [mode, setMode] = useState("manual");
  const [manual, setManual] = useState({});
  const [sampleOrigin, setSampleOrigin] = useState("manual");
  const [kind, setKind] = useState("device_provisional");
  const [hachConfirmed, setHachConfirmed] = useState(false);
  const [csv, setCsv] = useState([]);
  const [file, setFile] = useState("");
  const [results, setResults] = useState([]);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState("all");
  const [page, setPage] = useState(0);
  const [manifest, setManifest] = useState(null);
  useEffect(() => {
    let active = true;
    api("laboratory/models").then((value) => { if (active) setManifest(value); }).catch(() => {});
    return () => { active = false; };
  }, [api]);
  const reset = () => { setResults([]); setNote(""); setError(""); setPage(0); };
  const updateManual = (key, value) => { setManual((old) => ({ ...old, [key]: value })); reset(); };
  const annotated = model.mode ? "hach" : mode === "live" ? "device_provisional" : kind;
  const stationReading = receiving && last?.at ? last : latest;
  const draft = mode === "csv" ? csv : mode === "live" ? (stationReading?.at ? [{ ...stationReading, line: 1 }] : []) : [{
    ...Object.fromEntries(fields.map(([key]) => [key, number(manual[key])])),
    at: readingTime(manual.at), probe: number(manual.probe), line: 1,
  }];
  const verified = draft.map((row) => ({ ...row, error: issue(row, model, annotated) }));
  const ready = verified.filter((row) => !row.error);
  async function calculate(event) {
    event.preventDefault(); reset();
    if (!ready.length) { setError(verified[0]?.error || "No hay lecturas disponibles."); return; }
    if (model.mode && !hachConfirmed) { setError("Confirma la procedencia de la conductividad para el protocolo Hach."); return; }
    if (!model.mode && ready.length > 60) { setError("El lote adaptativo admite hasta 60 filas válidas por ejecución."); return; }
    const origin = mode === "live" ? (receiving ? "en_vivo" : "archivo") : mode === "csv" ? "archivo" : sampleOrigin;
    setBusy(true);
    try {
      const byLine = new Map();
      if (model.mode) {
        const batch = await api("laboratory/predict", { mode: model.mode, rows: ready.map(laboratoryRow), origin });
        setNote([batch.physicalAssumptions, batch.evidence?.limitations].filter(Boolean).join(" "));
        ready.forEach((row, index) => {
          const prediction = batch.predictions[index];
          byLine.set(row.line, { ...identified(row, { ...model, version: batch.version }, {
            ...prediction, ood: Boolean(prediction?.outsideLocalRanges?.length),
          }, annotated, origin), evidence: prediction?.status || status[model.status], laboratory: prediction, physicalAssumptions: batch.physicalAssumptions });
        });
      } else {
        for (const row of ready) {
          try {
            const response = await predictAdaptive(api, row, annotated);
            const candidate = response.ranking?.find((item) => item.key === model.key);
            byLine.set(row.line, { ...identified(row, model, candidate, annotated, origin),
              error: !Number.isFinite(candidate?.predictionMgL) ? response.warning || "Modelo sin predicción para esta EC o estas entradas" : "" });
          } catch (err) { byLine.set(row.line, { ...identified(row, model, null, annotated, origin), error: err.message }); }
        }
      }
      setResults(verified.map((row) => ({ calculatedAt: new Date().toISOString(), ...(byLine.get(row.line) || { ...identified(row, model, null, annotated, origin), error: row.error }) })));
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  const list = results.length ? results : verified;
  const filtered = list.filter((row) => filter === "all" || (filter === "valid" ? !row.error : row.error));
  const viewPage = Math.min(page, Math.max(0, Math.ceil(filtered.length / 10) - 1));
  const result = results[0];
  return <div className="home-dashboard od-ml"><section className="od-workbench">
    <div className="observatory-heading"><h2>Estimar oxígeno disuelto</h2><a href="#modelos">Modelos y comparación</a></div>
    <div className="od-switch" role="group" aria-label="Fuente de estimación">
      {[["live", "Lectura de boya"], ["manual", "Entrada manual"], ["csv", "Archivo CSV"]].map(([id, name]) =>
        <button key={id} type="button" disabled={busy} aria-pressed={mode === id} onClick={() => { setMode(id); setHachConfirmed(false); reset(); }}>{name}</button>)}
    </div>
    <form onSubmit={calculate}>
      <fieldset className="od-fieldset" disabled={busy}>
        <div className="od-scenarios">
          <label>Modelo de estimación<select value={model.key} onChange={(event) => { setKey(event.target.value); setHachConfirmed(false); reset(); }}>
            {models.map((item) => <option key={item.key} value={item.key}>{item.name} · {item.version}</option>)}
          </select></label>
          {!model.mode && <EcKind readOnly={mode === "live"} value={mode === "live" ? "device_provisional" : kind} onChange={(value) => { if (mode !== "live") { setKind(value); reset(); } }} />}
        </div>
        {model.mode && <label className="od-check"><input type="checkbox" checked={hachConfirmed} onChange={(event) => { setHachConfirmed(event.target.checked); reset(); }} /> Usar estas entradas como conductividad anotada según el protocolo Hach · supuesto exploratorio</label>}
        {model.mode && manifest?.version && <p className="home-meta">Paquete Hach · {manifest.version}</p>}
        {!model.mode && mode === "live" && <p className="home-meta">La lectura en vivo conserva la clasificación de EC provisional.</p>}
        {mode === "live" && <p role="status">{draft.length ? [receiving ? "En tiempo real" : "Última lectura registrada", stamp(stationReading.at), ...fields.map(([key, , label]) => label + " " + fixed(stationReading[key]))].join(" · ") : "Esperando una lectura vigente de la boya."}</p>}
        {mode === "live" && verified[0]?.error && <p role="status">{verified[0].error}</p>}
        {mode === "manual" && <div className="od-estimate-fields">
          <label>Procedencia de la muestra<select value={sampleOrigin} onChange={(event) => { setSampleOrigin(event.target.value); reset(); }}>
            <option value="manual">Muestra ingresada manualmente</option><option value="simulacion">Escenario hipotético</option>
          </select></label>
          {fields.map(([field, , label], index) => <label key={field}>{label}{index === 3 && model.features?.length !== 4 ? " · opcional" : ""}
            <input type="number" step="any" value={manual[field] ?? ""} required={index < 3 || model.features?.length === 4} onChange={(event) => updateManual(field, event.target.value)} />
          </label>)}
          <label>Fecha y hora de la muestra · Lima<input type="datetime-local" required value={manual.at ?? ""} onChange={(event) => updateManual("at", event.target.value)} /></label>
          <label>OD de sonda en la misma muestra (mg/L) · opcional<input type="number" min="0" step="any" value={manual.probe ?? ""} onChange={(event) => updateManual("probe", event.target.value)} /></label>
        </div>}
        {mode === "csv" && <>
          <p className="home-meta">Columnas <code>temperatura_c,ph,conductividad_ms_cm,presion_hpa,at,od_mg_l</code>. Fecha ISO 8601 o fecha y hora local de Lima. OD de sonda opcional. Hasta 500 filas Hach o 60 válidas por lote adaptativo.</p>
          <label>Cargar CSV<input type="file" accept=".csv,text/csv" onChange={async (event) => {
            const source = event.target.files[0];
            reset(); setCsv([]); setFile(source?.name || ""); setFilter("all");
            if (!source) return;
            try { if (source.size > 150000) throw new Error("Selecciona un CSV de hasta 150 kB."); setCsv(parseCsv(await source.text())); }
            catch (err) { setError(err.message); }
          }} /></label>
          {file && <p className="home-meta">{file} · {ready.length} válidas de {verified.length}</p>}
        </>}
        <button className="primary" disabled={busy || (mode !== "manual" && !ready.length)}>{busy ? "Calculando…" : mode === "csv" ? "Estimar OD del lote" : "Estimar OD"}</button>
      </fieldset>
    </form>
    {error && <p role="alert">{error}</p>}
    {mode !== "csv" && result && <section className="od-result" aria-live="polite">
      <p className="od-result-label">OD estimado mediante Machine Learning</p>
      <div className="od-number">{fixed(result.od)} {Number.isFinite(result.od) && <small>mg/L</small>}</div>
      <p>{result.model} · {result.version} · {result.evidence}{result.outside && " · Extrapolación"}</p>
      <p>{result.origin.replaceAll("_", " ")} · observación {stamp(result.at)} · cálculo {stamp(result.calculatedAt)}</p>
      <p>Conductividad · {result.conductivityType === "hach" ? "anotada, protocolo Hach" : result.conductivityType === "specific_25c" ? "específica a 25 °C" : "provisional"}</p>
      <p>{fields.map(([field, , label]) => label + " " + fixed(result[field])).join(" · ")}</p>
      {Number.isFinite(result.similarity) && <p>Similitud ambiental · {environmental(result.similarity)} %</p>}
      {Number.isFinite(result.probe) && <p>OD de sonda · {fixed(result.probe)} mg/L{Number.isFinite(result.od) && <> · Diferencia absoluta {fixed(Math.abs(result.od - result.probe))} mg/L</>}</p>}
      {result.error && <p role="status">{result.error}</p>}
      {result.laboratory && <details><summary>Supuestos del modelo Hach y exportación</summary>
        <p>Equilibrio interno con proxy · {fixed(result.laboratory.equilibriumProxyMgL)} mg/L. Escenario interno de agua dulce · {fixed(result.laboratory.freshwaterScenarioMgL)} mg/L.</p>
        <p>{result.physicalAssumptions}</p>
        <button type="button" onClick={() => exportOxygenJson("od_laboratorio", result)}>Exportar cálculo en JSON</button>
      </details>}
    </section>}
    {note && <p className="home-meta">{note}</p>}
    {mode === "csv" && list.length > 0 && <section className="od-result">
      <div className="observatory-heading"><h3>{results.length ? "Resultados" : "Vista previa del CSV"}</h3>
        <label>Filtrar filas<select value={filter} onChange={(event) => { setFilter(event.target.value); setPage(0); }}>
          <option value="all">Todas</option><option value="valid">Sin errores</option><option value="invalid">Con errores</option>
        </select></label>
      </div>
      <ResultTable rows={filtered.slice(viewPage * 10, viewPage * 10 + 10)} preview={!results.length} />
      <div className="od-switch" aria-label="Paginación CSV"><button disabled={viewPage === 0} onClick={() => setPage(viewPage - 1)}>Anterior</button>
        <span>{viewPage + 1} / {Math.max(1, Math.ceil(filtered.length / 10))}</span>
        <button disabled={(viewPage + 1) * 10 >= filtered.length} onClick={() => setPage(viewPage + 1)}>Siguiente</button></div>
      {results.length > 0 && <button onClick={() => saveMonitorCsv("estimaciones-od.csv", [
        ["fila", "observacion_iso", "calculo_iso", "modelo", "version", "origen", "tipo_ec", ...fields.map(([, column]) => column), "od_estimado_mg_l", "od_sonda_mg_l", "similitud_ambiental", "extrapolacion", "evidencia", "error"],
        ...results.map((row) => [row.line, row.at, row.calculatedAt, row.model, row.version, row.origin, row.conductivityType,
          ...fields.map(([field]) => row[field]), row.od, row.probe, row.similarity, row.outside, row.evidence, row.error]),
      ])}>Exportar todos los resultados</button>}
    </section>}
    <p className="home-meta"><a href="#validacion">Validación científica</a> · <a href="#evolucion">Evolución temporal en Monitoreo</a></p>
  </section></div>;
}
