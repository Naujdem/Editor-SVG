import { useEffect, useMemo, useRef, useState } from 'react'
import { ancestorTransform, ancestors, cameraOf, cameraTransform, centerOf, elementSVG, flipOf, newElement, ownTransform, propsAt, setKeyframe, toLocal } from './anim'
import { applyProps, mapEl, setPivot } from './edit'
import type { El, Project } from './types'

export type Tool = 'select' | 'rect' | 'ellipse' | 'polygon' | 'line' | 'arrow' | 'pen' | 'text'

interface Props {
  project: Project
  frame: number
  selected: string | null
  selection: string[]
  setSelection: (ids: string[]) => void
  tool: Tool
  autoKey: boolean
  onion: boolean
  style: { fill: string; stroke: string; strokeWidth: number }
  setSelected: (id: string | null) => void
  setTool: (t: Tool) => void
  checkpoint: () => void
  live: (p: Project) => void
  /** Video de la pista de audio, para verlo detrás como referencia (no se exporta). */
  refVideo: { url: string; offset: number } | null
  playing: boolean
}

type Drag =
  | { kind: 'move'; items: { id: string; dx: number; dy: number }[]; started?: boolean }
  | { kind: 'band'; x0: number; y0: number; add: string[] }
  | { kind: 'resize'; id: string; cx: number; cy: number; started?: boolean }
  | { kind: 'pivot'; id: string; started?: boolean }
  | { kind: 'pathkey'; id: string; f: number; started?: boolean }
  | { kind: 'node'; id: string; i: number; started?: boolean }
  | { kind: 'rotate'; id: string; started?: boolean }
  | { kind: 'create'; id: string; x0: number; y0: number }
  | { kind: 'pen'; pts: [number, number][] }

const imgCache = new Map<string, string>()
function lightImages(svg: string): string {
  if (!svg.includes('href="data:')) return svg
  return svg.replace(/href="(data:[^"]{2000,})"/g, (m, d: string) => {
    if (!d.slice(0, 60).includes(';base64,')) return m
    let u = imgCache.get(d)
    if (!u) {
      const [head, b64] = d.split(',')
      const bin = atob(b64)
      const arr = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i)
      u = URL.createObjectURL(new Blob([arr], { type: head.slice(5).split(';')[0] }))
      imgCache.set(d, u)
    }
    return `href="${u}"`
  })
}

/** Pares de números del trazo (solo comandos absolutos M L Q C T S Z, que son los del lápiz y las transformaciones). */
export function nodesOf(d: string): [number, number][] | null {
  if (!/^[\sMLQCTSZ\d.,eE-]+$/.test(d)) return null
  const nums = d.match(/-?\d*\.?\d+(?:e-?\d+)?/gi)?.map(Number) ?? []
  const out: [number, number][] = []
  for (let i = 0; i + 1 < nums.length; i += 2) out.push([nums[i], nums[i + 1]])
  return out
}
function setNode(d: string, i: number, x: number, y: number): string {
  let k = -1
  return d.replace(/-?\d*\.?\d+(?:e-?\d+)?/gi, m => { k++; return k === i * 2 ? String(Math.round(x * 10) / 10) : k === i * 2 + 1 ? String(Math.round(y * 10) / 10) : m })
}

function smoothPath(pts: [number, number][]): string {
  if (pts.length < 3) return `M${pts.map(p => p.join(' ')).join(' L')}`
  let d = `M${pts[0][0]} ${pts[0][1]}`
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2
    d += ` Q${pts[i][0]} ${pts[i][1]} ${mx.toFixed(1)} ${my.toFixed(1)}`
  }
  const l = pts[pts.length - 1]
  return d + ` L${l[0]} ${l[1]}`
}

/** Reduce puntos del lápiz que están muy juntos. */
function thin(pts: [number, number][], minDist: number) {
  const out = [pts[0]]
  for (const p of pts.slice(1)) {
    const q = out[out.length - 1]
    if (Math.hypot(p[0] - q[0], p[1] - q[1]) >= minDist) out.push(p)
  }
  if (out[out.length - 1] !== pts[pts.length - 1]) out.push(pts[pts.length - 1])
  return out
}

export default function Stage(props: Props) {
  const { project, frame, selected, selection, setSelection, tool, autoKey, onion, style, setSelected, setTool, checkpoint, live } = props
  const [band, setBand] = useState<[number, number, number, number] | null>(null)
  const [showPath, setShowPath] = useState(true)
  const [camView, setCamView] = useState(false)
  const [nodeEdit, setNodeEdit] = useState(false)
  // Al revisar un dibujo de la IA los nodos quedan a la vista
  const revisando = !!project.propuesta
  useEffect(() => { setNodeEdit(revisando) }, [revisando])
  const [showRef, setShowRef] = useState(true)
  const videoRef = useRef<HTMLVideoElement>(null)
  const refOn = !!props.refVideo && showRef
  // Mantener el video al mismo tiempo que la animación
  useEffect(() => {
    const v = videoRef.current
    if (!v || !refOn) return
    const t = (frame - props.refVideo!.offset) / project.fps
    if (t < 0 || (v.duration && t > v.duration)) { v.pause(); v.style.opacity = '0'; return }
    v.style.opacity = '1'
    if (props.playing) {
      if (v.paused) { v.currentTime = t; v.play().catch(() => {}) }
      else if (Math.abs(v.currentTime - t) > 0.2) v.currentTime = t
    } else {
      if (!v.paused) v.pause()
      if (Math.abs(v.currentTime - t) > 0.5 / project.fps) v.currentTime = t
    }
  }, [frame, props.playing, refOn, props.refVideo, project.fps])
  const worldRef = useRef<SVGGElement>(null)
  const cam = cameraOf(project)
  const viewCam = camView && !!cam
  const svgRef = useRef<SVGSVGElement>(null)
  const drag = useRef<Drag | null>(null)
  const lastDown = useRef<{ id: string; t: number } | null>(null)
  const projRef = useRef(project)
  projRef.current = project
  const [penPreview, setPenPreview] = useState<string | null>(null)
  const [zoom, setZoom] = useState<number | 'fit'>('fit')
  const wrapRef = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ w: 800, h: 450 })

  useEffect(() => {
    const el = wrapRef.current!
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const fit = Math.min((box.w - 40) / project.width, (box.h - 40) / project.height)
  const scale = zoom === 'fit' ? fit : zoom
  const camScale = viewCam ? project.width / Math.max(1, propsAt(cam!, frame).w) : 1
  const ui = 1 / (scale * camScale) // tamaño de los controles independiente del zoom

  const groupScale = (el: El) => ancestors(el, project.elements).reduce((k, g) => {
    const q = propsAt(g, frame)
    return k * Math.max(0.01, (q.w / (g.ow || q.w) + q.h / (g.oh || q.h)) / 2)
  }, 1)
  const roots = project.elements.filter(e => !e.parent && !(viewCam && e.type === 'camera'))
  const scene = useMemo(() => {
    let s = ''
    if (onion) {
      for (const [f, color] of [[frame - 2, '#f43f5e'], [frame - 1, '#f43f5e'], [frame + 1, '#22c55e'], [frame + 2, '#22c55e']] as const) {
        if (f < 0 || f >= project.frames) continue
        const o = Math.abs(f - frame) === 1 ? 0.25 : 0.12
        s += `<g opacity="${o}" pointer-events="none" data-tint="${color}">${roots.map(e => elementSVG(e, f, project.elements)).join('')}</g>`
      }
    }
    // Una capa de recorte no se ve; si está seleccionada se muestra tenue para poder moverla
    const sm = project.elements.find(e => e.id === selected && e.asMask)
    const ghost = sm ? `<g transform="${ancestorTransform(sm, project.elements, frame)}" opacity="0.35" style="outline:none">${elementSVG(sm, frame, project.elements, true)}</g>` : ''
    // Las fotos van como enlaces cortos: así no se vuelven a leer en cada cuadro
    return lightImages(s + roots.map(e => elementSVG(e, frame, project.elements)).join('') + ghost)
  }, [project.elements, project.frames, frame, onion, viewCam, selected]) // eslint-disable-line react-hooks/exhaustive-deps

  const pt = (e: React.PointerEvent | PointerEvent) => {
    const m = (worldRef.current ?? svgRef.current!).getScreenCTM()!.inverse()
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m)
    return [p.x, p.y] as [number, number]
  }

  const selEl = project.elements.find(e => e.id === selected) ?? null
  const selProps = selEl ? propsAt(selEl, frame) : null
  const selVisible = selEl && frame >= selEl.inFrame && frame <= selEl.outFrame && selEl.visible

  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    const [x, y] = pt(e)
    const target = e.target as Element
    const handle = target.getAttribute('data-handle')
    const p = projRef.current
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)

    if (handle?.startsWith('nd:') && selEl) {
      drag.current = { kind: 'node', id: selEl.id, i: Number(handle.slice(3)) }
      return
    }
    if (handle?.startsWith('pk:') && selEl) {
      drag.current = { kind: 'pathkey', id: selEl.id, f: Number(handle.slice(3)) }
      return
    }
    if (handle && selEl) {
      if (handle === 'pivot') { drag.current = { kind: 'pivot', id: selEl.id }; return }
      const [, hx, hy] = handle.split(':').map(Number)
      drag.current = handle === 'rot' ? { kind: 'rotate', id: selEl.id } : { kind: 'resize', id: selEl.id, cx: hx || 1, cy: hy || 1 }
      return
    }
    if (tool === 'select') {
      const hit = target.closest('[data-id]')?.getAttribute('data-id') ?? null
      const inner = p.elements.find(x => x.id === hit)
      if (!inner) {
        if (!e.shiftKey) setSelected(null)
        drag.current = { kind: 'band', x0: x, y0: y, add: e.shiftKey ? selection : [] }
        return
      }
      // Se elige el nivel: dentro del grupo en que ya se está trabajando, o el grupo de más afuera
      const chain = [...ancestors(inner, p.elements), inner]
      const curSel = p.elements.find(q => q.id === selected)
      let el = e.altKey ? inner : (chain.find(c => curSel && c.parent === curSel.parent && c.parent) ?? chain[0])
      // Doble clic (dos toques seguidos sobre lo mismo): entrar un nivel al grupo
      const now = performance.now()
      const dbl = lastDown.current && lastDown.current.id === inner.id && now - lastDown.current.t < 400
      lastDown.current = { id: inner.id, t: now }
      if (dbl && curSel) el = chain.find(c => c.parent === curSel.id) ?? el
      let ids: string[]
      if (e.shiftKey) ids = selection.includes(el.id) ? selection.filter(i => i !== el.id) : [...selection, el.id]
      else ids = selection.includes(el.id) ? [...selection.filter(i => i !== el.id), el.id] : [el.id]
      setSelection(ids)
      const movers = p.elements.filter(q => ids.includes(q.id) && !q.locked)
      if (!movers.length || !ids.includes(el.id)) return
      drag.current = {
        kind: 'move',
        items: movers.map(m => { const [lx, ly] = toLocal(m, p.elements, frame, x, y); const c = propsAt(m, frame); return { id: m.id, dx: lx - c.x, dy: ly - c.y } }),
      }
      return
    }
    if (tool === 'pen') {
      drag.current = { kind: 'pen', pts: [[x, y]] }
      setPenPreview(`M${x} ${y}`)
      return
    }
    checkpoint()
    let el: El
    const baseStyle = { fill: style.fill, stroke: style.stroke, strokeWidth: style.strokeWidth, x, y, w: 1, h: 1 }
    if (tool === 'text') {
      const fs = 64
      el = newElement('text', p, { text: 'Texto', fontSize: fs, fontWeight: 600, ow: fs * 2.6, oh: fs * 1.2 }, { ...baseStyle, w: fs * 2.6, h: fs * 1.2, fill: style.stroke === 'none' ? '#0f172a' : style.stroke, strokeWidth: 0 })
      live({ ...p, elements: [...p.elements, el] })
      setSelected(el.id)
      setTool('select')
      setTimeout(() => (document.getElementById('prop-text') as HTMLTextAreaElement | null)?.select(), 50)
      return
    }
    if (tool === 'line' || tool === 'arrow') el = newElement('line', p, { arrow: tool === 'arrow', name: tool === 'arrow' ? `Flecha ${p.elements.length + 1}` : undefined }, { ...baseStyle, h: 20 })
    else el = newElement(tool, p, tool === 'polygon' ? { sides: 6 } : {}, baseStyle)
    live({ ...p, elements: [...p.elements, el] })
    setSelected(el.id)
    drag.current = { kind: 'create', id: el.id, x0: x, y0: y }
  }

  const onMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    let [x, y] = pt(e)
    const p = projRef.current
    if (d.kind === 'pen') {
      d.pts.push([x, y])
      setPenPreview(smoothPath(d.pts))
      return
    }
    if (d.kind === 'band') {
      setBand([Math.min(d.x0, x), Math.min(d.y0, y), Math.abs(x - d.x0), Math.abs(y - d.y0)])
      return
    }
    if (d.kind === 'move') {
      if (!d.started) { checkpoint(); d.started = true }
      let np = p
      for (const it of d.items) {
        const el = np.elements.find(q => q.id === it.id)
        if (!el) continue
        const cur = propsAt(el, frame)
        const [lx, ly] = toLocal(el, np.elements, frame, x, y)
        let nx = lx - it.dx, ny = ly - it.dy
        if (e.shiftKey) { if (Math.abs(nx - cur.x) > Math.abs(ny - cur.y)) ny = cur.y; else nx = cur.x }
        np = applyProps(np, it.id, { x: Math.round(nx), y: Math.round(ny) }, frame, autoKey)
      }
      live(np)
      return
    }
    if (d.kind === 'pivot') {
      const el = p.elements.find(q => q.id === d.id)
      if (!el) return
      if (!d.started) { checkpoint(); d.started = true }
      const c = propsAt(el, frame)
      let [lx, ly] = toLocal(el, p.elements, frame, x, y)
      const [ccx, ccy] = centerOf(el, c)
      lx -= ccx; ly -= ccy
      const r = (-c.rotation * Math.PI) / 180
      ;[lx, ly] = [lx * Math.cos(r) - ly * Math.sin(r), lx * Math.sin(r) + ly * Math.cos(r)]
      const [pfx, pfy] = flipOf(el, c)
      let u = lx / pfx / c.w, v = ly / pfy / c.h
      // Se pega a las esquinas, bordes y centro (como en DaVinci); Alt para soltarlo libre
      if (!e.altKey) { const snap = (t: number) => (Math.abs(t * 2 - Math.round(t * 2)) < 0.08 ? Math.round(t * 2) / 2 : t); u = snap(u); v = snap(v) }
      u = Math.round(Math.max(-2, Math.min(2, u)) * 1000) / 1000; v = Math.round(Math.max(-2, Math.min(2, v)) * 1000) / 1000
      live(setPivot(p, d.id, u, v))
      return
    }
    if (d.kind === 'node') {
      const el = p.elements.find(q => q.id === d.id)
      if (!el) return
      if (!d.started) { checkpoint(); d.started = true }
      const c = propsAt(el, frame)
      let [lx, ly] = toLocal(el, p.elements, frame, x, y)
      const [ccx, ccy] = centerOf(el, c)
      lx -= ccx; ly -= ccy
      const r = (-c.rotation * Math.PI) / 180
      ;[lx, ly] = [lx * Math.cos(r) - ly * Math.sin(r), lx * Math.sin(r) + ly * Math.cos(r)]
      const [nfx, nfy] = flipOf(el, c)
      lx /= nfx; ly /= nfy
      lx /= c.w / (el.ow || c.w); ly /= c.h / (el.oh || c.h)
      const nd = setNode(c.d ?? el.d ?? '', d.i, lx, ly)
      // Si la forma está animada, el cambio queda como clave en este cuadro
      live(mapEl(p, d.id, q => (q.tracks.d?.length ? { ...q, tracks: { ...q.tracks, d: setKeyframe(q.tracks.d, frame, nd) } } : { ...q, d: nd })))
      return
    }
    if (d.kind === 'pathkey') {
      const el = p.elements.find(q => q.id === d.id)
      if (!el) return
      if (!d.started) { checkpoint(); d.started = true }
      const [lx, ly] = toLocal(el, p.elements, frame, x, y)
      live(mapEl(p, d.id, q => {
        // Si solo una de las dos (x o y) estaba animada, la otra empieza con claves en los mismos cuadros
        const other = q.tracks.x ?? q.tracks.y ?? []
        const seed = (k: 'x' | 'y') => q.tracks[k] ?? other.map(kf => ({ ...kf, value: q.base[k] }))
        return { ...q, tracks: { ...q.tracks, x: setKeyframe(seed('x'), d.f, Math.round(lx)), y: setKeyframe(seed('y'), d.f, Math.round(ly)) } }
      }))
      return
    }
    const el = p.elements.find(q => q.id === d.id)
    if (!el) return
    const cur = propsAt(el, frame)
    if ((d.kind === 'rotate' || d.kind === 'resize') && !d.started) { checkpoint(); d.started = true }
    ;[x, y] = d.kind === 'create' ? [x, y] : toLocal(el, p.elements, frame, x, y)
    if (d.kind === 'rotate') {
      let a = (Math.atan2(y - cur.y, x - cur.x) * 180) / Math.PI + 90
      if (e.shiftKey) a = Math.round(a / 15) * 15
      // continuidad: no saltar de 179 a -179
      while (a - cur.rotation > 180) a -= 360
      while (a - cur.rotation < -180) a += 360
      live(applyProps(p, d.id, { rotation: Math.round(a * 10) / 10 }, frame, autoKey))
    } else if (d.kind === 'resize') {
      const r = (-cur.rotation * Math.PI) / 180
      const [rfx, rfy] = flipOf(el, cur)
      // Distancia al pivote, en el sentido del recuadro (sin giro ni espejo)
      const lx = ((x - cur.x) * Math.cos(r) - (y - cur.y) * Math.sin(r)) / rfx
      const ly = ((x - cur.x) * Math.sin(r) + (y - cur.y) * Math.cos(r)) / rfy
      const [pu, pv] = el.type === 'camera' ? [0, 0] : el.pivot ?? [0, 0]
      // La esquina arrastrada queda bajo el puntero; el pivote no se mueve
      const size = (l: number, corner: number, piv: number, curV: number) => {
        const k = corner / 2 - piv
        return Math.abs(k) < 0.05 ? curV : Math.max(2, l / k)
      }
      let w = size(lx, d.cx, pu, cur.w), h = size(ly, d.cy, pv, cur.h)
      if (el.type === 'camera') { h = w * (project.height / project.width) }
      else if (e.shiftKey || el.type === 'svg' || el.type === 'text' || el.type === 'path') {
        // proporcional (Shift para deformar en dibujos e importados)
        if (!(e.shiftKey && (el.type === 'svg' || el.type === 'text' || el.type === 'path'))) {
          const k = Math.max(w / cur.w, h / cur.h)
          w = cur.w * k; h = cur.h * k
        }
      }
      if (el.type === 'line') h = cur.h
      live(applyProps(p, d.id, { w: Math.round(w), h: Math.round(h) }, frame, autoKey))
    } else if (d.kind === 'create') {
      let w = Math.abs(x - d.x0), h = Math.abs(y - d.y0)
      if (el.type === 'line') {
        const len = Math.hypot(x - d.x0, y - d.y0)
        let a = (Math.atan2(y - d.y0, x - d.x0) * 180) / Math.PI
        if (e.shiftKey) a = Math.round(a / 45) * 45
        const rad = (a * Math.PI) / 180
        live(mapEl(p, d.id, q => ({ ...q, base: { ...q.base, x: d.x0 + (Math.cos(rad) * len) / 2, y: d.y0 + (Math.sin(rad) * len) / 2, w: Math.max(1, len), rotation: a } })))
        return
      }
      if (e.shiftKey) w = h = Math.max(w, h)
      const cx = d.x0 + (x < d.x0 ? -w : w) / 2, cy = d.y0 + (y < d.y0 ? -h : h) / 2
      live(mapEl(p, d.id, q => ({ ...q, base: { ...q.base, x: cx, y: cy, w: Math.max(1, w), h: Math.max(1, h) } })))
    }
  }

  const onUp = () => {
    const d = drag.current
    drag.current = null
    const p = projRef.current
    if (!d) return
    if (d.kind === 'node' && d.started) {
      // Reajustar el recuadro a la nueva forma (si la forma no está animada)
      const el = p.elements.find(q => q.id === d.id)
      if (el && el.d && !el.tracks.d?.length && !el.pivot) {
        const tmp = document.createElementNS('http://www.w3.org/2000/svg', 'path')
        tmp.setAttribute('d', el.d)
        svgRef.current!.appendChild(tmp)
        const b = tmp.getBBox()
        tmp.remove()
        if (b.width > 0 && b.height > 0) {
          const cx = b.x + b.width / 2, cy = b.y + b.height / 2
          const sx = el.base.w / (el.ow || el.base.w), sy = el.base.h / (el.oh || el.base.h)
          let k = -1
          const nd = el.d.replace(/-?\d*\.?\d+(?:e-?\d+)?/gi, m => { k++; return String(Math.round((Number(m) - (k % 2 ? cy : cx)) * 10) / 10) })
          const r = (el.base.rotation * Math.PI) / 180
          const ox = cx * sx, oy = cy * sy
          live(mapEl(p, d.id, q => ({
            ...q, d: nd, ow: b.width, oh: b.height,
            base: { ...q.base, w: b.width * sx, h: b.height * sy, x: q.base.x + ox * Math.cos(r) - oy * Math.sin(r), y: q.base.y + ox * Math.sin(r) + oy * Math.cos(r) },
            tracks: {
              ...q.tracks,
              ...(q.tracks.x ? { x: q.tracks.x.map(kf => ({ ...kf, value: Number(kf.value) + ox * Math.cos(r) - oy * Math.sin(r) })) } : {}),
              ...(q.tracks.y ? { y: q.tracks.y.map(kf => ({ ...kf, value: Number(kf.value) + ox * Math.sin(r) + oy * Math.cos(r) })) } : {}),
            },
          })))
        }
      }
      return
    }
    if (d.kind === 'band') {
      setBand(null)
      if (band && (band[2] > 3 || band[3] > 3)) {
        const [bx, by, bw, bh] = band
        const inside = p.elements.filter(q => {
          if (q.parent || !q.visible || frame < q.inFrame || frame > q.outFrame) return false
          const c = propsAt(q, frame)
          return c.x >= bx && c.x <= bx + bw && c.y >= by && c.y <= by + bh
        }).map(q => q.id)
        setSelection([...new Set([...d.add, ...inside])])
      }
      return
    }
    if (d.kind === 'pen') {
      setPenPreview(null)
      if (d.pts.length < 2) return
      const pts = thin(d.pts, 2 / scale)
      const xs = pts.map(q => q[0]), ys = pts.map(q => q[1])
      const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys)
      const w = Math.max(4, maxX - minX), h = Math.max(4, maxY - minY)
      const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2
      const rel = pts.map(([a, b]) => [Math.round((a - cx) * 10) / 10, Math.round((b - cy) * 10) / 10] as [number, number])
      checkpoint()
      const el = newElement('path', p, { d: smoothPath(rel), ow: w, oh: h, noFill: true }, { x: cx, y: cy, w, h, stroke: style.stroke === 'none' ? '#0f172a' : style.stroke, strokeWidth: Math.max(1, style.strokeWidth), fill: style.fill })
      live({ ...p, elements: [...p.elements, el] })
      setSelected(el.id)
      return
    }
    if (d.kind === 'create') {
      const el = p.elements.find(q => q.id === d.id)
      if (el && el.base.w < 6 && (el.type === 'line' || el.base.h < 6)) {
        // un clic sin arrastrar: tamaño por defecto
        live(mapEl(p, d.id, q => ({ ...q, base: { ...q.base, w: 200, h: q.type === 'line' ? 20 : 200 } })))
      }
      setTool('select')
    }
  }

  const onWheel = (e: React.WheelEvent) => {
    if (!e.ctrlKey) return
    e.preventDefault()
    const z = Math.min(8, Math.max(0.05, scale * (e.deltaY < 0 ? 1.1 : 1 / 1.1)))
    setZoom(z)
  }

  const checker = project.background === null

  return (
    <div ref={wrapRef} className="relative flex-1 overflow-auto bg-neutral-950" onWheel={onWheel}>
      <div className="min-w-full min-h-full grid place-items-center p-5" style={{ width: project.width * scale + 40, height: project.height * scale + 40 }}>
        <div className="relative" style={{ width: project.width * scale, height: project.height * scale }}>
        {refOn && <video ref={videoRef} src={props.refVideo!.url} muted playsInline preload="auto" className="absolute inset-0 w-full h-full object-contain bg-black pointer-events-none" />}
        <svg
          data-stage
          ref={svgRef}
          width={project.width * scale}
          height={project.height * scale}
          viewBox={`0 0 ${project.width} ${project.height}`}
          className={`shadow-2xl ${tool === 'select' ? 'cursor-default' : 'cursor-crosshair'}`}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          style={{ touchAction: 'none', overflow: 'hidden' }}
        >
          <defs>
            <pattern id="checker" width={32 * ui} height={32 * ui} patternUnits="userSpaceOnUse">
              <rect width={32 * ui} height={32 * ui} fill="#e5e5e5" />
              <rect width={16 * ui} height={16 * ui} fill="#f5f5f5" />
              <rect x={16 * ui} y={16 * ui} width={16 * ui} height={16 * ui} fill="#f5f5f5" />
            </pattern>
          </defs>
          <rect width={project.width} height={project.height} fill={checker ? 'url(#checker)' : project.background!} opacity={refOn ? 0 : 1} />
          <g ref={worldRef} transform={viewCam ? cameraTransform(project, frame) : undefined}>
          <g dangerouslySetInnerHTML={{ __html: scene }} />
          {penPreview && <path d={penPreview} fill="none" stroke={style.stroke === 'none' ? '#0f172a' : style.stroke} strokeWidth={Math.max(1, style.strokeWidth)} strokeLinecap="round" strokeLinejoin="round" pointerEvents="none" />}
          {band && <rect x={band[0]} y={band[1]} width={band[2]} height={band[3]} fill="#0ea5e922" stroke="#0ea5e9" strokeWidth={ui} pointerEvents="none" />}
          {selection.filter(id => id !== selected).map(id => {
            const o = project.elements.find(q => q.id === id)
            if (!o || !o.visible || frame < o.inFrame || frame > o.outFrame) return null
            const c = propsAt(o, frame)
            return (
              <g key={id} transform={`${ancestorTransform(o, project.elements, frame)} ${ownTransform(o, c)}`} pointerEvents="none">
                <rect x={-c.w / 2} y={-c.h / 2} width={c.w} height={c.h} fill="none" stroke="#0ea5e9" strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeDasharray="6 4" />
              </g>
            )
          })}
          {showPath && selEl && (selEl.tracks.x?.length || selEl.tracks.y?.length) && selection.length <= 1 && (() => {
            const pts: string[] = []
            for (let f = selEl.inFrame; f <= selEl.outFrame; f++) { const c = propsAt(selEl, f); pts.push(`${c.x},${c.y}`) }
            const keys = [...new Set([...(selEl.tracks.x ?? []), ...(selEl.tracks.y ?? [])].map(k => k.frame))].filter(f => f >= selEl.inFrame && f <= selEl.outFrame)
            const step = Math.max(1, Math.round(project.fps / 6))
            const ui = 1 / (scale * camScale * groupScale(selEl)) // eslint-disable-line @typescript-eslint/no-shadow
            return (
              <g transform={ancestorTransform(selEl, project.elements, frame)}>
                <polyline points={pts.join(' ')} fill="none" stroke="#f59e0b" strokeWidth={2 * ui} strokeDasharray={`${6 * ui} ${5 * ui}`} vectorEffect="non-scaling-stroke" pointerEvents="none" />
                {pts.map((pp, i) => i % step === 0 && <circle key={'t' + i} cx={pp.split(',')[0]} cy={pp.split(',')[1]} r={2 * ui} fill="#f59e0b" pointerEvents="none" />)}
                {keys.length <= 40 && keys.map(f => {
                  const c = propsAt(selEl, f)
                  return <rect key={f} data-handle={`pk:${f}`} x={c.x - 6 * ui} y={c.y - 6 * ui} width={12 * ui} height={12 * ui} transform={`rotate(45 ${c.x} ${c.y})`} fill={f === frame ? '#fcd34d' : '#fff'} stroke="#f59e0b" strokeWidth={2 * ui} style={{ cursor: 'move' }}><title>{`Clave del cuadro ${f}: arrastre para cambiar el recorrido`}</title></rect>
                })}
              </g>
            )
          })()}
          {nodeEdit && selEl?.type === 'path' && selProps && selVisible && (() => {
            const pts = nodesOf(selProps.d ?? selEl.d ?? '')
            if (!pts) return null
            const sx = selProps.w / (selEl.ow || selProps.w), sy = selProps.h / (selEl.oh || selProps.h)
            const ui = 1 / (scale * camScale * groupScale(selEl))
            return (
              <g transform={`${ancestorTransform(selEl, project.elements, frame)} ${ownTransform(selEl, selProps)}`}>
                {pts.map(([px, py], i) => (
                  <circle key={i} data-handle={`nd:${i}`} cx={px * sx} cy={py * sy} r={(pts.length > 120 ? 3.5 : 5) * ui} fill="#fff" stroke="#a855f7" strokeWidth={1.5 * ui} style={{ cursor: 'move' }} />
                ))}
              </g>
            )
          })()}
          {selEl && selProps && selVisible && (() => {
            // Dentro de grupos escalados, los controles se compensan para verse del mismo tamaño
            const u = ui / groupScale(selEl)
            return (
              <g transform={`${ancestorTransform(selEl, project.elements, frame)} ${ownTransform(selEl, selProps)}`}>
                <rect x={-selProps.w / 2} y={-selProps.h / 2} width={selProps.w} height={selProps.h} fill="none" stroke="#0ea5e9" strokeWidth={1.5 * u} strokeDasharray={`${6 * u} ${4 * u}`} pointerEvents="none" />
                {/* Con los nodos a la vista se quitan los tiradores para que no los tapen */}
                {!selEl.locked && selection.length <= 1 && !(nodeEdit && selEl.type === 'path') && (
                  <>
                    <line x1={0} y1={-selProps.h / 2} x2={0} y2={-selProps.h / 2 - 28 * u} stroke="#0ea5e9" strokeWidth={1.5 * u} pointerEvents="none" />
                    <circle data-handle="rot" cx={0} cy={-selProps.h / 2 - 28 * u} r={7 * u} fill="#fff" stroke="#0ea5e9" strokeWidth={2 * u} style={{ cursor: 'grab' }} />
                    {selEl.type !== 'camera' && (() => {
                      const [pu, pv] = selEl.pivot ?? [0, 0]
                      const px = pu * selProps.w, py = pv * selProps.h
                      return (
                        <g>
                          <circle cx={px} cy={py} r={9 * u} fill="#f59e0b33" stroke="#f59e0b" strokeWidth={2 * u} data-handle="pivot" style={{ cursor: 'move' }}><title>Pivote: arrástrelo para cambiar desde dónde gira, crece y se voltea (Alt: sin imán)</title></circle>
                          <path d={`M${px - 14 * u} ${py}H${px + 14 * u}M${px} ${py - 14 * u}V${py + 14 * u}`} stroke="#f59e0b" strokeWidth={2 * u} pointerEvents="none" />
                        </g>
                      )
                    })()}
                    {[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => (
                      <rect key={`${sx}${sy}`} data-handle={`size:${sx}:${sy}`} x={(sx * selProps.w) / 2 - 6 * u} y={(sy * selProps.h) / 2 - 6 * u} width={12 * u} height={12 * u} fill="#fff" stroke="#0ea5e9" strokeWidth={2 * u} style={{ cursor: 'nwse-resize' }} />
                    ))}
                  </>
                )}
              </g>
            )
          })()}
          </g>
        </svg>
        </div>
      </div>
      <div className="absolute right-3 bottom-3 flex items-center gap-1 bg-neutral-800/90 rounded px-2 py-1 text-xs">
        {selEl?.type === 'path' && <button className={`px-1.5 rounded mr-1 ${nodeEdit ? 'text-purple-400' : 'text-neutral-400'}`} onClick={() => setNodeEdit(!nodeEdit)} title="Mostrar los puntos del trazo para corregir la forma">✎ Nodos</button>}
        {props.refVideo && <button className={`px-1.5 rounded mr-1 ${showRef ? 'text-emerald-400' : 'text-neutral-400'}`} onClick={() => setShowRef(!showRef)} title="Ver el video de la pista detrás del lienzo (solo de referencia: no se exporta)">🎬 Video de fondo</button>}
        {cam && <button className={`px-1.5 rounded mr-1 ${camView ? 'text-orange-400' : 'text-neutral-400'}`} onClick={() => setCamView(!camView)} title="Ver lo que graba la cámara (así se exporta)">🎥 {camView ? 'Vista de cámara' : 'Vista libre'}</button>}
        <button className={`px-1.5 rounded mr-1 ${showPath ? 'text-amber-300' : 'text-neutral-500'}`} onClick={() => setShowPath(!showPath)} title="Mostrar la trayectoria de la capa seleccionada">〰 Trayectoria</button>
        <button className="px-1 hover:text-white" onClick={() => setZoom(Math.max(0.05, scale / 1.25))}>−</button>
        <button className="w-12 hover:text-white" onClick={() => setZoom('fit')} title="Ajustar a la ventana">{Math.round(scale * 100)} %</button>
        <button className="px-1 hover:text-white" onClick={() => setZoom(Math.min(8, scale * 1.25))}>+</button>
      </div>
    </div>
  )
}
