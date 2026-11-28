import { useEffect, useMemo, useRef, useState } from 'react'
import { elementSVG, newElement, propsAt } from './anim'
import { applyProps, mapEl } from './edit'
import type { El, Project } from './types'

export type Tool = 'select' | 'rect' | 'ellipse' | 'polygon' | 'line' | 'arrow' | 'pen' | 'text'

interface Props {
  project: Project
  frame: number
  selected: string | null
  tool: Tool
  autoKey: boolean
  onion: boolean
  style: { fill: string; stroke: string; strokeWidth: number }
  setSelected: (id: string | null) => void
  setTool: (t: Tool) => void
  checkpoint: () => void
  live: (p: Project) => void
}

type Drag =
  | { kind: 'move'; id: string; dx: number; dy: number; started?: boolean }
  | { kind: 'resize'; id: string; started?: boolean }
  | { kind: 'rotate'; id: string; started?: boolean }
  | { kind: 'create'; id: string; x0: number; y0: number }
  | { kind: 'pen'; pts: [number, number][] }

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
  const { project, frame, selected, tool, autoKey, onion, style, setSelected, setTool, checkpoint, live } = props
  const svgRef = useRef<SVGSVGElement>(null)
  const drag = useRef<Drag | null>(null)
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
  const ui = 1 / scale // tamaño de los controles independiente del zoom

  const scene = useMemo(() => {
    let s = ''
    if (onion) {
      for (const [f, color] of [[frame - 2, '#f43f5e'], [frame - 1, '#f43f5e'], [frame + 1, '#22c55e'], [frame + 2, '#22c55e']] as const) {
        if (f < 0 || f >= project.frames) continue
        const o = Math.abs(f - frame) === 1 ? 0.25 : 0.12
        s += `<g opacity="${o}" pointer-events="none" data-tint="${color}">${project.elements.map(e => elementSVG(e, f)).join('')}</g>`
      }
    }
    return s + project.elements.map(e => elementSVG(e, frame)).join('')
  }, [project.elements, project.frames, frame, onion])

  const pt = (e: React.PointerEvent | PointerEvent) => {
    const svg = svgRef.current!
    const m = svg.getScreenCTM()!.inverse()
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

    if (handle && selEl) {
      drag.current = { kind: handle === 'rot' ? 'rotate' : 'resize', id: selEl.id }
      return
    }
    if (tool === 'select') {
      const hit = target.closest('[data-id]')?.getAttribute('data-id') ?? null
      const el = p.elements.find(x => x.id === hit)
      if (!el) { setSelected(null); return }
      setSelected(el.id)
      if (el.locked) return
      const cur = propsAt(el, frame)
      drag.current = { kind: 'move', id: el.id, dx: x - cur.x, dy: y - cur.y }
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
      el = newElement('text', p, { text: 'Texto', fontSize: fs, fontWeight: 600, ow: fs * 2.6, oh: fs * 1.2 }, { ...baseStyle, w: fs * 2.6, h: fs * 1.2, fill: style.stroke === 'none' ? '#ffffff' : style.fill, strokeWidth: 0 })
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
    const [x, y] = pt(e)
    const p = projRef.current
    if (d.kind === 'pen') {
      d.pts.push([x, y])
      setPenPreview(smoothPath(d.pts))
      return
    }
    const el = p.elements.find(q => q.id === d.id)
    if (!el) return
    const cur = propsAt(el, frame)
    if ((d.kind === 'move' || d.kind === 'rotate' || d.kind === 'resize') && !d.started) { checkpoint(); d.started = true }
    if (d.kind === 'move') {
      let nx = x - d.dx, ny = y - d.dy
      if (e.shiftKey) { // mover solo en un eje
        if (Math.abs(nx - cur.x) > Math.abs(ny - cur.y)) ny = cur.y; else nx = cur.x
      }
      live(applyProps(p, d.id, { x: Math.round(nx), y: Math.round(ny) }, frame, autoKey))
    } else if (d.kind === 'rotate') {
      let a = (Math.atan2(y - cur.y, x - cur.x) * 180) / Math.PI + 90
      if (e.shiftKey) a = Math.round(a / 15) * 15
      // continuidad: no saltar de 179 a -179
      while (a - cur.rotation > 180) a -= 360
      while (a - cur.rotation < -180) a += 360
      live(applyProps(p, d.id, { rotation: Math.round(a * 10) / 10 }, frame, autoKey))
    } else if (d.kind === 'resize') {
      const r = (-cur.rotation * Math.PI) / 180
      const lx = (x - cur.x) * Math.cos(r) - (y - cur.y) * Math.sin(r)
      const ly = (x - cur.x) * Math.sin(r) + (y - cur.y) * Math.cos(r)
      let w = Math.max(2, Math.abs(lx) * 2), h = Math.max(2, Math.abs(ly) * 2)
      if (e.shiftKey || el.type === 'svg' || el.type === 'text' || el.type === 'path') {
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
          <rect width={project.width} height={project.height} fill={checker ? 'url(#checker)' : project.background!} />
          <g dangerouslySetInnerHTML={{ __html: scene }} />
          {penPreview && <path d={penPreview} fill="none" stroke={style.stroke === 'none' ? '#0f172a' : style.stroke} strokeWidth={Math.max(1, style.strokeWidth)} strokeLinecap="round" strokeLinejoin="round" pointerEvents="none" />}
          {selEl && selProps && selVisible && (
            <g transform={`translate(${selProps.x} ${selProps.y}) rotate(${selProps.rotation})`}>
              <rect x={-selProps.w / 2} y={-selProps.h / 2} width={selProps.w} height={selProps.h} fill="none" stroke="#0ea5e9" strokeWidth={1.5 * ui} strokeDasharray={`${6 * ui} ${4 * ui}`} pointerEvents="none" />
              {!selEl.locked && (
                <>
                  <line x1={0} y1={-selProps.h / 2} x2={0} y2={-selProps.h / 2 - 28 * ui} stroke="#0ea5e9" strokeWidth={1.5 * ui} pointerEvents="none" />
                  <circle data-handle="rot" cx={0} cy={-selProps.h / 2 - 28 * ui} r={7 * ui} fill="#fff" stroke="#0ea5e9" strokeWidth={2 * ui} style={{ cursor: 'grab' }} />
                  {[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => (
                    <rect key={`${sx}${sy}`} data-handle="size" x={(sx * selProps.w) / 2 - 6 * ui} y={(sy * selProps.h) / 2 - 6 * ui} width={12 * ui} height={12 * ui} fill="#fff" stroke="#0ea5e9" strokeWidth={2 * ui} style={{ cursor: 'nwse-resize' }} />
                  ))}
                </>
              )}
            </g>
          )}
        </svg>
      </div>
      <div className="absolute right-3 bottom-3 flex items-center gap-1 bg-neutral-800/90 rounded px-2 py-1 text-xs">
        <button className="px-1 hover:text-white" onClick={() => setZoom(Math.max(0.05, scale / 1.25))}>−</button>
        <button className="w-12 hover:text-white" onClick={() => setZoom('fit')} title="Ajustar a la ventana">{Math.round(scale * 100)} %</button>
        <button className="px-1 hover:text-white" onClick={() => setZoom(Math.min(8, scale * 1.25))}>+</button>
      </div>
    </div>
  )
}
