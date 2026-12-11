import { createHash } from "node:crypto";

const date = (value) => typeof value === "string" && Number.isFinite(Date.parse(value))
  ? new Date(value).toISOString() : null;
const number = (value) => typeof value === "number" && Number.isFinite(value);
const validId = (value) => typeof value === "string" && date(value) === value;
const methods = new Set(["Medición en campo", "Coordenadas conocidas"]);

export function summarizeRadio(rows, source = "receiver") {
  if (!rows.length) return { received: null, lost: null, rate: null, mean: null, source };
  const first = rows[0], last = rows.at(-1);
  const elapsed = Date.parse(last.at) - Date.parse(first.at);
  const framed = source === "receiver" && rows.length >= 2 && ["YK", "DATA"].includes(first.format) &&
    rows.every((row, index) => row.format === first.format && Number.isSafeInteger(row.packet)
      && (!index || row.packet > rows[index - 1].packet));
  const span = framed ? last.packet - first.packet + 1 : null;
  return {
    source, firstAt: first.at, at: last.at, received: rows.length,
    lost: Number.isSafeInteger(span) ? span - rows.length : null,
    rate: Number.isSafeInteger(span) ? rows.length * 100 / span : null,
    mean: rows.length > 1 && elapsed >= 0 ? elapsed / (rows.length - 1) / 1000 : null,
    rssi: rows.findLast((row) => number(row.rssi))?.rssi ?? null,
    snr: rows.findLast((row) => number(row.snr))?.snr ?? null,
  };
}

export function installRadioObservations(app, db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS radio_packets (
      window_id TEXT NOT NULL, capture_order INTEGER NOT NULL, at TEXT NOT NULL,
      packet INTEGER, format TEXT, rssi REAL, snr REAL,
      PRIMARY KEY(window_id, capture_order)
    );
    CREATE TABLE IF NOT EXISTS radio_range_trials (
      id TEXT PRIMARY KEY, performed_at TEXT, meters REAL NOT NULL, method TEXT NOT NULL,
      conditions TEXT NOT NULL, window_id TEXT, metrics TEXT, source TEXT NOT NULL,
      recorded_at TEXT NOT NULL
    );
  `);
  const saveRadio = db.prepare(`INSERT OR IGNORE INTO radio_packets
    (window_id, capture_order, at, packet, format, rssi, snr) VALUES (?, ?, ?, ?, ?, ?, ?)`);
  const recentWindows = db.prepare(`SELECT window_id AS id, count(*) AS received, max(at) AS at
    FROM radio_packets GROUP BY window_id ORDER BY window_id DESC LIMIT 100`);
  const direct = db.prepare(`SELECT at, packet, format, rssi, snr FROM radio_packets
    WHERE window_id=? ORDER BY capture_order`);
  const legacyExists = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='comparison_runs'");
  const legacyId = "json_extract(result, '$.radio.radioConnection')";
  function windowData(id) {
    const packets = direct.all(id);
    if (packets.length) return { packets, source: "receiver" };
    const legacy = legacyExists.get() ? db.prepare(`SELECT at, result FROM comparison_runs
      WHERE ${legacyId}=? ORDER BY rowid`).all(id) : [];
    return { packets: legacy.map(({ at, result }) => ({ at, ...JSON.parse(result).radio })), source: "comparisons" };
  }

  app.get("/api/lora/windows", (req, res) => {
    const saved = recentWindows.all().map((row) => ({ ...row, source: "receiver" }));
    const legacy = legacyExists.get() ? db.prepare(`SELECT ${legacyId} AS id, count(*) AS received, max(at) AS at
      FROM comparison_runs WHERE typeof(${legacyId})='text' GROUP BY id ORDER BY id DESC LIMIT 100`).all() : [];
    const combined = new Map(legacy.filter(({ id }) => validId(id)).map((row) => [row.id, { ...row, source: "comparisons" }]));
    saved.forEach((row) => combined.set(row.id, row));
    res.json({ windows: [...combined.values()].sort((a, b) => b.id.localeCompare(a.id)).slice(0, 100) });
  });

  app.get("/api/lora/window", (req, res) => {
    const id = req.query.id;
    if (!validId(id)) return res.status(400).json({ error: "Ventana LoRa inválida." });
    const { packets, source } = windowData(id);
    if (!packets.length) return res.status(404).json({ error: "Ventana LoRa no encontrada." });
    const signals = packets.filter(({ rssi, snr }) => number(rssi) || number(snr));
    const step = Math.max(1, Math.ceil((signals.length - 1) / 1199));
    const points = signals.filter((_, index) => index % step === 0 || index === signals.length - 1);
    return res.json({ id, stats: summarizeRadio(packets, source), points, sampled: points.length < signals.length });
  });

  const saveTrial = db.prepare(`INSERT OR IGNORE INTO radio_range_trials VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const trials = db.prepare(`SELECT id, performed_at AS at, meters, method, conditions, window_id AS windowId, metrics, source
    FROM radio_range_trials ORDER BY COALESCE(performed_at, recorded_at) DESC, id`);
  app.get("/api/lora/trials", (_, res) => res.json({
    trials: trials.all().map((row) => ({ ...row, metrics: row.metrics ? JSON.parse(row.metrics) : null })),
  }));

  function prepareTrial(item, imported) {
    const at = date(item?.at);
    const meters = item?.meters;
    const method = item?.method;
    const conditions = typeof item?.conditions === "string" ? item.conditions.trim() : "";
    if (!number(meters) || meters <= 0 || !methods.has(method) || conditions.length > 240 ||
      (!imported && (!at || !conditions)) || (item?.at && !at)) return null;
    const windowId = !imported && typeof item.windowId === "string" ? item.windowId : null;
    let metrics = null;
    if (windowId) {
      if (!validId(windowId)) return null;
      const { packets, source } = windowData(windowId);
      if (!packets.length) return null;
      metrics = summarizeRadio(packets, source);
    }
    if (imported && item.metrics && date(item.metrics.at)) {
      const old = item.metrics;
      metrics = { source: "browser", at: date(old.at) };
      for (const [key, test] of Object.entries({
        received: (v) => Number.isSafeInteger(v) && v >= 0,
        lost: (v) => Number.isSafeInteger(v) && v >= 0,
        rate: (v) => number(v) && v >= 0 && v <= 100,
        mean: (v) => number(v) && v >= 0,
        rssi: number, snr: number,
      })) if (test(old[key])) metrics[key] = old[key];
    }
    const id = createHash("sha256").update(JSON.stringify([at, meters, method, conditions])).digest("hex");
    return [id, at, meters, method, conditions, windowId, metrics && JSON.stringify(metrics),
      imported ? "browser" : "field", new Date().toISOString()];
  }
  app.post("/api/lora/trials", (req, res) => {
    const prepared = prepareTrial(req.body, false);
    if (!prepared) return res.status(400).json({ error: "Revisa la fecha, distancia, método, condiciones y ventana asociada." });
    return res.json({ inserted: Number(saveTrial.run(...prepared).changes) });
  });
  app.post("/api/lora/trials/import", (req, res) => {
    const entries = req.body?.trials;
    if (!Array.isArray(entries) || !entries.length || entries.length > 100) {
      return res.status(400).json({ error: "Importa entre 1 y 100 pruebas por lote." });
    }
    const prepared = entries.map((row) => prepareTrial(row, true));
    if (prepared.some((row) => !row)) {
      return res.status(400).json({ error: "Hay pruebas locales con formato inválido. El lote se conservó en el navegador." });
    }
    let inserted = 0;
    db.exec("BEGIN IMMEDIATE");
    try {
      for (const row of prepared) inserted += Number(saveTrial.run(...row).changes);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    return res.json({ inserted, duplicates: entries.length - inserted });
  });

  return (row, windowId) => {
    if (!validId(windowId)) return;
    saveRadio.run(windowId, row.id, row.at, Number.isSafeInteger(row.packet) ? row.packet : null,
      row.format ?? null, number(row.rssi) ? row.rssi : null, number(row.snr) ? row.snr : null);
  };
}
