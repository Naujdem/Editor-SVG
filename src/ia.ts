/** «Proponer dibujo»: manda una foto a la función ia-dibujo y convierte la respuesta en trazos del editor. */
import { centerOf, newElement, propsAt } from './anim'
import { groupEls, removeTree } from './edit'
import type { El, Project } from './types'

export interface Ajustes { url: string; clave: string }
export type Detalle = 'simple' | 'medio' | 'detallado'
export interface Figura { nombre?: string; d?: string; relleno?: string; borde?: string; grosor?: number }

const KEY = 'editor-animaciones:ia'
/** La función vive en el Supabase de Biotaxo dex. */
const URL_FUNCION = 'https://amybwsnzxmfdvaomkopm.supabase.co/functions/v1/ia-dibujo'
export function leerAjustes(): Ajustes {
  try { return { url: URL_FUNCION, clave: '', ...JSON.parse(localStorage.getItem(KEY) || '{}') } } catch { return { url: URL_FUNCION, clave: '' } }
}
export function guardarAjustes(a: Ajustes) {
  try { localStorage.setItem(KEY, JSON.stringify(a)) } catch { /* sin almacenamiento */ }
}

/** La imagen (data:) de una capa de foto, o null si la capa no es una foto. */
export function fotoDe(el: El | undefined): string | null {
  if (el?.type !== 'svg') return null
  return el.svg?.match(/^<image href="(data:image\/[^"]+)"/)?.[1] ?? null
}

/** Reduce la foto antes de enviarla: gasta menos y sube más rápido. */
async function reducir(data: string): Promise<string> {
  const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('No se pudo leer la foto.')); i.src = data })
  const k = Math.min(1, 1024 / Math.max(img.naturalWidth, img.naturalHeight))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k))
  const g = c.getContext('2d')!
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height)
  g.drawImage(img, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.85).split(',')[1]
}

export async function pedirDibujo(a: Ajustes, foto: string, detalle: Detalle, indicaciones: string, signal: AbortSignal): Promise<Figura[]> {
  const imagen = await reducir(foto)
  let res: Response
  try {
    res = await fetch(a.url.trim(), {
      method: 'POST', signal,
      headers: { 'content-type': 'application/json', 'x-editor-clave': a.clave },
      body: JSON.stringify({ imagen, tipo: 'image/jpeg', detalle, indicaciones }),
    })
  } catch (e) {
    if (signal.aborted) throw e
    throw new Error('No se pudo conectar. Revise la dirección de la función y su internet.')
  }
  const data = await res.json().catch(() => null)
  if (!data?.ok) throw new Error(data?.mensaje || data?.message || `La función respondió con error ${res.status}.`)
  return data.figuras as Figura[]
}

type Pt = [number, number]
type Seg = { c: 'M' | 'L' | 'C' | 'Q' | 'Z'; p: Pt[] }

/** Lee un trazo SVG y lo deja solo con M L C Q Z absolutos, que son los que se editan con nodos. */
export function leerTrazo(d: string): Seg[] {
  const tok = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) ?? []
  const out: Seg[] = []
  let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0
  let prevC: Pt | null = null, prevQ: Pt | null = null
  const num = () => { const n = Number(tok[i++]); if (!Number.isFinite(n)) throw new Error('trazo inválido'); return n }
  while (i < tok.length) {
    if (/^[a-zA-Z]$/.test(tok[i])) cmd = tok[i++]
    const C = cmd.toUpperCase(), rel = cmd !== C
    const pt = (): Pt => { const a = num(), b = num(); return rel ? [x + a, y + b] : [a, b] }
    let c2: Pt | null = null, q1: Pt | null = null
    if (C === 'Z') { out.push({ c: 'Z', p: [] }); x = sx; y = sy; cmd = '' }
    else if (C === 'M') { const p = pt(); out.push({ c: 'M', p: [p] }); [x, y] = p; sx = x; sy = y; cmd = rel ? 'l' : 'L' }
    else if (C === 'L') { const p = pt(); out.push({ c: 'L', p: [p] }); [x, y] = p }
    else if (C === 'H') { x = num() + (rel ? x : 0); out.push({ c: 'L', p: [[x, y]] }) }
    else if (C === 'V') { y = num() + (rel ? y : 0); out.push({ c: 'L', p: [[x, y]] }) }
    else if (C === 'C' || C === 'S') {
      const a: Pt = C === 'C' ? pt() : prevC ? [2 * x - prevC[0], 2 * y - prevC[1]] : [x, y]
      const b = pt(), p = pt()
      out.push({ c: 'C', p: [a, b, p] }); c2 = b; [x, y] = p
    } else if (C === 'Q' || C === 'T') {
      const a: Pt = C === 'Q' ? pt() : prevQ ? [2 * x - prevQ[0], 2 * y - prevQ[1]] : [x, y]
      const p = pt()
      out.push({ c: 'Q', p: [a, p] }); q1 = a; [x, y] = p
    } else if (C === 'A') {
      // Los arcos no se piden; si llega uno queda como recta hasta su final
      i += 5; const p = pt(); out.push({ c: 'L', p: [p] }); [x, y] = p
    } else throw new Error('trazo inválido')
    prevC = c2; prevQ = q1
  }
  if (out[0]?.c !== 'M') throw new Error('trazo inválido')
  return out
}

const COLOR = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i
const r1 = (n: number) => Math.round(n * 10) / 10

/** Convierte las figuras (coordenadas 0–1000 sobre la foto) en capas de trazo colocadas encima de ella. */
export function figurasACapas(project: Project, foto: El, figuras: Figura[], frame: number): El[] {
  const q = propsAt(foto, frame)
  const [cx, cy] = centerOf(foto, q)
  const giro = (q.rotation * Math.PI) / 180
  const mx = (foto.flipX ? -1 : 1) * Math.sign(q.sx ?? 1) || 1
  const my = (foto.flipY ? -1 : 1) * Math.sign(q.sy ?? 1) || 1
  const capas: El[] = []
  for (const f of figuras) {
    let segs: Seg[]
    try { segs = leerTrazo(String(f.d ?? '')) } catch { continue }
    const local = segs.map(s => ({ c: s.c, p: s.p.map(([x, y]): Pt => [(x / 1000 - 0.5) * q.w * mx, (y / 1000 - 0.5) * q.h * my]) }))
    const pts = local.flatMap(s => s.p)
    if (pts.length < 2) continue
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1])
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
    const bx = (x0 + x1) / 2, by = (y0 + y1) / 2
    const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0)
    const d = local.map(s => s.c + s.p.map(([x, y]) => `${r1(x - bx)} ${r1(y - by)}`).join(' ')).join(' ')
    const sinRelleno = !COLOR.test(f.relleno ?? '')
    const borde = COLOR.test(f.borde ?? '') ? f.borde! : null
    const el = newElement('path', project, { name: String(f.nombre || `Parte ${capas.length + 1}`).slice(0, 60), d, ow: w, oh: h, noFill: sinRelleno, parent: foto.parent }, {
      x: cx + bx * Math.cos(giro) - by * Math.sin(giro),
      y: cy + bx * Math.sin(giro) + by * Math.cos(giro),
      w, h, rotation: q.rotation,
      fill: sinRelleno ? '#ffffff' : f.relleno!,
      stroke: borde ?? (sinRelleno ? '#0f172a' : f.relleno!),
      strokeWidth: borde || sinRelleno ? Math.min(12, Math.max(1, Number(f.grosor) || 3)) : 0,
    })
    el.inFrame = foto.inFrame; el.outFrame = foto.outFrame
    capas.push(el)
  }
  return capas
}

/** Pone la propuesta encima de la foto, que queda tenue y bloqueada mientras se revisa. */
export function ponerPropuesta(p: Project, fotoId: string, capas: El[]): Project {
  const foto = p.elements.find(e => e.id === fotoId)!
  const i = p.elements.indexOf(foto) + 1
  const tenue: El = { ...foto, locked: true, base: { ...foto.base, opacity: foto.base.opacity * 0.45 } }
  return {
    ...p,
    elements: [...p.elements.slice(0, i - 1), tenue, ...capas, ...p.elements.slice(i)],
    propuesta: { ids: capas.map(c => c.id), foto: fotoId, opacidad: foto.base.opacity, bloqueada: foto.locked },
  }
}

const devolverFoto = (p: Project, visible: boolean): Project => {
  const r = p.propuesta!
  return {
    ...p, propuesta: undefined,
    elements: p.elements.map(e => (e.id === r.foto ? { ...e, visible: visible && e.visible, locked: r.bloqueada, base: { ...e.base, opacity: r.opacidad } } : e)),
  }
}

/** Acepta: la foto se oculta y las figuras quedan en un grupo. */
export function aceptarPropuesta(p: Project, frame: number): { project: Project; grupo: string | null } {
  if (!p.propuesta) return { project: p, grupo: null }
  const ids = p.propuesta.ids.filter(id => p.elements.some(e => e.id === id))
  const nombre = p.elements.find(e => e.id === p.propuesta!.foto)?.name
  const limpio = devolverFoto(p, ids.length === 0)
  const g = ids.length > 1 ? groupEls(limpio, ids, frame) : null
  if (!g) return { project: limpio, grupo: ids[0] ?? null }
  return { project: { ...g.project, elements: g.project.elements.map(e => (e.id === g.groupId ? { ...e, name: `Dibujo de ${nombre ?? 'la foto'}` } : e)) }, grupo: g.groupId }
}

export function descartarPropuesta(p: Project): Project {
  if (!p.propuesta) return p
  let np = devolverFoto(p, true)
  for (const id of p.propuesta.ids) if (np.elements.some(e => e.id === id)) np = removeTree(np, [id])
  return np
}
