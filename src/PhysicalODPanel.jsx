import React, { useState } from "react";
import { equilibrium, salinityProxy, compareEquilibrium } from "./physicalOD.js";

const show = (v, digits=3) => Number.isFinite(v) ? v.toFixed(digits) : "No disponible";
const parse = (v) => v.trim() === "" ? null : Number(v);
const labels = {temperatura_c:["Temperatura","°C"],ph:["pH",""],conductividad_ms_cm:["Conductividad","mS/cm"],presion_hpa:["Presión atmosférica","hPa"]};
export default function PhysicalODPanel({ last, receiving, online, selected }) {
  const [mode, setMode] = useState("");
  const [manual, setManual] = useState("");
  const [refT, setRefT] = useState("");
  const [refS, setRefS] = useState("");
  const [refP, setRefP] = useState("");
  const [scenario, setScenario] = useState(false);
  const [scenarioT, setScenarioT] = useState("30");
  const [scenarioS, setScenarioS] = useState("35");
  const [scenarioP, setScenarioP] = useState("1013.25");
  const live = online && receiving;
  const sal = mode === "fresh" ? 0 : mode === "manual" ? parse(manual) : mode === "proxy" ? salinityProxy(last?.conductivity) : null;
  const t = scenario ? parse(scenarioT) : last?.temperature;
  const p = scenario ? parse(scenarioP) : last?.pressure;
  const s = scenario ? parse(scenarioS) : sal;
  const current = equilibrium(t,s,p);
  const reference = equilibrium(parse(refT),parse(refS),parse(refP));
  const delta = compareEquilibrium(current,reference);
  const origin = scenario ? "Simulación física" : live ? "Última lectura recibida en vivo" : "Última lectura disponible; no es en vivo";
  const complete = ["temperature","ph","conductivity","pressure"].every(k=>Number.isFinite(last?.[k]));
  const valid = complete && last.ph>=0 && last.ph<=14 && last.conductivity>=0 && last.pressure>0;
  const prediction = !scenario && live && valid && Number.isFinite(selected?.predictionMgL) ? selected.predictionMgL : null;
  const ranges = !scenario && live && valid && Array.isArray(selected?.inputRanges) ? selected.inputRanges : [];
  const outside = ranges.filter(row => row.outside);
  function example() {
    setScenario(true);setScenarioT("30");setScenarioS("35");setScenarioP("1013.25");
    setRefT("25");setRefS("35");setRefP("1013.25");
  }
  function download() {
    const columns = ["origen","fecha_lectura","temperatura_c","ph","conductividad_ms_cm","presion_hpa","salinidad_g_kg","metodo_salinidad","od_equilibrio_mg_l","od_estimado_ml_mg_l","modelo","modo_seleccion","estado_entradas","referencia_temperatura_c","referencia_salinidad_g_kg","referencia_presion_hpa","referencia_tipo","referencia_equilibrio_mg_l","diferencia_mg_l","cambio_relativo_pct","rangos_perfil_json"];
    const values = [origin,scenario?"":last?.at,t,scenario?"":last?.ph,scenario?"":last?.conductivity,p,s,scenario?"escenario":mode,current,prediction,prediction===null?"":selected?.key||selected?.name,prediction===null?"":selected?.selectionMode||"",scenario?"no aplica":!valid?"revisar entradas":selected?.ood?"fuera del perfil":"sin garantía de precisión",parse(refT),parse(refS),parse(refP),reference===null?"":"escenario declarado",reference,delta?.difference,delta?.relative, ranges.length ? JSON.stringify(ranges) : ""];
    const cell = v => '"' + String(v??"").replaceAll('"','""') + '"';
    const blob=new Blob([columns.join(",")+"\n"+values.map(cell).join(",")+"\n"],{type:"text/csv;charset=utf-8"});
    const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download="yakutoring-analisis-fisico.csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  return <section className="home-engine physical-od" aria-labelledby="physical-od-title">
    <div className="home-engine-heading"><h2 id="physical-od-title">Referencia física y condiciones de uso</h2></div>
    <p>El equilibrio con el aire es una referencia calculada; no mide el OD actual ni define por sí solo la salud del agua.</p>
    <div className="home-mode" role="group" aria-label="Procedencia del cálculo">
      <button type="button" aria-pressed={!scenario} onClick={()=>setScenario(false)}>Lectura recibida</button>
      <button type="button" aria-pressed={scenario} onClick={()=>setScenario(true)}>Simulación</button>
    </div>
    <p><strong>Origen:</strong> {origin}</p>
    {scenario ? <div className="home-sensors">
      <label>Temperatura (°C)<input type="number" value={scenarioT} onChange={e=>setScenarioT(e.target.value)} /></label>
      <label>Salinidad (g/kg)<input type="number" value={scenarioS} onChange={e=>setScenarioS(e.target.value)} /></label>
      <label>Presión (hPa)<input type="number" value={scenarioP} onChange={e=>setScenarioP(e.target.value)} /></label>
    </div> : <>
      <label>Supuesto de salinidad <select value={mode} onChange={e=>setMode(e.target.value)}>
        <option value="">Selecciona un supuesto</option>
        <option value="fresh">Escenario de agua dulce (0 g/kg)</option>
        <option value="manual">Salinidad indicada manualmente</option>
        <option value="proxy">Proxy de conductividad (no validado localmente)</option>
      </select></label>
      {mode==="manual" && <label>Salinidad (g/kg)<input type="number" value={manual} onChange={e=>setManual(e.target.value)} /></label>}
      <p>Salinidad utilizada: {show(s)} g/kg. {mode==="proxy"?"Supone composición iónica semejante al agua marina y conductividad específica; no se verifica aquí la compensación a 25 °C.": "Supuesto declarado por el usuario, no medición automática de salinidad."}</p>
    </>}
    <div className="home-sensors">
      <div className="home-sensor"><div><h2>OD de equilibrio aproximado</h2><strong>{show(current)}</strong> <span>mg/L</span></div></div>
      <div className="home-sensor"><div><h2>OD estimado por ML</h2><strong>{show(prediction)}</strong> <span>mg/L</span><p>{prediction===null?"Sin estimación asociada":selected?.name}</p>{prediction!==null && <small>{selected.key} · {selected.selectionMode}</small>}</div></div>
    </div>
    <p role="status">{current===null?"Revisar entradas físicas: temperatura 0–40 °C, salinidad 0–40 g/kg y presión 507–1114 hPa.": "Cálculo físico dentro de su dominio nominal; no garantiza precisión predictiva."}</p>
    {!scenario && <p role="status">{!valid?"Revisar condiciones: entradas ausentes o inválidas.":selected?.ood?"Revisar condiciones: fuera del perfil del modelo.":"Entradas completas; esto no garantiza precisión."}</p>}
    {!scenario && <details open>
      <summary>Rangos de entrada del modelo seleccionado</summary>
      {ranges.length ? <>
        <p>Perfil de {selected.name}. Estos límites pertenecen al modelo cargado, no son umbrales ecológicos ni garantía de precisión.</p>
        <ul className="physical-ranges">{ranges.map(row => <li key={row.feature}>
          <strong>{labels[row.feature]?.[0] || row.feature}</strong>
          <span>{show(row.value)} {labels[row.feature]?.[1]} · perfil {show(row.minimum)} a {show(row.maximum)}</span>
          <span>{row.outside ? "Fuera del rango — revisar" : "Dentro del rango"}</span>
        </li>)}</ul>
        <p role="status">{outside.length ? "Revisar " + outside.map(row => labels[row.feature]?.[0] || row.feature).join(", ") + "; verificar unidades y calibración." : selected.ood ? "Aunque las entradas estén dentro de sus rangos individuales, el perfil conjunto puede quedar fuera de distribución." : "No se garantiza precisión por estar dentro del perfil."}</p>
      </> : <p>Rangos no disponibles para esta lectura o modelo. No se inventan límites del v3 de laboratorio.</p>}
    </details>}
    <details open><summary>Comparar con escenario de referencia</summary>
      <div className="home-sensors">
        <label>Temperatura (°C)<input type="number" value={refT} onChange={e=>setRefT(e.target.value)} /></label>
        <label>Salinidad (g/kg)<input type="number" value={refS} onChange={e=>setRefS(e.target.value)} /></label>
        <label>Presión (hPa)<input type="number" value={refP} onChange={e=>setRefP(e.target.value)} /></label>
      </div>
      <p>Referencia declarada (escenario): {show(reference)} mg/L.</p>
      <p>Diferencia: {show(delta?.difference)} mg/L · Cambio relativo: {show(delta?.relative,2)} %.</p>
      <p>Si cambian varias variables, la comparación representa su efecto conjunto, no una pérdida observada de OD.</p>
      <button type="button" onClick={example}>Ejemplo físico 25 → 30 °C</button>
    </details>
    <button type="button" onClick={download} disabled={current===null}>Exportar análisis CSV</button>
  </section>;
}
