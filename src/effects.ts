import { propsAt, setKeyframe } from './anim'
import type { AnimProp, Ease, El, Keyframe, Project } from './types'

type Key = [number, number | string, Ease?] // [fracción del tiempo 0–1, valor, curva]
type Recipe = (c: ReturnType<typeof propsAt>, p: Project, el: El) => Partial<Record<AnimProp, Key[]>>

export const EFFECTS: { id: string; label: string; grupo: string; make: Recipe; only?: El['type'][] }[] = [
  { id: 'fadein', label: 'Aparecer (desvanecido)', grupo: 'Entrar', make: c => ({ opacity: [[0, 0, 'easeOut'], [1, c.opacity]] }) },
  { id: 'pop', label: 'Aparecer creciendo', grupo: 'Entrar', make: c => ({
    w: [[0, 0, 'easeOut'], [0.7, c.w * 1.12, 'easeInOut'], [1, c.w]],
    h: [[0, 0, 'easeOut'], [0.7, c.h * 1.12, 'easeInOut'], [1, c.h]],
    opacity: [[0, 0, 'easeOut'], [0.3, c.opacity]],
  }) },
  { id: 'inleft', label: 'Entrar desde la izquierda', grupo: 'Entrar', make: (c, p) => ({ x: [[0, c.x - p.width * 0.6, 'easeOut'], [1, c.x]], opacity: [[0, 0, 'easeOut'], [0.4, c.opacity]] }) },
  { id: 'inright', label: 'Entrar desde la derecha', grupo: 'Entrar', make: (c, p) => ({ x: [[0, c.x + p.width * 0.6, 'easeOut'], [1, c.x]], opacity: [[0, 0, 'easeOut'], [0.4, c.opacity]] }) },
  { id: 'intop', label: 'Caer desde arriba', grupo: 'Entrar', make: (c, p) => ({ y: [[0, c.y - p.height * 0.7, 'easeIn'], [0.75, c.y, 'easeOut'], [0.88, c.y - 40, 'easeIn'], [1, c.y]] }) },
  { id: 'inbottom', label: 'Subir desde abajo', grupo: 'Entrar', make: (c, p) => ({ y: [[0, c.y + p.height * 0.6, 'easeOut'], [1, c.y]], opacity: [[0, 0, 'easeOut'], [0.4, c.opacity]] }) },
  { id: 'draw', label: 'Dibujarse / escribirse', grupo: 'Entrar', make: () => ({ draw: [[0, 0, 'easeInOut'], [1, 1]] }), only: ['rect', 'ellipse', 'polygon', 'line', 'path', 'text'] },

  { id: 'pulse', label: 'Latir', grupo: 'Destacar', make: c => ({
    w: [[0, c.w], [0.25, c.w * 1.15], [0.5, c.w], [0.75, c.w * 1.15], [1, c.w]],
    h: [[0, c.h], [0.25, c.h * 1.15], [0.5, c.h], [0.75, c.h * 1.15], [1, c.h]],
  }) },
  { id: 'bounce', label: 'Rebotar', grupo: 'Destacar', make: c => ({ y: [[0, c.y, 'easeOut'], [0.3, c.y - 120, 'easeIn'], [0.6, c.y, 'easeOut'], [0.8, c.y - 45, 'easeIn'], [1, c.y]] }) },
  { id: 'shake', label: 'Sacudir', grupo: 'Destacar', make: c => ({ x: [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9, 1].map((t, i) => [t, i === 0 || i === 7 ? c.x : c.x + (i % 2 ? 18 : -18), 'linear'] as Key) }) },
  { id: 'wobble', label: 'Balancearse', grupo: 'Destacar', make: c => ({ rotation: [[0, c.rotation], [0.25, c.rotation + 12], [0.5, c.rotation - 10], [0.75, c.rotation + 6], [1, c.rotation]] }) },
  { id: 'spin', label: 'Girar una vuelta', grupo: 'Destacar', make: c => ({ rotation: [[0, c.rotation], [1, c.rotation + 360]] }) },
  { id: 'blink', label: 'Parpadear', grupo: 'Destacar', make: c => ({ opacity: [[0, c.opacity, 'hold'], [0.2, 0.15, 'hold'], [0.4, c.opacity, 'hold'], [0.6, 0.15, 'hold'], [0.8, c.opacity]] }) },

  { id: 'fadeout', label: 'Desaparecer (desvanecido)', grupo: 'Salir', make: c => ({ opacity: [[0, c.opacity, 'easeIn'], [1, 0]] }) },
  { id: 'shrink', label: 'Desaparecer encogiendo', grupo: 'Salir', make: c => ({
    w: [[0, c.w, 'easeInOut'], [0.3, c.w * 1.1, 'easeIn'], [1, 0]],
    h: [[0, c.h, 'easeInOut'], [0.3, c.h * 1.1, 'easeIn'], [1, 0]],
  }) },
  { id: 'outleft', label: 'Salir por la izquierda', grupo: 'Salir', make: (c, p) => ({ x: [[0, c.x, 'easeIn'], [1, c.x - p.width * 0.6]], opacity: [[0.6, c.opacity, 'easeIn'], [1, 0]] }) },
  { id: 'outright', label: 'Salir por la derecha', grupo: 'Salir', make: (c, p) => ({ x: [[0, c.x, 'easeIn'], [1, c.x + p.width * 0.6]], opacity: [[0.6, c.opacity, 'easeIn'], [1, 0]] }) },
]

/** Aplica un efecto a la capa desde `start` durante `dur` cuadros. */
export function applyEffect(p: Project, id: string, effectId: string, start: number, dur: number): Project {
  const fx = EFFECTS.find(e => e.id === effectId)!
  return {
    ...p,
    elements: p.elements.map(el0 => {
      if (el0.id !== id) return el0
      if (fx.only && !fx.only.includes(el0.type)) return el0
      const end0 = Math.min(p.frames - 1, start + dur)
      // Al entrar, la capa aparece cuando empieza el efecto; al salir, desaparece cuando termina
      const el = fx.grupo === 'Entrar' ? { ...el0, inFrame: Math.max(el0.inFrame, Math.min(start, el0.outFrame)) }
        : fx.grupo === 'Salir' ? { ...el0, outFrame: end0 } : el0
      const c = propsAt(el, start)
      const recipe = fx.make(c, p, el)
      const tracks = { ...el.tracks }
      for (const [k, keys] of Object.entries(recipe) as [AnimProp, Key[]][]) {
        const end = start + dur
        // Se quitan las claves que este efecto pisa y se escriben las nuevas
        let list: Keyframe[] = (tracks[k] ?? []).filter(kf => kf.frame < start || kf.frame > end)
        if (!tracks[k]?.length && start > el.inFrame) list = setKeyframe(list, el.inFrame, c[k] ?? 0)
        for (const [t, v, ease] of keys) {
          const f = Math.min(p.frames - 1, Math.round(start + t * dur))
          list = setKeyframe(list, f, v)
          list = list.map(kf => (kf.frame === f ? { ...kf, ease: ease ?? 'easeInOut' } : kf))
        }
        tracks[k] = list
      }
      return { ...el, tracks, outFrame: fx.grupo === 'Salir' ? end0 : Math.max(el.outFrame, end0) }
    }),
  }
}
