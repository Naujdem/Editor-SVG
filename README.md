# Editor de animaciones

Editor de animaciones en SVG para hacer las animaciones de los videos de NaujCiencia y del material de clase, más liviano que hacerlas con nodos en DaVinci Resolve.

## Qué hace (versión 1)

- **Nuevo proyecto** con tamaño (1080p, 4K, vertical, cuadrado), **cuadros por segundo** (12–60) y duración. Los fps se pueden cambiar después: las claves se reacomodan para conservar los tiempos.
- **Dibujar**: rectángulo, elipse, polígono/estrella, línea, flecha, lápiz libre y texto.
- **Biblioteca** con 102 figuras y 1421 escenas de las lecciones de 100ciencias (buscar, clic o arrastrar) y «Mis figuras» para reutilizar capas propias.
- **Imágenes y fotos** (PNG, JPG) como capas animables: botón, arrastrar o Ctrl+V.
- **Dibujar a partir de una foto** (✨): la IA propone figuras encima de la foto, se corrigen con los nodos y se aceptan. Solo usa IA al pedirlo; la clave queda en Supabase (ver `supabase/functions/ia-dibujo`).
- **Importar SVG** (archivo, pegar código o Ctrl+V sobre el editor), con opción de **separar cada grupo en su propia capa**. Incluye una instrucción lista para pedirle el dibujo a una IA.
- **Línea de tiempo por cuadros**: fotogramas clave (rombos) por elemento y por propiedad, arrastrables; curvas lineal, acelera, frena, suave y salto; cuadro de entrada y salida de cada capa.
- Propiedades animables: posición, tamaño, rotación, opacidad, colores de relleno y borde, grosor y **«dibujado»** (el contorno se va trazando).
- **Varias capas y grupos**: selección con Shift+clic o recuadro; grupos que se animan encima de la animación de cada parte (doble clic para entrar).
- **Editor de curvas** por fotograma clave y **copiar/pegar animación** entre capas.
- **Degradados**, **video de fondo** de referencia y **plantillas animadas** de ciencia (átomo, célula que se divide, molécula de agua, flecha con rótulo).
- **Clave automática**: mover o cambiar algo fuera del cuadro inicial crea la clave sola.
- **Trayectoria** editable en el lienzo y **marcadores** (M) para cuadrar con el audio.
- **Recorridos curvos**, **transformar una figura en otra**, **efectos rápidos** (aparecer, latir, rebotar, salir…) y textos que se escriben solos.
- **Textos con estilo**: fuentes del sistema y de Google, tamaño, color, negrita, cursiva, subrayado, alineación y espaciado.
- **Recorrido en bucle**: hacer que una capa recorra un círculo, una línea, un ocho o un trazo dibujado, con velocidad, duración y sentido.
- **Pivote** (punto de anclaje) como en DaVinci: girar, crecer y voltear desde cualquier punto.
- **Efectos de imagen**: filtros (brillo, contraste, saturación, tono, B/N, sepia), cambiar los colores de un dibujo, espejo, sombra, desenfoque animable, modos de fusión y **recortes (máscaras)** que se pueden animar para revelar.
- **Cámara** animable para acercarse, seguir algo o girar la escena.
- **Papel cebolla**, bucle, reproducción en tiempo real.
- **Una pista de audio** con forma de onda por cuadro, arrastrable para cuadrarla, y audio al pasar cuadro a cuadro.
- **Exportar**: secuencia PNG en .zip (con transparencia, ideal para DaVinci), video MP4 H.264 con audio (Chrome/Edge) una página web HTML con reproductor y el cuadro actual en PNG.
- Guardado automático en el navegador y archivo de proyecto `.anim.json` (incluye el audio).

## Desarrollo

```bash
npm install
npm run dev
```

Se despliega en Vercel como las demás apps (Vite, sin variables de entorno).
