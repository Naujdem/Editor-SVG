import { useEffect, useMemo, useState } from 'react'
import { elementSVG } from './anim'
import type { El } from './types'

export interface Figura { id: string; nombre: string; grupo: string; svg: string }

const MIS_KEY = 'editor-animaciones:mis-figuras'
export const MIME = 'application/x-figura'

export function loadMine(): { id: string; nombre: string; els: El[] }[] {
  try { return JSON.parse(localStorage.getItem(MIS_KEY) || '[]') } catch { return [] }
}
export function saveMine(list: { id: string; nombre: string; els: El[] }[]) {
  try { localStorage.setItem(MIS_KEY, JSON.stringify(list)) } catch { /* sin espacio */ }
}

const thumb = (svg: string) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)

/** Miniatura de elementos propios: se dibujan en su estado inicial y se encuadran. */
function mineThumb(els: El[]) {
  const ids = new Set(els.map(e => e.id))
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const e of els.filter(x => !x.parent || !ids.has(x.parent))) {
    const r = Math.hypot(e.base.w, e.base.h) / 2
    x0 = Math.min(x0, e.base.x - r); y0 = Math.min(y0, e.base.y - r)
    x1 = Math.max(x1, e.base.x + r); y1 = Math.max(y1, e.base.y + r)
  }
  const shown = els.map(e => ({ ...e, inFrame: 0, outFrame: 1e9, visible: true, parent: e.parent && ids.has(e.parent) ? e.parent : undefined }))
  const body = shown.filter(e => !e.parent).map(e => elementSVG(e, els[0]?.inFrame ?? 0, shown)).join('')
  return thumb(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${y0} ${x1 - x0} ${y1 - y0}">${body}</svg>`)
}

interface Props {
  onAdd: (f: Figura, split: boolean) => void
  onAddMine: (els: El[]) => void
  selectedTree: El[]
  say: (m: string) => void
}

export default function Library({ onAdd, onAddMine, selectedTree, say }: Props) {
  const [figs, setFigs] = useState<Figura[] | null>(null)
  const [q, setQ] = useState('')
  const [split, setSplit] = useState(false)
  const [mine, setMine] = useState(loadMine)
  const [closed, setClosed] = useState<Record<string, boolean>>({})

  useEffect(() => {
    fetch(import.meta.env.BASE_URL + 'biblioteca-100ciencias.json').then(r => r.json()).then(setFigs).catch(() => setFigs([]))
  }, [])

  const groups = useMemo(() => {
    const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    const nq = norm(q.trim())
    const m = new Map<string, Figura[]>()
    for (const f of figs ?? []) {
      if (nq && !norm(f.nombre + ' ' + f.grupo).includes(nq)) continue
      m.set(f.grupo, [...(m.get(f.grupo) ?? []), f])
    }
    return [...m.entries()]
  }, [figs, q])

  const addMine = () => {
    if (!selectedTree.length) return
    const ids = new Set(selectedTree.map(e => e.id))
    const nombre = prompt('Nombre para guardarla en Mis figuras:', selectedTree.find(e => !e.parent || !ids.has(e.parent))?.name)
    if (!nombre) return
    const list = [{ id: Math.random().toString(36).slice(2), nombre, els: structuredClone(selectedTree) }, ...mine]
    setMine(list); saveMine(list)
    say('Guardada en Mis figuras')
  }

  const Card = ({ src, name, onClick, drag, onRemove }: { src: string; name: string; onClick: () => void; drag?: (e: React.DragEvent) => void; onRemove?: () => void }) => (
    <div className="group relative">
      <button
        className="w-full aspect-[4/3] rounded bg-[#f4efe4] hover:ring-2 ring-sky-500 p-1 grid place-items-center"
        title={`${name} — clic para agregar o arrástrela al lienzo`}
        draggable={!!drag}
        onDragStart={drag}
        onClick={onClick}
      >
        <img src={src} alt={name} className="max-w-full max-h-full pointer-events-none" loading="lazy" />
      </button>
      <div className="text-[10px] text-neutral-400 truncate mt-0.5" title={name}>{name}</div>
      {onRemove && <button className="absolute top-0.5 right-0.5 hidden group-hover:block bg-neutral-900/80 rounded px-1 text-xs hover:text-red-400" onClick={onRemove} title="Quitar de Mis figuras">✕</button>}
    </div>
  )

  return (
    <div className="p-3 space-y-3">
      <input className="w-full" placeholder="Buscar: célula, núcleo, microscopio…" value={q} onChange={e => setQ(e.target.value)} />
      <label className="text-xs flex items-center gap-1"><input type="checkbox" checked={split} onChange={e => setSplit(e.target.checked)} />Separar cada parte en su propia capa</label>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="panel-title">Mis figuras</span>
          <button className="btn text-xs" disabled={!selectedTree.length} onClick={addMine} title="Guarda la capa seleccionada (con su animación) para reutilizarla en otros proyectos">+ Guardar selección</button>
        </div>
        {mine.length ? (
          <div className="grid grid-cols-3 gap-2">
            {mine.map(m => (
              <Card key={m.id} src={mineThumb(m.els)} name={m.nombre} onClick={() => onAddMine(m.els)}
                onRemove={() => { const l = mine.filter(x => x.id !== m.id); setMine(l); saveMine(l) }} />
            ))}
          </div>
        ) : <p className="text-[11px] text-neutral-500">Seleccione una capa y guárdela aquí para usarla en otros proyectos.</p>}
      </div>

      <div className="panel-title pt-1 border-t border-neutral-800">Figuras de 100ciencias</div>
      {!figs && <p className="text-xs text-neutral-500">Cargando…</p>}
      {groups.map(([g, list]) => (
        <div key={g} className="space-y-1.5">
          <button className="text-xs font-semibold text-sky-300 w-full text-left" onClick={() => setClosed({ ...closed, [g]: !closed[g] })}>
            {closed[g] ? '▸' : '▾'} {g} <span className="text-neutral-500 font-normal">({list.length})</span>
          </button>
          {!closed[g] && (
            <div className="grid grid-cols-3 gap-2">
              {list.map(f => (
                <Card key={f.id} src={thumb(f.svg)} name={f.nombre} onClick={() => onAdd(f, split)}
                  drag={e => { e.dataTransfer.setData(MIME, JSON.stringify({ id: f.id, split })); e.dataTransfer.effectAllowed = 'copy' }} />
              ))}
            </div>
          )}
        </div>
      ))}
      {figs && !groups.length && <p className="text-xs text-neutral-500">Nada coincide con «{q}».</p>}
    </div>
  )
}
