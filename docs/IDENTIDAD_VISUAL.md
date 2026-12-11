# Identidad visual de YakuToring · referencia Chloris

El usuario eligió explícitamente [Chloris](https://www.chloris.earth/) como referencia después de revisar las propuestas anteriores. Esta revisión adapta su dirección editorial a YakuToring: titulares serif de gran escala, espacio claro, retícula con líneas finas, etiquetas monoespaciadas y una escena del ecosistema que da volumen a la portada. Se inspeccionaron en navegador la portada, el paisaje y la sección de soluciones de Chloris. No se copiaron sus textos, logotipo, imágenes, código ni datos.

## Composición vigente

- Navegación superior con acceso propio a **Agente IA**. El menú puede contraerse; en pantallas estrechas conserva desplazamiento horizontal y el agente aparece entre los primeros accesos.
- Inicio y Modelos usan `HabitatHero.jsx`: una portada editorial con dos accesos de trabajo, ilustración propia de manglar y anotaciones discretas. La conexión indicada corresponde al servidor; el estado del dispositivo sigue en la barra de trabajo.
- La ilustración está identificada como conceptual. No representa ubicaciones de sensores, una superficie cartográfica ni mediciones. Las etiquetas de temperatura, pH, conductividad y presión describen las cuatro entradas reales del prototipo.
- Las herramientas, los formularios, las tablas y el agente comparten tipografía y bordes sobrios. El robot y sus estados se conservan. Las cifras y la evidencia de los modelos no se modifican.
- Se mantienen el verde del proyecto, la variante oscura, la legibilidad por teclado y una entrada de la ilustración que respeta movimiento reducido. No se descargan fuentes ni bibliotecas nuevas.

`src/observatorio.css` centraliza los estilos del espacio autenticado. La pantalla de acceso permanece intacta. Las propuestas anteriores se conservan en el historial de Git.

## Ilustración propia

`public/illustrations/manglar-editorial-v1.webp` es una ilustración original generada con ImageGen para el proyecto. El archivo de 1536 × 1024 conserva transparencia y pesa 508718 bytes. Se convirtió el PNG a WebP para entrega web, sin recortar ni alterar el contenido. El PNG de trabajo permanece local, fuera del árbol público; no procede de Chloris. Detalles de uso en [public/illustrations/README.md](../public/illustrations/README.md).

## Comprobación del 03/12/2026

Compilación Vite aprobada: 59 módulos. Se revisaron portada y navegación en escritorio de 1280 px, el ancho habitual del panel y móvil de 390 px. Se comprobó la imagen cargada con transparencia y se corrigieron encuadre y desbordamiento móvil. En 390 px, la imagen estaba cargada, el documento no desbordaba y el extremo del acceso Agente IA quedaba en x=272 px.

Se comprobaron el agente, el menú expandido/contraído, el panel original de Inicio y el modo oscuro; luego se restauraron tema claro y tamaño original. El ejemplo físico a 320 px conservó 6,772 y 6,237 mg/L, −0,536 mg/L y −7,908 %, sin desbordamiento. No se observaron errores de consola. Las comprobaciones se refieren a presentación y uso de la interfaz; backend, modelos y datos permanecen conservados.
