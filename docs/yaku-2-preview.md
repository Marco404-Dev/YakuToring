# Previsualización de Yaku 2.0

Abre `assets/yaku-2/index.html` en el navegador. El lienzo se calcula a 480 × 272 y se escala para caber en la ventana. Contiene 23 expresiones, 27 animaciones, siete apariencias y tres estilos de habla. Los controles permiten cambiar el color, comparar con la Gota, simular toques y reproducir una muestra de Camila de 7,48 segundos o Jingle Bells.

El rostro se dibuja con Canvas a partir de parámetros independientes para cada ojo y de capas de boca, símbolos, sonrojo, objetos y accesorios. `geometry` en `face.js` configura posición, separación, curvatura, tamaño, brillo y límites de mirada. Los movimientos se interpolan en tiempo real. No hay una colección de fotogramas estáticos de esta versión. Los niveles de voz y música se extraen cada 20 ms y se interpolan usando el tiempo real del reproductor del navegador. Los objetivos de 10, 15, 20 y 24 FPS son de la galería. El indicador muestra los cuadros dibujados en el navegador. La tasa física y el parpadeo de la retroiluminación deberán medirse tras la aprobación.

```powershell
Start-Process .\assets\yaku-2\index.html
node tests/yaku_face_preview.cjs
py -m unittest discover -s tests
```

La versión física sigue siendo YakuInteractividad. Su TFT pesa 6.299.440 bytes y tiene 115 imágenes. La Nextion declara 128 MB de flash y 512 KiB de SRAM. No existe un TFT 2.0 ni un cálculo de su memoria disponible después de compilar. La galería usa los GIF de Gota como referencia y una pista local de Camila obtenida con Edge TTS.

La revisión de habla deja **B · Boca expresiva** y **Media** como valores iniciales. Las ocho escenas usan MP3 de Camila y marcas de inicio y duración por palabra de Edge TTS. Dentro de cada palabra se estiman los tiempos de vocales y consonantes según la grafía. La energía, las pausas y una estimación relativa del tono complementan la animación. Los 13 contornos son parámetros reutilizables que se interpolan en tiempo real. La expresión de los ojos se mantiene coherente con la escena. **Comparar con la boca anterior** cambia solo el algoritmo de boca y conserva el audio y su posición. Esta aproximación usa marcas reales de palabra y estima los visemas, sin alineación precisa por fonema.

Después de aprobar el diseño, queda adaptar las capas a recursos de Nextion, medir la tasa física, integrar los selectores en la bandeja, compilar un HMI separado y verificar la comunicación. La transferencia requiere autorización específica. La restauración, si se instala una revisión posterior, conserva el procedimiento descrito en [YakuInteractividad](yaku-interactividad.md).
