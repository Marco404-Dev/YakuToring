import React, { useEffect, useState } from "react";
import { Table } from "./Workspace.jsx";
import { Dialog } from "./Guidance.jsx";
import { stamp } from "./HomeObservatory.jsx";

const origins = ["NOAA", "Laboratorio", "Campo Perú", "Dispositivo IoT"];
const curated = [
  { id: "hach-upch", name: "Mediciones admitidas Hach UPCH", origin: "Laboratorio", version: "Evidencia V3", type: "evidence" },
  { id: "campana-upch", name: "Lecturas de laboratorio UPCH", origin: "Laboratorio", version: "UPCH V3", type: "evidence" },
];

function ImportDataset({ api, onClose, onSaved }) {
  const [origin, setOrigin] = useState("Laboratorio");
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function inspect(event) {
    event.preventDefault();
    setError(""); setBusy(true);
    try {
      if (!file?.size || file.size > 256000) throw new Error("Selecciona un CSV de hasta 256 kB.");
      const csv = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer());
      const payload = { name: file.name, origin, csv };
      const result = await api("environment/datasets/preview", payload);
      setPreview({ ...result, payload });
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  async function save() {
    setBusy(true); setError("");
    try {
      await api("environment/datasets", preview.payload);
      await onSaved();
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  const knownUnits = preview?.unitColumns || [];
  return <Dialog title="Importar CSV" onClose={onClose} className="monitor-dataset-dialog">
    <form className="monitor-filters" onSubmit={inspect}>
      <label>Archivo UTF-8 · hasta 256 kB<input required type="file" accept=".csv,text/csv" disabled={busy}
        onChange={(event) => { setFile(event.target.files[0]); setPreview(null); setConfirm(false); }} /></label>
      <label>Procedencia<select value={origin} disabled={busy} onChange={(event) => {
        setOrigin(event.target.value); setPreview(null); setConfirm(false);
      }}>{origins.slice(1).map((item) => <option key={item}>{item}</option>)}</select></label>
      <button type="submit" disabled={busy}>Validar y previsualizar</button>
    </form>
    {error && <p role="alert">{error}</p>}
    {preview && <>
      <p>{preview.records} filas con estructura válida · {preview.invalidCount} inválidas</p>
      {preview.invalidCount > 0 && <p role="alert">Columnas o valores incompatibles en líneas {preview.invalid.join(", ")}{preview.invalidCount > preview.invalid.length ? "…" : ""}.</p>}
      <p>Unidades reconocibles por encabezado · {knownUnits.length ? knownUnits.join(", ") : "Sin declarar"}. Las demás unidades deben confirmarse en la fuente. La revisión conserva celdas vacías y valores originales.</p>
      <div className="monitor-table"><Table headings={preview.columns} rows={preview.rows} /></div>
      <label><input type="checkbox" checked={confirm} onChange={(event) => setConfirm(event.target.checked)} /> Confirmo las unidades y la procedencia del archivo original</label>
      <p><button type="button" disabled={busy || !confirm || !preview.records || preview.invalidCount > 0} onClick={save}>Guardar original</button></p>
    </>}
  </Dialog>;
}

export default function Datasets({ api, collection }) {
  const [imported, setImported] = useState([]);
  const [reference, setReference] = useState(null);
  const [catalogEvidence, setCatalogEvidence] = useState({});
  const [filter, setFilter] = useState("");
  const [origin, setOrigin] = useState("");
  const [selected, setSelected] = useState(null);
  const [page, setPage] = useState(0);
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState("");
  const [importing, setImporting] = useState(false);
  useEffect(() => {
    let active = true;
    api("environment/datasets").then(({ datasets }) => { if (active) setImported(datasets); })
      .catch((failure) => { if (active) setError(failure.message); });
    api("environment/reference").then((data) => { if (active) setReference(data); }).catch(() => {});
    Promise.allSettled(curated.map(({ id }) => api(`environment/catalog-data/${id}`))).then((results) => {
      if (active) setCatalogEvidence(Object.fromEntries(results.flatMap((result, index) =>
        result.status === "fulfilled" ? [[curated[index].id, result.value]] : [])));
    });
    return () => { active = false; };
  }, [api]);
  useEffect(() => {
    if (!selected) return;
    let active = true;
    setPreview(null); setError("");
    if (selected.type === "evidence") {
      setPreview(catalogEvidence[selected.id] || null);
      return;
    }
    if (selected.type === "noaa") return;
    const route = selected.type === "session" ? `collection/${selected.id}/measurements` :
      `environment/datasets/${selected.id}?page=${page}`;
    api(route).then((result) => {
      if (!active) return;
      if (selected.type === "session") {
        const columns = ["at", "temperature", "ph", "conductivity", "pressure"];
        const records = result.rows || result.measurements || [];
        setPreview({ columns, rows: records.slice(page * 25, (page + 1) * 25).map((row) =>
          columns.map((key) => row[key] ?? "")), records: records.length });
      } else setPreview(result);
    }).catch((failure) => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, [api, selected, page, catalogEvidence]);
  const items = [
    ...(reference ? [{ id: "noaa", name: "NOAA · Florida", origin: "NOAA", type: "noaa", version: reference.version, original: reference.inputRecords }] : []),
    ...curated.map((row) => ({ ...row, ...catalogEvidence[row.id] })),
    ...imported.map((row) => ({ ...row, version: row.checksum.slice(0, 12), type: "imported" })),
    ...(collection?.sessions || []).filter(({ count }) => count > 0).map((row) => ({
      id: row.id, name: row.name || `Sesión ${row.id}`, origin: "Dispositivo IoT", records: row.count, importedAt: row.createdAt, type: "session",
      columns: ["Temperatura", "pH", "Conductividad", "Presión"],
    })),
  ].filter((row) => (!origin || row.origin === origin) &&
    `${row.name} ${row.origin} ${row.version || ""}`.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()));
  const exportUrl = selected?.type === "evidence" && catalogEvidence[selected.id] ? `/api/environment/catalog-data/${selected.id}?original=1` :
    selected?.type === "session" ? `/api/collection/${selected.id}/export.csv` :
    selected?.type === "imported" ? `/api/environment/datasets/${selected.id}/original.csv` : null;
  return <section className="monitor-library">
    <div className="observatory-heading"><h2>Biblioteca de datasets</h2><button type="button" onClick={() => setImporting(true)}>Importar CSV</button></div>
    <div className="monitor-filters">
      <label>Buscar fuente<input type="search" value={filter} onChange={(event) => setFilter(event.target.value)} /></label>
      <label>Procedencia<select value={origin} onChange={(event) => setOrigin(event.target.value)}><option value="">Todas</option>
        {origins.map((item) => <option key={item}>{item}</option>)}</select></label>
    </div>
    {error && !selected && <p role="alert">{error}</p>}
    <div className="monitor-datasets">{items.map((item) => <article key={item.type + item.id}>
      <small>{item.origin}{item.version && " · " + item.version}</small><h3>{item.name}</h3>
      <p>{Number.isFinite(item.records) ? `${item.records} registros disponibles` : Number.isFinite(item.original) ? `${item.original} registros originales reportados` : "Recuento local sin confirmar"}</p>
      <small>{item.type === "noaa" ? "Referencia procesada" : item.type === "evidence" && !Number.isFinite(item.records) ? "Vista previa pendiente" : "Disponible"}</small>
      {item.importedAt && <time dateTime={item.importedAt}>{stamp(item.importedAt)}</time>}
      <p>{item.columns?.join(" · ") || "Variables en el detalle"}</p>
      <button type="button" onClick={() => { setPage(0); setSelected(item); }}>Ver dataset</button>
    </article>)}</div>
    {!items.length && <p>Sin fuentes para los filtros elegidos.</p>}
    {selected && <Dialog title={selected.name} onClose={() => setSelected(null)} className="monitor-dataset-dialog">
      <p>{selected.origin}{selected.version && " · " + selected.version}</p>
      {exportUrl && <p><a href={exportUrl}>Exportar CSV disponible</a></p>}
      {selected.type === "noaa" && <p>Referencia ambiental procesada. El archivo original de NOAA no está disponible desde esta biblioteca.</p>}
      {selected.type === "evidence" && !preview && <p>Consulta la evidencia en <a href="#validacion">Validación científica</a> mientras se habilita la vista previa en el servidor actualizado.</p>}
      {error && <p role="alert">{error}</p>}
      {preview && <><div className="monitor-table"><Table headings={preview.columns} rows={preview.rows} /></div>
        <p>{preview.records} registros · {preview.rows.length} en vista</p>
        {selected.type !== "evidence" && <div className="pagination"><button disabled={!page} onClick={() => setPage(page - 1)}>Anterior</button>
          <button disabled={(page + 1) * 25 >= preview.records} onClick={() => setPage(page + 1)}>Siguiente</button></div>}
      </>}
    </Dialog>}
    {importing && <ImportDataset api={api} onClose={() => setImporting(false)} onSaved={async () => {
      setImported((await api("environment/datasets")).datasets); setImporting(false);
    }} />}
  </section>;
}
