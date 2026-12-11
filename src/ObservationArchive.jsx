import React, { useMemo, useState } from "react";
import { display, finite, sensors } from "./sensors.js";
import { stamp, useHomeHistory, saveMonitorCsv } from "./HomeObservatory.jsx";

const variables = [...sensors, { key: "od_estimado_mg_l", name: "OD estimado", unit: "mg/L" }];
import { Dialog } from "./Guidance.jsx";
const keyOf = (row) => row.recordId || `${row.at}:${row.packet ?? ""}`;

export default function ObservationArchive({ api, online, comparison }) {
  const [period, setPeriod] = useState(null);
  const [columns, setColumns] = useState(variables.map(({ key }) => key));
  const [search, setSearch] = useState("");
  const [order, setOrder] = useState("desc");
  const [size, setSize] = useState(25);
  const [page, setPage] = useState(0);
  const [checked, setChecked] = useState(new Set());
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState("");
  const [completeExport, setCompleteExport] = useState(false);
  const archive = useHomeHistory(api, online, period ? "custom" : "1h", period, true);
  const references = useMemo(() => new Map((comparison?.sessions || []).flatMap(({ samples }) =>
    (samples || []).filter(({ reference }) => finite(reference)).map((sample) => [sample.prediction?.id, sample]))), [comparison]);
  const probeByCapture = useMemo(() => new Map((archive.probeReferences || [])
    .map((sample) => [`${Date.parse(sample.at)}:${sample.packet ?? ""}`, sample])), [archive.probeReferences]);
  const referenceFor = (row) => references.get(row.recordId) ||
    probeByCapture.get(`${Date.parse(row.at)}:${row.packet ?? ""}`);
  const selectedReference = selected && referenceFor(selected);
  const filter = search.trim().toLowerCase();
  const entries = (period ? archive.rows || [] : archive.latest || []).filter((row) =>
    [row.at, row.recordId, row.packet, row.modelName, row.model].some((value) => String(value ?? "").toLowerCase().includes(filter)));
  const ordered = order === "desc" ? entries.toReversed() : entries;
  const currentPage = Math.min(page, Math.max(0, Math.ceil(entries.length / size) - 1));
  const visible = ordered.slice(currentPage * size, (currentPage + 1) * size);
  const metrics = variables.filter(({ key }) => columns.includes(key));
  const selectedRows = ordered.filter((row) => checked.has(keyOf(row)));
  const pageChecked = visible.length > 0 && visible.every((row) => checked.has(keyOf(row)));
  const exportQuery = new URLSearchParams({ q: filter, order });
  if (period) { exportQuery.set("start", period.start); exportQuery.set("end", period.end); }
  function resetSelection() { setPage(0); setChecked(new Set()); }
  function toggle(items, added) {
    setChecked((current) => {
      const next = new Set(current);
      for (const item of items) added ? next.add(keyOf(item)) : next.delete(keyOf(item));
      return next;
    });
  }
  function exportRows(items, label) {
    saveMonitorCsv(label, [["captura_utc", "registro", "paquete", ...variables.map((item) => `${item.name} ${item.unit}`.trim()), "modelo", "od_medido_mg_l"],
      ...items.map((row) => [row.at, row.recordId, row.packet, ...variables.map(({ key }) => row[key]), row.modelName, referenceFor(row)?.reference])]);
  }
  async function exportAll() {
    setError("");
    setCompleteExport(true);
    try {
      const response = await fetch(`/api/home/observations.csv?${exportQuery}`);
      if (!response.ok || !response.headers.get("content-disposition")?.includes(".csv")) {
        if (response.status === 404) throw new Error("La exportación completa requiere iniciar el servidor actualizado. Puedes exportar los resultados cargados.");
        throw new Error("El servidor no pudo exportar el archivo completo.");
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url; link.download = "yakutoring-registros-filtrados.csv"; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (failure) { setError(failure.message); }
    finally { setCompleteExport(false); }
  }
  return <section className="monitor-archive" aria-labelledby="archive-heading">
    <div className="observatory-heading"><h2 id="archive-heading">Registros persistentes</h2>
      <details className="monitor-column-menu"><summary>Columnas visibles</summary>
        {variables.map(({ key, name }) => <label key={key}><input type="checkbox" checked={columns.includes(key)}
          onChange={(event) => setColumns(event.target.checked ? [...columns, key] : columns.filter((item) => item !== key))} /> {name}</label>)}
      </details>
    </div>
    <form className="monitor-filters" onSubmit={(event) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const start = new Date(String(data.get("from")) + "T00:00:00-05:00");
      const last = new Date(String(data.get("to")) + "T00:00:00-05:00");
      if (!finite(+start) || !finite(+last) || start > last) return setError("Revisa las fechas en hora de Lima.");
      setError(""); resetSelection();
      setPeriod({ start: start.toISOString(), end: new Date(+last + 86400000).toISOString() });
    }}>
      <label>Buscar<input type="search" maxLength={120} value={search} onChange={(event) => { setSearch(event.target.value); resetSelection(); }} placeholder="Fecha ISO, paquete o modelo" /></label>
      <label>Desde<input name="from" type="date" required /></label>
      <label>Hasta<input name="to" type="date" required /></label>
      <button type="submit">Aplicar fechas</button>
      <button type="reset" onClick={() => { setPeriod(null); resetSelection(); setError(""); }}>Últimos guardados</button>
    </form>
    {error && <p role="alert">{error}</p>}
    {archive.loading && <p role="status">Consultando el archivo…</p>}
    {archive.error && <p role="status">El archivo no respondió. Se conservan los resultados disponibles.</p>}
    {(!period || archive.limited || archive.sampled) && <p className="home-meta">Vista acotada a los registros recuperados. La exportación completa consulta el archivo persistente con los filtros aplicados.</p>}
    <div className="monitor-table-tools">
      <label>Orden<select value={order} onChange={(event) => { setOrder(event.target.value); setPage(0); }}><option value="desc">Recientes primero</option><option value="asc">Antiguos primero</option></select></label>
      <label>Filas<select value={size} onChange={(event) => { setSize(Number(event.target.value)); setPage(0); }}>
        {[10, 25, 50].map((number) => <option key={number}>{number}</option>)}</select></label>
      <button type="button" disabled={!selectedRows.length} onClick={() => exportRows(selectedRows, "seleccion")}>CSV seleccionados ({selectedRows.length})</button>
      <button type="button" disabled={!online || completeExport} onClick={exportAll}>CSV completo filtrado</button>
      <button type="button" disabled={!entries.length} onClick={() => exportRows(ordered, "cargados")}>CSV cargados</button>
    </div>
    {entries.length > 0 && <div className="pagination monitor-pagination">
      <button type="button" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Anterior</button>
      <small>Página {currentPage + 1} de {Math.ceil(entries.length / size)} · {entries.length} registros</small>
      <button type="button" disabled={(currentPage + 1) * size >= entries.length} onClick={() => setPage(currentPage + 1)}>Siguiente</button>
    </div>}
    {visible.length ? <div className="monitor-table" tabIndex={0} aria-label="Tabla de observaciones">
      <table><thead><tr><th><input type="checkbox" checked={pageChecked} aria-label="Seleccionar página"
        onChange={(event) => toggle(visible, event.target.checked)} /></th><th>Captura · Lima</th><th>Paquete</th>
        {metrics.map(({ key, name, unit }) => <th scope="col" key={key}>{name} {unit}</th>)}<th>Detalle</th></tr></thead>
        <tbody>{visible.map((row) => <tr key={keyOf(row)}>
          <td><input type="checkbox" checked={checked.has(keyOf(row))} aria-label={`Seleccionar ${row.packet ?? stamp(row.at)}`}
            onChange={(event) => toggle([row], event.target.checked)} /></td>
          <td>{stamp(row.at)}</td><td>{row.packet ?? "—"}</td>
          {metrics.map(({ key }) => <td key={key}>{display(row[key], key)}</td>)}
          <td><button type="button" onClick={() => setSelected(row)}>Ver</button></td>
        </tr>)}</tbody>
      </table>
    </div> : !archive.loading && <p>Sin registros guardados para la selección.</p>}
    {selected && <Dialog title={`Observación · ${stamp(selected.at)}`} onClose={() => setSelected(null)}>
      <p>Registro {selected.recordId || "Sin identificador disponible"} · Paquete {selected.packet ?? "Sin secuencia"}</p>
      <dl className="observatory-facts">{sensors.map(({ key, name, unit }) => <div key={key}><dt>{name}</dt><dd>{display(selected[key], key)} {unit}</dd></div>)}</dl>
      <p>Estimación · {finite(selected.od_estimado_mg_l) ? display(selected.od_estimado_mg_l) + " mg/L · " + selected.modelName : "Sin estimación"}
        {selected.model && <small className="archive-model">Identificador del modelo · {selected.model}</small>}</p>
      {finite(selected.conductivity) && <p>EC del dispositivo · {finite(selected.conductivityOriginal) && selected.conductivityUnit
        ? `${selected.conductivityOriginal} ${selected.conductivityUnit} originales; `
        : ""}${display(selected.conductivity, "conductivity")} mS/cm normalizados. La unidad no confirma compensación a 25 °C.</p>}
      {(selected.environment || selected.predictionStatus) && <p>Procedencia de la estimación · {[selected.environment, selected.predictionStatus].filter(Boolean).join(" · ")}</p>}
      <p>Sonda · {selectedReference ? `${display(selectedReference.reference)} mg/L · ${stamp(selectedReference.referenceAt)}` : "Sin referencia vinculada"}</p>
    </Dialog>}
  </section>;
}
