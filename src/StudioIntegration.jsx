import React, { useEffect, useRef, useState } from "react";
import "./studio-integration.css";

export function useStudio(api, active = true) {
  const [local, setLocal] = useState(false);
  const [snapshot, setSnapshot] = useState(null);
  const [visuals, setVisuals] = useState([]);
  useEffect(() => {
    if (!active) return;
    let source;
    let cancelled = false;
    api("studio-availability").then(async ({ local: allowed }) => {
      if (cancelled) return;
      setLocal(allowed);
      if (!allowed) return;
      source = new EventSource("/studio-local/events");
      source.onmessage = ({ data }) => setSnapshot(JSON.parse(data));
      source.onerror = () => setSnapshot((previous) => ({ ...previous, online: false }));
      try {
        const response = await fetch("/studio-local/api/catalog");
        if (response.ok && !cancelled) setVisuals((await response.json()).visuals);
      } catch { /* The original face stays visible until Studio is available. */ }
    }).catch(() => {});
    return () => { cancelled = true; source?.close(); };
  }, [api, active]);
  return { local, snapshot, visuals };
}

export function YakuFace({ studio, compact = false }) {
  const reducedMotion = useRef(typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)"));
  const [index, setIndex] = useState(0);
  const visual = studio?.snapshot?.online && studio.snapshot.telemetry?.visual;
  const frames = studio?.visuals.find(({ id }) => id === visual)?.frames;
  useEffect(() => {
    setIndex(0);
    if (compact || !frames?.length || reducedMotion.current?.matches) return;
    const timer = setInterval(() => setIndex((i) => (i + 1) % frames.length), 80);
    return () => clearInterval(timer);
  }, [frames, compact]);
  return (
    <img className={compact ? "studio-face studio-face--compact" : "studio-face"}
      width="480" height="272" alt="Rostro de Yaku"
      src={frames?.length ? "/studio-local/frames/" + String(frames[index % frames.length]).padStart(3, "0") + ".png" : "/yaku-face.png"}
    />
  );
}

export function SharedHistory({ snapshot }) {
  const list = useRef(null);
  const follow = useRef(true);
  const messages = snapshot?.events ?? [];
  useEffect(() => {
    if (follow.current && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [messages]);
  const origins = { mic: "Micrófono", web: "Chat web", spoken: "Yaku · voz", written: "Yaku · texto", notice: "Diagnóstico" };
  const current = snapshot?.telemetry;
  return (
    <section className="shared-chat" aria-label="Conversación compartida">
      <header><h3>Conversación compartida</h3>
        <output aria-live="polite">{snapshot?.agent?.stage === "listo" && snapshot.online
          ? current?.song ? "Música · " + current.song : current?.chat_stage || current?.session || "En reposo"
          : snapshot ? "Yaku física desconectada" : "Conectando con Yaku"}</output>
      </header>
      <div ref={list} className="shared-chat__history" aria-live="polite" onScroll={({ currentTarget: el }) => {
        follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 44;
      }}>
        {messages.filter(({ kind }) => kind !== "notice").map((message) => <article key={message.id} data-origin={message.kind}>
          <small>{origins[message.kind] || "Yaku"} · <time dateTime={new Date(message.time * 1000).toISOString()}>
            {new Date(message.time * 1000).toLocaleTimeString("es-PE", { hour: "2-digit", minute: "2-digit", timeZone: "America/Lima" })}
          </time></small>
          <p>{message.text}</p>
          {message.full_text && <details><summary>Respuesta completa</summary><p>{message.full_text}</p></details>}
        </article>)}
        {!messages.some(({ kind }) => kind !== "notice") && <p>Habla con Yaku o escribe una pregunta abajo.</p>}
      </div>
    </section>
  );
}

export async function studioRequest(path, signal, init) {
  const response = await fetch(path, { ...init, signal });
  const value = await response.json();
  if (!response.ok) throw new Error(value.error);
  return value;
}

export async function studioWrite(route, payload, signal) {
  const auth = await studioRequest("/api/auth/me", signal);
  return studioRequest("/studio-local/api/" + route, signal, {
    method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": auth.csrf },
    body: JSON.stringify(payload),
  });
}

export function AudioOutput({ local }) {
  const [output, setOutput] = useState(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const audibleOutput = useRef(localStorage.getItem("yaku-last-audible-output") || "yaku");
  useEffect(() => {
    if (!local) return;
    const controller = new AbortController();
    studioRequest("/studio-local/api/config", controller.signal)
      .then(({ values }) => {
        const selected = values.audio_output || "yaku";
        if (selected !== "silent") audibleOutput.current = selected;
        setOutput(selected);
      })
      .catch(() => {
        if (!controller.signal.aborted) setMessage("No se pudo consultar la salida de audio.");
      });
    return () => controller.abort();
  }, [local]);
  if (!local) return null;
  async function changeOutput(nextOutput) {
    setSaving(true);
    setMessage("");
    try {
      await studioWrite("config", { audio_output: nextOutput }, AbortSignal.timeout(5000));
      setOutput(nextOutput);
      if (nextOutput !== "silent") {
        audibleOutput.current = nextOutput;
        localStorage.setItem("yaku-last-audible-output", nextOutput);
      }
    } catch {
      setMessage("No se pudo cambiar la salida de audio.");
    } finally {
      setSaving(false);
    }
  }
  return <div className="agent-audio">
    <label>Salida de audio
      <select value={output ?? ""} disabled={output === null || saving} onChange={(event) => changeOutput(event.target.value)}>
        {output === null && <option value="">Cargando…</option>}
        <option value="yaku">Parlante de Yaku</option>
        <option value="laptop">Laptop</option>
        <option value="both">Laptop y parlante de Yaku</option>
        <option value="silent">Silencio</option>
      </select>
    </label>
    <button className="agent-icon-button" type="button" disabled={output === null || saving}
      aria-label={output === "silent" ? "Restaurar sonido" : "Silenciar salida"}
      title={output === "silent" ? "Restaurar sonido" : "Silenciar salida"}
      onClick={() => changeOutput(output === "silent" ? audibleOutput.current : "silent")}>
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 8h3l4-3v10l-4-3H3z" />
        {output === "silent" ? <path d="m13 8 4 4m0-4-4 4" /> : <path d="M13 7a4 4 0 0 1 0 6m2-8a6 6 0 0 1 0 10" />}</svg>
    </button>
    {message && <small role="status">{message}</small>}
  </div>;
}

export function TalkButton({ studio, compact = false }) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const ready = studio.snapshot?.online && studio.snapshot.agent?.stage === "listo";
  if (!studio.local) return null;
  async function listen() {
    setPending(true);
    setMessage("");
    try {
      const signal = AbortSignal.timeout(12000);
      const { values } = await studioRequest("/studio-local/api/config", signal);
      if (values.muted) throw new Error("El micrófono está silenciado en Yaku Studio.");
      const { id } = await studioWrite("control", { action: "listen" }, signal);
      for (let i = 0; i < 18; i++) {
        const result = await studioRequest("/studio-local/api/result/" + id, signal);
        if (result?.error) throw new Error(result.error);
        if (result?.confirmed) {
          setMessage("Ya puedes hablarle a Yaku.");
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
      setMessage("La escucha aún no se ha confirmado.");
    } catch (error) {
      setMessage(error.name === "TimeoutError" ? "La escucha aún no se ha confirmado." : error.message);
    } finally {
      setPending(false);
    }
  }
  return <>
    <button type="button" className={compact ? "agent-icon-button" : undefined} aria-label="Hablar" title="Hablar"
      disabled={!ready || pending || Boolean(studio.snapshot?.telemetry?.song)}
      onClick={listen}>{compact ? <svg viewBox="0 0 20 20" aria-hidden="true">
        <rect x="7.5" y="2.5" width="5" height="9" rx="2.5" /><path d="M5 9a5 5 0 0 0 10 0m-5 5v3m-3 0h6" />
      </svg> : "Hablar"}</button>
    {message && <small role="status">{message}</small>}
  </>;
}

export function ChristmasMusic({ studio, compact = false }) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const song = studio.snapshot?.telemetry?.song;
  const ready = studio.snapshot?.online && studio.snapshot.agent?.stage === "listo";
  if (!studio.local) return null;
  async function toggleMusic() {
    setPending(true);
    setMessage("");
    try {
      await studioWrite("control", { action: "music", command: song ? "stop" : "christmas" }, AbortSignal.timeout(5000));
      if (!compact) setMessage(song ? "Se solicitó detener la música." : "Se solicitó reproducir los villancicos.");
    } catch (error) {
      setMessage(error.message || "No se pudo controlar la música.");
    } finally {
      setPending(false);
    }
  }
  const title = song ? "Detener música" : "Música navideña";
  return <div className="agent-music">
    <button type="button" className={compact ? "agent-icon-button" : "yaku-agent__send"}
      aria-label={title} title={title} disabled={!ready || pending} onClick={toggleMusic}>
      {compact ? <svg viewBox="0 0 20 20" aria-hidden="true">
        {song ? <rect x="5" y="5" width="10" height="10" rx="1" /> :
          <><path d="M8 14V5l8-2v9M8 7l8-2" /><ellipse cx="5.5" cy="14.5" rx="2.5" ry="1.5" /><ellipse cx="13.5" cy="12.5" rx="2.5" ry="1.5" /></>}
      </svg> : title}
    </button>
    {(!compact || message) && <small role="status">{song && !compact ? `Reproduciendo: ${song}` : message}</small>}
  </div>;
}

export async function submitShared(question, speak, scientific, signal) {
  const { id } = await studioWrite("control", { action: "chat", text: question, speak, scientific }, signal);
  for (let i = 0; i < 190; i++) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    const result = await studioRequest("/studio-local/api/result/" + id, signal);
    if (result?.error) throw new Error(result.error);
    if (result?.answer) return result;
  }
  throw new Error("La consulta sigue en ejecución. Revisa la conversación.");
}

export default function StudioPanel({ api }) {
  const { local, snapshot } = useStudio(api);
  if (!local) return <p>Abre la plataforma en esta computadora para usar los controles de Yaku Studio.</p>;
  if (snapshot?.online === false) return <p role="status">Abre Yaku Studio desde la bandeja para activar sus herramientas.</p>;
  return <iframe title="Herramientas de Yaku Studio" className="studio-embed" src="/studio-local/#inicio" />;
}

export function ThemeSelector({ theme, onChange }) {
  return <div className="theme-switch" role="group" aria-label="Tema de la plataforma">
    {[["light", "☀", "Claro"], ["dark", "☾", "Oscuro"], ["system", "◫", "Automático"]].map(([key, icon, label]) =>
      <button key={key} type="button" aria-label={label} title={label} aria-pressed={theme === key} onClick={() => onChange(key)}>{icon}</button>)}
  </div>;
}
