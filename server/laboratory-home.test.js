import assert from "node:assert/strict";
import { test } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("the explicit laboratory monitor uses its calibrated model while manual and mangrove selection remain compatible", async () => {
  const vite = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false, watch: null },
  });
  const previousStorage = Object.getOwnPropertyDescriptor(
    globalThis,
    "localStorage",
  );
  try {
    const { default: Home } = await vite.ssrLoadModule(
      "/src/HomeDashboard.jsx",
    );
    const at = "2026-12-03T12:00:00Z";
    const upch = {
      key: "laboratorio_upch@v3",
      name: "Laboratorio UPCH V3",
      status: "experimental",
      compatibility: 90,
      predictionMgL: 6.3,
      ood: false,
    };
    const props = {
      api: async () => ({}),
      online: true,
      receiving: true,
      stream: "SIMULACION-PRUEBA",
      last: {
        at,
        temperature: 35,
        ph: 7,
        conductivity: 1.4,
        pressure: 1013.25,
      },
      live: {
        at,
        environment: "laboratorio",
        status: "Experimental; fuera del rango local",
        models: {
          catboost: {
            value: 7.832164,
            name: "CatBoost v3 calibrado · laboratorio",
          },
        },
      },
      adaptive: { ranking: [upch], recommended: upch.key },
    };
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: { getItem: () => "auto" },
    });
    const value = (html) =>
      html.match(/<div class="home-value">([\s\S]*?)<\/div>/)?.[1];
    const laboratory = renderToStaticMarkup(React.createElement(Home, props));
    assert.match(value(laboratory), />7\.83<\/strong>/);
    assert.match(laboratory, /Fuera del perfil/);
    const mangrove = renderToStaticMarkup(
      React.createElement(Home, {
        ...props,
        live: { ...props.live, environment: "manglar" },
      }),
    );
    assert.match(value(mangrove), />6\.30<\/strong>/);
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: { getItem: () => upch.key },
    });
    const manual = renderToStaticMarkup(React.createElement(Home, props));
    assert.match(value(manual), />6\.30<\/strong>/);
  } finally {
    if (previousStorage)
      Object.defineProperty(globalThis, "localStorage", previousStorage);
    else delete globalThis.localStorage;
    await vite.close();
  }
});
