# YakuInteractividad para Nextion

La copia de trabajo es `nextion/YakuInteractividad.HMI`. El par original `Gota.HMI` y `Gota.tft`, junto al firmware anterior, está en `backups/pre-tactil`.

## Montaje en Nextion Editor

1. Desde la raíz del proyecto, ejecuta `py python/render_yaku_autonomy.py --stage-nextion` y `py python/yaku_panel.py` con el entorno virtual activado.
2. Abre `nextion/YakuInteractividad.HMI`. En **Picture → +**, abre `.yaku/nextion-autonomia`. Ordena por nombre ascendente. Selecciona `051_pelota.png`, pulsa **Mayús+Fin** y pulsa **Abrir**. Si aparece el diálogo de calidad, conserva los ajustes del proyecto.
3. Verifica que la biblioteca muestre **115 imágenes**. Comprueba el orden en los límites: 51–66 pelota, 67–84 burbujas, 85–98 planta, 99–114 sueño.
4. Selecciona `tm0` debajo de la vista previa. Conserva `tim=80` y `en=1`. En **Timer Event**, reemplaza el contenido completo por `nextion/advanced_timer_event.txt`. Mantén `page0`, `p0` y los eventos de inicialización originales.
5. Pulsa **Save**, luego **Compile**. Revisa **Output**. Exporta el archivo mediante **File → TFT file output** a `nextion/YakuInteractividad.tft`. En el simulador, escribe `sys0=9`, `sys0=10`, `sys0=11` y `sys0=12` para revisar los cuatro bucles antes de usar el dispositivo.

La versión compilada contiene 51 fotogramas originales y 64 adicionales. Los PNG adicionales ocupan 2.233.597 bytes y el HMI usa un reloj de 80 ms. El TFT original pesa 3.282.100 bytes y el nuevo, 6.299.440 bytes. El editor informó 192 bytes de memoria de página, 0 errores y 0 advertencias. La capacidad declarada del panel es 128 MB de flash y 512 KiB de RAM.

## Instalación con 5 V confirmados

1. Detén Yaku y cierra el Monitor Serie. Carga el sketch de puente `firmware/NextionBridge/NextionBridge.ino` al ESP32 con USB CDC desactivado.
2. Comprueba la identificación del panel con el comando de sondeo. Solicita confirmación de 5 V estables bajo carga y autorización antes de ejecutar el comando de transferencia.
3. Al terminar la transferencia, reinstala `firmware/GotaController/GotaController.ino` (BEHAVIOR3) en la ESP32-S3 con Flash 16 MB, PSRAM OPI y USB CDC desactivado.

```powershell
.\automation\Send-GotaTft.ps1 -Port COM8 -Probe
.\automation\Send-GotaTft.ps1 -Port COM8 -Baud 57600 -TftPath .\nextion\YakuInteractividad.tft
```

Si falla la transferencia, cierra COM8, restablece la alimentación estable y reinicia el puente. Usa el mismo sondeo y el mismo procedimiento con `-TftPath .\backups\pre-tactil\Gota.tft` para restaurar el panel. Reinstala la copia anterior de `GotaController` si hace falta. Desmarca **Usar TFT YakuInteractividad** en la bandeja para volver al catálogo original.

## Demostración y aceptación

```powershell
. .\.venv\Scripts\Activate.ps1
py python/yaku_animation_demo.py --port COM8 --advanced-hmi --all --category autonoma
py python/yaku_animation_demo.py --port COM8 --advanced-hmi --lips --voice es-PE-CamilaNeural
py python/yaku_animation_demo.py --port COM8 --advanced-hmi --lips --voice es_MX-laura-high
py python/yaku_listen.py --port COM8 --advanced-hmi --predefined --behavior-test 1800
py python/yaku_listen.py --port COM8 --advanced-hmi
```

Antes de activar el catálogo, el host pide una confirmación de `PELOTA` por `sys1`. Con el TFT anterior se debe mantener el modo original. El botón gráfico ocupa la esquina superior derecha. El firmware aplica antirrebote de 160 ms y entrega las coordenadas de liberación con CRC. La zona del micrófono y tocar el rostro dormido permiten despertar. La cabeza provoca una sonrisa, las mejillas muestran una pose de concentración y tocar el área de los objetos cambia la reacción. Los límites son zonas en pantalla independientes del fotograma. La captura permanece cerrada durante el habla y el botón se vuelve a dibujar al reanudarse el temporizador tras la sincronización labial.

Para revisar cada actividad por separado, usa `py python/yaku_animation_demo.py --port COM8 --advanced-hmi --state PELOTA` y sustituye el último argumento por `BURBUJAS`, `PLANTA` o `SUENO`. La demostración vuelve a IDLE al terminar. Para probar el tacto, usa el agente en escucha continua.

| Actividad | Qué observar en la pantalla | Qué probar durante la escucha continua |
|---|---|---|
| PELOTA | La pelota rebota y la mirada cambia durante el ciclo | Di «Yaku, juega con la pelota» y toca la zona del objeto. Debe pasar a una sonrisa. |
| BURBUJAS | Varias burbujas suben a ritmos desplazados y desaparecen | Di «Yaku, juega con burbujas» y toca la zona derecha del objeto. Debe cortar el bucle y volver a reposo atento. |
| PLANTA | Caen gotas y la planta oscila suavemente | Di «Yaku, cuida la planta» y toca el área de la planta. Debe reaccionar con una sonrisa. |
| SUENO | Los ojos siguen cerrados, aparecen burbujas y un símbolo de sueño | Cuando aparezca el sueño en el ciclo autónomo, toca la pantalla. Debe despertar y abrir la escucha. |

Durante una actividad, toca también el micrófono en la esquina superior derecha, espera el saludo y haz una pregunta. Repite con «Hola Yaku» para revisar el despertar sin tocar el panel.

Faltan animaciones específicas de sorpresa, cosquillas y estallido, la pulsación larga, el seguimiento táctil exacto de objetos, la interrupción de audio por toque y el resto del catálogo. El protocolo y los cuatro bucles deben verificarse con el nuevo TFT antes de considerarlos funcionales en pantalla física.
