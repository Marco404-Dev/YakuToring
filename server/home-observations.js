import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
const LIMIT = 5000;
const fields = ["temperature", "ph", "conductivity", "pressure"];

function project({ at, result }) {
  const run = JSON.parse(result);
  const inputs = run.inputs || {};
  return {
    at,
    recordId: run.id,
    packet: run.packet,
    ...(run.radio || {}),
    ...Object.fromEntries(fields.map((key) => [key, inputs[key] ?? null])),
    conductivityOriginal: inputs.conductivityOriginal ?? null,
    conductivityUnit: inputs.conductivityUnit ?? null,
    environment: run.environment ?? null,
    predictionStatus: run.models?.catboost?.status ?? null,
    od_estimado_mg_l: run.models?.catboost?.value ?? null,
    model: run.models?.catboost?.sha256 || run.hashes?.catboost || run.version,
    modelName: run.models?.catboost?.name || "CatBoost de la estación",
  };
}

export function installHomeObservations(app, db) {
  const tableExists = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?");
  app.get("/api/home/observations.csv", async (req, res) => {
    const query = String(req.query.q ?? "").trim().toLowerCase();
    const start = req.query.start === undefined ? null : Date.parse(req.query.start);
    const end = req.query.end === undefined ? null : Date.parse(req.query.end);
    if (query.length > 120 || (start !== null && !Number.isFinite(start)) ||
        (end !== null && !Number.isFinite(end)) || (start !== null && end !== null && start >= end)) {
      return res.status(400).json({ error: "Revisa los filtros de exportación." });
    }
    const direction = req.query.order === "asc" ? "ASC" : "DESC";
    const csv = (value) => {
      const text = String(value ?? "");
      const safe = typeof value === "string" && /^[=+@-]/.test(text) ? "'" + text : text;
      return '"' + safe.replaceAll('"', '""') + '"';
    };
    res.attachment("yakutoring-registros-filtrados.csv").type("text/csv");
    function* lines() {
    yield "\ufeffcaptura_utc,registro,paquete,temperatura_c,ph,conductividad_ms_cm,presion_hpa,od_estimado_mg_l,modelo,identificador_modelo\r\n";
    if (tableExists.get("comparison_runs")) {
      const rows = db.prepare(`SELECT at,result FROM comparison_runs ORDER BY julianday(at) ${direction}, rowid ${direction}`);
      for (const entry of rows.iterate()) {
        const at = Date.parse(entry.at);
        if ((start !== null && at < start) || (end !== null && at >= end)) continue;
        const row = project(entry);
        if (![row.at, row.recordId, row.packet, row.modelName, row.model].some((value) =>
          String(value ?? "").toLowerCase().includes(query))) continue;
        yield [row.at, row.recordId, row.packet, ...fields.map((field) => row[field]), row.od_estimado_mg_l, row.modelName, row.model].map(csv).join(",") + "\r\n";
      }
    }
    }
    await pipeline(Readable.from(lines()), res);
  });
  app.get("/api/home/observations", (req, res) => {
    const end = new Date(req.query.end ?? Date.now());
    const start = new Date(req.query.start ?? end.getTime() - 3600000);
    if (!Number.isFinite(+start) || !Number.isFinite(+end) || start >= end) {
      return res.status(400).json({ error: "Revisa el rango de fechas." });
    }
    const available = Boolean(tableExists.get("comparison_runs"));
    const bounds = [start.toISOString(), end.toISOString()];
    const inRange = "julianday(at) >= julianday(?) AND julianday(at) < julianday(?)";
    const count = available
      ? db.prepare(`SELECT count(*) AS total FROM comparison_runs WHERE ${inRange}`).get(...bounds).total
      : 0;
    const sampled = count > LIMIT;
    const readings = !count ? [] : sampled ? db.prepare(`
      WITH ranked AS (
        SELECT at, result, row_number() OVER (ORDER BY julianday(at), rowid) - 1 AS position
        FROM comparison_runs WHERE ${inRange}
      )
      SELECT at, result FROM ranked
      WHERE position = 0 OR position = ? OR position % ? = 0
      ORDER BY position
    `).all(...bounds, count - 1, Math.ceil((count - 1) / (LIMIT - 1))) : db.prepare(`
      SELECT at, result FROM comparison_runs
      WHERE ${inRange} ORDER BY julianday(at), rowid
    `).all(...bounds);
    const latest = available && req.query.latest === "1" ? db.prepare(`
      SELECT at, result FROM comparison_runs
      ORDER BY rowid DESC LIMIT 120
    `).all().reverse().map(project) : [];
    const hasReferences = Boolean(tableExists.get("home_probe_comparisons"));
    const reference = hasReferences
      ? db.prepare("SELECT payload FROM home_probe_comparisons ORDER BY rowid DESC LIMIT 1").get()
      : null;
    const observed = reference ? JSON.parse(reference.payload) : null;
    const probeReferences = hasReferences && req.query.probes === "1" ? db.prepare(`
      SELECT payload FROM home_probe_comparisons
      WHERE julianday(json_extract(payload, '$.reading.at')) >= julianday(?)
        AND julianday(json_extract(payload, '$.reading.at')) < julianday(?)
      ORDER BY rowid LIMIT ?
    `).all(...(latest.length && req.query.latest === "1" ? [latest[0].at, end.toISOString()] : bounds), LIMIT).map(({ payload }) => {
      const sample = JSON.parse(payload);
      return { at: sample.reading?.at, packet: sample.reading?.packet, reference: sample.odMgL,
        referenceAt: sample.observedAt, group: sample.group, model: sample.model };
    }) : [];
    return res.json({
      rows: readings.map(project),
      latest,
      sampled,
      probeReferences,
      reference: observed && {
        odMgL: observed.odMgL, observedAt: observed.observedAt,
        model: observed.model, predictionMgL: observed.predictionMgL,
        assumed: observed.assumed,
        record: observed.group || observed.reading?.id,
      },
    });
  });
}
