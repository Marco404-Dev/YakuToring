# Integración local de YakuToring y Yaku Studio

## Instalación y respaldo

La copia ejecutada se encuentra en `.yaku/integration-20261209/package/YakuToring`. El instalador usa el ZIP de Matew y repone el entorno local, la base de datos, las credenciales y los registros de la instalación anterior. Los respaldos están en `.yaku/integration-20261209/assistant-backup` y `.yaku/integration-20261209/platform-backup`. El ZIP original y la instalación de Manglar siguen disponibles. Node.js usa las dependencias del lockfile. El backend reutiliza el entorno ML de Manglar, por lo que ese entorno debe seguir disponible.

El acceso directo `YakuToring.lnk` se instala con `.\automation\Install-YakuShortcut.ps1 -Integrated`. Abre ambas interfaces con un solo agente de voz y conserva sus ajustes. Para el arranque desde la bandeja, el valor inicial compartido es `qwen3.5:4b` con contexto de 8192. Un modelo elegido explícitamente en Studio sigue teniendo prioridad para Yaku.

## Consultas y unidades

Se reutilizan `/api/state`, `/api/ml/export.csv`, `/api/laboratory/models` y `/api/adaptive/models` con sesión autenticada. La cuenta de operador permanece en el archivo local de credenciales existente. La conexión usa únicamente el bucle local, rechaza redirecciones y renueva la sesión si caduca. El agente entrega los valores recibidos por LoRa, identifica las predicciones experimentales y distingue los datos atrasados. El nuevo endpoint de cálculo local `/api/integration/equilibrium` reutiliza Benson–Krause de Matew y requiere salinidad explícita. No calcula salinidad desde la EC ni escribe registros ficticios.

COM16 recibió paquetes `DATA` con el campo original de EC alrededor de 2,2. El parser documenta mS/cm para ese formato y los paquetes observados carecen de metadatos sobre firmware y compensación. Se conserva la configuración de esta instalación, `YAKUTORING_EC_INPUT_UNIT=mS/cm` y `YAKUTORING_EC_SPECIFIC_25C=0`. El firmware activo del Sender no se identificó de forma concluyente. Cuando se confirme por versión de firmware o muestra de referencia que realmente transmite, por ejemplo, `2221` en µS/cm ya compensados, cambia ambas variables en el archivo .env de la copia actualizada a `uS/cm` y `1`. El backend normaliza una sola vez a mS/cm. El módulo de inferencia distingue EC específica a 25 °C de EC provisional.

## Acceso remoto

El acceso directo arranca solo interfaces locales. Se conservó Cloudflare y se añadió un modo de acople al backend integrado. Desde la carpeta de Matew, con Cloudflared instalado y el backend ya en marcha, el comando es `npm.cmd run remote -- --attach 3013`. Usa el puerto que realmente seleccionó el lanzador. El túnel se limita a la plataforma web, con la autenticación existente. Los endpoints de puerto y conexión física quedan reservados al acceso local. Yaku Studio y Ollama escuchan en 127.0.0.1 en 8765 y 11434. No se abrió un túnel público durante la prueba.

## Verificación

- El frontend de Matew compiló y se verificó Historial en Edge con paquetes de COM16. La API negó acceso sin autenticar.
- Pasaron 61 pruebas de plataforma y 62 pruebas Python del asistente. La prueba del cálculo de equilibrio empleó parámetros explícitos en una llamada de cálculo separada, sin grabarlos como telemetría.
- El agente de Matew consultó la lectura física con `consultar_lecturas`. Durante esa comprobación Ollama informó un modelo residente, `qwen3.5:4b` (aproximadamente 3,36 GB).
- El ESP32 se reconectó por COM8. El agente captó «Hola Yaku» y una pregunta real por pH. La primera respuesta habló primero de la fecha y se recortó antes de pronunciar el número. Se cambió el formato para pronunciar primero el valor con coma decimal.
- Registros técnicos y capturas de validación en `.yaku/integration-20261209`. No se cargó firmware, HMI ni TFT, y no se publicó en GitHub.

- Tras la corrección, la consulta de Studio recibió «pH: 4,00» antes de la fecha y el agente registró la reproducción de esa misma cifra con COM8 listo. La audición posterior todavía requiere confirmación del usuario.

## Studio dentro de la plataforma

- [Agente IA](http://127.0.0.1:3013/#agente) muestra el rostro original de la Nextion y los eventos del agente físico. El selector **Leer en Yaku** controla la salida de voz por consulta. **Consulta científica** envía la pregunta al agente de Matew y conserva los resultados de sus herramientas. La forma y duración del audio siguen los ajustes de salida de Studio.
- [Yaku Studio](http://127.0.0.1:3013/#studio) abre las once herramientas existentes con los ajustes, listas de reproducción y dispositivo compartidos. La aplicación en 8765 sigue disponible desde la bandeja. La galería muestra 71 expresiones o escenas del catálogo instalado. La web sincroniza el identificador de expresión, no cada fotograma ni la fase exacta de los labios.
- **Tema**, en la cabecera y en Configuración, ofrece Claro, Oscuro y Automático. La selección se guarda en el navegador y el Studio integrado usa el mismo tema.
- El backend reenvía las rutas permitidas a Studio por el bucle local, exige sesión y token CSRF, y usa SSE en Agente IA para entregar estados e historial. En un acceso de Cloudflare se mantiene la consulta científica autorizada; el puente de Studio, su historial físico, la galería de control y las órdenes al hardware quedan reservados al equipo local.
- El respaldo previo de código fuente está en `.yaku/integration-20261209/before-studio-web`. No se cambiaron calibraciones, unidades, firmware, HMI/TFT ni configuraciones de Ollama.

En las pruebas se comprobaron las once secciones, los temas en 17 rutas, persistencia después de recargar, bloqueo local/remoto y rechazo sin autenticación o CSRF. El Receiver entregó datos de COM16; el modo científico devolvió 8,263 mg/L de equilibrio en un escenario explícito de prueba (25 °C, 1013,25 hPa y 0 g/kg). El ESP32 confirmó el ID 5 y la nieve del villancico. Se comprobó el cambio de volumen, pausa, reanudación, avance a la siguiente melodía y detención. Se restauró el volumen inicial. El usuario confirmó que escucha la respuesta por el parlante. Se guardaron los registros de validación en `.yaku/integration-20261209`.
- La comprobación final a 390 px cubrió Agente IA, Studio, Monitoreo y Configuración. Se observaron Hablando (ID 4) y Escuchando nuevamente (ID 2) en la telemetría. La confirmación del usuario acredita la salida audible; no se identificó un nuevo evento de micrófono asociado a esa confirmación.
