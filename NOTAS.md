# Notas de estado

## 27 nov 2026 — versión 1
Hecho: todo lo del README. Código en `src/`:
- `types.ts` modelo (Project, El, Keyframe), `anim.ts` interpolación y dibujo a texto SVG (una sola forma de dibujar para lienzo y exportación).
- `edit.ts` reglas de claves (applyProps, toggleKey, moveKeys, changeFps).
- `Stage.tsx` lienzo y herramientas, `Timeline.tsx`, `Properties.tsx`, `importSvg.ts`, `exporter.ts` (PNG zip con JSZip, MP4 con WebCodecs + mp4-muxer), `storage.ts` (localStorage + audio en IndexedDB).

## Ideas pendientes (en orden sugerido)
1. Biblioteca con las figuras de 100ciencias (célula, ADN, orgánulos…) listas para arrastrar.
2. Selección múltiple y grupos (mover varias capas juntas, «padre» de una capa).
3. Trayectoria visible del movimiento y curvas editables a mano.
4. Transformar una forma en otra (morph) y editar nodos de los trazos.
5. Pedirle a la IA desde dentro del editor que dibuje o anime (requiere clave de API).
6. Marcadores sobre el audio (golpes, palabras) para cuadrar claves.
