# YakuToring

**Monitoreo de agua, telemetría LoRa y estimación experimental de oxígeno disuelto.**
Proyecto Integrador de la Facultad de Ciencias e Ingeniería, Universidad Peruana Cayetano Heredia.

<p align="center"><img src="public/yakutoring.svg" width="58" alt="Identidad de YakuToring"></p>

## Propósito

La adquisición continua de variables fisicoquímicas en humedales y zonas de difícil acceso requiere registrar el estado del agua, conservar el historial y documentar las limitaciones de cada medición. YakuToring integra una boya, un enlace LoRa y una estación receptora con un observatorio web. Sus objetivos son adquirir cuatro variables, estudiar métodos complementarios de análisis de oxígeno disuelto (OD) y facilitar la consulta de mediciones por voz y texto.

![OD estimado en la plataforma, lectura histórica](docs/evidencias/inicio.png)

## Arquitectura

```mermaid
flowchart LR
  S["Sensores: temperatura, pH, conductividad y presión"] --> TX["Heltec WiFi LoRa V4 transmisor"]
  TX -->|LoRa| RX["Heltec WiFi LoRa V4 receptor"]
  RX -->|USB serial| API["Servidor Node.js y archivo local"]
  API --> WEB["React: Inicio, Monitoreo, Análisis de OD, Red LoRa y Agente Yaku"]
  API --> ML["Python: CatBoost y modelos ambientales"]
  WEB --> BK["Equilibrio Benson–Krause"]
  WEB --> WA["Alertas mediante WhatsApp Cloud API"]
  API --> Y["Yaku Studio y asistente local"]
  Y --> VOZ["Whisper, Qwen/Ollama y Piper"]
  Y --> HMI["ESP32-S3 y Nextion con dos ojos animados"]
```

## Hardware y comunicaciones

| Componente | Función |
| --- | --- |
| Boya | Soporte de sensores y electrónica. El póster incluye el diseño mecánico y de alimentación. |
| Dos Heltec WiFi LoRa V4 | Sender y Receiver. El Receiver entrega los datos al servidor por USB serial. |
| DS18B20 y módulo PH-4502C | Temperatura del agua y pH. |
| Módulo TDS y BME280 | Conductividad eléctrica estimada y presión atmosférica. |
| ESP32-S3, Nextion Intelligent de 4,3 pulgadas, INMP441 y MAX98357A | Control, rostro, entrada de voz y salida de audio del asistente Yaku. |

Los sketches utilizados se conservan en [firmware](firmware/). El parser admite los formatos `DATA` y `YK` e identifica entradas ausentes. La unidad de conductividad debe corresponder al Sender. El estado provisional de la EC se conserva hasta validar su compensación. Quedan por documentar la autonomía con alimentación solar, el registro metrológico y los archivos editables del diseño de la boya y del PCB.

## Plataforma y Yaku

- **Monitoreo y Red LoRa.** Lecturas actuales, evolución, historial, sesiones, RSSI y SNR cuando están disponibles, además de exportaciones CSV y SVG.
- **Análisis de OD.** Modelo físico, catálogo y comparación de ML, estimación manual o por lote, perfiles ambientales y validación.
- **Alertas.** Plantillas de WhatsApp mediante configuración propia de Meta y confirmación desde la plataforma. El acceso remoto usa Cloudflare con autenticación y conserva el control serial en el equipo local.
- **Yaku Studio.** Panel local para conversación, audio, dispositivo y animaciones. Los dos ojos en la Nextion expresan sus estados. Faster Whisper transcribe, Ollama ejecuta Qwen y Piper es una opción local de síntesis. El asistente consulta las mediciones que ofrecen sus herramientas.

![Montaje físico de Yaku con la Nextion](docs/evidencias/yaku-nextion.jpeg)

## Oxígeno disuelto y resultados

| Tipo de OD | Qué representa |
| --- | --- |
| Medido | Referencia instrumental, como la sonda Hach empleada en laboratorio. |
| Estimado | Predicción de ML a partir de las variables disponibles y compatibles con el modelo. |
| De equilibrio | Concentración teórica de Benson–Krause con temperatura, presión atmosférica y corrección explícita por salinidad. |

La estación carece de sensor directo de salinidad. La derivación DOTABLES exige conductancia específica a 25 °C y composición iónica compatible. Con lecturas incompletas, el sistema conserva los faltantes y puede mostrar la última estimación archivada identificada como histórica.

| Comparación experimental sobre 18 pares Hach | MAE (mg/L) | RMSE (mg/L) | Error máximo (mg/L) | R² | Dentro de ±1 mg/L |
| --- | ---: | ---: | ---: | ---: | ---: |
| CatBoost V3 | 0,340 | 0,554 | 1,710 | 0,039 | 16/18 |
| CatBoost V3 calibrado | 0,397 | 0,560 | 1,581 | 0,019 | 17/18 |

La versión calibrada redujo el error máximo. Los pares provienen de tres fotografías exploradas durante el desarrollo y requieren validación independiente. La serie de 100 lecturas de la sesión 001 carece de etiquetas de OD y se mantiene separada de los pares Hach y de los conjuntos NOAA/NERRS. El equipo confirmó que LoRa funcionó a **2 km**. La ventana de **401 paquetes** corresponde a otro registro y sus métricas no caracterizan la prueba a esa distancia.

[Evidencias y fuentes](docs/EVIDENCIAS.md) · [Póster final](docs/evidencias/poster-final.pdf) · [Diseño de Análisis de OD](docs/ANALISIS_DE_OD.md)

## Instalación y ejecución

Requisitos para la instalación local descrita: Node.js 22 o 24, Python 3.12 o 3.13, PowerShell y controladores USB de las placas. El agente de escritorio está documentado para Windows.

```powershell
git clone https://github.com/Marco404-Dev/YakuToring.git
cd YakuToring
npm ci
py -m venv .venv-ml
.\.venv-ml\Scripts\python.exe -m pip install -r ml/requirements.txt
Copy-Item .env.example .env
npm run auth:setup
npm run build
npm start
```

Abre la dirección anunciada por el servidor (por defecto, `http://127.0.0.1:3001`), inicia sesión con las credenciales generadas en `.local/credenciales.txt` y selecciona el puerto del Receiver. Ajusta en `.env` la unidad de EC del Sender y las credenciales opcionales de Meta. El servidor encuentra `.venv-ml` automáticamente o admite `YAKUTORING_PYTHON` como alternativa.

Para el asistente, instala sus dependencias en un entorno separado y arranca Ollama con el modelo configurado. Conecta el ESP32 de Yaku al puerto USB correspondiente.

```powershell
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r python/requirements-voice.txt
ollama pull qwen3.5:4b
.\.venv\Scripts\python.exe -B python/yaku_desktop.py
```

Yaku Studio escucha en `127.0.0.1:8765`. El lanzador integrado `python/yakutoring_start.py` puede iniciar también la web y vincular las credenciales locales. Para acceso remoto autenticado, consulta [despliegue](DESPLIEGUE.md).

## Estructura y pruebas

| Ruta | Contenido |
| --- | --- |
| `src/`, `server/`, `public/` | React, Vite, Express, autenticación, serial y API. |
| `firmware/`, `nextion/` | Sketches de las placas, programas y manifiestos de la pantalla. |
| `ml/` | Motor Python, artefactos de inferencia, evidencia local y documentación de modelos. |
| `python/`, `assets/`, `knowledge/` | Asistente, Studio, estados visuales y conocimiento. |
| `docs/`, `tests/` | Documentación, evidencias y pruebas del asistente. |

Ejecuta `npm test`, `npm run build` y `.\.venv\Scripts\python.exe -m unittest discover -s tests`. Consulta [Yaku Studio](docs/yaku-studio.md), [operación de Yaku](docs/ASISTENTE_YAKU.md) y [laboratorio](ml/LABORATORIO.md) para cada módulo.

## Límites y trabajo futuro

Quedan por ampliar la validación de campo con referencia independiente, la comprobación metrológica de EC, la caracterización LoRa a distancias documentadas y la autonomía de la boya. Los casos sin pH u otra entrada requerida no generan estimación del OD en vivo. La confirmación de entrega de WhatsApp depende de los permisos de Meta, las plantillas y el destinatario configurados.

## Equipo

Ancco, M. A.; Atiro, R. E.; Calla, S. R.; Gygax, I. F.; Quispe, B. M. Los nombres proceden del póster académico. El historial Git y los documentos de cada módulo registran contribuciones verificables.
