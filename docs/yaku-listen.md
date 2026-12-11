# Escucha continua de Yaku en Windows

Yaku es el asistente inteligente de monitoreo ambiental de YakuToring. La escucha continua usa Ollama por defecto. Puedes volver a las respuestas predefinidas con `--predefined`. Activa a Yaku con **«Hola Yaku»** o con **«Hola»** como saludo independiente. [Conversación con Ollama](yaku-ollama.md)

## Ejecutar

Desde PowerShell, en la raíz del proyecto y con el Monitor Serie cerrado:

```powershell
. .\.venv\Scripts\Activate.ps1
py python/yaku_listen.py --port COM8
```

Al terminar de iniciar, Yaku muestra **En descanso** (SLEEP), con ojos cerrados, la animación de respiración existente y brillo al 50 % del valor guardado en la Nextion. El micrófono sigue activo. Di «Hola», «Hola Yaku» o toca **En descanso** para despertar. El TFT actual carece de un componente de botón separado. La zona táctil abarca la pantalla completa y el rótulo existente sirve de referencia visual. Se conserva el arte del reposo con su animación de seis fotogramas. Se evaluó «Zzz» y se dejó fuera para conservar los recursos existentes. [Instrucciones de Nextion](https://nextion.ca/nis/)

Yaku restaura el brillo habitual, muestra HAPPY brevemente, dice **«¡Hola! ¿Qué necesitas?»** en SPEAKING y pasa a LISTENING. También puedes decir «Hola Yaku, ¿cómo estás?» de corrido. Se conserva la pregunta en memoria y se retira el saludo de la transcripción. Tras una respuesta, Yaku muestra IDLE con la conversación abierta. Cuando detecta otra pregunta muestra LISTENING, luego THINKING y SPEAKING. Se duerme al despedirse o cuando vence la espera. Usa `--once` para salir tras una respuesta o **Ctrl+C** para cerrar.

| Parámetro | Predeterminado | Efecto |
|---|---:|---|
| `--wake-sensitivity` | 0.55 | De 0 a 1. Más alto acepta menor confianza. Desde 0.7 admite Yacu e Iaku |
| `--vad-threshold` | 0.55 | De 0.3 a 0.9. Más alto exige mayor probabilidad de habla |
| `--silence-ms` | 1000 | Pausa final de 300 a 2500 ms |
| `--max-seconds` | 12 | Límite de 3 a 25 s por segmento de habla |
| `--wait-seconds` | 7 | Espera de 2 a 20 s para la primera pregunta después del saludo |
| `--sleep-seconds` | 12 | Pausa de 5 a 3600 s después de una respuesta antes de volver a SLEEP |
| `--model` | small | Modelo multilingüe de Faster Whisper, CPU INT8 |
| `--voice` | Voz guardada o es_MX-ald-medium | Selecciona Piper local o una voz Neural de Edge |
| `--speed`, `--volume` | 1, nivel guardado o 1 | Velocidad de 0.75 a 1.5 y volumen digital de 0 a 1 |
| `--pitch` | 0 Hz | Tono de Edge de −25 a +25 Hz. Piper conserva el tono original |
| `--fallback-voice` | Laura si está instalada, si no Ald | Modelo Piper local para interrupciones de Edge |

Ejemplo con pausas más largas:

```powershell
py python/yaku_listen.py --port COM8 --sleep-seconds 25 --wait-seconds 10
```

## Qué se usa y por qué

Silero VAD usa el modelo ONNX incluido en Faster Whisper. Conserva el contexto recurrente entre tramas de 32 ms. Tres tramas activas abren un segmento con hasta 320 ms de contexto previo, incluidos los primeros marcos de inicio. El cierre usa una pausa configurable y descarta ráfagas cortas.

La activación es provisional. Whisper reconoce voz en español tras Silero y evalúa el saludo al finalizar el segmento. El despertar puede demorar la pausa de fin de habla más la transcripción. También puede confundir la grafía del nombre o activarse ante otra voz o un televisor que pronuncie la frase. No hay identificación de hablante. Un toque que coincide con un segmento en curso se resuelve como un único despertar y conserva la pregunta detectada. Durante la reproducción permanecen cerradas la captura y la recepción de activaciones táctiles.

## Transporte y respaldo

El modo continuo comienza en 115200 y negocia 921600 para USB. UART1 hacia la Nextion conserva 9600. El ESP32 envía tramas de 512 muestras PCM mono de 16 bits a 16 kHz, con secuencia y CRC32. La trama `YTCH` conserva el PCM y añade la marca de toque al CRC. Durante el modo binario, las órdenes `K`, `L`, `I` y `Q` mantienen la sesión, indican LISTENING o IDLE y detienen la captura. `YEND` confirma el regreso al protocolo de texto. Si el host se desconecta, el ESP32 cierra la captura al dejar de recibir señales de mantenimiento.

El receptor lee en un hilo separado y mantiene una cola acotada. Ante CRC incorrecto, salto de secuencia, desbordamiento o desconexión, la sesión muestra un error. Las muestras quedan en memoria durante el turno. Tras cerrar el flujo se usa el protocolo de reproducción ya probado. La captura permanece apagada durante el reconocimiento final de la pregunta separada, la síntesis y el envío al altavoz, y vuelve a abrirse tras la respuesta.

```powershell
py python/yaku_listen.py --port COM8 --stream-test 30
py python/gota_voice.py --port COM8 --once
```

El primer comando prueba las tramas reales y pide LISTENING directamente para verificar la pantalla por UART. El segundo conserva la grabación por Enter. Si el enlace se pierde mientras está a 921600, reinicia solo el ESP32 para recuperar 115200.

## Validación física

Carga solo el nuevo `GotaController.ino` en el ESP32-S3 con Arduino IDE, Flash de 16 MB, PSRAM OPI y USB CDC On Boot desactivado para CH343. Conserva el TFT instalado. Arranca con `--sleep-seconds 5` y observa el reposo inicial. Prueba el toque y ambas frases. Haz una segunda pregunta sin saludo y luego deja vencer el plazo. Por último, prueba «Hasta luego» y toca la pantalla durante una respuesta para comprobar que no se abre un segundo turno.

## Personalizar y comparar voces

Detén Yaku desde la bandeja para liberar COM8 y ejecuta la comparación. Pulsa **Enter** para escuchar cada muestra en el altavoz de Yaku. Todas usan la misma frase y pasan por la normalización, compresión y limitación habituales. La prueba omite una muestra si su proveedor falla. Puedes limitarla con `--voice` o verificar la síntesis sin el ESP32 con `--check`.

```powershell
. .\.venv\Scripts\Activate.ps1
py python/yaku_voice_compare.py --port COM8 --volume 0.70
py python/yaku_voice_compare.py --port COM8 --voice es_MX-laura-high
```

| Voz | Variante | Motor |
|---|---|---|
| `es-PE-CamilaNeural` | Camila, Perú | Edge, Internet |
| `es-MX-DaliaNeural` | Dalia, México | Edge, Internet |
| `es-CO-SalomeNeural` | Salomé, Colombia | Edge, Internet |
| `es_MX-laura-high` | Laura, México | Piper, síntesis local |

Laura se instala como un par de archivos ONNX y JSON en `.voice-models`. Su ficha declara licencia CC BY-NC 4.0. [Modelo de Laura, por HirCoir](https://huggingface.co/HirCoir/Piper-TTS-Laura) · [Catálogo de Microsoft](https://learn.microsoft.com/azure/ai-services/speech-service/language-support)

En el menú de la bandeja, **Voz**, **Velocidad de voz** y **Tono de Edge** guardan la selección en `.yaku/preferences.json` y reinician la escucha si está activa. Los saludos se sintetizan de nuevo con la configuración elegida. **Ajustar volumen** se aplica sin reiniciar. Puedes usar las claves `voice`, `speed`, `pitch`, `volume` y `fallback_voice` en ese JSON o probar una configuración temporal desde PowerShell.

```powershell
py python/yaku_listen.py --port COM8 --voice es-PE-CamilaNeural --speed 0.95 --pitch 0 --volume 0.70
```

Edge envía a su servicio el texto que debe leer. Si falla una solicitud, Yaku usa Piper local y vuelve a intentar Edge a partir de 30 segundos. La versión de Piper de una confirmación no reemplaza la muestra de Edge en caché. Selecciona una voz Piper para sintetizar todo localmente. La personalización de voz no requiere cargar firmware ni TFT.
