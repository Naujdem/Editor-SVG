import { newElement } from './anim'
import type { Base, El, Keyframe, Project } from './types'

type Kf = [number, number | string, Keyframe['ease']?]
const track = (list: Kf[], last: number): Keyframe[] =>
  list.filter(([f]) => f <= last).map(([frame, value, ease]) => ({ frame: Math.round(frame), value, ease: ease ?? 'easeInOut' }))

/** Crea un grupo en el centro del lienzo con sus partes (posiciones relativas al centro). */
function build(p: Project, name: string, w: number, h: number, parts: (gid: string) => El[]): El[] {
  const g = newElement('group', p, { name, ow: w, oh: h }, { x: p.width / 2, y: p.height / 2, w, h, strokeWidth: 0 })
  const kids = parts(g.id).map(k => ({ ...k, parent: k.parent ?? g.id }))
  return [...kids, g]
}

function part(p: Project, type: El['type'], name: string, base: Partial<Base>, extra: Partial<El> = {}): El {
  return newElement(type, p, { name, ...extra }, { x: 0, y: 0, ...base })
}

export const TEMPLATES: { id: string; nombre: string; make: (p: Project) => El[] }[] = [
  {
    id: 'atomo', nombre: 'Átomo con electrones',
    make: p => {
      const last = p.frames - 1, per = Math.round(p.fps * 1.6)
      return build(p, 'Átomo', 400, 400, gid => {
        const out: El[] = [part(p, 'ellipse', 'Núcleo', { w: 70, h: 70, fill: '#ef4444', stroke: '#7f1d1d', strokeWidth: 4 })]
        // Un latido suave del núcleo
        out[0].tracks = { w: track(Array.from({ length: Math.ceil(last / p.fps) + 1 }, (_, i) => [i * p.fps, i % 2 ? 78 : 70] as Kf), last) }
        out[0].tracks.h = out[0].tracks.w
        ;[0, 60, 120].forEach((rot, i) => {
          const orbit = part(p, 'ellipse', `Órbita ${i + 1}`, { w: 380, h: 130, rotation: rot, fill: '#ffffff', stroke: '#64748b', strokeWidth: 2 }, { noFill: true })
          const og = part(p, 'group', `Electrón ${i + 1} (giro)`, { w: 380, h: 130, rotation: rot, strokeWidth: 0 }, { ow: 380, oh: 130 })
          const e = part(p, 'ellipse', `Electrón ${i + 1}`, { w: 22, h: 22, fill: '#38bdf8', stroke: '#0c4a6e', strokeWidth: 3 }, { parent: og.id, curve: true })
          const xs: Kf[] = [], ys: Kf[] = []
          const shift = i * 0.33
          for (let f = 0; f <= last + per / 8; f += per / 8) {
            const a = ((f / per + shift) * Math.PI * 2)
            xs.push([f, Math.round(190 * Math.cos(a)), 'linear']); ys.push([f, Math.round(65 * Math.sin(a)), 'linear'])
          }
          e.tracks = { x: track(xs, last), y: track(ys, last) }
          out.push(orbit, e, og)
          og.parent = gid
        })
        return out
      })
    },
  },
  {
    id: 'celula', nombre: 'Célula que se divide',
    make: p => {
      const F = p.fps, last = p.frames - 1
      const a = Math.min(last, F), b = Math.min(last, F * 3)
      return build(p, 'Célula dividiéndose', 520, 260, () => {
        const mk = (name: string, side: number) => {
          const c = part(p, 'ellipse', name, { w: 240, h: 240, fill: '#fbcfe8', stroke: '#be185d', strokeWidth: 5 })
          c.tracks = { x: track([[a, 0], [b, side * 130]], last), w: track([[a, 240], [b, 220]], last), h: track([[a, 240], [b, 220]], last) }
          const n = part(p, 'ellipse', 'Núcleo ' + name.split(' ').pop(), { w: 80, h: 80, fill: '#c4b5fd', stroke: '#5b21b6', strokeWidth: 4 })
          n.tracks = { x: track([[a, 0], [b, side * 130]], last), w: track([[0, 80], [a * 0.5, 95], [a, 70], [b, 80]], last), h: track([[0, 80], [a * 0.5, 95], [a, 70], [b, 80]], last) }
          return [c, n]
        }
        const [c1, n1] = mk('Célula hija 1', -1), [c2, n2] = mk('Célula hija 2', 1)
        // El «puente» que se estrangula entre las dos
        const bridge = part(p, 'rect', 'Puente (citocinesis)', { w: 60, h: 200, fill: '#fbcfe8', stroke: '#fbcfe8', strokeWidth: 0 })
        bridge.tracks = { h: track([[a, 200], [b, 0]], last), w: track([[a, 60], [b, 200]], last), opacity: track([[b * 0.9, 1], [b, 0]], last) }
        return [c1, c2, bridge, n1, n2]
      })
    },
  },
  {
    id: 'agua', nombre: 'Molécula de agua que vibra',
    make: p => {
      const last = p.frames - 1, st = Math.max(2, Math.round(p.fps / 8))
      const els = build(p, 'Molécula de agua (H₂O)', 300, 220, () => {
        const ang = (dx: number, dy: number) => (Math.atan2(dy, dx) * 180) / Math.PI
        const bond = (name: string, hx: number, hy: number) => part(p, 'line', name, { x: hx / 2, y: hy / 2, w: Math.hypot(hx, hy), h: 20, rotation: ang(hx, hy), stroke: '#475569', strokeWidth: 10 })
        const o = part(p, 'ellipse', 'Oxígeno', { w: 110, h: 110, fill: '#ef4444', stroke: '#7f1d1d', strokeWidth: 4, y: -20 })
        const h1 = part(p, 'ellipse', 'Hidrógeno 1', { w: 64, h: 64, fill: '#f8fafc', stroke: '#334155', strokeWidth: 4, x: -95, y: 55 })
        const h2 = part(p, 'ellipse', 'Hidrógeno 2', { w: 64, h: 64, fill: '#f8fafc', stroke: '#334155', strokeWidth: 4, x: 95, y: 55 })
        // Los hidrógenos se acercan y alejan (vibración de enlace)
        const vib = (base: number, d: number): Kf[] => Array.from({ length: Math.ceil(last / st) + 1 }, (_, i) => [i * st, base + (i % 2 ? d : 0), 'easeInOut'])
        h1.tracks = { x: track(vib(-95, -10), last), y: track(vib(55, 6), last) }
        h2.tracks = { x: track(vib(95, 10), last), y: track(vib(55, 6), last) }
        return [bond('Enlace 1', -95, 75), bond('Enlace 2', 95, 75), o, h1, h2]
      })
      // El conjunto se balancea un poco
      const g = els[els.length - 1]
      g.tracks = { rotation: track(Array.from({ length: Math.ceil(last / (st * 3)) + 1 }, (_, i) => [i * st * 3, i % 2 ? 6 : -6] as Kf), last) }
      return els
    },
  },
  {
    id: 'flecha', nombre: 'Flecha que se dibuja con rótulo',
    make: p => {
      const F = p.fps, last = p.frames - 1
      return build(p, 'Flecha con rótulo', 460, 160, () => {
        const ar = part(p, 'line', 'Flecha', { w: 420, h: 20, y: 30, stroke: '#0f172a', strokeWidth: 8 }, { arrow: true })
        ar.tracks = { draw: track([[0, 0], [Math.min(last, F), 1]], last) }
        const t = part(p, 'text', 'Rótulo', { y: -35, w: 300, h: 64, fill: '#0f172a', strokeWidth: 0 }, { text: 'Escriba aquí', fontSize: 48, fontWeight: 700, ow: 48 * 0.6 * 11, oh: 48 * 1.2 })
        t.base.w = t.ow!; t.base.h = t.oh!
        t.inFrame = Math.min(last, Math.round(F * 0.8))
        t.tracks = { draw: track([[t.inFrame, 0], [Math.min(last, t.inFrame + F), 1]], last) }
        return [ar, t]
      })
    },
  },
]
