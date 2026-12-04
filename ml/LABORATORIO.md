# Inferencia local de laboratorio

**Identidad:** esta integración utiliza `laboratorio_hach`, versión `v3-20261201`, con las 18 filas de las hojas confirmadas. Es distinta de `laboratorio_upch@v3`, incorporada recientemente en main con referencias por sesión y EC excluida de sus árboles. Ambas se conservan separadas: no se mezclan sus métricas, etiquetas ni calibraciones. La demostración UPCH V1 permanece archivada y no se reactiva.

Dos exportaciones nativas CBM de 2020 árboles en `models/laboratorio/`, con SHA256 y contrato en `manifest.json`. `laboratory.py` carga los archivos una sola vez, verifica integridad, deriva siete características y aplica el mismo recorte no negativo de las funciones originales. No depende de los scripts privados de entrenamiento ni deserializa joblib para esta inferencia.

El proceso Python usa las dependencias de `ml/requirements.txt`. El backend permite elegir el intérprete con `YAKUTORING_PYTHON`; no es necesario copiar un entorno virtual al repositorio.

```json
POST /api/laboratory/predict
{
  "mode": "v3_calibrado",
  "origin": "archivo",
  "rows": [{"temperatura_c": 23.69, "ph": 5.2, "conductividad_ms_cm": 1.887, "presion_hpa": 999}]
}
```

Usa el inicio de sesión y token CSRF existentes. `mode` admite `v3_calibrado` (predeterminado de la aplicación, decisión confirmada) y `v3`; `origin`: `manual`, `archivo`, `en_vivo`, `simulacion`. Hasta 500 filas por llamada, sujeto al límite HTTP de cuerpo existente. No recibe OD como entrada de inferencia. Campos extra no entran al vector predictor. Faltantes, booleanos, cadenas numéricas, no finitos y valores fuera del dominio se rechazan; no se imputan.

Dominio nominal heredado: temperatura 0–40 °C, pH 0–14, EC 0–59,118 mS/cm, presión 507–1114 hPa y proxy de salinidad ≤40 g/kg. Salir del rango observado local se advierte; permanecer dentro no garantiza precisión. La proxy de salinidad conserva la transformación heredada para mantener equivalencia de las exportaciones, no una afirmación nueva sobre composición iónica o compensación a 25 °C.

La respuesta contiene entradas, OD estimado, origen, modo, versión, hash, equilibrio con proxy heredada y escenario de agua dulce diferenciados, advertencias y evidencia. `GET /api/laboratory/models` describe el manifiesto. En vivo se conserva el contrato `models.catboost` de la aplicación con la identidad real del modelo en el registro; el CSV incorpora versión, hash y supuestos. No se activa como modelo de manglar.

## Evidencia y reproducción

`evidence/laboratorio/mediciones_admitidas.csv`: las 18 filas aceptadas, sin códigos de mezclas ni fechas inventadas. `reservadas_v3.csv` y `reservadas_v3_calibrado.csv`: tablas originales de comparación por procedimiento, con sus informes JSON. Contienen varios procedimientos sobre las mismas 18 etiquetas; para reproducir v3 filtra `procedimiento=catboost_v3_primario` y para el calibrado `catboost_v3_calibracion_minimax_limitada`. No mezcles sus filas como observaciones nuevas. `equivalencia_exportacion.csv`: salidas de las cadenas originales joblib sobre los modelos finales, usadas exclusivamente para comprobar equivalencia numérica del adaptador CBM. No son estimaciones reservadas ni una prueba nueva de precisión.

```powershell
python -m unittest discover -s ml -p test_laboratory.py -v
```

Los hashes de los CBM deben coincidir con el manifiesto; las pruebas comparan los 18 casos y ambos modos con tolerancia absoluta 1e-10, comprueban exclusión de etiquetas/horarios/códigos, controles de entrada, selección y exportación. No reentrenan ni seleccionan una configuración nueva.

El entrenamiento en Anaconda/Jupyter, la inferencia del backend y el firmware ESP32 son capas complementarias. Esta integración exporta e incorpora modelos ya existentes, conserva Florida, v12 temporal y la demo UPCH V1, y no modifica el firmware. No introduce agrupaciones independientes o tiempos faltantes para ejecutar modelos históricos temporales.
