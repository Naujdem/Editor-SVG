import { centerOf, flipOf, newElement, propsAt, setKeyframe, subtree } from './anim'
import type { AnimProp, El, Keyframe, Project } from './types'

export function mapEl(p: Project, id: string, fn: (e: El) => El): Project {
  return { ...p, elements: p.elements.map(e => (e.id === id ? fn(e) : e)) }
}

/**
 * Cambia una propiedad respetando la animación:
 * - si la propiedad ya está animada, crea/actualiza el fotograma clave del cuadro actual;
 * - si no lo está y la autoclave está activa fuera del cuadro 0, empieza a animarla;
 * - si no, cambia el valor fijo.
 */
export function applyProps(p: Project, id: string, values: Partial<Record<AnimProp, number | string>>, frame: number, autoKey: boolean): Project {
  return mapEl(p, id, e => {
    const cur = propsAt(e, frame)
    const tracks = { ...e.tracks }
    const base = { ...e.base }
    for (const [k, v] of Object.entries(values) as [AnimProp, number | string][]) {
      const t = tracks[k]
      if (t && t.length) tracks[k] = setKeyframe(t, frame, v)
      else if (autoKey && frame > e.inFrame) {
        tracks[k] = setKeyframe(setKeyframe(undefined, e.inFrame, cur[k] ?? 0), frame, v)
      } else (base as Record<string, number | string>)[k] = v
    }
    return { ...e, tracks, base }
  })
}

/** Marca (o quita) un fotograma clave en el cuadro actual para las propiedades dadas. */
export function toggleKey(p: Project, id: string, props: AnimProp[], frame: number): Project {
  return mapEl(p, id, e => {
    const cur = propsAt(e, frame)
    const tracks = { ...e.tracks }
    const allHave = props.every(k => tracks[k]?.some(kf => kf.frame === frame))
    for (const k of props) {
      if (allHave) {
        const rest = (tracks[k] ?? []).filter(kf => kf.frame !== frame)
        if (rest.length) tracks[k] = rest
        else delete tracks[k]
      } else tracks[k] = setKeyframe(tracks[k], frame, cur[k] ?? 0)
    }
    // Al quitar la última clave, el valor fijo queda como estaba en ese cuadro
    const base = { ...e.base }
    if (allHave) for (const k of props) if (!tracks[k]) (base as Record<string, number | string>)[k] = cur[k] ?? 0
    return { ...e, tracks, base }
  })
}

export function moveKeys(e: El, from: number, to: number, prop: AnimProp | null): El {
  if (from === to) return e
  const tracks = { ...e.tracks }
  for (const k of Object.keys(tracks) as AnimProp[]) {
    if (prop && k !== prop) continue
    const t = tracks[k]!
    const moving = t.find(kf => kf.frame === from)
    if (!moving) continue
    const rest = t.filter(kf => kf.frame !== from && kf.frame !== to)
    tracks[k] = [...rest, { ...moving, frame: to }].sort((a, b) => a.frame - b.frame)
  }
  return { ...e, tracks }
}

export function deleteKeys(e: El, frame: number, prop: AnimProp | null): El {
  const tracks = { ...e.tracks }
  const base = { ...e.base }
  const cur = propsAt(e, frame)
  for (const k of Object.keys(tracks) as AnimProp[]) {
    if (prop && k !== prop) continue
    const rest = tracks[k]!.filter(kf => kf.frame !== frame)
    if (rest.length) tracks[k] = rest
    else { delete tracks[k]; (base as Record<string, number | string>)[k] = cur[k] ?? 0 }
  }
  return { ...e, tracks, base }
}

/** Cambia los fps conservando la duración en segundos y el tiempo de cada clave. */
export function changeFps(p: Project, fps: number): Project {
  const r = fps / p.fps
  const f = (n: number) => Math.round(n * r)
  return {
    ...p, fps, frames: Math.max(1, f(p.frames)),
    audio: p.audio ? { ...p.audio, offset: f(p.audio.offset) } : null,
    markers: p.markers?.map(f),
    elements: p.elements.map(e => ({
      ...e, inFrame: f(e.inFrame), outFrame: f(e.outFrame + 1) - 1,
      tracks: Object.fromEntries(Object.entries(e.tracks).map(([k, t]) => [k, t!.map(kf => ({ ...kf, frame: f(kf.frame) }))])),
    })),
  }
}

/** Une capas hermanas (mismo grupo padre) en un grupo nuevo, sin que cambien de lugar. */
export function groupEls(p: Project, ids: string[], frame: number): { project: Project; groupId: string } | null {
  const first = p.elements.find(e => ids.includes(e.id))
  if (!first) return null
  const members = p.elements.filter(e => ids.includes(e.id) && e.parent === first.parent)
  if (!members.length) return null
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const e of members) {
    const q = propsAt(e, frame)
    const r = (q.rotation * Math.PI) / 180
    for (const [cx, cy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const lx = (cx * q.w) / 2, ly = (cy * q.h) / 2
      const [ccx, ccy] = centerOf(e, q)
      const X = ccx + lx * Math.cos(r) - ly * Math.sin(r), Y = ccy + lx * Math.sin(r) + ly * Math.cos(r)
      x0 = Math.min(x0, X); y0 = Math.min(y0, Y); x1 = Math.max(x1, X); y1 = Math.max(y1, Y)
    }
  }
  const cx = Math.round((x0 + x1) / 2), cy = Math.round((y0 + y1) / 2)
  const w = Math.max(1, Math.round(x1 - x0)), h = Math.max(1, Math.round(y1 - y0))
  const n = p.elements.filter(e => e.type === 'group').length + 1
  const g: El = newElement('group', p, { name: `Grupo ${n}`, ow: w, oh: h, parent: first.parent }, { x: cx, y: cy, w, h, strokeWidth: 0 })
  g.inFrame = Math.min(...members.map(m => m.inFrame))
  g.outFrame = Math.max(...members.map(m => m.outFrame))
  const shift = (e: El): El => ({
    ...e,
    parent: g.id,
    base: { ...e.base, x: e.base.x - cx, y: e.base.y - cy },
    tracks: {
      ...e.tracks,
      ...(e.tracks.x ? { x: e.tracks.x.map(k => ({ ...k, value: Number(k.value) - cx })) } : {}),
      ...(e.tracks.y ? { y: e.tracks.y.map(k => ({ ...k, value: Number(k.value) - cy })) } : {}),
    },
  })
  const memberIds = new Set(members.map(m => m.id))
  // El grupo queda donde estaba la capa de más arriba
  const lastIdx = Math.max(...members.map(m => p.elements.indexOf(m)))
  const els: El[] = []
  p.elements.forEach((e, i) => {
    els.push(memberIds.has(e.id) ? shift(e) : e)
    if (i === lastIdx) els.push(g)
  })
  return { project: { ...p, elements: els }, groupId: g.id }
}

/** Deshace un grupo; las capas quedan donde se ven en el cuadro actual. */
export function ungroup(p: Project, groupId: string, frame: number): Project {
  const g = p.elements.find(e => e.id === groupId)
  if (!g || g.type !== 'group') return p
  const q = propsAt(g, frame)
  const sx = q.w / (g.ow || q.w), sy = q.h / (g.oh || q.h)
  const r = (q.rotation * Math.PI) / 180
  const [gfx, gfy] = flipOf(g, q)
  const [gu, gv] = g.pivot ?? [0, 0]
  const tx = (x: number, y: number) => {
    const lx = (x * sx - gu * q.w) * gfx, ly = (y * sy - gv * q.h) * gfy
    return [q.x + lx * Math.cos(r) - ly * Math.sin(r), q.y + lx * Math.sin(r) + ly * Math.cos(r)]
  }
  const els = p.elements.filter(e => e.id !== groupId).map(e => {
    if (e.parent !== groupId) return e
    const tracks = { ...e.tracks }
    // Se convierten las claves de posición punto a punto
    if (tracks.x || tracks.y) {
      const frames = [...new Set([...(tracks.x ?? []), ...(tracks.y ?? [])].map(k => k.frame))]
      const nx: Keyframe[] = [], ny: Keyframe[] = []
      for (const f of frames.sort((a, b) => a - b)) {
        const c = propsAt(e, f)
        const [X, Y] = tx(c.x, c.y)
        const ease = (tracks.x ?? tracks.y)!.find(k => k.frame === f)?.ease ?? 'easeInOut'
        nx.push({ frame: f, value: Math.round(X), ease }); ny.push({ frame: f, value: Math.round(Y), ease })
      }
      tracks.x = nx; tracks.y = ny
    }
    const scaleTrack = (k: 'w' | 'h', s: number) => { if (tracks[k]) tracks[k] = tracks[k]!.map(kf => ({ ...kf, value: Number(kf.value) * s })) }
    scaleTrack('w', sx); scaleTrack('h', sy)
    if (tracks.rotation) tracks.rotation = tracks.rotation.map(kf => ({ ...kf, value: Number(kf.value) + q.rotation }))
    if (tracks.opacity) tracks.opacity = tracks.opacity.map(kf => ({ ...kf, value: Number(kf.value) * q.opacity }))
    const [X, Y] = tx(e.base.x, e.base.y)
    return {
      ...e, parent: g.parent, tracks,
      base: { ...e.base, x: Math.round(X), y: Math.round(Y), w: e.base.w * sx, h: e.base.h * sy, rotation: e.base.rotation + q.rotation, opacity: e.base.opacity * q.opacity },
    }
  })
  return { ...p, elements: els }
}

export function removeTree(p: Project, ids: string[]): Project {
  const gone = new Set<string>()
  for (const id of ids) subtree(id, p.elements).forEach(e => gone.add(e.id))
  return { ...p, elements: p.elements.filter(e => !gone.has(e.id)) }
}

/** Cambia la duración; las capas que llegaban hasta el final siguen llegando hasta el nuevo final. */
export function setDuration(p: Project, frames: number): Project {
  frames = Math.max(1, Math.round(frames))
  return {
    ...p, frames,
    elements: p.elements.map(e => ({ ...e, outFrame: e.outFrame >= p.frames - 1 ? frames - 1 : Math.min(e.outFrame, frames - 1), inFrame: Math.min(e.inFrame, frames - 1) })),
  }
}

/** Animación copiada de una capa: claves con tiempo relativo a la primera. */
export interface AnimClip { tracks: El['tracks']; start: number; ref: { x: number; y: number; w: number; h: number } }

export function copyAnim(e: El): AnimClip | null {
  const frames = Object.values(e.tracks).flatMap(t => t!.map(k => k.frame))
  if (!frames.length) return null
  const start = Math.min(...frames)
  const c = propsAt(e, start)
  return { tracks: structuredClone(e.tracks), start, ref: { x: c.x, y: c.y, w: c.w, h: c.h } }
}

/**
 * Pega el movimiento en otra capa desde `frame`: la posición se aplica como desplazamiento
 * desde donde está la capa y el tamaño en proporción a su tamaño; lo demás tal cual.
 */
export function pasteAnim(p: Project, id: string, clip: AnimClip, frame: number): Project {
  return mapEl(p, id, e => {
    const c = propsAt(e, frame)
    const tracks = { ...e.tracks }
    for (const [k, t] of Object.entries(clip.tracks) as [AnimProp, Keyframe[]][]) {
      if (k === 'd' && e.type !== 'path') continue
      const conv = (v: number | string): number | string => {
        if (typeof v !== 'number') return v
        if (k === 'x') return c.x + (v - clip.ref.x)
        if (k === 'y') return c.y + (v - clip.ref.y)
        if (k === 'w') return (v / (clip.ref.w || 1)) * c.w
        if (k === 'h') return (v / (clip.ref.h || 1)) * c.h
        return v
      }
      const moved = t.map(kf => ({ ...kf, frame: Math.min(p.frames - 1, kf.frame - clip.start + frame), value: conv(kf.value) }))
      const last = moved[moved.length - 1].frame
      tracks[k] = [...(tracks[k] ?? []).filter(kf => kf.frame < frame || kf.frame > last), ...moved].sort((a, b) => a.frame - b.frame)
    }
    return { ...e, tracks, outFrame: Math.max(e.outFrame, Math.min(p.frames - 1, frame + Math.max(...Object.values(clip.tracks).flatMap(t => t!.map(k => k.frame))) - clip.start)) }
  })
}

/**
 * Cambia el pivote sin que la capa se mueva en pantalla: la posición (que es la del pivote)
 * se corrige en el valor fijo y en cada clave de posición.
 */
export function setPivot(p: Project, id: string, u: number, v: number): Project {
  return mapEl(p, id, e => {
    const [u0, v0] = e.pivot ?? [0, 0]
    if (u === u0 && v === v0) return e
    const shift = (f: number | null): [number, number] => {
      const q = f === null ? { ...e.base, sx: e.base.sx ?? 1, sy: e.base.sy ?? 1 } : propsAt(e, f)
      const [fx, fy] = flipOf(e, q)
      const ox = (u - u0) * q.w * fx, oy = (v - v0) * q.h * fy
      const r = (q.rotation * Math.PI) / 180
      return [ox * Math.cos(r) - oy * Math.sin(r), ox * Math.sin(r) + oy * Math.cos(r)]
    }
    const tracks = { ...e.tracks }
    if (tracks.x) tracks.x = tracks.x.map(k => ({ ...k, value: Number(k.value) + shift(k.frame)[0] }))
    if (tracks.y) tracks.y = tracks.y.map(k => ({ ...k, value: Number(k.value) + shift(k.frame)[1] }))
    const [bx, by] = shift(null)
    return { ...e, pivot: u || v ? [u, v] : undefined, tracks, base: { ...e.base, x: e.base.x + bx, y: e.base.y + by } }
  })
}
