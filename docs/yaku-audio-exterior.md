# Música y audio de Yaku

## Música local

La biblioteca `assets/music` contiene seis villancicos instrumentales sintetizados. Añade archivos WAV o MP3 a esa carpeta. PyAV los decodifica por ventanas y convierte a PCM mono de 16 kHz. El ESP32 solicita bloques de 512 muestras por COM8 a 921600 baudios, con una cola I2S acotada. El firmware conserva la atenuación anterior, limita los picos y aplica rampas de entrada y salida.

Di «Yaku, pon música navideña», «Yaku, pon Jingle Bells» o «Yaku, reproduce música aleatoria». «Siguiente canción», «Canción anterior», «Pausa la música», «Continúa la música» y «Detén la música» se procesan localmente cuando el micrófono está escuchando. Durante la reproducción, usa el botón gráfico del micrófono para pausar, o **Música** en la bandeja para pausar, continuar, cambiar o detener la canción. Tras pausar por tacto, puedes dar la orden por voz. «Sube el volumen» ajusta la voz. «Sube el volumen de la música» ajusta la música.

Se conserva la exclusión mutua entre captura y reproducción. Una cancelación de eco fiable requeriría medir la alineación de la referencia y del micrófono, el acople del altavoz y el efecto del ruido real. Se mantiene la pausa táctil mientras se valida esa alternativa. El TFT actual alterna IDLE y HAPPY según los aumentos de energía de la música. El [baile navideño](../assets/animations/yaku-navidad.gif) es una vista previa para una futura actualización de la pantalla.

## Perfiles acústicos

Selecciona **Perfil acústico** en la bandeja o di «Yaku, activa el perfil exterior». Los cuatro perfiles son silencioso, interior, exterior y presentación. Silencioso reduce ambos niveles. El modo de funcionamiento silencioso sigue disponible para eliminar la salida. Exterior atenúa graves en la voz y realza moderadamente la región de 950 a 3900 Hz. La voz y la música tienen controles de volumen independientes. La salida conserva normalización, compresión y límite digital de picos.

El INMP441 es omnidireccional y especifica 61 dBA de SNR típico bajo condiciones de laboratorio. El MAX98357A puede entregar 3,2 W a 5 V con una carga de 4 Ω y 10 % de distorsión en la ficha. La potencia nominal e impedancia del altavoz de este montaje siguen sin medirse, así que el firmware conserva la atenuación y el software evita subir el máximo. [Ficha INMP441](https://invensense.tdk.com/wp-content/uploads/2015/02/INMP441.pdf) · [Ficha MAX98357A](https://www.analog.com/media/en/technical-documentation/data-sheets/max98357a-max98357b.pdf)

La entrada de producción conserva Silero y el audio crudo de Whisper. El filtro pasaaltos, AGC limitado y la supresión espectral quedan disponibles para la comparación y mediante `--mic-processing`. En la prueba sintética de una misma frase con tres niveles de ruido, la tasa de error empeoró con ese procesamiento. La sensibilidad sigue ajustable con `--wake-sensitivity` y `--vad-threshold`. El umbral adecuado para UPCH requiere medir en el lugar.

## Diagnóstico

Detén Yaku desde la bandeja antes de ejecutar estas pruebas sobre COM8.

```powershell
Set-Location 'YakuToring_Assistant'
. .\.venv\Scripts\Activate.ps1
py -m pip install -r python/requirements-voice.txt
py python/yaku_music.py --port COM8 --advanced-hmi --track 'Jingle Bells'
py python/yaku_audio_diagnostic.py --port COM8 --mode tones
py python/yaku_audio_diagnostic.py --port COM8 --mode voice --profile exterior
py python/yaku_audio_diagnostic.py --port COM8 --mode music
foreach ($cm in 30,50,100,200) {
    py python/yaku_audio_diagnostic.py --port COM8 --mode compare --distance $cm --location UPCH --profile exterior
}
```

En cada distancia, conserva la misma ubicación y orientación, graba cinco segundos de ambiente y después lee la misma frase. Repite al menos una vez al comparar días o perfiles. El diagnóstico procesa la misma captura antes y después del filtro y registra RMS y pico en dBFS, muestras saturadas, SNR estimada y error de palabras en `.yaku/acoustics.csv`. Esta prueba registra texto transcrito y métricas en local. El audio no se guarda. Para añadir una lectura en **dBA**, mide con sonómetro externo e indica el valor de la medición en `--spl`. El SNR del informe es una estimación digital basada en energía, sensible a cambios de ruido y a la proporción de silencios.
