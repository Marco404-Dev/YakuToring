# YakuToring | Evaluación multimodelo NOAA SWMP

## Fuentes y limpieza

Se trabajó directamente con los ZIP adjuntos. Cada fila del CSV horizontal representa una marca de tiempo y contiene bloques de distintas estaciones. El importador convierte los bloques a registros por estación y fecha. Un bloque sin valores ni indicadores es una ausencia de observación. Para bloques con observación, aplica en orden los controles de fecha y estación, flag de registro, valores incompletos, flags de variable, rango físico, duplicado exacto y conflicto por estación y hora. Cada descarte se cuenta en una sola categoría. Admite el código de variable `<0>` con anotaciones adicionales, y el flag de registro vacío o 0. Los códigos primarios distintos de 0 se excluyeron de forma conservadora. Esta regla no convierte datos provisionales en autenticados. [Parámetros SWMP](https://www.nerrsdata.org/data/parameters.cfm) · [QA/QC de CDMO](https://nerrsdata.org/data/qaqc.cfm).

| Reserva | Cobertura del archivo en hora local | Filas de fecha | Bloques sin observación | Observaciones excluidas | Observaciones válidas |
|---|---|---:|---:|---:|---:|
| Rookery Bay | 1–29 nov 2026, UTC−5 | 2 784 | 18 592 | 0 | 3 680 |
| Jobos Bay | 1 nov 2016–29 nov 2026, UTC−4 | 353 377 | 1 072 520 | 647 018 | 754 101 |

Jobos excluyó 96 717 observaciones por flag de registro, 264 789 incompletas o no numéricas, 285 508 por flag de variable y 4 duplicadas. El lector corrigió 40 filas de Jobos con campos vacíos adicionales al final y descartó cero filas por ancho. No se eliminaron observaciones por rango físico tras los controles anteriores. Los ZIP originales se conservaron intactos.

Rookery tiene cobertura válida en cinco de ocho estaciones listadas. RKBLHWQ aporta 2 773 observaciones y domina la prueba de noviembre. Jobos tiene cobertura válida en cuatro de siete estaciones listadas. Sus 83 717 observaciones admisibles de 2026 se contabilizan en la auditoría. El export horizontal carece de un campo de autenticación por fila, por lo que 2026 quedó fuera de la evaluación histórica de Jobos. Rookery se entrenó y evaluó expresamente como modelo preliminar con registros provisionales de un solo mes.

`SpCond` se conservó en mS/cm como conductividad específica. El análisis identificó presión en mbar, equivalente numéricamente a hPa, pero no la usó en los modelos NOAA. La equivalencia entre la presión meteorológica de las estaciones y el sensor del prototipo, y entre la EC del prototipo y la EC específica NOAA a 25 °C, requieren verificación de campo. La salinidad y la profundidad se conservan como descriptores de caracterización.

## Entrenamiento y evaluación real

Se evaluaron profundidades 4 y 6 con semilla 42, hasta 700 iteraciones y parada temprana a 45 rondas mediante MAE en validación. Las pruebas se reservaron cronológicamente. Rookery dejó un día completo entre bloques y Jobos dejó siete días. Jobos excluyó JOB20WQ del ajuste y de la validación. En su prueba de 2025, la estación reservada aportó 27 754 lecturas y MAE de 0,933 mg/L. Rookery no presentó cobertura suficiente para una prueba de estación separada bajo el criterio de 100 observaciones de prueba y conservación de al menos la mitad de los registros de desarrollo.

| Modelo | Entrenamiento | Validación | Prueba | MAE | RMSE | R² | Mediana del error absoluto | MAE de predecir la mediana |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Rookery Bay · preliminar | 2 439 | 480 | 569 | 0,569 | 0,672 | 0,112 | 0,502 | 1,423 |
| Jobos Bay · evaluación histórica | 387 018 | 70 569 | 67 262 | 0,809 | 0,976 | 0,467 | 0,742 | 1,046 |

Los errores de la tabla se expresan en mg/L y usan todos los registros de prueba. Las filas de intervalos de 15 minutos siguen correlacionadas. Para el catálogo y el MAE local, el paquete usa una lectura de prueba por día, la primera disponible. Esta submuestra limita la influencia de las lecturas repetidas pero puede sobrerrepresentar las horas nocturnas. No estima un intervalo de confianza.

En Jobos, el MAE para OD de 0–3 mg/L fue 1,480 (n=1 491), frente a 0,874 para >3–6 (n=41 630) y 0,655 para >6 (n=24 141). La prueba de Rookery no incluyó OD de 0–3 mg/L. La evaluación cruzada retrospectiva dio MAE de 1,089 para Rookery → Jobos y de 0,795 para Jobos → Rookery. Ambos cruces dieron R² negativo. Ninguna evaluación establece desempeño en Tumbes.

El ZIP UPCH más reciente tiene el mismo SHA-256 que el ya verificado. Las cinco columnas del CSV independiente coinciden exactamente con las del CSV del ZIP en sus 100 filas. Se conserva el CBM experimental. Según la procedencia del ZIP, 18 registros son originales, 31 imputados y 51 sintéticos. La predicción de referencia se reproduce como 8,092598 mg/L. La evaluación interna de demostración queda fuera del selector automático.

## Selección y adaptación

El selector trabaja con perfiles de Mahalanobis regularizada sobre las variables comunes de cada modelo. El catálogo admite contratos de tres o cuatro predictores. La modalidad manual permite comparar las estimaciones de los paquetes habilitados para la misma EC y lectura. Jobos puede aparecer como recomendación exploratoria cuando entra en su perfil y dispone de evidencia histórica. La activación automática requiere un modelo marcado como operativo. Apalachicola CatBoost 07 continúa como respaldo en el flujo histórico y en selección manual con sus cuatro variables y fecha.

El entrenamiento personalizado compara CatBoost local con la continuación de un CatBoost NOAA sobre los mismos grupos locales de entrenamiento y validación. La validación elige la estrategia y los grupos finales evalúan ambas con OD de sonda. Se requieren 15 grupos y EC específica verificada desde la captura. El modelo resultante se guarda como experimental. Las campañas existentes de cuatro sensores mantienen sus reglas de captura.

La sonda externa proporciona la medición física de OD. YakuToring calcula una estimación, registra la procedencia y muestra advertencias de extrapolación por separado de la interpretación ambiental. La estimación adaptativa no dispara alertas críticas. El protocolo LoRa, el Receiver, los perfiles ambientales configurables, la autenticación y la integración de WhatsApp se conservan.

## Reproducir y ejecutar

Descarga un export horizontal de agua y meteorología por reserva desde DGES. Incluye `Temp`, `pH`, `SpCond`, `DO_mgl`, `Sal`, `Depth`, `BP`, los flags respectivos y `sampling_stations.csv`. Los informes de limpieza guardan el SHA-256 con el cual contrastar los ZIP. [Descargas NOAA NERRS CDMO](https://www.nerrsdata.org/data/get/landing.cfm).

```powershell
cd C:\Users\USER\Documents\ChatGPT\Manglar\yakutoring-app
npm.cmd ci
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup-ml.ps1
$py = ".\.venv-ml\Scripts\python.exe"
& $py -m pip install "matplotlib>=3.9,<4"
& $py ml/swmp_ecosystems.py --rookery "C:\Users\USER\Downloads\Rookery Bay, Florida.zip" --jobos "C:\Users\USER\Downloads\jobos_bay_puerto Rico.zip" --reports .local/reports/swmp
& $py ml/model_admin.py list
npm.cmd run auth:setup
npm.cmd run build
npm.cmd start
```

Abre `http://127.0.0.1:3001`. El entrenamiento publica en `.local/adaptive-models`. Usa una versión nueva con `--version swmp-v2` si ya existe `swmp-v1`. En el selector, prueba una lectura manual con EC específica para explorar los modelos sin cambiar la calibración del dispositivo. `.local/reports/swmp` contiene auditorías por estación y gráficas PNG/SVG de arquitectura, residuos, observado frente a estimado, importancia, distribuciones y comparación. Los paquetes NOAA y los informes generados quedan en el almacenamiento local ignorado por Git.

La entrega pasó 43 de 43 pruebas Node y 30 de 30 pruebas Python, más la compilación Vite. Las primeras ejecuciones del importador fallaron al interpretar una columna de flag como estación y al leer el encabezado vacío y las filas de ancho variable. Se corrigieron esos casos y se completó el entrenamiento sobre los dos archivos reales. Se comprobó la carga y predicción de ambos modelos en el registro. Siguen pendientes la conexión y desconexión del equipo físico, la comparación simultánea con una sonda de OD y la validación local de EC y OD en Tumbes.
