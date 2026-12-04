# Identidad visual de YakuToring

La interfaz combina el carácter editorial de un cuaderno de campo con la precisión de un instrumento de observación. Conserva la paleta verde de la aplicación, sus estados semánticos y sus funciones.

- **Marca:** símbolo vectorial de cauces y raíces; líneas de agua como firma del menú. Son ilustraciones abstractas, no cartografía ni mediciones.
- **Tipografía:** Georgia para el nombre y los títulos principales; Segoe UI para lectura y controles; Consolas para medidas y campos numéricos. Todas usan fuentes del sistema y alternativas locales.
- **Jerarquía:** el OD mantiene el mayor peso en Inicio. Los títulos, las medidas, las explicaciones y los controles cumplen papeles visuales distintos.
- **Superficies:** bordes finos, esquinas discretas, tablas ordenadas y sensores agrupados en una banda. El agente comparte el estilo y conserva su robot.
- **Adaptación:** menú compacto, pestañas con salto de fila, formularios de una columna cuando falta espacio, tema oscuro y preferencias de movimiento reducido.

Las reglas están centralizadas en `src/observatorio.css`, importado después de los estilos existentes. Se limitan al espacio de trabajo autenticado. La pantalla de acceso, las clases y colores de estados, las rutas y los cálculos existentes se conservan. No se descargan fuentes, imágenes ni bibliotecas nuevas.

## Revisión del 03/12/2026

Compilación Vite aprobada, con 58 módulos. Se inspeccionaron Inicio, Agente IA, Modelos, Física del agua y Configuración en el navegador local, además del menú expandido y compacto. Se comprobaron 1280 px, el ancho habitual del panel y móviles de 390 y 320 px. El agente siguió visible entre los primeros accesos móviles; no se observó desbordamiento horizontal del documento en las vistas comprobadas.

El ejemplo simulado 25 → 30 °C conservó sus resultados: 6,772 y 6,237 mg/L, cambio de −0,536 mg/L y −7,908 %. Configuración conservó sus valores y sus campos cabían a 320 px. Se revisó el modo oscuro y se restauró el modo claro y el tamaño original. La consola del navegador no registró errores durante la revisión. Estas comprobaciones se refieren a presentación y uso de la interfaz.
