# Montaje de Yaku en Nextion Editor 1.68.2

## Crear el proyecto

1. En **New**, guarda el proyecto como `nextion/Gota.HMI` dentro del repositorio.
2. En el selector de dispositivo, elige **Intelligent → NX4827P043_011**, la entrada que muestra **4.3 (480 × 272)** y que se usó para el panel resistivo **NX4827P043_011R**. En **Display** elige **0 Horizontal** y confirma con **OK**.
3. En el panel **Page**, conserva `page0`. En la pestaña **Picture** del panel de recursos pulsa **+** y abre la carpeta `assets/animations/gota`.
4. Ordena los archivos por nombre ascendente, selecciona `000_startup.png` y pulsa **Mayús + Fin**, luego **Abrir**. Este método importó las **51** imágenes en 1.68.2. El código espera IDs **0–50** en orden de prefijo según `nextion/import_selection.txt`. Si el selector cambia el orden, corrígelo con las flechas de la biblioteca.

## Configurar los componentes y eventos

1. En **Toolbox** añade un componente **Picture**. Con el componente seleccionado, en **Attribute** asigna `objname=p0`, `pic=0`, `x=0` e `y=0`. Comprueba `w=480` y `h=272` tras asignar la imagen. Deja el alcance local.
2. En **Toolbox** añade **Timer**. En **Attribute** asigna `objname=tm0`, `tim=80` y `en=1`. Selecciona `tm0` y pega el contenido de `nextion/timer_event.txt` en **Event → Timer Event**.
3. Selecciona `page0` y pega el contenido de `nextion/page_init.txt` en **Event → Preinitialize Event**. Aquí se inicializan `sys0` (estado solicitado), `sys1` (estado activo) y `sys2` (tiempo transcurrido en ticks).
4. Pulsa **Save** y **Compile**. Comprueba el resultado en **Output**. Para conservar el TFT en el proyecto, usa **File → TFT file output** y selecciona una carpeta local dentro de `nextion`.

El recurso es un PNG RGB opaco por pose única. Los 51 PNG suman aproximadamente 1,8 MB y el TFT compilado ocupa 3.282.100 bytes. El temporizador cambia `p0.pic` en los ticks definidos para cada pose. El ritmo de refresco físico queda pendiente de medición en el panel. [Guía oficial del editor](https://itead.cc/nextion/nextion-editor%EF%BC%9Aa-basic-introduction/) · [Componente Picture y atributo pic](https://itead.cc/nextion/nextion-user-guide2-an-entry-application-of-progress-bar-picture-and-crop-component/)

## Probar en el simulador

Pulsa **Debug**, mantén el modo de simulación local y envía los comandos de la tabla en el cuadro de instrucciones. Para repetir un estado que sigue activo, pasa primero por otro estado y deja que el temporizador procese ese cambio.

| Comando | Estado | Resultado esperado |
| --- | --- | --- |
| `sys0=0` | STARTUP | Los ojos se abren y pasan a reposo |
| `sys0=1` | IDLE | Respiración visual, mirada sutil y parpadeo |
| `sys0=2` | LISTENING | Ojos atentos y ondas en movimiento |
| `sys0=3` | THINKING | La mirada se desplaza de lado a lado |
| `sys0=4` | SPEAKING | La boca cambia de apertura en bucle |
| `sys0=5` | HAPPY | Gesto breve y retorno a reposo |
| `sys0=6` | ALERT | Ámbar, cejas elevadas y ondas marcadas |
| `sys0=7` | ERROR | Mirada baja e indicador coral |
| `sys0=8` | SLEEP | Ojos cerrados y brillo reducido |
| `sys0=99` | Entrada inválida | Pasa a ERROR |

En la futura integración UART, la trama será el comando ASCII seguido de tres bytes `FF FF FF`. Por ahora SPEAKING usa una cadencia visual fija. La sincronización con audio se incorpora después de validar la interfaz. La prueba actual termina en el simulador.

## Carga serie a través del ESP32

En la placa probada, Windows presenta **COM8** como el conversor **CH343** de la placa. El sketch `firmware/NextionBridge/NextionBridge.ino` se compiló con **USB CDC On Boot** deshabilitado para que el CH343 se comunique con UART0 a 115200. UART1 comienza a 9600 con RX en GPIO 18 y TX en GPIO 17. El puente termina de enviar `whmi-wri` a 9600 y cambia UART1 a la velocidad solicitada para los datos binarios. La carga física se completó a **57600 baudios**.

Con el puente ejecutándose, cierra el Monitor Serie si ocupa el puerto. Desde la raíz del repositorio, usa `./automation/Send-GotaTft.ps1 -Port COM8 -Probe` para identificar el modelo y, con autorización de carga, `./automation/Send-GotaTft.ps1 -Port COM8 -Baud 57600` para enviar el TFT. El script comprueba el modelo antes de transferir y espera la confirmación de cada bloque de 4096 bytes. Tras el arranque, usa `./automation/Send-GotaTft.ps1 -Port COM8 -Verify` para comprobar por serie el estado y el fotograma de reposo. Para iniciar otra sesión de carga, reinicia el puente y verifica que la pantalla responda a 9600. [Protocolo de carga de ITEAD](https://itead.cc/nextion/nextion-hmi-upload-protocol/)
