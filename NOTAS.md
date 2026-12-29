# Notas de estado

## 27 nov 2026 — versión 1
Hecho: todo lo del README. Código en `src/`:
- `types.ts` modelo (Project, El, Keyframe), `anim.ts` interpolación y dibujo a texto SVG (una sola forma de dibujar para lienzo y exportación).
- `edit.ts` reglas de claves (applyProps, toggleKey, moveKeys, changeFps).
- `Stage.tsx` lienzo y herramientas, `Timeline.tsx`, `Properties.tsx`, `importSvg.ts`, `exporter.ts` (PNG zip con JSZip, MP4 con WebCodecs + mp4-muxer), `storage.ts` (localStorage + audio en IndexedDB).

## 27 nov 2026 — biblioteca
- Pestaña «Biblioteca» en el panel derecho: 102 figuras de 100ciencias (célula, niveles de organización, uni/pluricelulares, historia, laboratorio), con buscador; clic para agregar o arrastrar al lienzo; opción de separar en capas.
- «Mis figuras»: guardar la capa seleccionada (con su animación) para reutilizarla en otros proyectos (se guarda en el navegador).
- Las figuras están en `public/biblioteca-100ciencias.json`. Para actualizarlas cuando 100ciencias tenga dibujos nuevos: copiar `herramientas/render-100ciencias.tsx` a la raíz del repo 100cias-, correr `npx tsx _render.tsx <ruta-100cias> <salida>` y luego `python3 herramientas/medir-y-agrupar.py public/biblioteca-100ciencias.json` (usa Playwright). Solo entran las que están en el registro `ILUSTRACIONES_SVG` y los objetos de `lab/dibujos.tsx`.

## 27 nov 2026 — selección múltiple y grupos
- Shift+clic, recuadro arrastrando en vacío y Ctrl+A; mover, borrar, duplicar y poner clave (K) a varias a la vez.
- Grupos (tipo `group`, campo `parent` en cada capa): las hijas guardan posición relativa al centro del grupo y conservan su animación; el grupo se anima encima (posición, tamaño, giro, opacidad). Doble clic entra un nivel, Alt+clic va a la capa más interna. Desagrupar convierte las claves de posición al lienzo (si el grupo estaba animado, queda como se ve en el cuadro actual).
- Copiar/pegar, duplicar y Mis figuras llevan los grupos completos. El orden de capas se cambia entre hermanas.

## 27 nov 2026 — trayectoria y marcadores
- Trayectoria punteada de la capa seleccionada con un rombo por clave de posición; arrastrar el rombo cambia esa clave sin mover el cuadro actual. Botón «Trayectoria» abajo a la derecha del lienzo. Entre claves el recorrido es recto: para una curva se agregan claves intermedias.
- Marcadores: M (también reproduciendo) pone o quita uno en el cuadro actual; «,» y «.» saltan al marcador o clave anterior/siguiente; doble clic en el marcador lo borra.

## 27 nov 2026 (noche) — curvas, transformar, efectos y cámara
- «Recorrido curvo» (campo `curve`): Catmull-Rom por las claves de posición, respeta la curva de tiempo de cada tramo.
- Transformar una figura en otra (`morph.ts`, librería flubber): con 2 capas seleccionadas; la primera pasa a tipo path con pista `d` animada, y también anima lugar, tamaño, giro y colores; la segunda queda oculta.
- Efectos rápidos (`effects.ts`): entrar, destacar y salir; con varias capas se escalonan. Al entrar fija el cuadro de aparición; al salir, el de desaparición.
- Texto con «Escrito» (máquina de escribir), reutilizando la propiedad `draw`.
- Cámara (tipo `camera`, una sola): su recuadro se anima como cualquier capa (Acercar = ancho); exportación y «Vista de cámara» la aplican.

- Exportar HTML (`exportHtml`): un archivo con reproductor; cuadros repetidos y fotos se guardan una sola vez.
- Imágenes (PNG/JPG/WebP): botón «🖼 Imagen», arrastrar o Ctrl+V; se reducen a 2048 px como máximo y van como capa tipo svg con `<image>`. En el lienzo las fotos se pasan a enlaces blob para no releerlas en cada cuadro.
- El proyecto se guarda también en IndexedDB (las fotos pueden pasar el límite de localStorage).

- Biblioteca ampliada: 1421 escenas de las lecciones de 100ciencias (todas las áreas de biología y química, cada fase por separado) en `public/biblioteca/` (un JSON por grupo + `index.json` con nombres para buscar). Se cargan solo al abrir el grupo o al buscar (3 letras o más). Para regenerarlas: `herramientas/render-escenas-100ciencias.tsx`.

- Nodos: botón «✎ Nodos» con un trazo seleccionado; cada par de números del trazo es un punto arrastrable (solo trazos con comandos absolutos M L Q C T S, como los del lápiz y las transformaciones). Si la forma está animada, el cambio queda como clave en el cuadro actual.
- Biblioteca: opción «Quitar textos» para traer solo el dibujo.

- Sin IA dentro del editor (decisión de JuanMed). En «Importar / pegar SVG» hay un armador de instrucciones (`buildPrompt` en importSvg.ts): qué dibujar, partes a animar por separado (salen como capas con ese nombre), estilo, forma, colores, rótulos y para qué es; recuerda lo último escrito.

## 28 nov 2026 (madrugada) — revisión completa
Corregido: tiradores de tamaño y giro también dentro de grupos (tamaño compensado); el recuadro se reajusta al editar nodos (si la forma no está animada); puntos de avance quitados de las escenas de la biblioteca; la cámara no se duplica, pega ni agrupa; la selección se limpia al deshacer (el panel de transformar podía fallar); duplicar un grupo nombra «copia» al grupo; pegar dentro del mismo grupo si sigue existiendo; Escape primero suelta la herramienta; forma de onda de audios largos (límite de ancho de los lienzos); estilos <style> de los SVG importados aislados por dibujo (clases renombradas y reglas limitadas); nombres seguros en el zip de PNG.
Probado de punta a punta: estilos aislados, grupo animado con edición interna, deshacer/rehacer, cambio de fps, desagrupar animado, cámara, exportar PNG/MP4, guardar y abrir archivo.

## 28 nov 2026 — efectos de imagen y recortes
- Espejo ↔/↕, sombra, desenfoque animable (`blur`), modos de fusión (`mix-blend-mode`).
- Recorte (máscara): con 2 capas al mismo nivel, la de arriba pasa a `asMask` (no se ve) y la de abajo guarda `maskId`; opción invertir. Se dibuja con `<mask>` en el espacio del padre, así que la máscara se puede mover y animar para revelar. Seleccionada, la máscara se ve tenue en el lienzo. La sombra de una capa recortada también queda recortada.
- La pista de audio acepta videos (MP4, MOV, WebM): se usa su audio.

## 28 nov 2026 — curvas propias, degradados, video de fondo, plantillas
- Copiar/pegar animación (`copyAnim`/`pasteAnim`, Ctrl+Shift+C / Ctrl+Shift+V): se pega desde el cuadro actual; la posición como desplazamiento y el tamaño en proporción a la capa destino. Con varias seleccionadas se pega en todas.
- Editor de curvas: `ease: 'custom'` con `bez` (como cubic-bezier de CSS); gráfica con dos puntos arrastrables y atajos (rebote, toma impulso, muy suave, arranque brusco). Valores fuera de 0–1 permiten pasarse y regresar.
- Degradados lineal y radial (`gradient`): el primer color es el relleno (animable), el segundo fijo.
- Video de fondo: si la pista de audio es un video, se ve detrás del lienzo sincronizado (botón «🎬 Video de fondo»); solo de referencia, no se exporta.
- Plantillas animadas (`templates.ts`): átomo con electrones, célula que se divide, molécula de agua que vibra y flecha que se dibuja con rótulo. Llegan como grupo editable.

- Al cargar audio o video, la duración de la animación pasa a ser la del audio (`setDuration`); botón «Ajustar al audio» en el panel del proyecto si luego se cambia. Las capas que llegaban al final se estiran al nuevo final.
- «Usar como fondo»: manda la capa atrás de todo, la ajusta para cubrir el lienzo (conservando proporción) y la bloquea; se puede animar igual que cualquier capa.

- Espejo animable (`sx`, `sy`: 1 normal, −1 volteado): «Voltear aquí» cambia de lado en el cuadro actual (la clave anterior queda en salto) y «↻ Girando» da la vuelta en 0,4 s pasando por 0. Las casillas viejas `flipX`/`flipY` se siguen respetando.

- Pivote (`pivot: [u, v]`, −0,5…0,5 del recuadro; la posición X/Y es la del pivote): giro, tamaño y espejo ocurren desde ese punto. Cuadrícula 3×3 en el panel y punto ✛ naranja arrastrable en el lienzo (imán a esquinas/bordes/centro; Alt sin imán). `setPivot` corrige la posición fija y las claves para que la capa no se mueva. Tiradores de tamaño: la esquina arrastrada sigue al puntero y el pivote queda fijo. Grupos, desagrupar, nodos y `toLocal`/`ancestorTransform` ya tienen en cuenta pivote y espejo (antes el espejo de un grupo no se consideraba). La cámara no usa pivote.

- Recorrido en bucle (`followPath.ts`): círculo, semicírculo, línea, cuadrado, triángulo, ocho, onda o una figura/trazo del lienzo (mismo nivel). Opciones: tamaño, segundos por vuelta, desde/hasta, al revés, ir y volver, girar con el camino, alrededor de donde está. Se hornea en claves de posición (y giro) a velocidad pareja; cerrados o de ida y vuelta usan recorrido curvo con ~24 claves por vuelta; abiertos que reinician usan ~60 claves rectas y salto al reiniciar (para que no haya picos). Con más de 40 claves la trayectoria no dibuja rombos.

- Filtros: brillo, contraste, saturación y tono animables (`bright`, `contrast`, `sat`, `hue`; 100 = normal), y blanco y negro, sepia e invertir como casillas; «Quitar filtros».
- Colores del dibujo (`colors.ts`): en capas SVG se listan los colores usados (atributos, style y <style>) como muestras; cambiar una reemplaza todas las partes de ese color. En fotos se usa tono/saturación.

- Texto completo (`TextBox` en Properties, `fonts.ts`): fuentes del sistema y de Google Fonts (se cargan con <link> y se meten como data: en cada cuadro exportado y en el HTML, porque un SVG dibujado como imagen no descarga fuentes), tamaño, color, grosor, negrita, cursiva, subrayado, alineación, espacio entre letras y entre líneas. El texto se mide con la fuente real (canvas measureText). Sin internet, las fuentes de Google caen a la de respaldo. No se pudo probar Google Fonts desde el entorno de pruebas (sin acceso a esa red).

## 29 dic 2026 — dibujar a partir de una foto
- Cambia la decisión del 27 nov: ahora sí hay IA, solo al oprimir «✨ Dibujar foto». `ia.ts`, `IaDialog.tsx`, función `supabase/functions/ia-dibujo` (Gemini y de respaldo OpenRouter; se crea en el Supabase de Biotaxo dex, sin «Verify JWT», con el secreto `EDITOR_CLAVE`).
- La respuesta se convierte en capas de trazo (M L C Q Z) editables con nodos. Mientras se revisa (`project.propuesta`) la foto queda tenue y bloqueada; al aceptar se oculta y las figuras se agrupan.

## Ideas pendientes (en orden sugerido)
