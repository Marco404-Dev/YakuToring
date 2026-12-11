import React, { useRef, useState } from "react";
import { oxygenSaturation } from "./environment.js";
import { dotablesSalinity } from "./oxygen-conductance.js";
import HomeExport, { exportOxygenJson } from "./HomeExport.jsx";
import { stamp, VariableArrows } from "./HomeObservatory.jsx";

const axes = [
  { key: "temperature", name: "Temperatura del agua", unit: "°C", min: 0, max: 40, step: .1 },
  { key: "conductivity", name: "Conductividad eléctrica", unit: "mS/cm", min: 0, max: 59.118, step: .001 },
  { key: "pressure", name: "Presión atmosférica", unit: "hPa", min: 507, max: 1114, step: .1 },
];
const empty = { temperature: null, conductivity: null, pressure: null, salinity: null, method: "external", kind: "device_provisional", marine: false };
const fmt = (value, digits = 2) => Number.isFinite(value) ? value.toFixed(digits) : "Sin dato";
const numeric = (value) => value === "" ? null : Number(value);
const salt = (scenario) => scenario.method === "conductance"
  ? dotablesSalinity(scenario.conductivity, scenario.kind, scenario.marine) : scenario.salinity;
const solve = (scenario) => oxygenSaturation(scenario.temperature, scenario.pressure, salt(scenario));

function Inputs({ scenario, update, readOnly = false }) {
  return <>
    {axes.map(({ key, name, unit, min, max, step }) => <div className="od-input" key={key}>
      <label>{name} ({unit})<input type="number" min={min} max={max} step="any" readOnly={readOnly}
        value={scenario[key] ?? ""} onChange={(event) => update({ [key]: numeric(event.target.value) })} /></label>
      {!readOnly && <input type="range" aria-label={`Ajustar ${name}`} min={min} max={max} step={step}
        value={scenario[key] ?? min} onChange={(event) => update({ [key]: event.target.valueAsNumber })} />}
    </div>)}
    <label>Tipo de conductividad<select value={scenario.kind} disabled={readOnly} onChange={(event) => update({ kind: event.target.value, marine: false })}>
      <option value="device_provisional">Provisional o sin compensación documentada</option>
      <option value="in_situ">In situ · a temperatura de la muestra</option>
      <option value="specific_25c">Específica a 25 °C · verificada externamente</option>
    </select></label>
    <details className="od-correction" open={scenario.method === "conductance" ? true : undefined}>
      <summary>Corrección por salinidad</summary>
      <label>Origen de la corrección<select value={scenario.method} onChange={(event) => update({ method: event.target.value })}>
        <option value="external">Salinidad externa o de escenario</option><option value="conductance">Derivación DOTABLES</option>
      </select></label>
      {scenario.method === "external" ? <label>Salinidad declarada (g/kg)<input type="number" min="0" max="40" step="any"
        value={scenario.salinity ?? ""} onChange={(event) => update({ salinity: numeric(event.target.value) })} /></label> :
        <label className="od-check"><input type="checkbox" checked={scenario.marine} disabled={scenario.kind !== "specific_25c"}
          onChange={(event) => update({ marine: event.target.checked })} /> Composición iónica comparable a mezclas de agua de mar, verificada para esta muestra</label>}
    </details>
  </>;
}

function PhysicalCurve({ scenario, result }) {
  const [axisKey, setAxisKey] = useState("temperature");
  const [hover, setHover] = useState(null);
  const chart = useRef(null);
  const canDerive = scenario.method === "conductance" && Number.isFinite(salt(scenario));
  const options = axes.filter(({ key }) => key !== "conductivity" || canDerive);
  const axis = options.find(({ key }) => key === axisKey) || options[0];
  const points = Array.from({ length: 61 }, (_, index) => {
    const input = axis.min + (axis.max - axis.min) * index / 60;
    return { input, value: solve({ ...scenario, [axis.key]: input }) };
  }).filter(({ value }) => Number.isFinite(value));
  const values = points.map(({ value }) => value);
  const min = Math.floor(Math.min(...values)), max = Math.ceil(Math.max(...values));
  const x = (value) => 57 + (value - axis.min) / (axis.max - axis.min) * 563;
  const y = (value) => 206 - (value - min) / Math.max(max - min, 1) * 177;
  const active = points[Math.min(hover ?? 0, points.length - 1)];
  return <div className="od-curve">
    <div className="observatory-heading"><label>Variable en el eje X<select value={axis.key} onChange={(event) => { setAxisKey(event.target.value); setHover(null); }}>
      {options.map(({ key, name }) => <option key={key} value={key}>{name}</option>)}</select></label>
      <div className="od-switch"><VariableArrows options={options} value={axis.key} onChange={(key) => { setAxisKey(key); setHover(null); }} /><span>{options.indexOf(axis) + 1} / {options.length}</span></div>
      {points.length > 1 && <HomeExport chart={chart} title="Curva teórica · Benson–Krause" file="equilibrio-benson-krause"
        lines={[`Variación de ${axis.name} (${axis.unit}) · OD de equilibrio (mg/L)`, axis.key === "conductivity" ? "Salinidad derivada en cada punto · DOTABLES" : `Salinidad del escenario: ${fmt(salt(scenario))} g/kg`]} />}
    </div>
    {points.length > 1 ? <>
      <svg ref={chart} viewBox="0 0 654 255" role="img" aria-label={`Curva teórica de OD frente a ${axis.name}`}
        onPointerMove={(event) => {
          const matrix = event.currentTarget.getScreenCTM();
          if (!matrix) return;
          const position = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse()).x;
          setHover(points.reduce((nearest, point, index) =>
            Math.abs(x(point.input) - position) < Math.abs(x(points[nearest].input) - position) ? index : nearest, 0));
        }} onPointerLeave={() => setHover(null)}>
        <text x="8" y="18">mg/L</text>
        {[0, .25, .5, .75, 1].map((part) => {
          const value = min + (max - min) * part;
          const input = axis.min + (axis.max - axis.min) * part;
          return <g key={part}><path className="observatory-grid" d={`M57 ${y(value)}H620`} />
            <text x="48" y={y(value) + 4} textAnchor="end">{fmt(value, 1)}</text>
            <text x={x(input)} y="226" textAnchor="middle">{fmt(input, 1)}</text></g>;
        })}
        <polyline className="observatory-line" points={points.map(({ input, value }) => `${x(input)},${y(value)}`).join(" ")} />
        {Number.isFinite(result) && Number.isFinite(scenario[axis.key]) && <circle className="observatory-point" cx={x(scenario[axis.key])} cy={y(result)} r="5"><title>Escenario seleccionado</title></circle>}
        {hover !== null && active && <circle className="observatory-point" cx={x(active.input)} cy={y(active.value)} r="4" />}
        <text x="338" y="248" textAnchor="middle">{axis.name} ({axis.unit})</text>
      </svg>
      <label>Explorar curva<input type="range" aria-label="Punto de la curva" min="0" max={points.length - 1} value={hover ?? 0}
        onChange={(event) => setHover(event.target.valueAsNumber)} /></label>
      <p className="home-meta">{hover !== null && active ? `${fmt(active.input)} ${axis.unit} · ${fmt(active.value)} mg/L` : "Curva teórica con las demás condiciones constantes · punto destacado: escenario seleccionado"}</p>
    </> : <p className="od-empty">Completa la corrección y las condiciones constantes para generar la curva.</p>}
  </div>;
}

export default function PhysicalOxygen({ last, latest, receiving, onSaveSalinity }) {
  const [view, setView] = useState("individual");
  const [source, setSource] = useState(receiving ? "live" : "archive");
  const [manual, setManual] = useState(empty);
  const [correction, setCorrection] = useState({ method: "external", salinity: null });
  const [probe, setProbe] = useState(null);
  const [paired, setPaired] = useState(null);
  const [scenarios, setScenarios] = useState([empty, empty]);
  const observation = source === "live" ? receiving ? last : null : latest;
  const scenario = source === "manual" ? manual : { ...empty, ...observation, ...correction };
  const update = (values) => {
    setPaired(null);
    if (source === "manual") setManual((old) => ({ ...old, ...values }));
    else setCorrection((old) => ({ ...old, ...values }));
  };
  const pairingKey = source === "manual" ? "manual" : observation?.at;
  const result = solve(scenario);
  const comparison = scenarios.map(solve);
  const difference = comparison.every(Number.isFinite) ? comparison[1] - comparison[0] : null;
  return <section className="od-workbench" aria-label="Equilibrio Benson–Krause">
    <div className="observatory-heading"><h2>Equilibrio de oxígeno disuelto — Benson–Krause</h2>
      <div className="od-switch" role="group" aria-label="Vista del modelo físico">
        <button type="button" aria-pressed={view === "individual"} onClick={() => setView("individual")}>Cálculo individual</button>
        <button type="button" aria-pressed={view === "compare"} onClick={() => setView("compare")}>Comparación de escenarios</button>
      </div></div>
    {view === "individual" ? <div className="od-split">
      <section className="od-controls">
        <label>Procedencia<select value={source} onChange={(event) => { setSource(event.target.value); setPaired(null); setProbe(null); }}>
          <option value="live">Lectura actual de la boya</option><option value="archive">Última lectura registrada</option><option value="manual">Entrada manual</option>
        </select></label>
        <p className="home-meta">{source === "manual" ? "Condiciones declaradas" : observation ? stamp(observation.at) : "Lectura no disponible"}</p>
        <Inputs scenario={scenario} update={update} readOnly={source !== "manual"} />
        <label>OD de sonda (mg/L) · opcional<input type="number" min="0" step="any" value={probe ?? ""}
          onChange={(event) => { setProbe(numeric(event.target.value)); setPaired(null); }} /></label>
        {Number.isFinite(probe) && probe >= 0 && <label className="od-check"><input type="checkbox" checked={Boolean(pairingKey && paired === pairingKey)} disabled={!pairingKey} onChange={(event) => setPaired(event.target.checked ? pairingKey : null)} /> La sonda corresponde a la misma muestra y condiciones</label>}
      </section>
      <section className="od-result">
        <p className="od-result-label">OD de equilibrio · teórico</p><div className="od-number">{fmt(result)} <small>{Number.isFinite(result) && "mg/L"}</small></div>
        <p>{salt(scenario) === null ? "Corrección por salinidad no disponible para estas entradas." : `Corrección · ${fmt(salt(scenario))} g/kg (${scenario.method === "conductance" ? "estimación DOTABLES" : "valor declarado"})`}</p>
        {salt(scenario) !== null && !Number.isFinite(result) && <p>El dominio de cálculo requiere 0–40 °C, 507–1114 hPa y 0–40 g/kg.</p>}
        {Number.isFinite(result) && scenario.method === "external" && <button type="button" onClick={() => onSaveSalinity(salt(scenario))}>Usar salinidad declarada como escenario de Inicio</button>}
        {Number.isFinite(probe) && probe >= 0 && <p>OD indicado de sonda · {fmt(probe)} mg/L
          {pairingKey && paired === pairingKey && Number.isFinite(result) && result > 0 && ` · Saturación ${fmt(100 * probe / result)} % · ${probe < result ? "Déficit" : "Exceso"} ${fmt(Math.abs(probe - result))} mg/L`}</p>}
        <PhysicalCurve scenario={scenario} result={result} />
      </section>
    </div> : <>
      <div className="od-scenarios">{scenarios.map((item, index) => <section className="od-controls" key={index}>
        <h3>Escenario {index === 0 ? "A" : "B"} · hipotético</h3>
        <Inputs scenario={item} update={(values) => setScenarios((old) => old.map((row, position) => position === index ? { ...row, ...values } : row))} />
        <strong className="od-number">{fmt(comparison[index])} <small>{Number.isFinite(comparison[index]) && "mg/L"}</small></strong>
      </section>)}</div>
      {difference !== null && <div className="od-comparison-result">
        {comparison.map((value, index) => <div key={index}><b>{index ? "B" : "A"}</b><meter min="0" max={Math.max(...comparison, 1)} value={value} aria-label={`OD de escenario ${index ? "B" : "A"}`} />{fmt(value)} mg/L</div>)}
        <p>Diferencia B − A · {fmt(difference)} mg/L · diferencia absoluta {fmt(Math.abs(difference))} mg/L{comparison[0] > 0 && ` · ${fmt(100 * difference / comparison[0])} % respecto a A`}</p>
        <button type="button" onClick={() => exportOxygenJson("comparacion_equilibrio", { method: "Benson–Krause", source: "escenarios hipotéticos", scenarios, equilibriumMgL: comparison, differenceMgL: difference })}>Exportar escenarios en JSON</button>
      </div>}
    </>}
    <p className="home-meta">La boya aporta EC provisional. DOTABLES requiere conductancia específica a 25 °C y composición iónica comparable. La presión del BME280 es atmosférica. El resultado expresa equilibrio con la atmósfera. <a href="https://www.usgs.gov/tools/dotables">Metodología USGS DOTABLES</a></p>
  </section>;
}
