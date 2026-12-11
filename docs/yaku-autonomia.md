# Comportamiento autónomo de Yaku

Yaku conserva Qwen con Ollama, Faster Whisper y Silero, la base documental, Camila y el respaldo Piper de Laura. El ESP32-S3 conserva el INMP441, el MAX98357A y la UART de la Nextion en los GPIO documentados. El enlace al CH343 comienza a 115200 y cambia a 921600 para audio. El enlace hacia la Nextion sigue a 9600.

## Primera etapa

La versión con `CAPS BEHAVIOR1` inicia en STARTUP y después escucha mientras alterna los estados instalados. De 0 a 20 s muestra IDLE con sus parpadeos y movimiento existentes. Desde 20 s selecciona expresiones ponderadas y después de 60 s incorpora breves descansos con los ojos cerrados. Desde 180 s favorece el reposo y a los 300 s deja SLEEP continuo. Las duraciones y los intervalos tienen variación aleatoria. El historial evita repeticiones consecutivas. Las expresiones automáticas son silenciosas.

El despertar interrumpe las expresiones autónomas. Un toque en la pantalla durante la escucha pasiva se trata como activación al soltar, con antirrebote de 160 ms. El TFT vigente solo aporta la superficie táctil. La selección por zonas, el botón gráfico y la pulsación larga quedan para el HMI siguiente. La captura se detiene al reproducir audio. «Buenas noches», «Hasta luego» y «Duérmete» pasan directamente a reposo tras la despedida.

Se conservan los nueve estados y el protocolo de confirmación `sys0/sys1`. Durante el flujo PCM, las nuevas órdenes de un byte eligen únicamente IDLE, THINKING, HAPPY o SLEEP. El firmware anterior conserva el ciclo conocido mediante la detección de capacidades o `--legacy-behavior`.

## Preferencias

El menú de Windows permite elegir personalidad equilibrada, juguetona, tranquila, curiosa o profesional. También permite alternar entre mascota, presentación, silencioso y descanso. En presentación se usa el perfil profesional para las actividades y las respuestas de Qwen. En silencioso las respuestas aparecen en la terminal y no se sintetizan. En descanso el asistente permanece visualmente dormido durante la espera.

Las claves guardadas en `.yaku/preferences.json` incluyen `frequency`, `attention_seconds`, `variety_seconds`, `drowsy_seconds`, `autonomous_sleep_seconds`, `autonomous`, `expression_intensity`, `brightness` y `lip_sync`. Los cuatro tiempos deben estar en orden ascendente. El tiempo de espera entre preguntas de una misma conversación se ajusta independientemente con `--sleep-seconds`. Las actividades recreativas carecen de sonidos propios en esta etapa. El menú de restauración conserva la voz y el volumen.

Son comandos locales «Yaku, activa el modo silencioso», «Yaku, cambia a personalidad curiosa», «Yaku, sonríe», «Yaku, descansa», «Yaku, despierta» y «Yaku, ¿qué estás haciendo?». Los comandos de pelota, baile, libro, burbujas y planta devuelven el estado de disponibilidad. Las reacciones se eligen por reglas locales y solo emiten estados permitidos. El modelo no controla la pantalla directamente.

## Labios y Nextion

El modo opcional reacciona a la energía del PCM posterior al ajuste de volumen. Usa cinco poses existentes y una ventana de 64 ms, cierra la boca en silencio y transmite cambios de pose únicamente. Durante la reproducción sincronizada, el firmware controla `p0.pic`, pausa `tm0` y lo restaura antes de confirmar IDLE. El retardo visual respecto del sonido depende del DMA, la UART y el refresco del panel. La medición física de ese desfase queda pendiente.

La ficha de la NX4827P043-011R indica 480 × 272, flash de 128 MB, SRAM de 512 KB, MCU de 200 MHz y alimentación nominal de 5 V y 1 A. La corriente efectiva y la frecuencia de refresco dependen de la instalación. El TFT existente pesa 3.282.100 bytes y contiene 51 imágenes. Su temporizador se programó a 80 ms. Los recursos siguen en la pantalla y el UART solo envía órdenes. [Ficha oficial de ITEAD](https://itead.cc/product/4-3-nextion-intelligent-series-hmi-touch-display-without-enclosure/)

## Pruebas

Detén Yaku desde la bandeja antes de abrir COM8 en PowerShell.

```powershell
Set-Location 'YakuToring_Assistant'
. .\.venv\Scripts\Activate.ps1
py python/yaku_listen.py --port COM8 --voice es-PE-CamilaNeural --fallback-voice es_MX-laura-high
py python/yaku_animation_demo.py --list
py python/yaku_animation_demo.py --simulate
py python/yaku_animation_demo.py --port COM8 --state HAPPY
py python/yaku_animation_demo.py --port COM8 --all --category basica
py python/yaku_animation_demo.py --port COM8 --lips
Start-Process .\assets\animations\autonomia\index.html
```

La galería presenta los nueve estados y cuatro prototipos (pelota, burbujas, planta y sueño). Regenera la galería con `py python/render_yaku_autonomy.py`. Añade `--stage-nextion` para exportar los PNG 480 × 272 y su manifiesto en `.yaku/nextion-autonomia`, a partir del ID de imagen 51. Los prototipos son para revisión local y todavía no están integrados en el TFT. También quedan pendientes la colección de emociones detalladas, los juegos con objetos interactivos, los secretos de calendario, el menú táctil y las celebraciones basadas en eventos reales.

### Diagnosticar el ciclo autónomo

Con el firmware `BEHAVIOR2` y la bandeja detenida, ejecuta `py python/yaku_listen.py --port COM8 --predefined --behavior-test 120`. La prueba usa el motor real, escucha con Silero y Whisper, programa actividades cada 5 a 10 segundos y exige confirmaciones de `sys1` dentro del flujo PCM. Vigila el registro en otra terminal con `Get-Content .\.yaku\behavior.log -Tail 25 -Wait`. El registro contiene el arranque, la configuración efectiva, inactividad, actividad, orden y confirmación. Excluye audio y transcripciones. La bandeja vuelve a intentar conexión ante fallos del enlace.

Para la aceptación física, inicia Yaku, espera una expresión autónoma, toca el panel y comprueba que pasa a escucha. Repítelo con «Hola Yaku». Deja transcurrir el tiempo hasta SLEEP y prueba ambos despertares en reposo. Ejecuta la prueba de labios para comprobar que la boca se cierre entre frases.

## Actualización y restauración

El ESP32 se puede recargar con `firmware/GotaController/GotaController.ino` desde Arduino IDE, placa ESP32S3 Dev Module, flash 16 MB, PSRAM OPI, USB CDC al inicio desactivado y COM8. La carpeta `backups/pre-autonomia/firmware/GotaController` contiene el sketch y su cabecera de la etapa anterior. Para recuperar ese firmware, abre y carga esa copia con los mismos parámetros. Si solo quieres el ciclo previo con el firmware nuevo, inicia con `--legacy-behavior`.

El HMI y el TFT originales están respaldados en `backups/pre-autonomia/nextion`. Esta etapa usa el TFT original. Una futura carga requiere compilar y validar el archivo en Nextion Editor y confirmar contigo que los 5 V son estables. Después se usa el puente de recuperación y el procedimiento documentado para la transferencia. [Firmware anterior y recuperación](gota-controller.md) · [Montaje y compilación del HMI](nextion-editor.md)
