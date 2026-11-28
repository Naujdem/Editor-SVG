import { propsAt, setKeyframe } from './anim'
import type { AnimProp, El, Project } from './types'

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
        tracks[k] = setKeyframe(setKeyframe(undefined, e.inFrame, cur[k]), frame, v)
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
      } else tracks[k] = setKeyframe(tracks[k], frame, cur[k])
    }
    // Al quitar la última clave, el valor fijo queda como estaba en ese cuadro
    const base = { ...e.base }
    if (allHave) for (const k of props) if (!tracks[k]) (base as Record<string, number | string>)[k] = cur[k]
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
    else { delete tracks[k]; (base as Record<string, number | string>)[k] = cur[k] }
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
    elements: p.elements.map(e => ({
      ...e, inFrame: f(e.inFrame), outFrame: f(e.outFrame + 1) - 1,
      tracks: Object.fromEntries(Object.entries(e.tracks).map(([k, t]) => [k, t!.map(kf => ({ ...kf, frame: f(kf.frame) }))])),
    })),
  }
}
