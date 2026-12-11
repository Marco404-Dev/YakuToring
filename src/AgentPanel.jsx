import React, { useEffect, useRef, useState } from "react";
import { TalkButton, studioRequest, studioWrite, submitShared, useStudio, YakuFace } from "./StudioIntegration.jsx";
import "./agent-workspace.css";
import { stamp, useHomeHistory } from "./HomeObservatory.jsx";

const examples = [
  {
    icon: "waves",
    title: "Comparar equilibrio",
    hint: "¿Qué cambia al calentarse el agua?",
    tag: "Escenario simulado",
    question:
      "Compara 25 y 30 °C, con salinidad 35 g/kg y presión 1013,25 hPa. Son escenarios simulados. Explica el cambio en mg/L y %.",
  },
  {
    icon: "drop",
    title: "Estimar oxígeno",
    hint: "Prueba el modelo con cuatro sensores",
    tag: "Ejemplo de archivo",
    question:
      "Estima OD con v3 calibrado: temperatura 23,69 °C, pH 5,2, conductividad anotada 1,887 mS/cm y presión 999 hPa. Procedencia: archivo.",
  },
  {
    icon: "evidence",
    title: "Entender el modelo",
    hint: "Explora sus resultados y sus límites",
    tag: "Evidencia de laboratorio",
    question:
      "Consulta la evidencia y compara MAE y máximo observado de v3 y v3 calibrado. ¿Por qué se seleccionó el calibrado y qué límites tiene?",
  },
  {
    icon: "readings",
    title: "Consultar lecturas",
    hint: "Revisa el registro del dispositivo",
    tag: "Datos disponibles",
    question:
      "Consulta las últimas diez lecturas del dispositivo. Si no hay ninguna, dilo y no inventes datos.",
  },
];
const toolNames = {
  consultar_lecturas: "Lecturas del dispositivo",
  consultar_evidencia: "Evidencia de laboratorio",
  calcular_equilibrio: "Cálculo de equilibrio",
  comparar_equilibrio: "Comparación de escenarios",
  estimar_laboratorio: "Estimación con CatBoost",
};

const origins = { mic: "Micrófono", web: "Chat web", written: "Yaku", spoken: "Yaku · Voz", touch: "Nextion" };
const clock = new Intl.DateTimeFormat("es-PE", { hour: "2-digit", minute: "2-digit", timeZone: "America/Lima" });
const number = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 3 });

function LatestReading({ reading, receiving, estimate }) {
  const entries = [
    ["Agua", reading?.temperature, "°C"], ["pH", reading?.ph, ""],
    ["Conductividad", reading?.conductivity, "mS/cm"], ["Presión", reading?.pressure, "hPa"],
  ];
  return <section className="agent-reading" aria-label="Últimas mediciones de la boya">
    <div className="agent-section-heading"><h3>Boya</h3><a href="#iot">Monitoreo ↗</a></div>
    <dl>{entries.map(([label, value, unit]) => <div key={label}><dt>{label}</dt><dd>
      {Number.isFinite(value) ? number.format(value) : "—"} {Number.isFinite(value) && <small>{unit}</small>}
    </dd></div>)}</dl>
    <p className="agent-estimate"><strong>OD estimado · {Number.isFinite(estimate?.od_estimado_mg_l) ? number.format(estimate.od_estimado_mg_l) + " mg/L" : "Sin dato"}</strong>
      {estimate?.at && <small>{stamp(estimate.at)} · {estimate.modelName || estimate.od_model_name || "CatBoost de la estación"}</small>}</p>
    <p>{reading?.at ? (receiving ? "Última recepción · " : "Último dato · ") + clock.format(new Date(reading.at)) : "Sin lecturas recibidas"}</p>
  </section>;
}

function Actions({ message, shared, command, onError }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(message.full_text || message.text);
      setCopied(true);
    } catch {
      onError("No se pudo copiar la respuesta.");
    }
  }
  return <div className="agent-message-actions">
    {shared && !message.offline && <button type="button" onClick={() => command("replay", { message: message.id })}
      aria-label="Reproducir respuesta" title="Reproducir respuesta"><svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M6 4l10 6-10 6z" />
      </svg></button>}
    <button type="button" onClick={copy} aria-label={copied ? "Respuesta copiada" : "Copiar respuesta"} title="Copiar respuesta">
      <svg viewBox="0 0 20 20" aria-hidden="true">{copied ? <path d="m4 10 4 4 8-8" /> :
        <><rect x="7" y="7" width="9" height="9" rx="1.5" /><path d="M13 4H5a1 1 0 0 0-1 1v8" /></>}</svg>
    </button>
  </div>;
}

export default function AgentPanel({ api, reading, receiving, estimate, online }) {
  const archive = useHomeHistory(api, online && !estimate, "1h");
  const latestEstimate = estimate || archive.latest?.findLast((row) => Number.isFinite(row.od_estimado_mg_l));
  const studio = useStudio(api);
  const telemetry = studio.snapshot?.telemetry;
  const shared = studio.local && studio.snapshot?.online && studio.snapshot.agent?.stage === "listo";
  const [speak, setSpeak] = useState(() => localStorage.getItem("yakutoring-reply-voice") !== "off");
  const [question, setQuestion] = useState("");
  const [scientific, setScientific] = useState(false);
  const [status, setStatus] = useState(null);
  const [offlineMessages, setOfflineMessages] = useState([]);
  const [trace, setTrace] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const [follow, setFollow] = useState(true);
  const history = useRef(null);
  const input = useRef(null);
  const messages = [...(studio.snapshot?.events ?? []), ...offlineMessages]
    .filter(({ kind }) => kind !== "notice").sort((a, b) => a.time - b.time);
  const lastMessage = messages.at(-1)?.id;

  useEffect(() => {
    let active = true;
    api("research-agent/status").then((value) => { if (active) setStatus(value); }).catch(() => {});
    return () => { active = false; };
  }, [api]);

  useEffect(() => {
    if (follow && history.current) history.current.scrollTop = history.current.scrollHeight;
  }, [lastMessage, busy, follow]);

  async function command(action, payload = {}) {
    setError("");
    try {
      const signal = AbortSignal.timeout(12000);
      const { id } = await studioWrite("control", { action, ...payload }, signal);
      if (action !== "clear") return true;
      for (let i = 0; i < 20; i++) {
        const result = await studioRequest("/studio-local/api/result/" + id, signal);
        if (result?.error) throw new Error(result.error);
        if (result?.confirmed) return true;
        await new Promise((resolve) => setTimeout(resolve, 350));
      }
      setError("Yaku aún no confirmó la nueva conversación.");
      return false;
    } catch (exception) {
      setError(exception.message);
      return false;
    }
  }

  async function newChat() {
    if (shared && !await command("clear")) return;
    setOfflineMessages([]);
    setQuestion("");
    setTrace([]);
    setError("");
    setFollow(true);
    input.current?.focus();
  }



  async function stopVoice() {
    try {
      await studioWrite("cancel", { id: telemetry.voice_cancel_id }, AbortSignal.timeout(5000));
    } catch {
      setError("No se pudo detener el audio de la laptop.");
    }
  }

  async function submit(event, preset) {
    event.preventDefault();
    const text = (preset || question).trim();
    if (!text || busy || (!shared && !status?.ready)) return;
    setBusy(true);
    setQuestion("");
    setError("");
    setTrace([]);
    setFollow(true);
    try {
      if (shared) {
        const reply = await submitShared(text, speak, preset ? false : scientific, AbortSignal.timeout(100000));
        setTrace(reply.trace ?? []);
      } else {
        const stamp = Date.now() / 1000;
        setOfflineMessages((previous) => [...previous, { id: crypto.randomUUID(), kind: "web", text, time: stamp, offline: true }]);
        const reply = await api("research-agent/chat", { question: text });
        setOfflineMessages((previous) => [...previous, {
          id: crypto.randomUUID(), kind: "written", text: reply.answer, time: Date.now() / 1000, offline: true,
        }]);
        setTrace(reply.trace ?? []);
      }
    } catch (exception) {
      setError(exception.message);
      if (!preset) setQuestion(text);
    } finally {
      setBusy(false);
      input.current?.focus();
    }
  }

  const label = shared ? (telemetry?.song ? "Música · " + telemetry.song : telemetry?.chat_stage || telemetry?.session || "En reposo")
    : studio.snapshot?.online ? "Studio conectado · conversación física sin confirmar" : studio.local ? "Studio sin confirmación" : "Consulta científica web";
  const services = [
    ["Asistente web", status?.ready ? "Disponible" : status ? "No disponible" : "Sin confirmar"],
    ["Reconocimiento de voz", shared ? "Agente listo" : "Sin confirmar"],
    ["Yaku Studio", studio.snapshot?.online ? "En línea" : studio.snapshot ? "Sin respuesta" : "Sin confirmar"],
    ["Nextion", studio.snapshot?.online && telemetry?.nextion_confirmed === true ? "Confirmada" : "Sin confirmar"],
  ];
  return (
    <div className="agent-workbench">
      <aside className="agent-device" aria-label="Controles de Yaku">
        <div className="agent-device-head"><strong>Yaku</strong><span data-connected={studio.snapshot?.online === true}><i />{studio.snapshot?.online ? "Studio en línea" : "Studio sin confirmar"}</span></div>
        <div className="agent-face"><YakuFace studio={studio} /></div>
        <p className="agent-device-status" aria-live="polite">{label}</p>
        <div className="agent-device-actions"><TalkButton studio={studio} compact /></div>
        {studio.local && <div className="agent-audio-settings">
            <div className="agent-device-options">
              <label className="agent-checkbox"><input type="checkbox" checked={speak} onChange={(event) => {
                setSpeak(event.target.checked);
                localStorage.setItem("yakutoring-reply-voice", event.target.checked ? "on" : "off");
              }} /> Leer respuestas del chat</label>
            </div>
        </div>}
        <dl className="agent-service-grid">{services.map(([name, state]) => <div key={name}><dt>{name}</dt><dd>{state}</dd></div>)}</dl>
        <LatestReading reading={reading} receiving={receiving} estimate={latestEstimate} />

      </aside>
      <section className="agent-conversation" aria-label="Conversación compartida">
        <header className="agent-chat-head"><div><h1>Agente Yaku</h1><p>{shared ? "Conversación compartida" : "Consulta científica web"}</p></div>
          <button type="button" onClick={newChat} disabled={busy}>＋ Nueva conversación</button>
        </header>
        <div ref={history} className="agent-message-list" role="log" onScroll={({ currentTarget }) =>
          setFollow(currentTarget.scrollHeight - currentTarget.scrollTop - currentTarget.clientHeight < 56)}>
          {!messages.length && <div className="agent-empty">
            <span aria-hidden="true">≈</span><h2>¿Qué quieres consultar?</h2>
            <div>{[
              ["Oxígeno disuelto", "¿Cuál es el último OD estimado y de qué fecha es?"],
              ["Modelos de OD", "¿Qué modelos de OD están disponibles y cómo se evaluaron?"],
              ["Estado ambiental", "Resume el estado de la boya y las últimas mediciones disponibles. Indica si son históricas."],
            ].map(([name, prompt]) => <button type="button" key={name}
              onClick={() => { setQuestion(prompt); setScientific(true); input.current?.focus(); }}>{name}</button>)}</div>
          </div>}
          {messages.map((message) => {
            const reply = ["spoken", "written"].includes(message.kind);
            return <article className="agent-message" data-author={reply ? "yaku" : "user"} key={message.id}>
              <div className="agent-message-meta"><span>{origins[message.kind] || "Yaku"}</span><time>{clock.format(message.time * 1000)}</time></div>
              <div className="agent-bubble">{message.text}</div>
              {message.full_text && <details><summary>Respuesta completa</summary><p>{message.full_text}</p></details>}
              {reply && <Actions message={message} shared={shared} command={command} onError={setError} />}
            </article>;
          })}
          {busy && <p className="agent-processing" role="status">Yaku está procesando la consulta…</p>}
        </div>
        <div className="agent-composer">
          {!follow && <button type="button" className="agent-jump" onClick={() => setFollow(true)}>Ir al último mensaje ↓</button>}
          {error && <p className="agent-error" role="alert">{error}</p>}
          <form onSubmit={submit}><label className="sr-only" htmlFor="agent-question">Escribe tu pregunta</label>
            <textarea id="agent-question" ref={input} value={question} maxLength={shared ? 1000 : 3000} rows={2}
              placeholder="Pregunta sobre la boya o el agua…" onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  event.currentTarget.form.requestSubmit();
                }
              }} />
            <div className="agent-composer-actions"><TalkButton studio={studio} />
              {telemetry?.voice_cancel_id && <button type="button" onClick={stopVoice}>Detener voz de laptop</button>}
              <button className="agent-send" type="submit" disabled={busy || !question.trim() || (!shared && !status?.ready)}>Enviar ↑</button></div>
          </form>
          <div className="agent-secondary">
            <details><summary>Herramientas científicas</summary>
              <div className="agent-tool-menu">
                {shared && <label className="agent-checkbox"><input type="checkbox" checked={scientific} onChange={(event) => setScientific(event.target.checked)} /> Consulta científica</label>}
                {shared && <button type="button" disabled={busy} onClick={(event) => submit(event, "¿Cómo está la boya?")}>Estado de la boya</button>}
                {shared && <button type="button" disabled={busy} onClick={(event) => submit(event, "¿Cambió el pH en la última hora?")}>pH en la última hora</button>}
                <a href="#anomalias">Ver alertas de la boya ↗</a>
                <p>Modelo local · {status?.model || "Sin confirmación"}.</p>
                <p>Para calcular equilibrio, indica temperatura, presión y salinidad.</p>
                {examples.map(({ title, question: sample }) => <button key={title} type="button" onClick={() => {
                  setQuestion(sample); setScientific(true); input.current?.focus();
                }}>{title}</button>)}
                {trace.length > 0 && <details><summary>Resultados verificados ({trace.length})</summary>
                  {trace.map((item, index) => <details key={index}><summary>{toolNames[item.tool] || item.tool}</summary><pre>{JSON.stringify(item.result, null, 2)}</pre></details>)}
                </details>}
              </div>
            </details>
            <span>Enter para enviar · Mayús + Enter para nueva línea</span>
          </div>
        </div>
      </section>
    </div>
  );
}
