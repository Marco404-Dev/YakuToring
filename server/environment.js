import express from "express";
import { readFile } from "node:fs/promises";
import path from "node:path";

export async function installEnvironmentRoutes(app, root, permissions, ml) {
  const cache = new Map();
  async function artifact(name) {
    if (!cache.has(name)) {
      const file = path.join(root, "ml", name);
      cache.set(name, JSON.parse(await readFile(file, "utf8")));
    }
    return cache.get(name);
  }
  const registry = JSON.parse(
    await readFile(path.join(root, "config/environments.json"), "utf8"),
  );
  const select = (id) =>
    Object.hasOwn(registry.environments, id ?? registry.default)
      ? registry.environments[id ?? registry.default]
      : null;
  app.get("/api/environments", (_, res) => res.json(registry));
  app.get("/api/environment/reference", async (req, res) => {
    try {
      const env = select(req.query.environment);
      if (!env) return res.status(404).json({ error: "Entorno desconocido." });
      if (!env.artifacts?.reference)
        return res
          .status(404)
          .json({ error: "Dataset especializado pendiente de incorporación." });
      res.json(await artifact(env.artifacts.reference));
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      res
        .status(503)
        .json({
          error: "El artefacto de referencia todavía no está disponible.",
        });
    }
  });
  app.get("/api/environment/evaluation", async (req, res) => {
    try {
      const env = select(req.query.environment);
      if (!env?.artifacts?.evaluation)
        return res
          .status(404)
          .json({ error: "Evaluación especializada pendiente." });
      res.json(await artifact(env.artifacts.evaluation));
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      res
        .status(503)
        .json({ error: "La evaluación NOAA 2024 todavía no está disponible." });
    }
  });
  app.post(
    "/api/environment/predictions",
    permissions.sender,
    async (req, res) => {
      const {
        csv,
        row,
        validated,
        noConductivity,
        environment = registry.default,
      } = req.body ?? {};
      const env = select(environment);
      if (!env?.artifacts?.catboost)
        return res
          .status(404)
          .json({ error: "Dataset especializado pendiente de incorporación." });
      if (
        (validated !== true && noConductivity !== true) ||
        (!row && typeof csv !== "string") ||
        (typeof csv === "string" && csv.length > 12000)
      ) {
        return res.status(400).json({
          error:
            "Confirma la conductividad específica y verifica el tamaño de la entrada.",
        });
      }
      res.json(
        await ml.request("environment_predictions", {
          csv,
          row,
          noConductivity: noConductivity === true,
          environment,
        }),
      );
    },
  );
  app.get("/api/environment/datasets", permissions.sender, async (_, res) => {
    res.json(await ml.request("datasets_list"));
  });
  const library = {
    "hach-upch": { name: "Mediciones admitidas Hach UPCH", file: "evidence/laboratorio/mediciones_admitidas.csv", version: "Evidencia V3" },
    "campana-upch": { name: "Lecturas de laboratorio UPCH", file: "data/lab-upch-v3/lecturas.csv", version: "UPCH V3" },
  };
  app.get("/api/environment/catalog-data/:key", permissions.sender, async (req, res) => {
    if (!Object.hasOwn(library, req.params.key)) return res.status(404).json({ error: "Fuente no disponible." });
    const entry = library[req.params.key];
    const csv = await readFile(path.join(root, "ml", entry.file), "utf8");
    if (req.query.original === "1") return res.attachment(entry.file.split("/").at(-1)).type("text/plain; charset=utf-8").send(csv);
    res.json({ ...await ml.request("datasets_preview", { name: entry.name, origin: "Laboratorio", csv }), version: entry.version });
  });
  const datasetJson = express.json({ limit: "2mb" });
  app.post("/api/environment/datasets/preview", permissions.sender, datasetJson, async (req, res) => {
    const { name, origin, csv } = req.body ?? {};
    res.json(await ml.request("datasets_preview", { name, origin, csv }));
  });
  app.post(
    "/api/environment/datasets",
    permissions.sender,
    datasetJson,
    async (req, res) => {
      const { name, origin, csv } = req.body ?? {};
      res
        .status(201)
        .json(await ml.request("datasets_add", { name, origin, csv }));
    },
  );
  app.get(
    "/api/environment/datasets/:key",
    permissions.sender,
    async (req, res) => {
      res.json(
        await ml.request("datasets_get", {
          key: req.params.key,
          page: Number(req.query.page ?? 0),
          search: String(req.query.search ?? ""),
        }),
      );
    },
  );
  app.get(
    "/api/environment/datasets/:key/original.csv",
    permissions.sender,
    async (req, res) => {
      const { csv } = await ml.request("datasets_get", { key: req.params.key });
      res
        .attachment("YakuToring-original.csv")
        .type("text/plain; charset=utf-8")
        .send(csv);
    },
  );
}
