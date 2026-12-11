# Yaku 2.0 en Nextion

El proyecto `nextion/Yaku2.HMI` parte de la copia de Gota y conserva sus 51 imágenes. La biblioteca ampliada espera los PNG 051–424 de `.yaku/yaku2-pictures`, ordenados por nombre. El script `python/export_yaku2_panel.py` los extrae del lienzo aprobado con Edge y Playwright. Su manifiesto conserva los identificadores 0–12 del controlador actual, añade música en el 13, 23 expresiones, 27 animaciones y siete muestras de apariencia.

En Nextion Editor, importa el lote en **Picture → +** y comprueba 425 imágenes. Abre `tm0` y reemplaza por completo el **Timer Event** con `nextion/yaku2_timer_event.txt`. Conserva `tim=80` y guarda. Compila y exporta mediante **File → TFT file output** a `nextion/Yaku2.tft`. El ritmo nominal de 80 ms equivale a 12,5 FPS. La cadencia real queda pendiente de comprobar en el panel.

El controlador ampliado usa el mismo enlace COM8 y UART hacia la pantalla. `PANEL 3` habilita el modo Yaku 2.0. La laptop verifica un estado exclusivo del proyecto nuevo antes de activarlo. En la bandeja, **Usar TFT Yaku 2.0** y **Habla Yaku 2.0** seleccionan el panel y los estilos A, B o C. El estilo B queda por defecto. Los estilos B y C muestran cinco niveles a partir del PCM mediante un recorte local. La revisión física inicial conserva los ojos neutrales durante la locución y no replica todavía las marcas por palabra y los 13 contornos de la galería. Las siete apariencias se pueden recorrer como poses desde la demostración. La tematización permanente de todas las animaciones y los accesorios navideños sobre el baile quedan pendientes.

## Pruebas tras instalar

Nextion Editor compiló las 425 imágenes con 0 errores y 0 advertencias. El archivo exportado `nextion/Yaku2.tft` pesa 26 357 920 bytes (25,14 MiB), aproximadamente el 21 % de los 128 MB de flash nominales del NX4827P043_011R. El editor informó 524 288 bytes de memoria de ejecución disponible y 192 bytes ocupados por `page0`. La transferencia y la validación física quedan pendientes.

Detén la bandeja antes de abrir COM8 en PowerShell. Cierra cada prueba antes de abrir la siguiente.

```powershell
. .\.venv\Scripts\Activate.ps1
py python/yaku2_panel_demo.py --list
py python/yaku2_panel_demo.py --port COM8 --id 9 --id 10 --id 11 --id 12 --id 13
py python/yaku2_panel_demo.py --port COM8 --id 64 --id 65 --id 66 --id 67 --id 68 --id 69 --id 70
py python/yaku_listen.py --port COM8 --face2 --predefined --behavior-test 1800
py python/yaku_listen.py --port COM8 --face2
```

Comprueba primero «Hola Yaku» y una respuesta con Camila. Prueba las cuatro actividades, el sueño, el botón y una canción detenida por toque. El modo de prueba continua confirma los cambios y el CRC durante 30 minutos, sin requerir voz ni toques.

## Transferencia y restauración

Tras verificar 5 V estables bajo carga y recibir autorización, detén Yaku, comprueba COM8, instala temporalmente NextionBridge y prueba `-Probe`. Transfiere con `automation/Send-GotaTft.ps1 -Port COM8 -Baud 57600 -TftPath .\nextion\Yaku2.tft`. Restaura el controlador actualizado para recuperar voz, música y tacto. Si se requiere volver al diseño anterior, usa el mismo procedimiento con `nextion/YakuInteractividad.tft` y desmarca **Usar TFT Yaku 2.0**.

## Indicadores de estado de Yaku 2.0

La revisión `nextion/Yaku2Estado.tft` conserva las 425 imágenes y usa recortes locales, una fuente de Nextion y primitivas de dibujo. En reposo o dormida, Yaku puede seguir detectando la frase de activación. **Escuchando** identifica la captura de una pregunta, con una onda que usa el RMS de las muestras del INMP441. **Procesando** muestra tres puntos por turnos. **Música** muestra el nombre del archivo que se está reproduciendo. El botón en la esquina superior derecha conserva la zona táctil de despertar y pausa musical.

La revisión requiere instalar el TFT y cargar el controlador `BEHAVIOR4` después de la transferencia. El agente de Windows habilita los indicadores cuando el controlador y la pantalla confirman compatibilidad. Si dejan de llegar pulsos, el temporizador de la pantalla muestra **Desconectada** tras aproximadamente 2,8 s de tiempo nominal. El agente usa los pulsos de captura, los bloques de música y un pulso separado en modo de texto o durante la reproducción de voz.

Tras instalar, prueba «Hola Yaku», formula una pregunta y observa la onda, los puntos y el cambio a **Hablando**. Inicia una canción y toca el micrófono para pausarla. Detén el agente desde la bandeja y observa **Desconectada**. Vuelve a iniciarlo antes de repetir la activación verbal. El filtro admite «Yacu» e «Iaku» tras «Hola» con la sensibilidad predeterminada. El registro de diagnóstico guarda activaciones y rechazos de frases candidatas sin guardar audio ni transcripciones.

### Estado de la conversación

El agente fija el indicador de sesión con `HUD FLOW` al usar el controlador actualizado. El resto, la bienvenida, la escucha y el procesamiento pueden mostrar una expresión facial independiente. El controlador presenta **Hablando** mientras reproduce PCM y vuelve a **Escuchando** al terminar una respuesta dentro de una sesión. Tras la despedida o el tiempo de espera, muestra **En reposo**. Las animaciones solicitadas por voz quedan en cola hasta que termine la sesión. El heartbeat renueva el tiempo de conexión y la Nextion muestra **Desconectada** al vencer el contador.

### Ciclo visual navideño

En Yaku 2.0 las seis pistas navideñas usan los recursos ya instalados. El ciclo pasa por Nieve (60) durante 20 s, Baile (59) durante 10 s, Música (13) durante 10 s y Navidad (69) durante 5 s. El ESP32 cuenta el PCM reproducido y actualiza el rostro sin detener el envío de bloques. El estado Música y el título se mantienen en el indicador existente. Al pausar desde el micrófono, vuelve a Escuchando. «Continúa la música» retoma la pista y el ciclo donde quedaron.
