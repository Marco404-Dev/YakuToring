import { SerialPort, ReadlineParser } from "serialport";
import dotenv from "dotenv";

dotenv.config({ quiet: true });
const token = process.env.YAKUTORING_INGEST_TOKEN;
const url = new URL(
  "/ingest/heltec",
  process.env.YAKUTORING_AGENT_URL || "http://localhost",
);
const portName = process.argv[2];
if (!portName || !token || token.length < 32 || url.protocol !== "https:")
  throw new Error(
    "Configura YAKUTORING_AGENT_URL (HTTPS), YAKUTORING_INGEST_TOKEN y pasa el puerto serial como argumento.",
  );
const queue = [];
let busy = false;
let deliveryConfirmed = false;
let port = null;
let retry = null;
let stopping = false;
let lastPortMessage = "";

function reportPort(message) {
  if (message === lastPortMessage) return;
  lastPortMessage = message;
  console.log(message);
}

function connect() {
  retry = null;
  if (stopping) return;
  const candidate = new SerialPort({ path: portName, baudRate: 115200, autoOpen: false });
  port = candidate;
  const reader = candidate.pipe(new ReadlineParser({ delimiter: "\n" }));
  const reconnect = (message) => {
    if (stopping || port !== candidate || retry) return;
    reportPort(message);
    deliveryConfirmed = false;
    retry = setTimeout(connect, 3000);
    candidate.unpipe(reader);
    reader.destroy();
    if (candidate.isOpen) candidate.close(() => {});
  };
  candidate.on("close", () => reconnect(`Receiver desconectado. Buscando ${portName}…`));
  candidate.on("error", () => reconnect(`Se perdió el acceso a ${portName}. Reintentando…`));
  reader.on("data", (value) => {
    const line = value.trim();
    if (line && line.length <= 240 && queue.length < 256) queue.push(line);
  });
  candidate.open((error) => {
    if (error) {
      const reason = /access denied|permission denied|resource busy/i.test(error.message)
        ? "Puerto ocupado o sin permiso. Cierra el Monitor Serial o Serial Plotter."
        : "Esperando que el Receiver esté disponible.";
      reconnect(`${portName}: ${reason} Reintentando…`);
      return;
    }
    if (stopping) return candidate.close(() => {});
    reportPort(`Receiver abierto en ${portName}. Esperando datos LoRa…`);
  });
}
const timer = setInterval(async () => {
  if (busy || !queue.length) return;
  busy = true;
  const lines = queue.splice(0, 64);
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ lines }),
      signal: AbortSignal.timeout(4500),
    });
    if (!response.ok) {
      deliveryConfirmed = false;
      console.error(`Backend respondió ${response.status}; lote descartado.`);
    } else if (!deliveryConfirmed) {
      deliveryConfirmed = true;
      console.log(`Backend HTTPS aceptó ${lines.length} línea(s) del Receiver.`);
    }
  } catch {
    deliveryConfirmed = false;
    console.error("Sin conexión HTTPS; lote descartado.");
  } finally {
    busy = false;
  }
}, 180);
function stop() {
  stopping = true;
  clearTimeout(retry);
  clearInterval(timer);
  if (port?.isOpen) port.close(() => {});
}
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
connect();
