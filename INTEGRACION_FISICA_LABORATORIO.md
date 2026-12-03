# YakuToring — integración física y adaptación local (01/12/2026)

## Objetivo propuesto
Desarrollar un prototipo de monitoreo multiparamétrico que estime oxígeno disuelto mediante aprendizaje automático con información física y analice cómo las condiciones medidas modifican el oxígeno de equilibrio, para apoyar el estudio de la oxigenación en manglares, con evaluación experimental en laboratorio.

Objetivos específicos: adquirir temperatura del agua, pH, EC y presión atmosférica; calcular OD de equilibrio; comparar escenarios declarados; estimar OD y contrastarlo con referencia Hach; visualizar y exportar con unidades, origen y versión.

## Evidencia local comunicada en la guía de defensa y plan de integración
De 49 filas manuscritas se admitieron 18 y excluyeron 31. Tres reservas por foto; independencia de recipientes, simultaneidad y modelo/calibración exactos del Hach no documentados. El Hach es etiqueta y referencia, no entrada del predictor.

| Procedimiento | MAE | RMSE | Máximo observado (mg/L) |
|---|---:|---:|---:|
| Referencia física | 0.3943 | 0.6151 | 1.7009 |
| CatBoost v3 | 0.3400 | 0.5543 | 1.7100 |
| V3 calibrado | 0.3975 | 0.5602 | 1.5806 |
| RF anterior | 0.3508 | 0.5430 | 1.6736 |

Resultados de desarrollo reportados, no reproducidos durante esta integración. R² calibrado ≈ 0.019. El peor caso F2-03 tiene Hach 6.16 y estimación reservada 7.7406 mg/L. V3 prioriza MAE; modo error_maximo prioriza menor máximo observado. No constituye cota garantizada.

V3 combina un CatBoost local de 220 árboles (50 %) y cuatro reajustes de estructuras Florida de 450 árboles (12.5 % cada uno). El CBM fusionado tiene 2020 árboles y siete características derivadas a partir de cuatro entradas públicas. La corrección de salida no es calibración del instrumento. No confundir con UPCH V1 experimental actualmente versionado ni con V12 temporal.

## Estado
- Código propuesto en esta rama: referencia física de Benson-Krause, escenarios con salinidad explícita, diferencia y cambio relativo, indicación de entradas, exportación CSV, sin sustituir selector ni modelos.
- Verificación numérica de ejemplo: 25 y 30 °C, salinidad 35 g/kg, presión 1013.25 hPa: 6.772116 y 6.236598 mg/L, reducción 7.907687 %. Simulación, no medición.
- Pendiente: ejecución completa de pruebas Node/Python, Vite y revisión de interfaz; incorporación del paquete original v3 y su transformación, metadatos, rangos y pruebas de paridad con su predictor local. No utilizar UPCH V1 con métricas de v3.
- Pendiente de evidencia: cadena física actual sensores → Heltec → LoRa → receptor → registro → inferencia; ensayo de autonomía, alcance, estanqueidad y presupuesto. No afirmar logros sin registros.
- Futuro: comparación de OD con referencia simultánea in situ en manglar; validación independiente; incertidumbre; criterios ecológicos. El transporte puede alterar OD.

## Interpretación
El equilibrio con aire no es OD real ni máximo absoluto. El pH no participa directamente en la ecuación. La proxy EC-salinidad supone composición marina y conductividad específica, equivalencia no confirmada. Menor solubilidad puede contribuir a limitaciones de oxígeno si el suministro no cubre la demanda, pero no demuestra asfixia, causas ni salud del manglar.

Fuentes: [USGS DOTABLES](https://water.usgs.gov/water-resources/software/DOTABLES/), [Benson y Krause](https://doi.org/10.4319/lo.1984.29.3.0620), [USGS OD](https://www.usgs.gov/water-science-school/science/dissolved-oxygen-and-water), [EPA medición OD](https://www.epa.gov/quality/field-measurement-dissolved-oxygen).

Fuentes internas entregadas por el usuario: QUE_INTEGRAR_EN_YAKUTORING.txt (rev. 2) y YakuToring_Guia_Exposicion_y_Defensa.pdf. Los artefactos locales que sustentan la elección de v3 aún deben recuperarse y verificarse.

## Verificación de continuación (02/12/2026, Lima)

- Las tres pruebas de `server/physical-od.test.js` pasaron en Node 22.16.0, sobre copia aislada de los dos archivos del repositorio. No se ejecutó la suite completa ni el build por falta de acceso de red en el entorno de ejecución.
- Se añadieron rangos individuales del perfil realmente cargado a la respuesta adaptativa, panel y CSV. Las banderas conservan el criterio anterior; la distancia conjunta puede quedar fuera del perfil aun si los límites individuales se cumplen. La prueba Python añadida todavía requiere ejecución.
- Documentación académica publicada en [PI_Equipo_09](https://github.com/Marco404-Dev/PI_Equipo_09). No se ha modificado main de esta aplicación ni se ha desplegado.
