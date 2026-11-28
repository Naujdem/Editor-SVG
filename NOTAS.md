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
- Pendiente menor: los tiradores de tamaño/giro no aparecen en capas dentro de un grupo (se editan con los números del panel).

## 27 nov 2026 — trayectoria y marcadores
- Trayectoria punteada de la capa seleccionada con un rombo por clave de posición; arrastrar el rombo cambia esa clave sin mover el cuadro actual. Botón «Trayectoria» abajo a la derecha del lienzo. Entre claves el recorrido es recto: para una curva se agregan claves intermedias.
- Marcadores: M (también reproduciendo) pone o quita uno en el cuadro actual; «,» y «.» saltan al marcador o clave anterior/siguiente; doble clic en el marcador lo borra.

## Ideas pendientes (en orden sugerido)
1. Recorridos curvos (curvas Bézier entre claves de posición).
2. Transformar una forma en otra (morph) y editar nodos de los trazos.
3. Pedirle a la IA desde dentro del editor que dibuje o anime (requiere clave de API).
5. Sumar a la biblioteca más dibujos de 100ciencias (genética, química, escenas de los demás temas), que hoy viven dentro de componentes interactivos.
