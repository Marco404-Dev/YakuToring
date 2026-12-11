import React, { useEffect, useId, useRef, useState } from "react";
import { display, finite, sensors } from "./sensors.js";
import { oxygenSaturation } from "./environment.js";
import { useStudio } from "./StudioIntegration.jsx";
import HomeExport from "./HomeExport.jsx";

const date = new Intl.DateTimeFormat("es-PE", {
  timeZone: "America/Lima", dateStyle: "short", timeStyle: "medium",
});
const hour = new Intl.DateTimeFormat("es-PE", {
  timeZone: "America/Lima", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
});
const number = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 3 });
const metrics = [...sensors, { key: "od_estimado_mg_l", name: "OD estimado", unit: "mg/L" },
  { key: "equilibrium", name: "OD de equilibrio", unit: "mg/L" }];
const periods = [["1h", "Última hora", 1], ["24h", "Últimas 24 horas", 24], ["7d", "Últimos 7 días", 168],
  ["custom", "Rango personalizado", 0]];
const sensorIcons = {
  temperature: "M10 14V5a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0zm2-5v8",
  ph: "M9 3h6m-5 0v7l-5 8a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-8V3M8 15h8",
  conductivity: "m13 2-8 12h6l-1 8 9-12h-6z",
  pressure: "M4 18a9 9 0 1 1 16 0H4zm8-3 4-5",
};

function TechnicalIcon({ path }) {
  return <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor"
    strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>;
}

export function stamp(at) {
  return Number.isFinite(Date.parse(at)) ? date.format(new Date(at)) : "Fecha desconocida";
}

function age(at, now) {
  const seconds = Math.max(0, Math.floor((now - Date.parse(at)) / 1000));
  if (!finite(seconds)) return "Antigüedad desconocida";
  if (seconds < 60) return `Hace ${seconds} s`;
  if (seconds < 3600) return `Hace ${Math.floor(seconds / 60)} min`;
  if (seconds < 86400) return `Hace ${Math.floor(seconds / 3600)} h`;
  const elapsedDays = Math.floor(seconds / 86400);
  return elapsedDays === 1 ? "Hace 1 día" : `Hace ${elapsedDays} días`;
}

function seriesFor(rows, key) {
  return rows.filter((row) => finite(row[key]) && finite(Date.parse(row.at)));
}

function paddedExtent(values) {
  const min = Math.min(...values), max = Math.max(...values);
  const pad = max === min ? Math.max(Math.abs(min) * .01, .01) : (max - min) * .08;
  return [min - pad, max + pad];
}

function Sparkline({ rows, sensor }) {
  const points = seriesFor(rows, sensor.key).slice(-28);
  if (points.length < 2 || points[0].at === points.at(-1).at) return <small>Histórico insuficiente</small>;
  const [min, max] = paddedExtent(points.map((row) => row[sensor.key]));
  const start = Date.parse(points[0].at), duration = Date.parse(points.at(-1).at) - start;
  return <svg className="observatory-spark" viewBox="0 0 170 31" preserveAspectRatio="none" role="img"
    aria-label={`Últimas ${points.length} observaciones de ${sensor.name}`}>
    <path d="M1 29H169" className="observatory-grid" />
    <polyline points={points.map((row) => `${1 + 168 * (Date.parse(row.at) - start) / duration},${28 - 25 * (row[sensor.key] - min) / (max - min)}`).join(" ")}
      vectorEffect="non-scaling-stroke" />
    {points.map((row, index) => <circle key={index} className="observatory-spark-hit"
      cx={1 + 168 * (Date.parse(row.at) - start) / duration} cy={28 - 25 * (row[sensor.key] - min) / (max - min)} r="4">
      <title>{stamp(row.at) + " · " + display(row[sensor.key], sensor.key) + " " + sensor.unit}</title>
    </circle>)}
  </svg>;
}

export function SensorStrip({ rows, receiving, last, now, onSelect, summary = false }) {
  const latest = sensors.map(({ key }) => seriesFor(rows, key).at(-1));
  const available = latest.filter(Boolean);
  const common = available.length === sensors.length && available.every(({ at }) => at === available[0].at)
    ? available[0].at : null;
  const liveCommon = common && receiving && Date.parse(common) === Date.parse(last?.at);
  return <section aria-labelledby="home-sensors-heading">
    <div className="observatory-heading">
      <div><h2 id="home-sensors-heading">Variables fisicoquímicas</h2>
        {common && <p className={liveCommon ? "observatory-live" : "home-meta"}>
          {liveCommon ? "En vivo" : "Última lectura disponible"} · <time dateTime={common}>{stamp(common)} · {age(common, now)}</time>
        </p>}
      </div>
      {summary ? <a href="#iot">Abrir monitoreo</a> : <HomeExport file="yakutoring-variables" title="Variables fisicoquímicas · YakuToring"
        lines={sensors.map(({ name, key, unit }, index) => latest[index]
          ? `${name}: ${display(latest[index][key], key)} ${unit} · ${stamp(latest[index].at)} (Lima)`
          : `${name}: Sin lectura`)} />}
    </div>
    <div className="observatory-sensors">
      {sensors.map((sensor) => {
        const { key, name, unit } = sensor;
        const points = seriesFor(rows, key);
        const row = points.at(-1);
        const previous = points.findLast((item) => item.at !== row?.at);
        const delta = previous && row[key] - previous[key];
        const live = receiving && row && Date.parse(row.at) === Date.parse(last?.at) && finite(last[key]);
        return <article key={key} data-sensor={key}>
          <h3><TechnicalIcon path={sensorIcons[key]} />{name}</h3>
          <strong>{display(row?.[key], key)}</strong>{row && <span> {unit}</span>}
          {!common && <>
            <p className={live ? "observatory-live" : ""}>{live ? "En vivo" : row ? "Última lectura disponible" : "Esperando datos"}</p>
            {row && <time dateTime={row.at}>{stamp(row.at)} · {age(row.at, now)}</time>}
          </>}
          {!summary && <><Sparkline rows={points} sensor={sensor} />
          <div className="observatory-sensor-foot">
            <small>{finite(delta) && `Δ ${delta >= 0 ? "+" : ""}${display(delta, key)} ${unit}`}</small>
            <button type="button" onClick={() => onSelect(key)}>Ver detalle<span className="sr-only"> de {name}</span></button>
          </div></>}
        </article>;
      })}
    </div>
  </section>;
}

async function legacyHistory(api, start, end, includeLatest, alive) {
  const rows = [], latest = [];
  let cursor, limited = false;
  for (let page = 0; page < 168 && alive(); page++) {
    const result = await api(cursor ? `experiments/runs?before=${cursor}` : "experiments/runs");
    const runs = Array.isArray(result) ? result : result.runs;
    if (!Array.isArray(runs)) throw new Error("Formato de histórico desconocido.");
    for (const run of runs) {
      const row = {
        at: run.at, recordId: run.id, packet: run.packet, ...run.inputs, ...(run.radio || {}),
        od_estimado_mg_l: run.models?.catboost?.value ?? null,
        model: run.models?.catboost?.sha256 || run.hashes?.catboost || run.version,
        modelName: run.models?.catboost?.name || "CatBoost de la estación",
        environment: run.environment ?? null, predictionStatus: run.models?.catboost?.status ?? null,
      };
      if (includeLatest && latest.length < 120) latest.push(row);
      if (Date.parse(row.at) >= Date.parse(start) && Date.parse(row.at) < Date.parse(end)) rows.push(row);
    }
    const last = runs.at(-1);
    if (!last || !last.cursor || runs.length < 30) break;
    if (Date.parse(last.at) < Date.parse(start) && (!includeLatest || latest.length >= 120)) break;
    cursor = last.cursor;
    limited = page === 167;
  }
  return { rows: rows.reverse(), latest: latest.reverse(), limited };
}

export function useHomeHistory(api, online, period, range, probes = false) {
  const [cache, setCache] = useState({});
  const group = period === "custom" ? `custom:${range?.start}:${range?.end}` : period;
  const requestId = period === "custom" && range ? group : period;
  const current = cache[requestId];
  useEffect(() => {
    if (!online || (period === "custom" && !range)) return;
    let active = true;
    let legacy = false;
    let pending = false;
    async function refresh() {
      if (pending) return;
      pending = true;
      const end = range?.end ?? new Date().toISOString();
      const start = range?.start ?? new Date(Date.parse(end) - periods.find(([id]) => id === period)[2] * 3600000).toISOString();
      try {
        const includeLatest = period === "1h";
        let data;
        if (!legacy) {
          try {
            data = await api(`home/observations?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}&latest=${includeLatest ? "1" : "0"}${probes ? "&probes=1" : ""}`);
          } catch (error) {
            if (error.status !== 404) throw error;
            legacy = true;
          }
        }
        if (!data) data = await legacyHistory(api, start, end, includeLatest, () => active);
        if (active) setCache((old) => ({ ...old, [requestId]: { ...data, start, end } }));
      } catch {
        if (active) setCache((old) => ({ ...old, [requestId]: { ...old[requestId], error: true } }));
      } finally {
        pending = false;
      }
    }
    refresh();
    const timer = setInterval(() => { if (!legacy || period === "1h") refresh(); }, 15000);
    return () => { active = false; clearInterval(timer); };
  }, [api, online, period, range, requestId, probes]);
  return { ...current, loading: online && !current && (period !== "custom" || Boolean(range)) };
}

export function mergeObservations(history, live) {
  const rows = new Map();
  for (const row of [...history, ...live]) {
    if (!finite(Date.parse(row.at))) continue;
    const key = new Date(row.at).toISOString();
    // El sondeo puede entregar los sensores antes de que termine la inferencia.
    const prior = rows.get(key);
    rows.set(key, { ...prior, ...row, at: key, od_estimado_mg_l: row.od_estimado_mg_l ?? prior?.od_estimado_mg_l });
  }
  return [...rows.values()].sort((a, b) => a.at.localeCompare(b.at));
}

export function Equilibrium({ last, salinity, setSalinity, receiving, summary = false }) {
  const value = last && salinity !== null ? oxygenSaturation(last.temperature, last.pressure, salinity) : null;
  return <article className="observatory-od">
    <div className="observatory-heading"><h3>OD de equilibrio</h3>
      {!summary && finite(value) && <HomeExport file="yakutoring-benson-krause" title="OD de equilibrio · Benson–Krause"
        lines={[`Solubilidad de equilibrio: ${display(value)} mg/L`,
          `Agua: ${display(last.temperature, "temperature")} °C · Presión atmosférica: ${display(last.pressure, "pressure")} hPa`,
          `Salinidad ingresada: ${number.format(salinity)} g/kg`, `Captura: ${stamp(last.at)} (Lima)`]} />}
    </div>
    <p className="observatory-measure">{finite(value) ? <><strong>{display(value)}</strong> mg/L</> : last && salinity === null ? "Falta salinidad" : "Sin cálculo disponible"}</p>
    <p>Benson–Krause · Solubilidad en equilibrio con el aire{finite(value) && !receiving && " · Lectura histórica"}</p>
    <p>{finite(last?.temperature) ? `${display(last.temperature, "temperature")} °C` : "Sin temperatura"} · {finite(last?.pressure) ? `${display(last.pressure, "pressure")} hPa` : "Sin presión"}
      {last?.at && <> · <time dateTime={last.at}>{stamp(last.at)}</time></>}
    </p>
    {summary ? <><p>{finite(salinity) && `Salinidad del escenario: ${number.format(salinity)} g/kg`}</p>
      <a href="#fisica">{salinity === null ? "Configurar salinidad del escenario" : "Abrir modelo físico"}</a></> : <>
    <label>Salinidad del escenario (g/kg)
      <input type="number" min="0" max="40" step="any" value={salinity ?? ""} placeholder="Sin salinidad"
        onChange={(event) => setSalinity(event.target.value === "" ? null : event.target.valueAsNumber)} />
    </label>
    {salinity === null && <small>Ingresa salinidad medida o estimada con un método validado. La conductividad de la estación es provisional.</small>}
    {salinity !== null && !finite(value) && <small>Se requieren temperatura, presión y salinidad dentro del dominio del modelo.</small>}</>}
  </article>;
}

export function HistoryPlot({ rows, sensor, band = false, summary = true }) {
  const chart = useRef(null);
  const [hover, setHover] = useState(null);
  const id = useId();
  const points = seriesFor(rows, sensor.key);
  if (!points.length) return <p className="observatory-empty">Sin observaciones para esta variable en el intervalo elegido.</p>;
  const readings = points.map((row) => row[sensor.key]);

  const [minimum, maximum, total] = readings.reduce(([min, max, sum], value) =>
    [Math.min(min, value), Math.max(max, value), sum + value], [Infinity, -Infinity, 0]);
  const average = total / readings.length;
  const deviation = Math.sqrt(readings.reduce((sum, value) => sum + (value - average) ** 2, 0) / readings.length);
  const [low, high] = paddedExtent(band ? [minimum, maximum, average - 2 * deviation, average + 2 * deviation] : [minimum, maximum]);
  const left = 55, right = 752, top = 14, bottom = 228;
  const first = Date.parse(points[0].at), duration = Math.max(1, Date.parse(points.at(-1).at) - first);
  const x = (row) => points.length === 1 ? (left + right) / 2 : left + (right - left) * (Date.parse(row.at) - first) / duration;
  const y = (value) => bottom - (bottom - top) * (value - low) / (high - low);
  const selected = points[Math.min(hover ?? points.length - 1, points.length - 1)];
  const segments = [];
  for (const row of points) {
    const segment = segments.at(-1), prior = segment?.at(-1);
    if (!prior || (sensor.key === "od_estimado_mg_l" && row.model !== prior.model)) segments.push([row]);
    else segment.push(row);
  }
  return <>
    <div className="observatory-heading">{summary && <p className="home-meta">{points.length} observaciones · {sensor.unit || "pH"} · Mín. {display(minimum, sensor.key)} · Máx. {display(maximum, sensor.key)} · Media {display(total / points.length, sensor.key)}</p>}
      <HomeExport chart={chart} file={`yakutoring-serie-${sensor.key}`} title={`${sensor.name} · evolución temporal`}
        lines={[`Unidad: ${sensor.unit || "pH"} · Hora de Lima (UTC−5)`, `${stamp(points[0].at)} — ${stamp(points.at(-1).at)}`]} />
    </div>
    <svg ref={chart} className="observatory-chart" viewBox="0 0 768 265" role="img" aria-labelledby={id}
      onPointerMove={(event) => {
        const screen = event.currentTarget.getScreenCTM();
        if (!screen) return;
        const cursor = new DOMPoint(event.clientX, event.clientY).matrixTransform(screen.inverse()).x;
        let best = 0;
        for (let i = 1; i < points.length; i++) if (Math.abs(x(points[i]) - cursor) < Math.abs(x(points[best]) - cursor)) best = i;
        setHover(best);
      }} onPointerLeave={() => setHover(null)}>
      <title id={id}>{sensor.name + " · " + (sensor.unit || "pH") + " en el tiempo"}</title>
      {[0, .25, .5, .75, 1].map((fraction) => {
        const value = low + fraction * (high - low);
        return <g key={fraction}><path d={`M${left} ${y(value)}H${right}`} className="observatory-grid" />
          <text x={left - 8} y={y(value) + 4} textAnchor="end">{number.format(value)}</text></g>;
      })}
      {band && <rect x={left} y={y(average + 2 * deviation)} width={right - left} height={y(average - 2 * deviation) - y(average + 2 * deviation)} className="monitor-band" />}
      {segments.map((segment, i) => segment.length === 1
        ? <circle key={i} className="observatory-point" cx={x(segment[0])} cy={y(segment[0][sensor.key])} r="3" />
        : <polyline key={i} className="observatory-line" points={segment.map((row) => `${x(row)},${y(row[sensor.key])}`).join(" ")} />)}
      <circle className="observatory-point" cx={x(selected)} cy={y(selected[sensor.key])} r="4" />
      {(points.length === 1 ? [0] : [0, .5, 1]).map((fraction) => <text key={fraction}
        x={left + fraction * (right - left)} y="252" textAnchor={fraction === 0 ? "start" : fraction === 1 ? "end" : "middle"}>
        {hour.format(first + duration * fraction)}
      </text>)}
    </svg>
    {points.length > 1 && <label className="observatory-chart-control">Explorar observaciones
      <input type="range" min="0" max={points.length - 1} value={hover ?? points.length - 1}
        onChange={(event) => setHover(event.target.valueAsNumber)} />
    </label>}
    <p className="observatory-tooltip"><time dateTime={selected.at}>{stamp(selected.at)}</time> · <strong>{display(selected[sensor.key], sensor.key)} {sensor.unit}</strong>
      {points.length === 1 && " · Una observación"}
      {sensor.key === "od_estimado_mg_l" && selected.modelName && ` · ${selected.modelName}`}
    </p>
  </>;
}

export function saveMonitorCsv(name, rows) {
  const escape = (value) => {
    const text = String(value ?? "");
    const safe = typeof value === "string" && /^[=+@-]/.test(text) ? "'" + text : text;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  const url = URL.createObjectURL(new Blob(["\ufeff", rows.map((row) => row.map(escape).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `yakutoring-${name}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function VariableArrows({ options, value, onChange }) {
  const position = options.findIndex(({ key }) => key === value);
  const step = (offset) => onChange(options[(Math.max(0, position) + offset + options.length) % options.length].key);
  return <div className="monitor-arrows">
    <button type="button" onClick={() => step(-1)} aria-label="Variable anterior">←</button>
    <button type="button" onClick={() => step(1)} aria-label="Variable siguiente">→</button>
  </div>;
}

export function LiveMonitor({ rows, available, receiving, now, estimate, variable, setVariable }) {
  const [limit, setLimit] = useState(120);
  const sensor = sensors.find(({ key }) => key === variable) || sensors[0];
  const series = (rows.length ? rows : available).slice(-limit);
  const values = seriesFor(series, sensor.key);
  const latest = seriesFor(available, sensor.key).at(-1);
  const numbers = values.map((row) => row[sensor.key]);
  const first = series[0], last = series.at(-1);
  const min = numbers.length ? Math.min(...numbers) : null;
  const max = numbers.length ? Math.max(...numbers) : null;
  const frequency = rows.length && series.length >= 2 ? (Date.parse(last.at) - Date.parse(first.at)) / (series.length - 1) / 1000 : null;
  const live = receiving && latest && Date.parse(latest.at) === Date.parse(last?.at);
  return <section className="monitor-live">
    <div className="monitor-selector-head"><h2>Sensores de la estación</h2>
      <VariableArrows options={sensors} value={sensor.key} onChange={setVariable} /></div>
    <div className="monitor-variables" role="group" aria-label="Variables de adquisición" onKeyDown={(event) => {
      if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
      event.preventDefault();
      const index = (sensors.indexOf(sensor) + (event.key === "ArrowRight" ? 1 : sensors.length - 1)) % sensors.length;
      setVariable(sensors[index].key);
      event.currentTarget.children[index]?.focus();
    }}>
      {sensors.map((item) => {
        const entry = seriesFor(available, item.key).at(-1);
        const current = receiving && entry && Date.parse(entry.at) === Date.parse(last?.at);
        return <button key={item.key} type="button" aria-pressed={sensor.key === item.key} data-sensor={item.key}
          onClick={() => setVariable(item.key)}><span>{item.name}</span>
          <strong>{display(entry?.[item.key], item.key)} {entry && <small>{item.unit}</small>}</strong>
          <small>{current ? "En vivo" : entry ? "Última disponible" : "Sin lectura"}</small></button>;
      })}
    </div>
    <div className="monitor-workbench">
      <section className="monitor-plot">
        <div className="observatory-heading"><div><h2>{sensor.name}</h2>
          <p>{live ? "Adquisición en vivo" : rows.length ? "Ventana de la sesión · sin actualización en vivo" : "Últimos registros archivados"}</p></div>
          <label>Ventana <select value={limit} onChange={(event) => setLimit(Number(event.target.value))}>
            {[30, 60, 120, 240].map((count) => <option key={count}>{count}</option>)}</select></label>
        </div>
        <HistoryPlot rows={series} sensor={sensor} summary={false} />
      </section>
      <aside className="monitor-stats">
        <h2>Estadística de la ventana</h2>
        <dl>{[
          ["Última lectura", latest?.[sensor.key]],
          ["Promedio", numbers.length ? numbers.reduce((a, b) => a + b, 0) / numbers.length : null],
          ["Mínimo", min], ["Máximo", max], ["Variación (máx. − mín.)", min === null ? null : max - min],
        ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{display(value, sensor.key)} {finite(value) && sensor.unit}</dd></div>)}
          <div><dt>Observaciones válidas</dt><dd>{values.length}</dd></div>
          <div><dt>Intervalo medio</dt><dd>{finite(frequency) ? number.format(frequency) + " s" : "Sin datos"}</dd></div>
        </dl>
        {latest && <p><time dateTime={latest.at}>{stamp(latest.at)}</time> · {age(latest.at, now)}</p>}
        <p>OD estimado · {finite(estimate?.od_estimado_mg_l) ? display(estimate.od_estimado_mg_l) + " mg/L · " + stamp(estimate.at) : "Sin estimación"}</p>
        <a href="#modelos">Análisis de OD</a>
      </aside>
    </div>
  </section>;
}

function localInputTime(at) {
  return at ? new Date(Date.parse(at) - 5 * 3600000).toISOString().slice(0, -1) : undefined;
}

export function History({ chartRef, rows, recentRows, variable, setVariable, period, setPeriod, range, setRange, history, salinity, now }) {
  const [rangeError, setRangeError] = useState("");
  const [band, setBand] = useState(false);
  const sensor = metrics.find(({ key }) => key === variable);
  const duration = periods.find(([id]) => id === period)[2] * 3600000;
  const start = period === "custom" ? Date.parse(range?.start) : now - duration;
  const end = period === "custom" ? Date.parse(range?.end) : now;
  const filtered = rows.filter(({ at }) => Date.parse(at) >= start && Date.parse(at) <= end);
  const withEquilibrium = (items) => variable === "equilibrium" && salinity !== null ? items.map((row) => ({
    ...row, equilibrium: oxygenSaturation(row.temperature, row.pressure, salinity),
  })) : items;
  const plot = withEquilibrium(filtered);
  const lastKnown = seriesFor(withEquilibrium(recentRows), variable).at(-1);
  const hasPlot = plot.some((row) => finite(row[variable]));
  function showLastWindow() {
    const latest = Date.parse(lastKnown.at);
    const windowMs = Math.max(duration, 3600000);
    setRange({ start: new Date(latest - windowMs + 1).toISOString(), end: new Date(latest + 1).toISOString() });
    setPeriod("custom");
  }
  return <section className="observatory-panel" aria-labelledby="observatory-history-heading" ref={chartRef} tabIndex={-1}>
    <div className="observatory-heading">
      <div><h2 id="observatory-history-heading">Evolución temporal</h2><p>Registros de la estación · Hora de Lima (UTC−5)</p></div>
      <a href="#historial">Abrir historial</a>
    </div>
    <div className="observatory-controls">
      <VariableArrows options={metrics} value={variable} onChange={setVariable} />
      <label>Variable <select value={variable} onChange={(event) => setVariable(event.target.value)}>
        {metrics.map(({ key, name, unit }) => <option key={key} value={key}>{name}{unit && ` · ${unit}`}</option>)}
      </select></label>
      <label>Periodo <select value={period} onChange={(event) => setPeriod(event.target.value)}>
        {periods.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select></label>
    </div>
    {period === "custom" && <form className="observatory-controls" onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const from = new Date(`${form.get("start")}-05:00`), to = new Date(`${form.get("end")}-05:00`);
      if (!finite(+from) || !finite(+to) || from >= to) return setRangeError("La fecha final debe ser posterior a la inicial.");
      setRangeError("");
      setRange({ start: from.toISOString(), end: to.toISOString() });
    }}>
      <label>Desde <input key={range?.start} type="datetime-local" name="start" step="0.001"
        defaultValue={localInputTime(range?.start)} required /></label>
      <label>Hasta <input key={range?.end} type="datetime-local" name="end" step="0.001"
        defaultValue={localInputTime(range?.end)} required /></label>
      <button type="submit">Aplicar rango</button>
    </form>}
    {period === "custom" && rangeError && <p role="alert">{rangeError}</p>}
    {history.error && <p role="status">El archivo histórico no respondió. Se muestran los registros disponibles en esta sesión.</p>}
    {history.limited && <p>Este servidor permite consultar los 5040 registros persistentes más recientes desde Inicio. Puedes consultar otros registros en Historial.</p>}
    {!hasPlot && lastKnown && <button type="button" onClick={showLastWindow}>Ir al último intervalo con datos</button>}
    {history.sampled && <p>El gráfico muestra una selección de hasta 5000 registros repartidos a lo largo del intervalo, además de las lecturas de esta sesión.</p>}
    <p className="observatory-legend">{sensor.name} · {sensor.unit || "Escala de pH"}
      {variable === "od_estimado_mg_l" && " · Predicción CatBoost registrada por la estación"}
      {variable === "equilibrium" && finite(salinity) && ` · Escenario de salinidad constante: ${number.format(salinity)} g/kg`}
    </p>
    {period === "custom" && !range ? <p className="observatory-empty">Elige y aplica un rango en hora de Lima.</p>
      : variable === "equilibrium" && salinity === null ? <p className="observatory-empty">Indica la salinidad en OD de equilibrio para calcular el escenario histórico.</p>
      : !filtered.length && history.loading ? <p className="observatory-empty" role="status">Cargando observaciones…</p>
      : <HistoryPlot key={`${variable}:${period}:${range?.start}:${range?.end}`} rows={plot} sensor={sensor} band={band} />}
    {hasPlot && <details><summary>Estadística avanzada y comparación</summary>
      <label><input type="checkbox" checked={band} onChange={(event) => setBand(event.target.checked)} /> Banda media ±2 desviaciones estándar</label>
      <p>Dispersión descriptiva de la serie mostrada.</p>
      {[false, true].map((second) => {
        const middle = start + (end - start) / 2;
        const points = seriesFor(plot, variable).filter(({ at }) => (Date.parse(at) >= middle) === second);
        return <p key={String(second)}>{second ? "Segunda mitad" : "Primera mitad"} · {points.length} observaciones · Media {display(points.length ? points.reduce((sum, row) => sum + row[variable], 0) / points.length : null, variable)} {sensor.unit}</p>;
      })}
      <button type="button" onClick={() => saveMonitorCsv("serie", [["captura_utc", sensor.name, sensor.unit], ...seriesFor(plot, variable).map((row) => [row.at, row[variable], sensor.unit])])}>CSV de la serie mostrada</button>
    </details>}
  </section>;
}

export function useAssistant(api, online) {
  const studio = useStudio(api, online);
  const [agent, setAgent] = useState(null);
  useEffect(() => {
    if (!online) return;
    let active = true;
    async function refresh() {
      try {
        const status = await api("research-agent/status");
        if (active) setAgent(status);
      } catch {
        if (active) setAgent({ error: true });
      }
    }
    refresh();
    const timer = setInterval(refresh, 30000);
    return () => { active = false; clearInterval(timer); };
  }, [api, online]);
  const snapshot = online ? studio.snapshot : null;
  return {
    studio: { ...studio, snapshot },
    agent: !online ? "Estado desconocido" : agent?.error ? "Error de comunicación"
      : agent?.ready ? "Modelo disponible" : agent ? "No disponible" : "Comprobando",
    studioState: !online ? "Estado desconocido" : snapshot?.online ? "Operativo"
      : snapshot ? "No disponible" : studio.local ? "Comprobando" : "Estado desconocido",
    screen: snapshot?.online && snapshot.telemetry?.nextion_confirmed === true ? "Confirmada por Yaku"
      : snapshot?.online && snapshot.agent?.stage === "detenido" ? "Sin confirmación · Agente detenido" : "Estado desconocido",
  };
}

export function Station({ online, receiver, receiving, connecting, mlStatus, assistant, loaded }) {
  const receiverState = !online ? "Estado desconocido" : connecting ? "Conectando"
    : receiver?.error ? "Error de comunicación" : receiver?.connected ? "Operativo" : "Desconectado";
  const statuses = [
    ["Servidor web", online ? "Operativo" : loaded ? "Error de comunicación" : "Comprobando"],
    ["Receiver Heltec", receiverState],
    ["Boya / Sender", receiving ? "Recibiendo paquetes" : online && receiver?.connected ? "Esperando datos" : "Estado desconocido"],
    ["Motor predictivo", !online ? "Estado desconocido" : mlStatus === "ready" ? "Operativo" : mlStatus === "starting" ? "Iniciando" : mlStatus ? "No disponible" : "Comprobando"],
    ["Agente IA", assistant.agent], ["Yaku Studio", assistant.studioState], ["Pantalla Nextion", assistant.screen],
  ];
  const good = new Set(["Operativo", "Recibiendo paquetes", "Modelo disponible", "Confirmada por Yaku"]);
  return <section className="observatory-station" aria-labelledby="observatory-station-heading">
    <div className="observatory-heading"><h2 id="observatory-station-heading">Estado de la estación</h2></div>
    <dl>{statuses.map(([name, value]) => <div key={name}><dt>{name}</dt>
      <dd data-tone={good.has(value) ? "good" : value === "Error de comunicación" ? "error" : value === "Desconectado" || value === "No disponible" ? "warn" : "neutral"}>{value}</dd>
    </div>)}</dl>
  </section>;
}

const radioNodes = [
  ["Boya / Sender", "M12 3v9m-4 0 4-4 4 4M3 16q3-3 6 0t6 0t6 0M3 20q3-3 6 0t6 0t6 0"],
  ["Enlace LoRa", "M3 8q9-8 18 0M6 12q6-6 12 0m-9 4q3-3 6 0m-3 4h.01"],
  ["Receiver", "m5 3 9 9m-9 2a7 7 0 0 0 9-9m-4 11 4 5H5m12-10 4-4"],
  ["Plataforma", "M3 4h18v13H3zM8 21h8m-4-4v4M6 12h3l2-4 2 6 3-4h2"],
];

function radioStats(rows) {
  const first = rows[0], last = rows.at(-1);
  const elapsed = Date.parse(last?.at) - Date.parse(first?.at);
  const continuous = rows.length >= 2 && ["YK", "DATA"].includes(first.format) &&
    rows.every((row, index) => row.format === first.format && Number.isSafeInteger(row.packet) &&
      (!index || row.packet > rows[index - 1].packet));
  const span = continuous ? last.packet - first.packet + 1 : null;
  return {
    received: rows.length || null,
    lost: Number.isSafeInteger(span) ? span - rows.length : null,
    rate: Number.isSafeInteger(span) ? rows.length * 100 / span : null,
    mean: rows.length > 1 && elapsed >= 0 ? elapsed / (rows.length - 1) / 1000 : null,
    at: last?.at,
    rssi: rows.findLast((row) => finite(row.rssi))?.rssi,
    snr: rows.findLast((row) => finite(row.snr))?.snr,
  };
}

const distanceKey = "yakutoring-field-distance";

export function LoRa({ api, view, rows, receiving, receiver, connectedAt, online }) {
  const [localRecords] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(distanceKey));
      return Array.isArray(saved) ? saved : saved ? [saved] : [];
    } catch { return []; }
  });
  const [error, setError] = useState("");
  const [connection, setConnection] = useState("");
  const [signal, setSignal] = useState("rssi");
  const [windows, setWindows] = useState([]);
  const [archiveWindow, setArchiveWindow] = useState(null);
  const [savedRecords, setSavedRecords] = useState(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [archiveError, setArchiveError] = useState("");
  const [storageError, setStorageError] = useState("");
  const rangeView = view === "lora-alcance";
  const records = savedRecords ?? localRecords;

  useEffect(() => {
    if (!online) return;
    let active = true;
    async function loadWindows() {
      try {
        const result = await api("lora/windows");
        if (active) { setWindows(result.windows); setArchiveError(""); }
      } catch (err) {
        if (active) setArchiveError(err.status === 404 ? "El servidor actual aún no ofrece el archivo LoRa de ventanas completas." : err.message);
      }
    }
    loadWindows();
    const timer = setInterval(loadWindows, 15000);
    return () => { active = false; clearInterval(timer); };
  }, [api, online]);

  useEffect(() => {
    if (!online || !rangeView) return;
    let active = true;
    api("lora/trials").then(({ trials }) => {
      if (active) { setSavedRecords(trials); setStorageError(""); }
    }).catch(() => { if (active) setStorageError("El almacenamiento de alcance no está disponible en este servidor."); });
    return () => { active = false; };
  }, [api, online, rangeView]);

  const current = connectedAt ? rows.filter((row) => Date.parse(row.at) >= Date.parse(connectedAt)) : [];
  const selectedConnection = connection || (current.length ? connectedAt : windows[0]?.id);
  const usesCurrent = Boolean(current.length && selectedConnection === connectedAt);
  const confirmedWindow = windows.some(({ id }) => id === selectedConnection);
  useEffect(() => {
    if (!online || !selectedConnection || usesCurrent) return;
    let active = true;
    api(`lora/window?id=${encodeURIComponent(selectedConnection)}`).then((result) => {
      if (active) setArchiveWindow(result);
    }).catch((err) => { if (active) setArchiveError(err.message); });
    return () => { active = false; };
  }, [api, online, selectedConnection, usesCurrent]);

  const historical = !usesCurrent && archiveWindow?.id === selectedConnection ? archiveWindow : null;
  const window = usesCurrent ? current : historical?.points || [];
  const stats = usesCurrent ? radioStats(current) : historical?.stats || radioStats([]);
  const state = receiving && usesCurrent ? "Recepción reciente" : stats.at ? "Ventana histórica" : "Sin paquetes verificables";

  async function writeTrial(route, payload) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await api(route, payload);
      setSavedRecords((await api("lora/trials")).trials);
      setNotice(result.duplicates === undefined ? result.inserted ? "Prueba guardada." : "La prueba ya estaba registrada."
        : `${result.inserted} importadas · ${result.duplicates} ya registradas.`);
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  const labels = [state, finite(stats.rssi) || finite(stats.snr) ? "Telemetría RF" : "Sin telemetría RF",
    online ? receiver?.connected ? "Conectado" : "Desconectado" : "Estado desconocido",
    online ? "Operativa" : "Sin respuesta"];
  const indicators = [
    ["Recepción", stats.rate, "%"], ["Recibidos", stats.received, ""], ["Perdidos inferidos", stats.lost, ""],
    ["RSSI", stats.rssi, "dBm"], ["SNR", stats.snr, "dB"], ["Intervalo medio", stats.mean, "s"],
  ];
  const distance = records[0];
  const bars = finite(stats.rssi) ? Math.max(0, Math.min(5, Math.ceil((stats.rssi + 120) / 16))) : 0;
  return <section className="observatory-panel home-radio" aria-labelledby="home-radio">
    <div className="observatory-heading"><div><h2 id="home-radio">{rangeView ? "Pruebas de campo" : "Telemetría LoRa"}</h2><p className="home-meta">{state}</p></div>
      {!rangeView && <HomeExport file="yakutoring-lora" title="Rendimiento de enlace LoRa" lines={[
        `${state} · Último paquete: ${stats.at ? stamp(stats.at) + " (Lima)" : "Sin datos"}`,
        ...indicators.map(([label, value, unit]) => `${label}: ${finite(value) ? number.format(value) + " " + unit : "Sin datos"}`),
        `Distancia experimental: ${distance ? number.format(distance.meters) + " m · " + distance.method : "Sin registro"}`,
        "Recepción calculada entre secuencias crecientes observadas; pérdidas inferidas.",
      ]} />}
    </div>
    {!rangeView && <div className="radio-telemetry">
    <div className="radio-path">
    <ol className="observatory-link">{radioNodes.map(([name, path], index) => <li key={name}>
      <TechnicalIcon path={path} /><strong>{name}</strong><small>{labels[index]}</small>
    </li>)}</ol>
    <p>Último paquete · {stats.at ? stamp(stats.at) : rows.at(-1)?.at ? stamp(rows.at(-1).at) : "Sin datos"}</p>
    {archiveError && <p role="status">{archiveError}</p>}
    </div>
    <div className="home-radio-indicators">
      {indicators.map(([label, value, unit], index) => <div key={label}><small>{label}</small>
        <strong>{finite(value) ? number.format(value) : "Sin datos"}</strong>{finite(value) && <span> {unit}</span>}
        {index === 0 && finite(value) && <progress aria-label="Recepción observada" value={value} max="100" />}
        {index === 3 && finite(value) && <span className="home-rf-bars" aria-label="Nivel RSSI orientativo" role="img">
          {[1, 2, 3, 4, 5].map((level) => <i key={level} data-active={level <= bars} style={{ height: 4 + level * 2 }} />)}
        </span>}
      </div>)}
    </div>
    <details className="radio-history"><summary>Historial de conexiones</summary>
      <p>Conexiones identificadas en las últimas observaciones conservadas. Las capturas antiguas sin identificador siguen disponibles en Historial.</p>
      <label>Ventana mostrada
        <select value={connection} onChange={(event) => setConnection(event.target.value)}>
          <option value="">Sesión del servidor o última ventana archivada</option>
          {windows.map(({ id, received, source }) => <option key={id} value={id}>{stamp(id)} · {received} {source === "receiver" ? "paquetes" : "comparaciones archivadas"}</option>)}
        </select>
      </label>
    </details>
    <div className="radio-history">
      <div className="observatory-heading"><h3>Histórico de señal</h3>
        <label>Variable<select value={signal} onChange={(event) => setSignal(event.target.value)}>
          <option value="rssi">RSSI · dBm</option><option value="snr">SNR · dB</option>
        </select></label>
      </div>
      <HistoryPlot key={signal} rows={window} sensor={signal === "rssi" ? { key: "rssi", name: "RSSI", unit: "dBm" } : { key: "snr", name: "SNR", unit: "dB" }} />
    </div>
    <p className="home-meta">{historical?.stats.source === "comparisons" ? "Archivo anterior basado en comparaciones. No permite determinar recepción ni pérdidas de la ventana." : "Recepción observada entre secuencias crecientes de la ventana. Las pérdidas son inferidas."}
      {historical?.sampled && " La gráfica se reduce para visualización. Las cifras usan todos los paquetes de la ventana."}</p>
    </div>}
    {rangeView && <div className="radio-field-tests">
      <p>Registro autenticado de pruebas de campo. Selecciona una ventana para conservar sus métricas con la fecha de la prueba.</p>
      {storageError && <p role="status">{storageError}</p>}
      {localRecords.length > 0 && <p><button type="button" disabled={!online || savedRecords === null || busy} onClick={async () => {
        for (let offset = 0; offset < localRecords.length; offset += 100) {
          if (!await writeTrial("lora/trials/import", { trials: localRecords.slice(offset, offset + 100) })) break;
        }
      }}>Importar pruebas de este navegador ({localRecords.length})</button></p>}
      <label>Ventana de telemetría
        <select value={connection} onChange={(event) => setConnection(event.target.value)}>
          <option value="">Ventana actual o más reciente</option>
          {windows.map(({ id }) => <option key={id} value={id}>{stamp(id)}</option>)}
        </select>
      </label>
      <form className="observatory-controls" onSubmit={async (event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const meters = Number(data.get("meters"));
        const at = new Date(String(data.get("date")) + "-05:00");
        const conditions = String(data.get("conditions")).trim();
        if (!finite(meters) || meters <= 0 || !finite(+at) || !conditions) {
          setError("Ingresa fecha, distancia y condiciones válidas.");
          return;
        }
        const form = event.currentTarget;
        const saved = await writeTrial("lora/trials", {
          meters, method: String(data.get("method")), at: at.toISOString(), conditions,
          windowId: data.has("attach") && confirmedWindow ? selectedConnection : null,
        });
        if (saved) form.reset();
      }}>
        <label>Fecha y hora (Lima)<input type="datetime-local" name="date" required /></label>
        <label>Distancia (m)<input name="meters" type="number" min="0.01" step="any" required /></label>
        <label>Método<select name="method"><option>Medición en campo</option><option>Coordenadas conocidas</option></select></label>
        <label>Condiciones<input name="conditions" maxLength="240" required placeholder="Vegetación, visibilidad, clima…" /></label>
        {confirmedWindow && <label><input type="checkbox" name="attach" /> Adjuntar métricas de la ventana seleccionada</label>}
        <button type="submit" disabled={!online || savedRecords === null || busy}>Guardar prueba</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {records.length > 1 && <div className="table-scroll"><table>
        <caption>Comparación de pruebas registradas</caption>
        <thead><tr><th>Fecha</th><th>Distancia</th><th>Método</th><th>RSSI</th><th>SNR</th><th>Recepción</th></tr></thead>
        <tbody>{records.map((item, index) => <tr key={index}>
          <td data-label="Fecha">{item.at ? stamp(item.at) : "Sin fecha"}</td><td data-label="Distancia">{number.format(item.meters)} m</td>
          <td data-label="Método">{item.method}</td><td data-label="RSSI">{finite(item.metrics?.rssi) ? item.metrics.rssi + " dBm" : "Sin datos"}</td>
          <td data-label="SNR">{finite(item.metrics?.snr) ? item.metrics.snr + " dB" : "Sin datos"}</td>
          <td data-label="Recepción">{finite(item.metrics?.rate) ? number.format(item.metrics.rate) + " %" : "Sin datos"}</td>
        </tr>)}</tbody>
      </table></div>}
      {records.length > 0 && <ul className="observatory-activity">{records.map((record, index) => <li key={index}>
        <strong>{number.format(record.meters)} m · {record.method}</strong>
        <span>{record.at ? stamp(record.at) : "Fecha sin registrar"} · {record.conditions || "Condiciones sin registrar"}</span>
        {record.metrics && <small>{record.source === "browser" || savedRecords === null ? "Importación local" : record.windowId ? "Ventana guardada" : "Prueba de campo"} · {stamp(record.metrics.at)} ·
          {finite(record.metrics.rssi) ? ` RSSI ${record.metrics.rssi} dBm` : " RSSI sin datos"} ·
          {finite(record.metrics.snr) ? ` SNR ${record.metrics.snr} dB` : " SNR sin datos"} ·
          {finite(record.metrics.rate) ? ` ${number.format(record.metrics.rate)} % recibidos` : " Recepción sin datos"}</small>}
      </li>)}</ul>}
    </div>}
  </section>;
}
