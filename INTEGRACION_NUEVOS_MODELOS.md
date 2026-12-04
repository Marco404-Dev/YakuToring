# Integración de nuevos modelos de oxígeno disuelto

## Laboratorio actual: exportación de siete características derivadas

V3 y v3 calibrado tienen un adaptador dedicado en [ml/laboratory.py](ml/laboratory.py), contrato y hashes en `ml/models/laboratorio/manifest.json`, y [guía de uso](ml/LABORATORIO.md). Las funciones públicas reciben cuatro sensores y calculan siete características internas; estos CBM no deben importarse como un paquete adaptativo de cuatro características sin transformación. No se fabrican fechas o grupos para acomodarlos a campañas nuevas. La demo UPCH V1 y los modelos NOAA del catálogo continúan disponibles como antecedentes separados. El flujo Hach permanece sin cambios.

## Flujo de trabajo

El Receiver entrega paquetes DATA o YK por USB o por el agente HTTPS. Express aplica la conversión declarada en `YAKUTORING_EC_INPUT_UNIT` y conserva las unidades y lecturas originales. Las campañas SQLite y el worker Python reciben temperatura en °C, pH, EC en mS/cm y presión en hPa. El modelo estima OD en mg/L. El tablero distingue la estimación adaptativa, la comparación histórica y el OD de referencia.

CatBoost 07 de Apalachicola sigue en el flujo histórico con su preprocesamiento de calendario, sus artefactos y su validación de integridad. El catálogo lo expone mediante un adaptador de solo lectura como línea base experimental para EC específica a 25 °C. El perfil que usa el adaptador corresponde a la referencia NOAA Florida existente. Su radio fijo es 3.65 desviaciones multivariables. La evaluación del artefacto histórico y las métricas de otros modelos del repositorio se consultan en los paneles históricos.

Los modelos nuevos usan cuatro predictores. El catálogo revisa `ml/models/adaptive/` y `YAKUTORING_MODEL_PATH` (por defecto `.local/adaptive-models/`) al consultar el catálogo o periódicamente durante las predicciones. Persiste en SQLite la selección manual y las versiones desactivadas. Para volver a una versión anterior, actívala y selecciónala. El modo automático elige entre las versiones operativas habilitadas. En instalaciones remotas, coloca SQLite y los paquetes generados en almacenamiento persistente para conservarlos al reemplazar una instancia.

## Unidades, representatividad y error

NOAA SWMP publica `Temp` en °C, `pH`, `SpCond` en mS/cm, `BP` en mbar, numéricamente equivalentes a hPa, y `DO_mgl` en mg/L. Conservamos `Sal` (PSU) y `Depth` (m) como descriptores. La única conversión NOAA opcional en el importador es dividir EC µS/cm entre 1000. La EC del hardware sigue el contrato de Express y su calibración. La estimación con hardware provisional requiere el permiso experimental `YAKUTORING_OD_ALLOW_PROVISIONAL_EC=1`. Configura `YAKUTORING_EC_SPECIFIC_25C=1` solo tras comprobar equivalencia con la conductividad específica a 25 °C. La conversión a TDS o salinidad requiere calibración y un modelo físico propio. [Parámetros SWMP](https://www.nerrsdata.org/data/parameters.cfm).

Los modelos nativos ajustan media, escalas con un mínimo por variable y la matriz inversa de `0.85 × covarianza estandarizada + 0.15 × identidad` con el conjunto de entrenamiento. Mahalanobis regularizada captura correlaciones y controla perfiles casi singulares. KNN requeriría conservar ejemplos históricos representativos por modelo y K-Means añadiría la selección del número de grupos. Ambos quedan como opciones si los perfiles observados son multimodales.

El radio se fija al percentil 99 de las distancias de entrenamiento con un mínimo de 1. Si la lectura más reciente rebasa un rango observado, su distancia supera el radio o la mediana de distancias de la ventana supera el radio, el modelo se marca fuera de distribución. En vivo se usan hasta 15 lecturas completas y se reinicia la ventana tras una brecha de más de 15 minutos. La compatibilidad es `100 × exp(−mediana(distancia/radio)²)`. Describe similitud estadística, sin inferir identidad geográfica, ecosistema ni probabilidad de acierto.

Entre candidatos operativos representativos, el ranking prioriza el menor MAE local disponible, seguido por similitud. El MAE local usa casos independientes de evaluación a una distancia máxima de medio radio de la lectura actual y exige diez casos. Se muestra el número de casos disponibles. Un candidato que mejora el ranking debe mantenerse primero durante tres lecturas para sustituir al activo, salvo cuando el activo pierde elegibilidad. Al comparar un valor nuevo con la referencia de una sonda se puede calcular su error real. Las métricas históricas describen el desempeño de la evaluación y carecen de cobertura garantizada para lecturas nuevas. La compatibilidad y la extrapolación se presentan aparte de la interpretación ambiental. Esta última mantiene sus referencias E1/E3 o perfil configurable y las alertas de WhatsApp existentes.

## Campañas, referencia y entrenamiento

En **Historial → Sesiones de monitoreo**, crea una campaña e indica ambiente, ecosistema, ubicación, descripción, objetivo, intervalo mínimo y fuente de OD. El intervalo cero conserva la cadencia de recepción. Una trama DATA/YK incompleta se registra como descartada. Las lecturas demasiado cercanas y las secuencias repetidas quedan fuera del conteo de válidas.

En **Entrenamiento personalizado**, selecciona la campaña y registra OD de sonda o descarga la plantilla de referencias. Completa el CSV UTF-8 con coma decimal representada mediante punto, encabezado `capture_id,od_mg_l,observed_at,group` y hora ISO 8601 con zona, dentro de 15 minutos de la captura. Usa el mismo `group` para las repeticiones de la misma muestra física o sesión. Puedes corregir una referencia manteniendo el identificador de captura. La base almacena método, grupo y hora. El campo VOD del protocolo queda reservado para validación y una futura integración de sonda.

La habilitación requiere alcanzar el objetivo de capturas con OD medido y un mínimo de diez grupos. El proceso valida esquema, valores y variabilidad, descarta duplicados exactos y usa medianas por grupo. Ordena dichos grupos por fecha de inicio y reserva los últimos para evaluación. Entrena CatBoost poco profundo y compara MAE, RMSE y R² con el predictor de mediana. El entrenamiento tiene estados en SQLite y se ejecuta en segundo plano. Tras un reinicio, un trabajo en curso aparece como interrumpido y se puede repetir. El modelo guardado se publica como experimental. La promoción a `operational` requiere una nueva versión revisada, evidencia de validación, diez grupos de evaluación como mínimo y MAE inferior a la línea base de mediana. El número de filas por sí solo no demuestra representatividad o desempeño en campo.

Para un CSV personalizado fuera de la campaña, usa las columnas `at,group,origin,temperatura_c,ph,conductividad_ms_cm,presion_hpa,od_mg_l`. El valor `origin=measured` declara una referencia física trazable. Conserva los demás orígenes para auditoría y exclúyelos del conjunto de entrenamiento. El CSV revisado adjunto tiene 49 filas, 18 elegibles para exploración y 31 marcadas `NO`. Su trazabilidad fotográfica y motivos de ambigüedad se conservan en el archivo fuente. No se usó para entrenar un modelo operativo.

## Incorporar Rookery Bay y Jobos Bay

Los ZIP recibidos usan el formato horizontal de CDMO y se procesan con `ml/swmp_ecosystems.py`. Consulta [la ejecución y los resultados](RESULTADOS_SWMP.md). Los pasos siguientes describen el importador anterior para CSV en formato largo.

1. Guarda los archivos originales de agua y meteorología en `ml/datasets/raw/`. Reúne los CSV de cada reserva en un ZIP. Conserva los códigos de estaciones, `DateTimeStamp`, flags `F_Record` y `F_Temp,F_pH,F_SpCond,F_BP,F_DO_mgl`, y la columna `Historical`. Consulta las unidades, zona horaria y revisión de calidad en los metadatos de la entrega. [Metodología y códigos SWMP](https://nerrsdata.org/data/qaqc.cfm).
2. Selecciona una estación de agua representativa y su estación meteorológica documentada. La importación exige código QA/QC primario 0. Deduplica por estación y fecha, falla si hay valores incompatibles y asocia la presión faltante al registro meteorológico más próximo en un margen de 15 minutos. Conserva la presión ya validada en la fila. Excluye fechas inválidas y registros no autenticados de 2026. Revisa los datos de calidad descartados y la cobertura por sitio antes del entrenamiento.
3. Desde la raíz del repositorio, instala el entorno con `powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup-ml.ps1`. Sustituye estación y zona horaria por el contrato de los archivos. Usa una versión nueva cuando cambien el conjunto o el método.

```powershell
$py = ".\.venv-ml\Scripts\python.exe"
$rookeryWater = "<StationCode de agua>"
$rookeryMet = "<StationCode meteorológico>"
$rookeryZone = "<zona IANA de los metadatos>"
& $py ml/train_adaptive.py ml/datasets/raw/rookery.zip --noaa --id rookery_bay --version v1 --name "Rookery Bay" --environment "estuario con manglares subtropicales" --timezone $rookeryZone --ec-unit mS/cm --water-station $rookeryWater --met-station $rookeryMet
$jobosWater = "<StationCode de agua>"
$jobosMet = "<StationCode meteorológico>"
$jobosZone = "<zona IANA de los metadatos>"
& $py ml/train_adaptive.py ml/datasets/raw/jobos.zip --noaa --id jobos_bay --version v1 --name "Jobos Bay" --environment "estuario con manglares tropicales" --timezone $jobosZone --ec-unit mS/cm --water-station $jobosWater --met-station $jobosMet
& $py ml/model_admin.py list
```

4. Revisa `metrics.json` y `validation_predictions.csv`. La partición inicial es 2016–2023 para entrenamiento, 2024 para selección, 2025 para evaluación y 2026 autenticado para evaluación adicional. Los conjuntos de validación y evaluación resumen un vector por día de la estación. Si faltan periodos de entrenamiento, validación o evaluación, el comando informa falta de cobertura. Ajusta la estrategia temporal tras revisar los archivos y conserva una evaluación cronológicamente independiente.
5. Abre **Recomendación ambiental**, actualiza el catálogo y selecciona manualmente el modelo para evaluación. Para transferir una versión a otro equipo, exporta el ZIP e impórtalo en el destino.

## Protocolo de paquetes

El ZIP contiene `model.cbm`, `metadata.json`, `metrics.json`, `feature_schema.json` y `environment_profile.json` en la raíz. También admite `validation_predictions.csv` y `error_profile.json`. El manifiesto fija el formato `1`, id, versión, ambiente, procedencia, fecha ISO 8601, estado, tipo de EC, configuración y SHA-256 del CBM. El importador valida la estructura, el hash y el esquema del estimador. Solo admite nombres permitidos, archivos regulares y hasta 32 MB descomprimidos. Importa paquetes de una fuente confiable. La verificación de estructura y hash comprueba integridad, y la procedencia y la independencia científica dependen de los datos y del protocolo que documenta quien entrega el modelo.

```powershell
& $py ml/model_admin.py export 'rookery_bay@v1' .local/rookery-v1.zip
& $py ml/model_admin.py import .local/rookery-v1.zip
& $py ml/model_admin.py upch "C:\Users\USER\Downloads\yakutoring_catboost_demo.zip" --storage .local/upch-verification
```

Se incluye el CBM **Laboratorio UPCH V1**, su manifiesto y un perfil derivado de las 18 filas originales. El paquete de origen también contiene 25 filas con entradas imputadas, 6 con OD imputado y 51 sintéticas. La métrica independiente queda vacía. El comando de auditoría verifica la composición y la predicción de ejemplo del modelo, con resultados de demostración. Se verificó el CRC del ZIP y se reprodujeron el reentrenamiento, las tres métricas internas y la predicción de ejemplo de 8.092598 mg/L con tolerancia absoluta de 1e-8. El script adjunto se leyó como evidencia y los archivos de entrenamiento y datos brutos quedan fuera de Git.

## Ejecutar y verificar

```powershell
npm.cmd ci
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup-ml.ps1
npm.cmd run auth:setup
npm.cmd test
npm.cmd run test:ml
npm.cmd run build
npm.cmd start
```

Abre `http://127.0.0.1:3001`. Las pruebas locales verifican el parser DATA/YK, las unidades, el puente Node–Python, las campañas, el catálogo y la estimación. La prueba de autenticación necesita acceso a loopback. La verificación de campo requiere el equipo LoRa y una sonda trazable.

Verificación de esta entrega: 42 de 42 pruebas Node, 27 de 27 pruebas Python y compilación Vite correcta. El pipeline NOAA se probó con registros de prueba. La calibración y el comportamiento con el Receiver y una sonda físicos quedan pendientes de la medición de campo.
