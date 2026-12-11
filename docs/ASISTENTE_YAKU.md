# Yaku

Yaku es el **asistente inteligente de monitoreo ambiental de YakuToring**. Su frase de activación es **«Hola Yaku»**. La [vista animada](../assets/animations/gota_preview.gif) es una referencia histórica. La versión final de Yaku usa dos ojos animados en la Nextion Intelligent NX4827P043_011R.

Abre `Gota.HMI` en Nextion Editor 1.68.2 para editar o simular. `Gota.tft` es el binario generado por el editor para la prueba física, sujeta a autorización.

El [controlador de Yaku](gota-controller.md) documenta la instalación del firmware en el ESP32, los comandos de Python y la prueba de aceptación en la pantalla.

La [guía de audio](gota-audio.md) incluye las pruebas independientes del micrófono y del altavoz desde Windows y la ubicación del firmware anterior.

La [guía de conversación en español](gota-voice.md) explica el modo de respaldo por Enter, la comparación de Piper y Edge TTS y la medición del enlace serie.

Yaku arranca en SLEEP con la animación de ojos cerrados, el brillo reducido y la escucha activa. Despierta con «Hola», «Hola Yaku» o al tocar la pantalla. Entre respuestas, mantiene la conversación abierta en IDLE y vuelve al reposo al despedirse o tras `--sleep-seconds` (12 s por defecto). La [guía de escucha continua](yaku-listen.md) describe los parámetros y la aceptación física.

Para escuchar y elegir entre Camila, Dalia, Salomé y Laura, consulta la [prueba de voces en el altavoz de Yaku](yaku-listen.md#personalizar-y-comparar-voces).

La [guía del ciclo autónomo](yaku-autonomia.md) describe las personalidades, el reposo, el control táctil, la sincronización labial opcional y la galería de prototipos. El firmware anterior sigue admitiendo el ciclo visual previo.

La [guía de YakuInteractividad](yaku-interactividad.md) documenta la copia de trabajo del HMI, el temporizador ampliado, la instalación y la restauración.

La [guía de música y audio exterior](yaku-audio-exterior.md) reúne los comandos de reproducción, los perfiles acústicos y las pruebas comparativas de micrófono.

La [galería Yaku 2.0](../assets/yaku-2/index.html) previsualiza el rediseño facial y la voz de Camila. Se abre en un navegador y funciona con archivos locales.

El [montaje Yaku 2.0 para Nextion](yaku2-nextion.md) documenta la exportación, la compilación, la demostración por COM8 y la restauración.

La [guía de conversación con Ollama](yaku-ollama.md) describe el modelo local, la confirmación verbal y la memoria durante varios turnos.

La [guía de Yaku especializado](yaku-especializado.md) incluye el acceso directo de Windows, el modo de exposición, el volumen persistente y la actualización de la base documental.

## Regenerar y probar Yaku

Con Pillow instalado, ejecuta desde la raíz:

```powershell
python -B python/render_gota.py
python -B -m unittest discover -s tests -v
```

El generador escribe los fotogramas en `assets/animations/gota/` y los eventos en `nextion/`.

## Regenerar las propuestas

Con Python 3 y Pillow 12.2.0, ejecuta desde la raíz del proyecto:

```powershell
python -m pip install Pillow==12.2.0
python python/render_proposals.py
```

El script genera PNG RGB de 480 × 272. Dibuja a triple resolución y reduce con Lanczos para suavizar los bordes.

## Conexiones existentes

| Elemento | Configuración |
| --- | --- |
| UART1 | 9600 baudios |
| GPIO 17 | TX del ESP32 hacia RX de la Nextion a través del BSS138 |
| GPIO 18 | RX del ESP32 desde TX de la Nextion a través del BSS138 |
| Monitor serie | 115200 baudios, COM8 sujeto a cambios |
| Alimentación | ESP32 por USB-C, Nextion por UPS de 5 V, HV a 5 V, LV a 3,3 V y GND común |

### Activación por voz

En la bandeja de Windows, **Sensibilidad de activación** ofrece Baja, Media, Alta y Muy alta. Media es la opción inicial. El cambio se aplica entre segmentos de escucha pasiva. En reposo se aceptan «Hola», «Hola Yaku» y, desde Media, las grafías fonéticas «Hola Yacu» y «Hola Iaku». Las preguntas de una conversación activa conservan sus umbrales anteriores. El registro `.yaku/behavior.log` guarda la razón de aceptación o descarte de los candidatos sin guardar audio ni transcripciones.

Para medir con el INMP441, detén Yaku desde la bandeja y, en PowerShell, ejecuta desde el proyecto:

```powershell
. .\.venv\Scripts\Activate.ps1
py python/yaku_wake_check.py --port COM8 --rounds 3 --csv .yaku/wake-real.csv
```

La herramienta pide tres rondas en silencio y tres con ruido ambiental. Cada grabación se evalúa con ambas configuraciones en memoria. El CSV registra aciertos, falsos disparos por ensayo, motivos y latencia estimada desde el final de la voz hasta la decisión, excluyendo el saludo del altavoz. Vuelve a iniciar Yaku desde la bandeja al concluir la medición. Para observar la latencia completa, cronometra desde que terminas de decir la frase hasta que comienza la confirmación de Yaku.

Se mantiene Silero con Faster Whisper como detector provisional. Los modelos publicados de openWakeWord son en inglés. Entrenar uno para «Hola Yaku» requeriría ejemplos positivos en español y negativos que representen el ruido real. microWakeWord ofrece un flujo de entrenamiento personalizado que también requiere validar un modelo específico antes de sustituir la detección actual.

### Música por voz

Di «Pon música» para abrir la biblioteca local o «Pon música navideña» para seleccionar los villancicos. «Siguiente canción» y «Detén la música» actúan sobre la lista seleccionada. «Sube el volumen» y «Baja el volumen» ajustan la música cuando hay una lista seleccionada y ajustan la voz cuando no la hay. También puedes decir «Sube el volumen de la música» para elegir ese canal explícitamente.

Mientras suena música, Yaku suspende la captura para evitar que el altavoz active sus propios comandos. Toca el botón del micrófono para pausar y recuperar la escucha, o usa los controles de la bandeja. La Nextion muestra **Música** y el título de la pista cuando el panel Yaku 2.0 está habilitado.

### Reconexión USB

Si se pierde el USB, la Nextion muestra **Desconectada** al caducar el heartbeat. Mientras Yaku está iniciada desde la bandeja, el mismo proceso de voz libera el puerto anterior y reintenta la conexión cada dos segundos. Identifica su CH343 por fabricante, producto y número de serie USB, por lo que puede recuperarlo aunque Windows cambie COM8 por otro puerto. El menú **Consultar estado** muestra «reconectando» durante la espera. Al restablecerse el enlace, el agente repone el heartbeat y abre la captura en reposo. Una conversación o pista interrumpida se descarta; las preferencias y la biblioteca se conservan.

Para comprobarlo, deja la pantalla alimentada, desconecta solo el USB durante 5, 15 y 60 segundos en pruebas separadas y espera «En reposo» tras cada reconexión. Di «Hola Yaku» para comprobar la entrada. El registro local `.yaku/behavior.log` anota la pérdida, el puerto recuperado y el inicio de la captura sin guardar audio.

## Yaku Studio

Abre **Abrir Yaku Studio** desde la bandeja o visita http://127.0.0.1:8765/. El panel y el agente comparten configuración. La bandeja ejecuta el servidor local y el agente de voz sigue siendo el único propietario de COM. Consulta [uso, instalación, arquitectura y limitaciones](yaku-studio.md).

## YakuToring y Yaku Studio en Windows

Abre **YakuToring** desde el acceso directo del escritorio o ejecuta desde este proyecto:

```powershell
.\.venv\Scripts\python.exe -B .\python\yakutoring_start.py
```

El lanzador abre la plataforma en http://127.0.0.1:3013 y Studio en http://127.0.0.1:8765. Si 3013 está ocupado por otra aplicación, escoge un puerto libre hasta 3019. Reutiliza una instancia integrada que ya esté abierta y consulta el estado de la bandeja antes de iniciar otro proceso. El backend abre COM16 únicamente si coincide con el Receiver registrado. Yaku usa COM8 y conserva el seguimiento del CH343 por identidad USB si cambia de número.

En Yaku Studio escribe o pregunta por voz «¿Cuál es el pH actual?», «¿Cuál es el estado de la boya?», «Dime el historial de conductividad» o «¿Qué modelos hay disponibles?». La integración consulta la plataforma mediante la cuenta local de operador, sin enviar las cifras a Ollama para que las reformule. Para equilibrio físico necesita salinidad explícita en g/kg y un paquete reciente de temperatura y presión. Los registros históricos salen de la exportación persistente. Admite los últimos registros, «ayer», «hoy» o una fecha ISO. Consulte [Integración local de Matew](yakutoring-integracion.md) para rutas de respaldo, unidades, Cloudflare y pruebas.
