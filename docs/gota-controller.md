# Control de Yaku desde Windows

El ESP32 recibe comandos por el CH343 a 115200 baudios y se comunica con la Nextion por UART1 a 9600 (GPIO 17 TX y GPIO 18 RX). El controlador usa el proyecto que ya está instalado en la pantalla.

## Instalar el firmware con Arduino IDE

1. Abre `firmware/GotaController/GotaController.ino` y selecciona **ESP32S3 Dev Module**.
2. En **Herramientas**, selecciona **USB CDC On Boot → Disabled**, **Flash Size → 16MB**, **PSRAM → OPI PSRAM** y el puerto **COM8** del **USB-Enhanced-SERIAL CH343**. Usa el puerto que Windows muestre si cambia.
3. Cierra el Monitor Serie, pulsa **Verificar** y luego **Subir** en Arduino IDE. Esto instala el controlador en el ESP32. El sketch `NextionBridge.ino` sigue disponible para recuperar el puente de transferencia.

## Ejecutar desde PowerShell

Desde la raíz del proyecto:

```powershell
python -m pip install pyserial==3.5
python python/test_gota_states.py --port COM8 --status
python python/test_gota_states.py --port COM8 --state LISTENING
python python/test_gota_states.py --port COM8 --demo
```

Si `python` apunta al acceso directo de Microsoft Store en esta laptop, usa el intérprete instalado:

```powershell
$python = 'python.exe'
& $python -m pip install pyserial==3.5
& $python python/test_gota_states.py --port COM8 --demo
```

El argumento `--port` se puede omitir cuando Windows presenta un único CH343 con los identificadores USB de esta placa. Para guardar el resultado, añade `2>&1 | Tee-Object -FilePath gota-demo.log` al comando.

## Estados del HMI instalado

| ID | Estado | Qué observar |
| --- | --- | --- |
| 0 | STARTUP | Los ojos se abren y vuelve a reposo en unos 0,7 s |
| 1 | IDLE | Respiración visual y parpadeo |
| 2 | LISTENING | Ojos atentos y ondas en movimiento |
| 3 | THINKING | Mirada que recorre los lados |
| 4 | SPEAKING | La boca varía su apertura |
| 5 | HAPPY | Gesto breve y regreso a reposo en unos 1,2 s |
| 6 | ALERT | Expresión de alerta e indicador ámbar |
| 7 | ERROR | Expresión de error e indicador coral |
| 8 | SLEEP | Ojos cerrados y brillo visual reducido |

## Protocolo y diagnóstico

Envía una línea ASCII por comando. Se admiten LF y CRLF. Al arrancar, el ESP32 anuncia `READY`. El cliente espera ese aviso y usa `HELLO` para solicitarlo si se abrió el puerto después del arranque. `PING` devuelve `PONG` y verifica el enlace con el ESP32. `STATUS` consulta el estado activo de la Nextion.

- `OK STATE <nombre> CONFIRMED` significa que la pantalla devolvió el ID solicitado al consultar `get sys1`. El temporizador del HMI instalado copia `sys0` a `sys1` al activar el estado.
- `OK STATUS <nombre> CONFIRMED` indica el estado activo al momento de la consulta.
- `ERR UNKNOWN_STATE` indica que el nombre no existe. `ERR INVALID_COMMAND` indica sintaxis incorrecta, caracteres inválidos o una línea demasiado larga.
- `ERR NEXTION_TIMEOUT SENT <nombre>` indica que el ESP32 despachó la orden por UART y agotó el plazo sin una respuesta válida. `ERR NEXTION_MISMATCH SENT <nombre>` indica que la pantalla respondió con otro estado durante el plazo.
- `ERR BUSY` indica que hay una consulta en curso. Espera su respuesta antes de enviar la siguiente.
- Si Windows no puede abrir el puerto, confirma que sigue siendo COM8 y cierra el Monitor Serie. `READY` durante una orden se trata como un posible reinicio. El cliente termina con código distinto de cero ante errores de puerto, escritura, tiempo de espera o respuesta inválida.

## Aceptación en aproximadamente un minuto

Ejecuta `--demo` mirando la pantalla. La consola anuncia cada confirmación y mantiene seis segundos entre órdenes. Observa la secuencia IDLE → LISTENING → THINKING → SPEAKING → HAPPY → ALERT → ERROR → SLEEP → STARTUP → IDLE. Presta atención a HAPPY y STARTUP, que regresan solos a reposo. La prueba visual pasa cuando ves los nueve gestos sin congelamientos ni reinicios, y la consola termina con `OK STATUS IDLE CONFIRMED`. La confirmación por serie comprueba el estado activo. La fluidez y la apariencia requieren mirar el panel.
