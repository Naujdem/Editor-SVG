import { interpolate } from 'flubber'
import { fontOf } from './fonts'
import type { AnimProp, Base, Ease, El, Keyframe, Project } from './types'

export const uid = () => Math.random().toString(36).slice(2, 10)

const easeFn: Record<Exclude<Ease, 'custom'>, (t: number) => number> = {
  linear: t => t,
  easeIn: t => t * t * t,
  easeOut: t => 1 - Math.pow(1 - t, 3),
  easeInOut: t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  hold: () => 0,
}

/** Curvas fijas aproximadas como Bézier, para empezar a editar desde ellas. */
export const EASE_BEZ: Record<Exclude<Ease, 'custom' | 'hold'>, [number, number, number, number]> = {
  linear: [0, 0, 1, 1], easeIn: [0.55, 0.05, 0.9, 0.3], easeOut: [0.1, 0.7, 0.45, 0.95], easeInOut: [0.65, 0, 0.35, 1],
}

/** cubic-bezier(x1, y1, x2, y2) evaluada en t (se busca la x por Newton y bisección). */
export function bezier([x1, y1, x2, y2]: [number, number, number, number], t: number): number {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by
  const X = (u: number) => ((ax * u + bx) * u + cx) * u
  let u = t
  for (let i = 0; i < 8; i++) {
    const dx = (3 * ax * u + 2 * bx) * u + cx
    const err = X(u) - t
    if (Math.abs(err) < 1e-5) break
    if (Math.abs(dx) < 1e-6) break
    u -= err / dx
  }
  if (u < 0 || u > 1 || Math.abs(X(u) - t) > 1e-3) {
    let lo = 0, hi = 1; u = t
    for (let i = 0; i < 30; i++) { if (X(u) < t) lo = u; else hi = u; u = (lo + hi) / 2 }
  }
  return ((ay * u + by) * u + cy) * u
}

export function easeOf(k: Keyframe, t: number): number {
  if (k.ease === 'custom') return bezier(k.bez ?? [0.65, 0, 0.35, 1], t)
  return easeFn[k.ease](t)
}

function hexToRgb(c: string): [number, number, number] | null {
  let h = c.trim().replace('#', '')
  if (h.length === 3) h = h.split('').map(x => x + x).join('')
  if (!/^[0-9a-f]{6}$/i.test(h)) return null
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}
const toHex = (n: number) => Math.round(n).toString(16).padStart(2, '0')

function lerpValue(a: number | string, b: number | string, t: number): number | string {
  if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * t
  const ca = hexToRgb(String(a)), cb = hexToRgb(String(b))
  if (ca && cb) return '#' + ca.map((v, i) => toHex(v + (cb[i] - v) * t)).join('')
  return t < 1 ? a : b
}

/** Valor de una pista en un cuadro. La curva de un tramo la define el fotograma de salida. */
export function sampleTrack(kfs: Keyframe[], frame: number): number | string {
  if (frame <= kfs[0].frame) return kfs[0].value
  const last = kfs[kfs.length - 1]
  if (frame >= last.frame) return last.value
  for (let i = 0; i < kfs.length - 1; i++) {
    const a = kfs[i], b = kfs[i + 1]
    if (frame >= a.frame && frame < b.frame) {
      const t = easeOf(a, (frame - a.frame) / (b.frame - a.frame))
      return lerpValue(a.value, b.value, t)
    }
  }
  return last.value
}

// Transformar una forma en otra: los interpoladores se guardan porque calcularlos cuesta
const morphCache = new Map<string, (t: number) => string>()
function morph(a: string, b: string, t: number): string {
  if (t <= 0) return a
  if (t >= 1) return b
  const key = a + '|' + b
  let f = morphCache.get(key)
  if (!f) {
    try { f = interpolate(a, b, { maxSegmentLength: 6 }) } catch { f = (x: number) => (x < 0.5 ? a : b) }
    if (morphCache.size > 200) morphCache.clear()
    morphCache.set(key, f)
  }
  return f(t)
}

function sampleShape(kfs: Keyframe[], frame: number): string {
  if (frame <= kfs[0].frame) return String(kfs[0].value)
  const last = kfs[kfs.length - 1]
  if (frame >= last.frame) return String(last.value)
  for (let i = 0; i < kfs.length - 1; i++) {
    const a = kfs[i], b = kfs[i + 1]
    if (frame >= a.frame && frame < b.frame) return morph(String(a.value), String(b.value), easeOf(a, (frame - a.frame) / (b.frame - a.frame)))
  }
  return String(last.value)
}

/** Recorrido curvo (Catmull-Rom) que pasa por las posiciones de las claves. */
function curvePos(el: El, frame: number): [number, number] | null {
  const tx = el.tracks.x, ty = el.tracks.y
  if (!tx?.length && !ty?.length) return null
  const frames = [...new Set([...(tx ?? []), ...(ty ?? [])].map(k => k.frame))].sort((a, b) => a - b)
  if (frames.length < 3 || frame <= frames[0] || frame >= frames[frames.length - 1]) return null
  const at = (f: number): [number, number] => [tx?.length ? Number(sampleTrack(tx, f)) : el.base.x, ty?.length ? Number(sampleTrack(ty, f)) : el.base.y]
  const i = frames.findIndex((f, j) => frame >= f && frame < frames[j + 1])
  const P = [frames[Math.max(0, i - 1)], frames[i], frames[i + 1], frames[Math.min(frames.length - 1, i + 2)]].map(at)
  const k = (tx ?? ty)!.find(q => q.frame === frames[i]) ?? (ty ?? tx)!.find(q => q.frame === frames[i])
  const t = easeOf(k ?? { frame: 0, value: 0, ease: 'easeInOut' }, (frame - frames[i]) / (frames[i + 1] - frames[i]))
  const cr = (p0: number, p1: number, p2: number, p3: number) =>
    0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t)
  return [cr(P[0][0], P[1][0], P[2][0], P[3][0]), cr(P[0][1], P[1][1], P[2][1], P[3][1])]
}

export function propsAt(el: El, frame: number): Base {
  const out = { ...el.base }
  if (el.d !== undefined && out.d === undefined) out.d = el.d
  // Valores por defecto de las propiedades que se agregaron después
  if (out.sx === undefined) out.sx = 1
  if (out.sy === undefined) out.sy = 1
  if (out.blur === undefined) out.blur = 0
  if (out.bright === undefined) out.bright = 100
  if (out.contrast === undefined) out.contrast = 100
  if (out.sat === undefined) out.sat = 100
  if (out.hue === undefined) out.hue = 0
  for (const k of Object.keys(el.tracks) as AnimProp[]) {
    const t = el.tracks[k]
    if (!t || !t.length) continue
    if (k === 'd') out.d = sampleShape(t, frame)
    else (out as Record<string, number | string>)[k] = sampleTrack(t, frame)
  }
  if (el.curve) { const c = curvePos(el, frame); if (c) { out.x = c[0]; out.y = c[1] } }
  return out
}

export function setKeyframe(kfs: Keyframe[] | undefined, frame: number, value: number | string): Keyframe[] {
  const list = (kfs ?? []).map(k => ({ ...k }))
  const ex = list.find(k => k.frame === frame)
  if (ex) ex.value = value
  else list.push({ frame, value, ease: 'easeInOut' })
  return list.sort((a, b) => a.frame - b.frame)
}

export function allKeyFrames(el: El): number[] {
  const s = new Set<number>()
  for (const t of Object.values(el.tracks)) t?.forEach(k => s.add(k.frame))
  return [...s].sort((a, b) => a - b)
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export function polygonPoints(w: number, h: number, sides: number, star: boolean): string {
  const n = Math.max(3, sides)
  const pts: string[] = []
  const count = star ? n * 2 : n
  for (let i = 0; i < count; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / count
    const r = star && i % 2 ? 0.45 : 1
    pts.push(`${((Math.cos(a) * w) / 2) * r},${((Math.sin(a) * h) / 2) * r}`)
  }
  return pts.join(' ')
}

/** Dibuja un elemento como texto SVG en el cuadro indicado. */
export function elementSVG(el: El, frame: number, all: El[] = [], asMaskShape = false): string {
  if (!el.visible || frame < el.inFrame || frame > el.outFrame) return ''
  if (el.asMask && !asMaskShape) return ''
  const p = propsAt(el, frame)
  // Degradado: el primer color es el relleno (animable) y el segundo es fijo
  let gradDef = ''
  let fill = el.noFill ? 'none' : String(p.fill)
  if (el.gradient && !el.noFill) {
    const gid = `gr-${el.id}`
    const stops = `<stop offset="0" stop-color="${esc(String(p.fill))}"/><stop offset="1" stop-color="${esc(el.gradient.c2)}"/>`
    if (el.gradient.type === 'radial') gradDef = `<defs><radialGradient id="${gid}" cx="0.5" cy="0.5" r="0.6">${stops}</radialGradient></defs>`
    else {
      const a = (el.gradient.angle * Math.PI) / 180
      const dx = Math.cos(a) / 2, dy = Math.sin(a) / 2
      gradDef = `<defs><linearGradient id="${gid}" x1="${0.5 - dx}" y1="${0.5 - dy}" x2="${0.5 + dx}" y2="${0.5 + dy}">${stops}</linearGradient></defs>`
    }
    fill = `url(#${gid})`
  }
  const draw = Math.max(0, Math.min(1, Number(p.draw)))
  const dash = draw < 1 ? ` pathLength="1" stroke-dasharray="1" stroke-dashoffset="${1 - draw}"` : ''
  const paint = `fill="${fill.startsWith("url(") ? fill : esc(fill)}" stroke="${esc(String(p.stroke))}" stroke-width="${p.strokeWidth}"${dash}`
  const w = Math.max(1, p.w), h = Math.max(1, p.h)
  let body = ''
  switch (el.type) {
    case 'rect':
      body = `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" ${paint}/>`
      break
    case 'ellipse':
      body = `<ellipse rx="${w / 2}" ry="${h / 2}" ${paint}/>`
      break
    case 'polygon':
      body = `<polygon points="${polygonPoints(w, h, el.sides ?? 6, !!el.star)}" stroke-linejoin="round" ${paint}/>`
      break
    case 'line': {
      const marker = el.arrow ? ` marker-end="url(#ah-${el.id})"` : ''
      const defs = el.arrow
        ? `<defs><marker id="ah-${el.id}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${esc(String(p.stroke))}"/></marker></defs>`
        : ''
      body = `${defs}<line x1="${-w / 2}" y1="0" x2="${w / 2}" y2="0" stroke="${esc(String(p.stroke))}" stroke-width="${p.strokeWidth}" stroke-linecap="round"${dash}${marker}/>`
      break
    }
    case 'path': {
      const sx = w / (el.ow || w), sy = h / (el.oh || h)
      body = `<g transform="scale(${sx} ${sy})"><path d="${p.d ?? el.d}" ${paint} vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round"/></g>`
      break
    }
    case 'text': {
      const tfill = el.gradient ? fill : esc(String(p.fill))
      const sx = w / (el.ow || w), sy = h / (el.oh || h)
      const fs = el.fontSize ?? 48
      // «Dibujado» en un texto = efecto máquina de escribir
      let shown = el.text ?? ''
      if (draw < 1) shown = shown.slice(0, Math.round(shown.length * draw))
      const lines = shown.split('\n')
      const allLines = (el.text ?? '').split('\n')
      const lh = fs * (el.lineHeight ?? 1.2)
      const top = -((allLines.length - 1) * lh) / 2
      const ow = el.ow || w
      const tx = el.align === 'left' ? -ow / 2 : el.align === 'right' ? ow / 2 : 0
      const anchor = el.align === 'left' ? 'start' : el.align === 'right' ? 'end' : 'middle'
      const tspans = lines.map((l, i) => `<tspan x="${tx}" y="${top + i * lh}">${esc(l) || ' '}</tspan>`).join('')
      const extra = `${el.italic ? ' font-style="italic"' : ''}${el.underline ? ' text-decoration="underline"' : ''}${el.letterSpacing ? ` letter-spacing="${el.letterSpacing}"` : ''}`
      body = `<g transform="scale(${sx} ${sy})"><text text-anchor="${anchor}" dominant-baseline="central" font-family="${fontOf(el.fontFamily).css}" font-size="${fs}" font-weight="${el.fontWeight ?? 600}"${extra} fill="${tfill}" stroke="${p.strokeWidth > 0 ? esc(String(p.stroke)) : 'none'}" stroke-width="${p.strokeWidth}" paint-order="stroke">${tspans}</text></g>`
      break
    }
    case 'camera':
      // Solo se ve en el editor: el marco de lo que se va a grabar
      body = `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" fill="none" stroke="#f97316" stroke-width="${Math.max(3, w / 300)}" stroke-dasharray="${w / 60} ${w / 90}" pointer-events="stroke"/><path d="M${-w / 2} ${-h / 2 + h / 8}V${-h / 2}H${-w / 2 + h / 8}M${w / 2 - h / 8} ${-h / 2}H${w / 2}V${-h / 2 + h / 8}M${w / 2} ${h / 2 - h / 8}V${h / 2}H${w / 2 - h / 8}M${-w / 2 + h / 8} ${h / 2}H${-w / 2}V${h / 2 - h / 8}" fill="none" stroke="#f97316" stroke-width="${Math.max(6, w / 150)}" pointer-events="stroke"/>`
      break
    case 'group': {
      const sx = w / (el.ow || w), sy = h / (el.oh || h)
      body = `<g transform="scale(${sx} ${sy})">${all.filter(c => c.parent === el.id).map(c => elementSVG(c, frame, all)).join('')}</g>`
      break
    }
    case 'svg':
      body = `<svg x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" viewBox="${el.ox ?? 0} ${el.oy ?? 0} ${el.ow} ${el.oh}" preserveAspectRatio="none" overflow="visible">${el.svg}</svg>`
      break
  }
  // Espejo: el valor animable (sx, sy) y el antiguo interruptor (flipX, flipY) se combinan
  const fx0 = Number(p.sx ?? 1) * (el.flipX ? -1 : 1), fy0 = Number(p.sy ?? 1) * (el.flipY ? -1 : 1)
  const flip = fx0 !== 1 || fy0 !== 1 ? ` scale(${Math.abs(fx0) < 0.02 ? 0.02 * Math.sign(fx0 || 1) : fx0} ${Math.abs(fy0) < 0.02 ? 0.02 * Math.sign(fy0 || 1) : fy0})` : ''
  const [pu, pv] = el.type === 'camera' ? [0, 0] : el.pivot ?? [0, 0]
  const piv = pu || pv ? ` translate(${-pu * p.w} ${-pv * p.h})` : ''
  const fx: string[] = []
  const blur = Number(p.blur ?? 0)
  if (blur > 0) fx.push(`blur(${blur}px)`)
  const pct = (v: unknown) => Math.round(Number(v ?? 100) * 10) / 1000
  if (Number(p.bright ?? 100) !== 100) fx.push(`brightness(${pct(p.bright)})`)
  if (Number(p.contrast ?? 100) !== 100) fx.push(`contrast(${pct(p.contrast)})`)
  if (Number(p.sat ?? 100) !== 100) fx.push(`saturate(${pct(p.sat)})`)
  if (Number(p.hue ?? 0) !== 0) fx.push(`hue-rotate(${Number(p.hue)}deg)`)
  if (el.grayscale) fx.push('grayscale(1)')
  if (el.sepia) fx.push('sepia(1)')
  if (el.invert) fx.push('invert(1)')
  if (el.shadow) fx.push(`drop-shadow(${Math.max(4, p.w / 40)}px ${Math.max(4, p.h / 40)}px ${Math.max(6, p.w / 25)}px rgba(0,0,0,.35))`)
  const style = [fx.length ? `filter:${fx.join(' ')}` : '', el.blend && el.blend !== 'normal' ? `mix-blend-mode:${el.blend}` : ''].filter(Boolean).join(';')
  const out = `<g data-id="${el.id}" transform="translate(${p.x} ${p.y}) rotate(${p.rotation})${flip}${piv}" opacity="${p.opacity}"${style ? ` style="${style}"` : ''}>${gradDef}${body}</g>`
  if (!el.maskId || asMaskShape) return out
  // Recorte: la forma de la otra capa (en el mismo espacio) decide qué se ve
  const m = all.find(e => e.id === el.maskId)
  if (!m) return out
  const shape = elementSVG(m, frame, all, true)
  const mid = `mk-${el.id}`
  const big = 'x="-100000" y="-100000" width="200000" height="200000"'
  const inner = el.maskInvert
    ? `<rect ${big} fill="#fff"/><g style="filter:brightness(0)">${shape}</g>`
    : `<g style="filter:brightness(0) invert(1)">${shape}</g>`
  return `<mask id="${mid}" maskUnits="userSpaceOnUse" ${big}>${inner}</mask><g mask="url(#${mid})">${out}</g>`
}

export function cameraOf(project: Project): El | undefined {
  return project.elements.find(e => e.type === 'camera' && e.visible)
}

/** Transformación que lleva lo que ve la cámara al cuadro completo. */
export function cameraTransform(project: Project, frame: number): string {
  const cam = cameraOf(project)
  if (!cam) return ''
  const c = propsAt(cam, frame)
  const s = project.width / Math.max(1, c.w)
  return `translate(${project.width / 2} ${project.height / 2}) scale(${s}) rotate(${-c.rotation}) translate(${-c.x} ${-c.y})`
}

/** La escena del cuadro; con `throughCamera` se ve como la graba la cámara (y el marco no se dibuja). */
export function sceneSVG(project: Project, frame: number, throughCamera = true): string {
  const body = project.elements.filter(e => !e.parent && !(throughCamera && e.type === 'camera')).map(e => elementSVG(e, frame, project.elements)).join('')
  const t = throughCamera ? cameraTransform(project, frame) : ''
  return t ? `<g transform="${t}">${body}</g>` : body
}

export function frameSVGDocument(project: Project, frame: number, withBg: boolean, fontCSS = ''): string {
  const bg = withBg && project.background ? `<rect width="100%" height="100%" fill="${esc(project.background)}"/>` : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${project.width}" height="${project.height}" viewBox="0 0 ${project.width} ${project.height}">${fontCSS ? `<defs><style>${fontCSS}</style></defs>` : ''}${bg}${sceneSVG(project, frame)}</svg>`
}

export function newElement(type: El['type'], project: Project, extra: Partial<El> = {}, base: Partial<Base> = {}): El {
  const names: Record<El['type'], string> = {
    rect: 'Rectángulo', ellipse: 'Elipse', polygon: 'Polígono', line: 'Línea',
    path: 'Trazo', text: 'Texto', svg: 'SVG', group: 'Grupo', camera: 'Cámara',
  }
  const n = project.elements.filter(e => e.type === type).length + 1
  return {
    id: uid(),
    name: `${names[type]} ${n}`,
    type,
    base: {
      x: project.width / 2, y: project.height / 2, w: 200, h: 200, rotation: 0, opacity: 1,
      fill: '#38bdf8', stroke: '#0f172a', strokeWidth: 4, draw: 1, ...base,
    },
    tracks: {},
    visible: true,
    locked: false,
    inFrame: 0,
    outFrame: project.frames - 1,
    ...extra,
  }
}

export const fmtTime = (frame: number, fps: number) => {
  const s = Math.floor(frame / fps)
  const f = frame % fps
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}:${String(f).padStart(2, '0')}`
}

/** Cadena de grupos que contienen al elemento, del más externo al más interno. */
export function ancestors(el: El, all: El[]): El[] {
  const out: El[] = []
  let p = el.parent ? all.find(e => e.id === el.parent) : undefined
  while (p) { out.unshift(p); p = p.parent ? all.find(e => e.id === p!.parent) : undefined }
  return out
}

/** Pasa un punto del lienzo al espacio interno del grupo que contiene al elemento. */
export function toLocal(el: El, all: El[], frame: number, x: number, y: number): [number, number] {
  for (const g of ancestors(el, all)) {
    const p = propsAt(g, frame)
    let dx = x - p.x, dy = y - p.y
    const r = (-p.rotation * Math.PI) / 180
    ;[dx, dy] = [dx * Math.cos(r) - dy * Math.sin(r), dx * Math.sin(r) + dy * Math.cos(r)]
    const [fx, fy] = flipOf(g, p)
    const [pu, pv] = g.pivot ?? [0, 0]
    dx = dx / fx + pu * p.w; dy = dy / fy + pv * p.h
    x = dx / (p.w / (g.ow || p.w)); y = dy / (p.h / (g.oh || p.h))
  }
  return [x, y]
}

/** Transformación SVG de los grupos que contienen al elemento (para dibujar su recuadro de selección). */
export function ancestorTransform(el: El, all: El[], frame: number): string {
  return ancestors(el, all).map(g => {
    const p = propsAt(g, frame)
    const [fx, fy] = flipOf(g, p)
    const [pu, pv] = g.pivot ?? [0, 0]
    return `translate(${p.x} ${p.y}) rotate(${p.rotation}) scale(${fx} ${fy}) translate(${-pu * p.w} ${-pv * p.h}) scale(${p.w / (g.ow || p.w)} ${p.h / (g.oh || p.h)})`
  }).join(' ')
}

/** El elemento con todos sus descendientes (en el orden de capas). */
export function subtree(id: string, all: El[]): El[] {
  const ids = new Set([id])
  let grew = true
  while (grew) { grew = false; for (const e of all) if (e.parent && ids.has(e.parent) && !ids.has(e.id)) { ids.add(e.id); grew = true } }
  return all.filter(e => ids.has(e.id))
}

/** Copia un elemento con sus descendientes, con id nuevos. */
export function cloneTree(id: string, all: El[]): El[] {
  const tree = subtree(id, all)
  const map = new Map(tree.map(e => [e.id, uid()]))
  return tree.map(e => ({ ...structuredClone(e), id: map.get(e.id)!, parent: e.parent && map.has(e.parent) ? map.get(e.parent) : e.parent }))
}

export const depth = (el: El, all: El[]) => ancestors(el, all).length

/** Espejo efectivo de una capa en un cuadro (signo y cuánto, sin dejar que llegue a 0). */
export function flipOf(el: El, p: Base): [number, number] {
  const clamp = (v: number) => (Math.abs(v) < 0.02 ? 0.02 * Math.sign(v || 1) : v)
  return [clamp(Number(p.sx ?? 1) * (el.flipX ? -1 : 1)), clamp(Number(p.sy ?? 1) * (el.flipY ? -1 : 1))]
}

/** Centro del recuadro de la capa (en el espacio de su grupo), teniendo en cuenta el pivote. */
export function centerOf(el: El, p: Base): [number, number] {
  const [pu, pv] = el.pivot ?? [0, 0]
  if (!pu && !pv) return [p.x, p.y]
  const [fx, fy] = flipOf(el, p)
  const ox = -pu * p.w * fx, oy = -pv * p.h * fy
  const r = (p.rotation * Math.PI) / 180
  return [p.x + ox * Math.cos(r) - oy * Math.sin(r), p.y + ox * Math.sin(r) + oy * Math.cos(r)]
}

/** Transformación propia de la capa (sin el tamaño), para dibujar su recuadro o sus controles. */
export function ownTransform(el: El, p: Base): string {
  const [fx, fy] = flipOf(el, p)
  const [pu, pv] = el.type === 'camera' ? [0, 0] : el.pivot ?? [0, 0]
  return `translate(${p.x} ${p.y}) rotate(${p.rotation}) scale(${fx} ${fy}) translate(${-pu * p.w} ${-pv * p.h})`
}
