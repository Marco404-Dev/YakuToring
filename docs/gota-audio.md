# Pruebas de audio de Yaku en Windows

El controlador conserva el protocolo de estados del HMI. El INMP441 usa I2S0 (SCK 4, WS 5, SD 6) y el MAX98357A usa I2S1 (BCLK 15, LRC 16, DIN 7). UART1 sigue a 9600 baudios en GPIO 17 y 18. El CH343 sigue a 115200.

La captura usa dos ranuras I2S de 32 bits para respetar los 64 pulsos de reloj por trama. Con L/R a GND se toma la ranura izquierda y se convierten sus 24 bits con signo a PCM de 16 bits. Para la reproducción se duplica la misma muestra en ambas ranuras de 16 bits. El firmware divide la amplitud por 12 durante las pruebas. Solo se activa un controlador I2S por operación. [INMP441](https://invensense.tdk.com/wp-content/uploads/2015/02/INMP441.pdf) · [MAX98357A](https://www.analog.com/en/products/max98357a.html) · [I2S en ESP32-S3](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-reference/peripherals/i2s.html)

## Preparación

Desde la raíz del proyecto en PowerShell:

```powershell
py -3.13 -m pip install pyserial==3.5
py -3.13 python/test_gota_states.py --port COM8 --status
```

Para reinstalar el firmware desde Arduino IDE, abre `firmware/GotaController/GotaController.ino`, selecciona **ESP32S3 Dev Module**, **USB CDC On Boot → Disabled**, **Flash Size → 16MB**, **PSRAM → OPI PSRAM** y **COM8**. Cierra el Monitor Serie y usa **Subir**. La copia previa está en `firmware/GotaControllerBaseline/GotaControllerBaseline.ino` y también se puede subir desde Arduino IDE.

## 1. Comprobar el micrófono

```powershell
py -3.13 python/gota_audio.py --port COM8 record gota-mic.wav
Invoke-Item .\gota-mic.wav
```

Al aparecer `OK AUDIO RECORDING`, habla cerca del INMP441. Yaku debe mostrar **Escuchando** y volver a **En reposo** antes de que termine la descarga. Espera alrededor de 14 segundos adicionales para los 160.000 bytes. Escucha el WAV en la laptop y confirma que se entiende la voz. El cliente imprime pico, RMS y muestras saturadas. Usa otro nombre para repetir si el archivo ya existe.

## 2. Comprobar el altavoz

```powershell
py -3.13 python/gota_audio.py --port COM8 tone
py -3.13 python/gota_audio.py --port COM8 play gota-mic.wav
```

Primero escucha tres tonos ascendentes. Después, si confirmaste el micrófono, prueba el WAV desde el altavoz conectado al MAX98357A. Mientras se oye el audio, Yaku debe mostrar **Hablando** y luego volver a reposo. El archivo debe ser PCM mono de 16 bits a 16000 Hz y durar como máximo 10 segundos. El controlador recibe el clip completo antes de iniciar I2S.

## Protocolo serie

- `AUDIO RECORD` produce `OK AUDIO RECORDING`. Después de capturar, `OK AUDIO RECORD 160000` precede exactamente 160.000 bytes PCM little-endian. Luego llega `OK AUDIO DONE`.
- `AUDIO PLAY <bytes>` anuncia una longitud par, de 2 a 320.000 bytes. El cliente espera `OK AUDIO RECEIVE <bytes>` y envía ese número exacto de bytes. El ESP32 contesta `OK AUDIO PLAYING` y termina con `OK AUDIO DONE`.
- Sigue una operación a la vez. Las líneas llevan LF o CRLF. El contenido binario se delimita por longitud y puede contener cualquier byte. Durante la transacción, espera el final antes de enviar comandos de Yaku.
- `ERR AUDIO NO_PSRAM` requiere revisar la opción OPI PSRAM, `ERR AUDIO MIC` y `ERR AUDIO AMP` incluyen el error del driver, y `ERR AUDIO RX_TIMEOUT` indica que el envío del clip se interrumpió. `OK AUDIO DONE` acredita que terminó la operación digital. El oído y la vista confirman el funcionamiento acústico y los gestos.
