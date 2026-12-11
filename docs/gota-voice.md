# Conversación de prueba de Yaku

La laptop recibe cinco segundos de PCM mono del INMP441 y los transcribe en español con Faster Whisper. Las respuestas salen de reglas predefinidas. Piper sintetiza la voz en la laptop y el script envía PCM al ESP32 para reproducirla por el MAX98357A. Espera el fin de la reproducción antes de admitir la siguiente grabación.

## Preparar el entorno desde PowerShell

Desde la raíz del proyecto:

```powershell
py -3.13 -m venv .venv
. .\.venv\Scripts\Activate.ps1
py -m pip install -r python/requirements-voice.txt
py -m piper.download_voices --data-dir .voice-models es_MX-ald-medium
py python/gota_voice.py --prepare
```

La preparación inicial requiere Internet si los modelos todavía no están en caché. Con los archivos descargados, Piper y Whisper funcionan sin conexión. En esta laptop se eligió el modelo multilingüe `small`, CPU INT8, con el i7-13620H y 16 GB de RAM. También se detectó una RTX 4050 de 6 GB. La opción `--device cuda` requiere bibliotecas CUDA compatibles y queda fuera de la configuración verificada. Puedes probar `--model base` si prefieres menor latencia. [Faster Whisper](https://github.com/SYSTRAN/faster-whisper)

## Probar un turno

Cierra el Monitor Serie y ejecuta:

```powershell
py python/gota_voice.py --port COM8 --once
```

Para usar la velocidad rápida verificada, añade `--baud 921600`. Si prefieres el modo más conservador, omite `--baud` para mantener 115200.

Pulsa Enter y espera `OK AUDIO RECORDING`. El firmware emite ese mensaje después de que la Nextion confirme **Escuchando** y antes de arrancar I2S. Di «Hola Yaku, ¿cómo estás?». La Nextion cambia a **Procesando** cuando termina la captura. La terminal muestra la transcripción y cuánto tardó Whisper. Durante la respuesta, Yaku muestra **Hablando** y luego confirma **En reposo**. Quita `--once` para varios turnos y escribe `q` para salir. En caso de silencio o reconocimiento dudoso, el programa muestra **Error de enlace** brevemente usando el estado ERROR del diseño actual y vuelve a reposo.

## Comparar voces en el altavoz de Yaku

```powershell
py python/gota_voice.py --port COM8 --sample --tts piper --voice es_MX-ald-medium --speed 1.0 --volume 0.85
py python/gota_voice.py --port COM8 --sample --tts edge --voice es-MX-DaliaNeural --speed 1.0 --volume 0.85
```

Piper es el predeterminado por su ejecución local. Edge TTS ofrece una segunda voz mexicana para comparar timbre y prosodia. La opción Edge necesita Internet y envía a su servicio el texto predefinido de Yaku. Ambos adaptadores convierten la salida a PCM mono de 16 bits a 16 kHz. El firmware conserva su límite inicial de amplitud. El volumen del cliente escala entre 0 y 1 y la velocidad admite 0,75 a 1,5. La preferencia de voz se decide escuchándolas en el altavoz. [Piper](https://github.com/OHF-Voice/piper1-gpl) · [Edge TTS](https://github.com/rany2/edge-tts)

## Medir COM8

```powershell
py python/gota_link.py --port COM8
```

La prueba envía 160.000 bytes de dos patrones reproducibles a cada velocidad y compara todo el eco byte por byte. No abre el micrófono ni reproduce los patrones. El cambio afecta solo al CH343 y UART0, con 115200 como velocidad inicial y de recuperación. Al cerrar una sesión rápida normalmente se restaura 115200. Si el puerto se pierde antes de restaurarlo, reinicia solo el ESP32. UART1 hacia la Nextion sigue a 9600. Consulta [PROGRESS.md](../PROGRESS.md) para los resultados medidos.

Los adaptadores de voz están en `python/voice_engines.py`, la sesión serie en `python/gota_link.py` y la conversación en `python/gota_voice.py`. El bucle admite después un disparador de voz en lugar de Enter, un proveedor de respuestas distinto y sincronización de amplitud en la reproducción. La detección de actividad incorporada a Whisper solo filtra el clip ya capturado.
