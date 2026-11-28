import { toPathString } from 'flubber'
import { polygonPoints, propsAt, setKeyframe } from './anim'
import { mapEl } from './edit'
import type { El, Project } from './types'

export const MORPHABLE: El['type'][] = ['rect', 'ellipse', 'polygon', 'line', 'path']

/** Forma de la capa como trazo SVG, con el tamaño de referencia (ow × oh) en que está dibujada. */
export function shapeOf(el: El, frame: number): { d: string; ow: number; oh: number } | null {
  if (el.type === 'path') { const p = propsAt(el, frame); return { d: p.d ?? el.d ?? '', ow: el.ow || el.base.w, oh: el.oh || el.base.h } }
  const w = el.base.w, h = el.base.h
  switch (el.type) {
    case 'rect': return { d: `M${-w / 2} ${-h / 2}H${w / 2}V${h / 2}H${-w / 2}Z`, ow: w, oh: h }
    case 'ellipse': return { d: `M${-w / 2} 0A${w / 2} ${h / 2} 0 1 0 ${w / 2} 0A${w / 2} ${h / 2} 0 1 0 ${-w / 2} 0Z`, ow: w, oh: h }
    case 'polygon': return { d: 'M' + polygonPoints(w, h, el.sides ?? 6, !!el.star).split(' ').join('L') + 'Z', ow: w, oh: h }
    case 'line': return { d: `M${-w / 2} 0L${w / 2} 0`, ow: w, oh: Math.max(1, h) }
    default: return null
  }
}

/** Convierte el trazo en puntos (en el navegador) y lo escala. */
function resample(d: string, sx: number, sy: number, n = 160): string {
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  p.setAttribute('d', d)
  const len = p.getTotalLength()
  if (!len) return d
  const closed = /z\s*$/i.test(d.trim())
  const pts: [number, number][] = []
  for (let i = 0; i < n; i++) {
    const q = p.getPointAtLength((len * i) / (closed ? n : n - 1))
    pts.push([Math.round(q.x * sx * 10) / 10, Math.round(q.y * sy * 10) / 10])
  }
  return closed ? toPathString(pts) : 'M' + pts.map(q => q.join(' ')).join('L')
}

/**
 * La capa A se transforma en la forma de B entre `frame` y `frame + dur`:
 * forma, posición, tamaño, giro y colores. B queda oculta (sigue en la lista por si se quiere usar).
 */
export function morphInto(project: Project, aId: string, bId: string, frame: number, dur: number): Project {
  const A = project.elements.find(e => e.id === aId), B = project.elements.find(e => e.id === bId)
  if (!A || !B) throw new Error('Faltan capas.')
  if (!MORPHABLE.includes(A.type) || !MORPHABLE.includes(B.type)) throw new Error('Solo se pueden transformar figuras y trazos (no textos, SVG importados ni grupos).')
  if (A.parent !== B.parent) throw new Error('Las dos capas deben estar al mismo nivel (ninguna dentro de un grupo distinto).')
  const end = Math.min(project.frames - 1, frame + Math.max(1, dur))
  const sa = shapeOf(A, frame)!, sb = shapeOf(B, end)!
  const pa = propsAt(A, frame), pb = propsAt(B, end)

  // Forma inicial (la de A) y final (la de B llevada a la escala de A)
  const dStart = A.type === 'path' ? sa.d : sa.d
  const dEnd = resample(sb.d, sa.ow / sb.ow, sa.oh / sb.oh)

  let p = mapEl(project, aId, e => {
    const t = { ...e.tracks }
    const set = (k: keyof typeof t, v0: number | string, v1: number | string) => { t[k] = setKeyframe(setKeyframe(t[k], frame, v0), end, v1) }
    set('d', dStart, dEnd)
    set('x', pa.x, pb.x); set('y', pa.y, pb.y); set('w', pa.w, pb.w); set('h', pa.h, pb.h)
    set('rotation', pa.rotation, pb.rotation)
    if (!(A.noFill && B.noFill)) set('fill', A.noFill ? pb.fill : pa.fill, pb.fill)
    set('stroke', pa.stroke, pb.stroke); set('strokeWidth', pa.strokeWidth, pb.strokeWidth)
    return {
      ...e, type: 'path', d: sa.d, ow: sa.ow, oh: sa.oh, tracks: t,
      noFill: A.noFill && B.noFill, outFrame: Math.max(e.outFrame, end),
      name: e.type === 'path' ? e.name : e.name + ' (forma)',
    }
  })
  p = mapEl(p, bId, e => ({ ...e, visible: false }))
  return p
}
