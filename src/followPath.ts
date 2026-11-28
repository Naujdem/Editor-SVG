import { flipOf, propsAt, setKeyframe } from './anim'
import { mapEl } from './edit'
import { shapeOf } from './morph'
import type { El, Keyframe, Project } from './types'

export type PathKind = 'circle' | 'semicircle' | 'line' | 'square' | 'triangle' | 'eight' | 'wave' | 'layer'

export const PATH_LABEL: Record<PathKind, string> = {
  circle: 'Círculo', semicircle: 'Semicírculo (arco)', line: 'Línea recta', square: 'Cuadrado',
  triangle: 'Triángulo', eight: 'Ocho (∞)', wave: 'Onda (zigzag suave)', layer: 'Un trazo o figura del lienzo',
}

export interface FollowOpts {
  kind: PathKind
  /** Tamaño del recorrido en px (diámetro, largo o lado). */
  size: number
  /** Capa usada como recorrido cuando kind = 'layer'. */
  layerId?: string
  /** Segundos que tarda una vuelta. */
  lapSecs: number
  from: number
  to: number
  reverse: boolean
  pingpong: boolean
  orient: boolean
  /** Para círculo y ocho: la capa queda en el centro del recorrido en vez de empezar en el borde. */
  centered?: boolean
}

/** Puntos densos de la forma; los recorridos abiertos van del inicio al final. */
function presetPoints(kind: PathKind, s: number): { pts: [number, number][]; closed: boolean } {
  const N = 240, out: [number, number][] = []
  const r = s / 2
  const poly = (verts: [number, number][]) => {
    const all: [number, number][] = []
    for (let i = 0; i < verts.length; i++) {
      const a = verts[i], b = verts[(i + 1) % verts.length]
      for (let k = 0; k < 60; k++) all.push([a[0] + ((b[0] - a[0]) * k) / 60, a[1] + ((b[1] - a[1]) * k) / 60])
    }
    return all
  }
  switch (kind) {
    case 'circle': for (let i = 0; i < N; i++) { const a = -Math.PI / 2 + (i / N) * Math.PI * 2; out.push([r * Math.cos(a), r * Math.sin(a)]) } return { pts: out, closed: true }
    case 'semicircle': for (let i = 0; i <= N; i++) { const a = Math.PI + (i / N) * Math.PI; out.push([r * Math.cos(a), r * Math.sin(a)]) } return { pts: out, closed: false }
    case 'line': for (let i = 0; i <= N; i++) out.push([-r + (i / N) * s, 0]); return { pts: out, closed: false }
    case 'square': return { pts: poly([[-r, -r], [r, -r], [r, r], [-r, r]]), closed: true }
    case 'triangle': return { pts: poly([[0, -r], [r * 0.87, r / 2], [-r * 0.87, r / 2]]), closed: true }
    case 'eight': for (let i = 0; i < N; i++) { const t = (i / N) * Math.PI * 2; out.push([r * Math.sin(t), (r / 2) * Math.sin(2 * t)]) } return { pts: out, closed: true }
    case 'wave': for (let i = 0; i <= N; i++) { const t = i / N; out.push([-r + t * s, (s / 8) * Math.sin(t * Math.PI * 6)]) } return { pts: out, closed: false }
    default: return { pts: [[0, 0]], closed: false }
  }
}

/** Puntos de otra capa (figura o trazo) en el espacio de su grupo, tal como se ve en `frame`. */
function layerPoints(layer: El, frame: number): { pts: [number, number][]; closed: boolean } | null {
  const sh = shapeOf(layer, frame)
  if (!sh) return null
  const q = propsAt(layer, frame)
  const tmp = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  tmp.setAttribute('d', sh.d)
  const len = tmp.getTotalLength()
  if (!len) return null
  const closed = /z\s*$/i.test(sh.d.trim())
  const sx = q.w / sh.ow, sy = q.h / sh.oh
  const [fx, fy] = flipOf(layer, q)
  const [pu, pv] = layer.pivot ?? [0, 0]
  const rr = (q.rotation * Math.PI) / 180
  const pts: [number, number][] = []
  const N = 300
  for (let i = 0; i <= N; i++) {
    const pt = tmp.getPointAtLength((len * i) / N)
    const lx = (pt.x * sx - pu * q.w) * fx, ly = (pt.y * sy - pv * q.h) * fy
    pts.push([q.x + lx * Math.cos(rr) - ly * Math.sin(rr), q.y + lx * Math.sin(rr) + ly * Math.cos(rr)])
  }
  return { pts, closed }
}

/** Recorre la polilínea a velocidad pareja: devuelve el punto y la dirección en la fracción u (0–1). */
function walker(pts: [number, number][], closed: boolean) {
  const P = closed ? [...pts, pts[0]] : pts
  const acc = [0]
  for (let i = 1; i < P.length; i++) acc.push(acc[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]))
  const total = acc[acc.length - 1] || 1
  return (u: number): { x: number; y: number; ang: number } => {
    const d = Math.max(0, Math.min(1, u)) * total
    let i = acc.findIndex(a => a >= d)
    if (i <= 0) i = 1
    const t = (d - acc[i - 1]) / Math.max(1e-6, acc[i] - acc[i - 1])
    const a = P[i - 1], b = P[i]
    return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, ang: (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI }
  }
}

/** Convierte el recorrido en claves de posición (y de giro si se pide) entre `from` y `to`. */
export function applyFollow(p: Project, id: string, o: FollowOpts): Project {
  const el = p.elements.find(e => e.id === id)
  if (!el) return p
  const from = Math.max(0, Math.min(p.frames - 1, o.from)), to = Math.max(from + 1, Math.min(p.frames - 1, o.to))
  const cur = propsAt(el, from)

  let src: { pts: [number, number][]; closed: boolean }
  if (o.kind === 'layer') {
    const layer = p.elements.find(e => e.id === o.layerId)
    if (!layer) throw new Error('Elija la figura o el trazo que servirá de recorrido.')
    if (layer.parent !== el.parent) throw new Error('El recorrido y la capa deben estar al mismo nivel (ninguna dentro de otro grupo).')
    const lp = layerPoints(layer, from)
    if (!lp) throw new Error('Esa capa no sirve como recorrido: use una figura (círculo, rectángulo, polígono, línea) o un trazo del lápiz.')
    src = lp
  } else {
    const pr = presetPoints(o.kind, o.size)
    // Empieza donde está la capa (o con la capa en el centro del círculo/ocho)
    const [sx0, sy0] = o.centered && (o.kind === 'circle' || o.kind === 'eight') ? [0, 0] : pr.pts[0]
    src = { pts: pr.pts.map(([x, y]) => [cur.x + x - sx0, cur.y + y - sy0]), closed: pr.closed }
  }

  const walk = walker(src.pts, src.closed)
  const lap = Math.max(2, o.lapSecs * p.fps)
  // Si el camino vuelve a empezar de golpe (abierto, sin ida y vuelta), no se suaviza con curva
  // (haría picos en las puntas): se usan más puntos en línea recta
  const smooth = src.closed || o.pingpong
  const step = smooth ? Math.max(1, Math.floor(lap / 24)) : Math.max(1, Math.floor(lap / 60))
  const u = (f: number) => {
    const ph = (f - from) / lap
    let v: number
    if (o.pingpong || !src.closed) {
      // En recorridos abiertos sin ida y vuelta, cada vuelta empieza de nuevo desde el inicio
      v = o.pingpong ? (Math.floor(ph) % 2 === 0 ? ph % 1 : 1 - (ph % 1)) : ph % 1
      if (!o.pingpong && ph > 0 && ph % 1 === 0) v = 1
    } else v = ph % 1
    return o.reverse ? 1 - v : v
  }

  const xs: Keyframe[] = [], ys: Keyframe[] = [], rs: Keyframe[] = []
  const a0 = walk(u(from)).ang
  let lastAng = a0, unwrap = 0
  for (let f = from; f <= to; f += step) {
    const q = walk(u(f))
    xs.push({ frame: f, value: Math.round(q.x * 10) / 10, ease: 'linear' })
    ys.push({ frame: f, value: Math.round(q.y * 10) / 10, ease: 'linear' })
    // Giro continuo (sin saltos de 360°)
    let d = q.ang + unwrap - lastAng
    while (d > 180) { unwrap -= 360; d -= 360 }
    while (d < -180) { unwrap += 360; d += 360 }
    lastAng = q.ang + unwrap
    rs.push({ frame: f, value: Math.round((cur.rotation + lastAng - a0) * 10) / 10, ease: 'linear' })
  }
  if (xs[xs.length - 1].frame !== to) {
    const q = walk(u(to))
    xs.push({ frame: to, value: q.x, ease: 'linear' }); ys.push({ frame: to, value: q.y, ease: 'linear' })
    rs.push({ frame: to, value: rs[rs.length - 1].value, ease: 'linear' })
  }

  // Un recorrido abierto que vuelve a empezar debe saltar, no deslizarse de vuelta
  const hold = !o.pingpong && !src.closed
  const merge = (old: Keyframe[] | undefined, add: Keyframe[]) => {
    let list = (old ?? []).filter(k => k.frame < from || k.frame > to)
    for (const k of add) list = setKeyframe(list, k.frame, k.value)
    return list.map(k => {
      const n = add.find(a => a.frame === k.frame)
      if (!n) return k
      const next = add[add.indexOf(n) + 1]
      const jump = hold && next && u(next.frame) < u(n.frame) - 0.5
      return { ...k, ease: jump ? 'hold' as const : 'linear' as const }
    })
  }

  return mapEl(p, id, e => ({
    ...e,
    curve: smooth ? true : e.curve,
    outFrame: Math.max(e.outFrame, to),
    tracks: { ...e.tracks, x: merge(e.tracks.x, xs), y: merge(e.tracks.y, ys), ...(o.orient ? { rotation: merge(e.tracks.rotation, rs) } : {}) },
  }))
}
