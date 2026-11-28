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

## Ideas pendientes (en orden sugerido)
1. Selección múltiple y grupos (mover varias capas juntas, «padre» de una capa).
2. Trayectoria visible del movimiento y curvas editables a mano.
3. Transformar una forma en otra (morph) y editar nodos de los trazos.
4. Pedirle a la IA desde dentro del editor que dibuje o anime (requiere clave de API).
5. Marcadores sobre el audio (golpes, palabras) para cuadrar claves.
6. Sumar a la biblioteca más dibujos de 100ciencias (genética, química, escenas de los demás temas), que hoy viven dentro de componentes interactivos.
