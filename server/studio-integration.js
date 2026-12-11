import { request } from "node:http";
import { pipeline } from "node:stream";

const studioOrigin = "http://127.0.0.1:8765";
const readable = /^\/(?:$|studio\.(?:js|css)$|frames\/\d{3}\.png$|api\/(?:status|chat|config|catalog|models|outputs|logs|result\/[a-f0-9]{32})$)/;
const writable = /^\/api\/(?:control|config|cancel|startup|preset|playlist|import)$/;
const localHosts = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

function localBrowser(req) {
  return localHosts.has(req.socket.remoteAddress) && !req.remoteOrigin &&
    !req.headers["cf-ray"] && !req.headers["cf-connecting-ip"] &&
    !req.headers.forwarded && !req.headers["x-forwarded-host"];
}

export function installStudio(app, permissions) {
  app.get("/api/studio-availability", permissions.sender, (req, res) =>
    res.json({ local: localBrowser(req) }));

  app.use("/studio-local", (req, res, next) => {
    if (!localBrowser(req)) return res.status(403).json({ error: "Yaku Studio está disponible en este equipo." });
    next();
  }, permissions.sender, (req, res) => {
    if (req.path === "/events" && req.method === "GET") {
      res.set({ "Content-Type": "text/event-stream", "X-Accel-Buffering": "no" });
      res.flushHeaders();
      const timer = new AbortController();
      res.on("close", () => timer.abort());
      async function publish() {
        let previous;
        let keepalive = 0;
        while (!timer.signal.aborted) {
          let state;
          try {
            const values = await Promise.all(["status", "chat"].map(async (route) => {
              const response = await fetch(studioOrigin + "/api/" + route, {
                redirect: "error", signal: AbortSignal.any([timer.signal, AbortSignal.timeout(1700)]),
              });
              if (!response.ok) throw new Error("Studio unavailable");
              return response.json();
            }));
            state = { ...values[0], online: true, events: values[1].events };
          } catch {
            state = { online: false, events: [] };
          }
          if (timer.signal.aborted) break;
          const serialized = JSON.stringify(state);
          if (serialized !== previous) {
            if (!res.write(`data: ${serialized}\n\n`)) { res.end(); break; }
            previous = serialized;
            keepalive = 0;
          } else if (++keepalive >= 15) {
            res.write(": heartbeat\n\n");
            keepalive = 0;
          }
          await new Promise((resolve) => setTimeout(resolve, 600));
        }
      }
      void publish();
      return;
    }
    const get = req.method === "GET" && readable.test(req.path);
    const post = req.method === "POST" && writable.test(req.path);
    if (!get && !post) return res.status(404).json({ error: "Recurso de Studio no disponible." });

    const upload = req.path === "/api/import";
    const body = post && !upload ? JSON.stringify(req.body ?? {}) : undefined;
    const headers = { Origin: studioOrigin, "X-Yaku-Studio": "1" };
    if (body) Object.assign(headers, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) });
    if (upload) {
      const size = Number(req.get("Content-Length"));
      if (req.get("Content-Type") !== "application/octet-stream" || !Number.isSafeInteger(size) || size < 1 || size > 80 * 1024 ** 2)
        return res.status(413).json({ error: "Archivo de audio inválido o demasiado grande." });
      Object.assign(headers, { "Content-Type": "application/octet-stream", "Content-Length": size,
        "X-Yaku-Filename": req.get("X-Yaku-Filename") || "" });
    }
    const upstream = request(studioOrigin + req.path, { method: req.method, headers, timeout: 10000 }, (response) => {
      res.status(response.statusCode);
      if (response.headers["content-type"]) res.set("Content-Type", response.headers["content-type"]);
      if (req.path === "/") {
        res.set("X-Frame-Options", "SAMEORIGIN");
        res.set("Content-Security-Policy",
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'self'; base-uri 'self'; form-action 'self'");
        response.setEncoding("utf8");
        let html = "";
        response.on("data", (chunk) => { html += chunk; });
        response.on("end", () => res.send(html.replaceAll('="/studio.', '="/studio-local/studio.')));
      } else {
        if (req.path.startsWith("/frames/")) res.set("Cache-Control", "private, max-age=86400");
        pipeline(response, res, () => {});
      }
    });
    upstream.on("timeout", () => upstream.destroy());
    upstream.on("error", () => {
      if (!res.headersSent) res.status(503).json({ error: "Yaku Studio no está disponible en la bandeja." });
      else res.end();
    });
    res.on("close", () => upstream.destroy());
    if (upload) req.pipe(upstream);
    else upstream.end(body);
  });
}
