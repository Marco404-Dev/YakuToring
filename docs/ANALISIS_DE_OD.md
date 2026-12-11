# Análisis de OD

La vista previa local se sirve en [YakuToring](http://localhost:3027/#fisica) con la copia del archivo de observaciones. Usa la sesión autenticada existente. Se conservaron los cinco módulos principales y las cuatro pestañas de Análisis de OD. Los hashes `#modelos` y `#comparacion` abren el catálogo compartido. `#oxigeno` abre Estimar OD.

## Cambios

- `src/PhysicalOxygen.jsx` fusiona equilibrio, saturación, curvas teóricas y escenarios A/B. La saturación y el déficit o exceso requieren un OD de sonda emparejado explícitamente. Se conserva el uso voluntario de salinidad declarada como escenario de Inicio.
- `src/OxygenML.jsx` centraliza catálogo, comparación histórica y estimaciones de boya, manuales y CSV. Reutiliza `/api/home/observations`, `/api/adaptive/models`, `/api/adaptive/predict` y `/api/laboratory/*`. El lote Hach admite hasta 500 filas y el adaptativo hasta 60 válidas por ejecución, con inferencia independiente por fila. Las opciones operativas conservan el permiso de administrador y la selección exploratoria guarda la preferencia local.
- `src/HomeDashboard.jsx`, `src/Workspace.jsx` y `src/main.jsx` enlazan las vistas y conservan rutas. La tendencia de OD se consulta en Monitoreo → Evolución y las métricas se consultan en Validación científica. Las herramientas NOAA con un contrato de entrada distinto se conservan en un desplegable de Estimar OD.
- `src/AdaptivePanels.jsx`, `src/ResearchPanels.jsx` y `src/Guidance.jsx` retiran paneles sustituidos. `src/oxygen-analysis.css` aplica la composición adaptable. `src/HomeExport.jsx` añade exportación JSON junto al SVG existente. Las estimaciones por lote se exportan a CSV con procedencia, fecha de observación, inferencia, modelo y evidencia.

## Método científico

Benson–Krause utiliza la temperatura del agua (°C), la presión atmosférica (hPa) y una corrección de salinidad explícita. Se probó contra la tabla 6.2-2 del USGS a 760 mmHg. A 20 °C resultó 9,09243 mg/L frente a 9,09 publicados, y a 25 °C resultó 8,26346 mg/L frente a 8,26 publicados. [USGS, Dissolved Oxygen, tabla 6.2-2](https://pubs.usgs.gov/tm/09/a6.2/tm9a6.2.pdf)

La ecuación 4 de DOTABLES usa conductancia específica a 25 °C en µS/cm y una composición iónica comparable a mezclas con agua marina. `src/oxygen-conductance.js` convierte de mS/cm a µS/cm y aplica la ecuación dentro de ambos dominios publicados. `server/oxygen-workbench.test.js` comprueba la fórmula, las unidades y los rechazos. La EC del TDS de la boya se conserva provisional. El normalizador existente acredita la unidad del paquete, mientras que los registros disponibles carecen de evidencia suficiente sobre compensación a 25 °C y composición iónica. La salinidad puede declararse como dato externo o condición hipotética. El proxy interno de Hach constituye un supuesto heredado del entrenamiento y sus estimaciones mantienen la calificación experimental. [USGS DOTABLES](https://www.usgs.gov/tools/dotables) · [USGS memorando 2011.03, ecuación 4](https://water.usgs.gov/water-resources/memos/documents/WQ.2011.03.pdf#page=5)

## Capturas

1. [Modelo físico, cálculo individual](../../../home-qa/v7-od-01-fisico.png)
2. [Modelo físico, comparación hipotética A/B](../../../home-qa/v7-od-02-escenarios.png)
3. [Modelos y comparación sobre una lectura histórica](../../../home-qa/v7-od-03-modelos.png)
4. [Estimar OD, última lectura registrada de la boya](../../../home-qa/v7-od-04-boya.png)
5. [Estimar OD, entrada manual hipotética](../../../home-qa/v7-od-05-manual.png)
6. [Estimar OD, lote CSV hipotético](../../../home-qa/v7-od-06-csv.png)


## Verificación y pendientes

La compilación Vite y las 65 pruebas Node pasaron, incluidas ambas pruebas con el motor Python. Edge comprobó los temas claro y oscuro a 1920 × 1080, 1440 × 900, 1366 × 768, 768 × 1024 y 390 × 844, con 30 combinaciones de vista, tema y resolución. Se usó una copia de 3021 observaciones para la comparación histórica y la última lectura. El estado conectado se verificó mediante una respuesta de adquisición simulada exclusivamente en el navegador de pruebas, con inferencia real del backend. Queda pendiente comprobar la recepción con el Receiver físico. Las entradas manuales y del CSV de las capturas representan escenarios de prueba.

Las pruebas de software y los casos USGS verifican el cálculo y su interacción. La validación local independiente del OD estimado y la verificación metrológica de la EC de la boya siguen pendientes. Los cambios son de interfaz y pruebas; no se alteraron la base original, modelos, firmware, calibración, número de puerto COM, Nextion, autenticación o Cloudflare.
