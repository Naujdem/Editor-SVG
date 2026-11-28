import { useEffect, useRef, useState } from 'react'
import { allKeyFrames, ancestors, fmtTime } from './anim'
import { mapEl, moveKeys } from './edit'
import type { AnimProp, Project } from './types'
import { PROP_LABEL } from './types'

export interface SelKey { id: string; prop: AnimProp | null; frame: number }

interface Props {
  project: Project
  frame: number
  setFrame: (f: number) => void
  selected: string | null
  setSelected: (id: string | null) => void
  selection: string[]
  toggleSelect: (id: string) => void
  selKey: SelKey | null
  setSelKey: (k: SelKey | null) => void
  checkpoint: () => void
  live: (p: Project) => void
  peaks: Float32Array | null
  playing: boolean
  togglePlay: () => void
  loop: boolean
  setLoop: (b: boolean) => void
  autoKey: boolean
  setAutoKey: (b: boolean) => void
  onion: boolean
  setOnion: (b: boolean) => void
  scrubAudio: boolean
  setScrubAudio: (b: boolean) => void
}

const NAME_W = 210

type TDrag =
  | { kind: 'scrub' }
  | { kind: 'key'; id: string; prop: AnimProp | null; from: number; cur: number; started: boolean }
  | { kind: 'edge'; id: string; side: 'in' | 'out'; started: boolean }
  | { kind: 'audio'; start: number; offset0: number; started: boolean }

export default function Timeline(props: Props) {
  const { project, frame, setFrame, selected, setSelected, selection, toggleSelect, selKey, setSelKey, checkpoint, live, peaks } = props
  const [ppf, setPpf] = useState(10)
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [folded, setFolded] = useState<Record<string, boolean>>({})
  const trackRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const drag = useRef<TDrag | null>(null)
  const projRef = useRef(project)
  projRef.current = project
  const waveRef = useRef<HTMLCanvasElement>(null)

  const width = project.frames * ppf
  const frameAt = (clientX: number) => {
    const left = trackRef.current!.getBoundingClientRect().left
    return Math.max(0, Math.min(project.frames - 1, Math.round((clientX - left) / ppf - 0.5)))
  }

  // Mantener visible la cabeza de reproducción
  useEffect(() => {
    const sc = scrollRef.current
    if (!sc) return
    const x = frame * ppf
    const viewL = sc.scrollLeft, viewR = sc.scrollLeft + sc.clientWidth - NAME_W
    if (x < viewL || x > viewR - 20) sc.scrollLeft = Math.max(0, x - (sc.clientWidth - NAME_W) * 0.2)
  }, [frame, ppf])

  // Forma de onda, un valor por cuadro
  useEffect(() => {
    const c = waveRef.current
    if (!c || !peaks) return
    // Los lienzos tienen un ancho máximo: con audios largos se dibuja a menor resolución
    const full = peaks.length * ppf
    const k = Math.min(1, 30000 / full)
    c.width = Math.max(1, Math.round(full * k))
    c.height = 40
    c.style.width = full + 'px'
    const ctx = c.getContext('2d')!
    ctx.clearRect(0, 0, c.width, c.height)
    ctx.fillStyle = '#34d399'
    const bw = ppf * k
    for (let i = 0; i < peaks.length; i++) {
      const h = Math.max(1, peaks[i] * 36)
      ctx.fillRect(i * bw + (bw > 3 ? 0.5 : 0), 20 - h / 2, Math.max(1, bw - (bw > 3 ? 1 : 0)), h)
    }
  }, [peaks, ppf])

  const startDrag = (e: React.PointerEvent, d: TDrag) => {
    e.stopPropagation()
    drag.current = d
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
  }
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    const p = projRef.current
    const f = frameAt(e.clientX)
    if (d.kind === 'scrub') setFrame(f)
    else if (d.kind === 'key') {
      if (f === d.cur) return
      if (!d.started) { checkpoint(); d.started = true }
      live(mapEl(p, d.id, el => moveKeys(el, d.cur, f, d.prop)))
      d.cur = f
      setFrame(f)
      setSelKey({ id: d.id, prop: d.prop, frame: f })
    } else if (d.kind === 'edge') {
      if (!d.started) { checkpoint(); d.started = true }
      live(mapEl(p, d.id, el => d.side === 'in' ? { ...el, inFrame: Math.min(f, el.outFrame) } : { ...el, outFrame: Math.max(f, el.inFrame) }))
    } else if (d.kind === 'audio' && p.audio) {
      const left = trackRef.current!.getBoundingClientRect().left
      const delta = Math.round((e.clientX - left) / ppf) - d.start
      if (!d.started) { checkpoint(); d.started = true }
      live({ ...p, audio: { ...p.audio, offset: d.offset0 + delta } })
    }
  }
  const onUp = () => { drag.current = null }

  const ticksEvery = ppf >= 12 ? 1 : ppf >= 5 ? 5 : ppf >= 2 ? 10 : 30
  const ruler = []
  for (let f = 0; f < project.frames; f += ticksEvery) {
    const isSec = f % project.fps === 0
    ruler.push(
      <div key={f} className="absolute top-0 bottom-0" style={{ left: f * ppf }}>
        <div className={`w-px ${isSec ? 'h-full bg-neutral-400' : 'h-2 bg-neutral-600'} absolute bottom-0`} />
        {isSec && <span className="absolute left-1 top-0 text-[10px] text-neutral-400">{f / project.fps}s</span>}
      </div>,
    )
  }

  const Diamond = ({ id, f, prop }: { id: string; f: number; prop: AnimProp | null }) => {
    const on = selKey && selKey.id === id && selKey.frame === f && selKey.prop === prop
    return (
      <div
        className={`absolute top-1/2 w-2.5 h-2.5 rotate-45 -translate-y-1/2 -ml-[5px] border cursor-ew-resize ${on ? 'bg-amber-300 border-white' : 'bg-sky-400 border-sky-900 hover:bg-sky-200'}`}
        style={{ left: f * ppf + ppf / 2 }}
        title={`Cuadro ${f}`}
        onPointerDown={e => {
          setSelected(id)
          setSelKey({ id, prop, frame: f })
          setFrame(f)
          startDrag(e, { kind: 'key', id, prop, from: f, cur: f, started: false })
        }}
      />
    )
  }

  const els = [...project.elements].reverse().filter(e => !ancestors(e, project.elements).some(a => folded[a.id]))
  const btn = (on: boolean) => `px-2 py-0.5 rounded text-xs ${on ? 'bg-sky-700 text-white' : 'bg-neutral-700 hover:bg-neutral-600'}`

  return (
    <div className="h-72 flex flex-col border-t border-neutral-700 bg-neutral-900">
      <div className="flex items-center gap-2 px-2 py-1 border-b border-neutral-700 flex-wrap">
        <button className="btn" title="Inicio (Inicio)" onClick={() => setFrame(0)}>⏮</button>
        <button className="btn" title="Cuadro anterior (←)" onClick={() => setFrame(Math.max(0, frame - 1))}>◀</button>
        <button className="btn btn-primary w-12" title="Reproducir / pausar (Espacio)" onClick={props.togglePlay}>{props.playing ? '⏸' : '▶'}</button>
        <button className="btn" title="Cuadro siguiente (→)" onClick={() => setFrame(Math.min(project.frames - 1, frame + 1))}>▶</button>
        <button className="btn" title="Final (Fin)" onClick={() => setFrame(project.frames - 1)}>⏭</button>
        <span className="font-mono text-sky-300 ml-1">{fmtTime(frame, project.fps)}</span>
        <span className="text-neutral-400 text-xs">cuadro</span>
        <input type="number" className="w-16 font-mono" value={frame} min={0} max={project.frames - 1} onChange={e => setFrame(Math.max(0, Math.min(project.frames - 1, Number(e.target.value) || 0)))} />
        <span className="text-neutral-500 text-xs">/ {project.frames - 1} · {project.fps} fps</span>
        <div className="flex-1" />
        <button className={btn(props.autoKey)} onClick={() => props.setAutoKey(!props.autoKey)} title="Al mover o cambiar algo fuera del cuadro inicial se crea un fotograma clave">● Clave automática</button>
        <button className={btn(props.onion)} onClick={() => props.setOnion(!props.onion)} title="Ver los cuadros vecinos transparentes">Papel cebolla</button>
        <button className={btn(props.loop)} onClick={() => props.setLoop(!props.loop)}>⟲ Bucle</button>
        <button className={btn(props.scrubAudio)} onClick={() => props.setScrubAudio(!props.scrubAudio)} title="Oír el audio al pasar cuadro a cuadro">♪ al mover</button>
        <span className="text-xs text-neutral-400 ml-2">Zoom</span>
        <input type="range" min={1} max={40} value={ppf} onChange={e => setPpf(Number(e.target.value))} className="w-24 p-0 border-0 bg-transparent" />
      </div>

      <div ref={scrollRef} className="flex-1 overflow-auto relative" onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        <div className="relative" style={{ width: NAME_W + width + 40 }}>
          {/* Regla */}
          <div className="flex sticky top-0 z-30 h-6 bg-neutral-800 border-b border-neutral-700">
            <div className="sticky left-0 z-40 bg-neutral-800 border-r border-neutral-700 flex items-center px-2 text-[11px] text-neutral-400" style={{ width: NAME_W, minWidth: NAME_W }}>Capas</div>
            <div ref={trackRef} className="relative cursor-pointer" style={{ width }} onPointerDown={e => { setFrame(frameAt(e.clientX)); startDrag(e, { kind: 'scrub' }) }}>
              {ruler}
              {(project.markers ?? []).map(m => (
                <div key={m} className="absolute top-0 w-3 h-3 -ml-1.5 bg-yellow-400 cursor-pointer z-10" style={{ left: m * ppf + ppf / 2, clipPath: 'polygon(0 0,100% 0,100% 60%,50% 100%,0 60%)' }}
                  title={`Marcador en el cuadro ${m} (M lo quita, doble clic para borrar)`}
                  onPointerDown={e => { e.stopPropagation(); setFrame(m) }}
                  onDoubleClick={() => { checkpoint(); live({ ...project, markers: (project.markers ?? []).filter(x => x !== m) }) }} />
              ))}
              <div className="absolute top-0 bottom-0 w-px bg-red-500 pointer-events-none" style={{ left: frame * ppf + ppf / 2 }}>
                <div className="absolute top-0 -left-[5px] w-[11px] h-3 bg-red-500" style={{ clipPath: 'polygon(0 0,100% 0,50% 100%)' }} />
              </div>
            </div>
          </div>

          {/* Audio */}
          {project.audio && (
            <div className="flex h-11 border-b border-neutral-800">
              <div className="sticky left-0 z-20 bg-neutral-900 border-r border-neutral-700 px-2 flex items-center gap-1 text-xs truncate" style={{ width: NAME_W, minWidth: NAME_W }}>
                <span className="text-emerald-400">♪</span><span className="truncate" title={project.audio.name}>{project.audio.name}</span>
              </div>
              <div className="relative overflow-hidden" style={{ width }}>
                <div
                  className="absolute top-0.5 bottom-0.5 rounded bg-emerald-950/70 border border-emerald-800 cursor-grab"
                  style={{ left: project.audio.offset * ppf, width: (peaks?.length ?? 0) * ppf }}
                  title="Arrastre para mover el audio"
                  onPointerDown={e => {
                    const left = trackRef.current!.getBoundingClientRect().left
                    startDrag(e, { kind: 'audio', start: Math.round((e.clientX - left) / ppf), offset0: project.audio!.offset, started: false })
                  }}
                >
                  <canvas ref={waveRef} className="h-full pointer-events-none" />
                </div>
              </div>
            </div>
          )}

          {/* Capas */}
          {els.map(el => {
            const isSel = selection.includes(el.id)
            const dep = ancestors(el, project.elements).length
            const isGroup = el.type === 'group'
            const keys = allKeyFrames(el)
            const props = Object.keys(el.tracks) as AnimProp[]
            return (
              <div key={el.id}>
                <div className={`flex h-7 border-b border-neutral-800 ${isSel ? 'bg-sky-950/60' : ''}`}>
                  <div
                    className={`sticky left-0 z-20 border-r border-neutral-700 px-1 flex items-center gap-1 text-xs cursor-pointer ${isSel ? 'bg-sky-900' : 'bg-neutral-900 hover:bg-neutral-800'}`}
                    style={{ width: NAME_W, minWidth: NAME_W }}
                    onClick={e => (e.shiftKey || e.ctrlKey ? toggleSelect(el.id) : setSelected(el.id))}
                  >
                    <span style={{ width: dep * 12 }} className="shrink-0" />
                    <button className={`w-4 text-neutral-400 ${props.length ? '' : 'invisible'}`} onClick={e => { e.stopPropagation(); setOpen({ ...open, [el.id]: !open[el.id] }) }}>{open[el.id] ? '▾' : '▸'}</button>
                    <button className={`w-5 ${el.visible ? '' : 'opacity-30'}`} title="Mostrar / ocultar" onClick={e => { e.stopPropagation(); checkpoint(); live(mapEl(project, el.id, x => ({ ...x, visible: !x.visible }))) }}>👁</button>
                    <button className={`w-5 ${el.locked ? '' : 'opacity-30'}`} title="Bloquear" onClick={e => { e.stopPropagation(); checkpoint(); live(mapEl(project, el.id, x => ({ ...x, locked: !x.locked }))) }}>🔒</button>
                    {isGroup && <button className="w-4 text-amber-300" title="Mostrar / ocultar sus partes" onClick={e => { e.stopPropagation(); setFolded({ ...folded, [el.id]: !folded[el.id] }) }}>{folded[el.id] ? '📁' : '📂'}</button>}
                    {el.asMask && <span className="text-pink-400" title="Recorte (máscara): no se ve">✂</span>}
                    {el.maskId && <span className="text-pink-300" title="Recortada por otra capa">◩</span>}
                    <span className={`truncate ${isGroup ? 'text-amber-200' : ''} ${el.asMask ? 'italic text-pink-200' : ''} ${el.id === selected ? 'font-semibold' : ''}`}>{el.name}</span>
                  </div>
                  <div className="relative" style={{ width }} onPointerDown={e => { setSelected(el.id); setFrame(frameAt(e.clientX)); startDrag(e, { kind: 'scrub' }) }}>
                    <div className={`absolute top-1 bottom-1 rounded-sm ${isSel ? 'bg-sky-800/70' : 'bg-neutral-700/60'}`} style={{ left: el.inFrame * ppf, width: (el.outFrame - el.inFrame + 1) * ppf }}>
                      <div className="absolute left-0 top-0 bottom-0 w-1.5 cursor-ew-resize bg-white/20 hover:bg-white/60" title="Cuadro en que aparece" onPointerDown={e => startDrag(e, { kind: 'edge', id: el.id, side: 'in', started: false })} />
                      <div className="absolute right-0 top-0 bottom-0 w-1.5 cursor-ew-resize bg-white/20 hover:bg-white/60" title="Cuadro en que desaparece" onPointerDown={e => startDrag(e, { kind: 'edge', id: el.id, side: 'out', started: false })} />
                    </div>
                    {keys.map(f => <Diamond key={f} id={el.id} f={f} prop={null} />)}
                  </div>
                </div>
                {open[el.id] && props.map(pr => (
                  <div key={pr} className="flex h-6 border-b border-neutral-800/60">
                    <div className="sticky left-0 z-20 bg-neutral-900 border-r border-neutral-700 pl-9 flex items-center text-[11px] text-neutral-400" style={{ width: NAME_W, minWidth: NAME_W }}>{PROP_LABEL[pr]}</div>
                    <div className="relative" style={{ width }} onPointerDown={e => { setFrame(frameAt(e.clientX)); startDrag(e, { kind: 'scrub' }) }}>
                      <div className="absolute left-0 right-0 top-1/2 h-px bg-neutral-700" />
                      {el.tracks[pr]!.map(k => <Diamond key={k.frame} id={el.id} f={k.frame} prop={pr} />)}
                    </div>
                  </div>
                ))}
              </div>
            )
          })}
          {!els.length && <div className="p-4 text-neutral-500 text-xs" style={{ marginLeft: NAME_W }}>Dibuje algo en el lienzo o importe un SVG para empezar.</div>}

          {(project.markers ?? []).map(m => <div key={'m' + m} className="absolute top-6 bottom-0 w-px bg-yellow-400/40 pointer-events-none" style={{ left: NAME_W + m * ppf + ppf / 2 }} />)}
          {/* Cabeza de reproducción */}
          <div className="absolute top-0 bottom-0 w-px bg-red-500 z-[15] pointer-events-none" style={{ left: NAME_W + frame * ppf + ppf / 2 }} />
        </div>
      </div>
    </div>
  )
}
