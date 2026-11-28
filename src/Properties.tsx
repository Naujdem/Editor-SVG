import { createContext, useContext, useRef, useState } from 'react'
import { EASE_BEZ, propsAt, subtree } from './anim'
import { applyProps, changeFps, mapEl, removeTree, setDuration, setPivot, toggleKey } from './edit'
import { MORPHABLE, morphInto } from './morph'
import { listColors, replaceColor } from './colors'
import { FONTS, ensureFont, fontOf, measureText } from './fonts'
import { EFFECTS, applyEffect } from './effects'
import { PATH_LABEL, applyFollow, type FollowOpts, type PathKind } from './followPath'
import type { SelKey } from './Timeline'
import type { AnimProp, Ease, El, Project } from './types'

interface Props {
  project: Project
  frame: number
  selected: string | null
  setSelected: (id: string | null) => void
  selKey: SelKey | null
  selection: string[]
  onGroup: () => void
  onUngroup: () => void
  onDuplicate: () => void
  onCopyAnim: () => void
  onPasteAnim?: () => void
  autoKey: boolean
  commit: (p: Project) => void
  checkpoint: () => void
  live: (p: Project) => void
  style: { fill: string; stroke: string; strokeWidth: number }
  setStyle: (s: { fill: string; stroke: string; strokeWidth: number }) => void
}

const EASES: [Ease, string][] = [
  ['linear', 'Lineal (velocidad constante)'],
  ['easeIn', 'Acelera al salir'],
  ['easeOut', 'Frena al llegar'],
  ['easeInOut', 'Suave (acelera y frena)'],
  ['hold', 'Salto (sin transición)'],
]

/** Campo numérico que confirma al soltar o con Enter, y se puede arrastrar con la rueda. */
function Num({ value, onChange, step = 1, min, max, suffix }: { value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; suffix?: string }) {
  const [draft, setDraft] = useState<string | null>(null)
  const clamp = (v: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v))
  const shown = draft ?? String(Math.round(value * 100) / 100)
  return (
    <div className="flex items-center gap-1">
      <input
        className="w-full font-mono"
        value={shown}
        onChange={e => setDraft(e.target.value)}
        onFocus={e => e.target.select()}
        onBlur={() => { if (draft !== null && draft.trim() !== '' && !isNaN(Number(draft))) onChange(clamp(Number(draft))); setDraft(null) }}
        onKeyDown={e => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            onChange(clamp(value + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1)))
          }
        }}
      />
      {suffix && <span className="text-neutral-500 text-xs">{suffix}</span>}
    </div>
  )
}

const KeyCtx = createContext<{ el: El; frame: number; toggle: (ks: AnimProp[]) => void } | null>(null)

function KeyBtn({ props: ks }: { props: AnimProp[] }) {
  const { el, frame, toggle } = useContext(KeyCtx)!
  const animated = ks.some(k => el.tracks[k]?.length)
  const here = ks.every(k => el.tracks[k]?.some(kf => kf.frame === frame))
  return (
    <button
      title={here ? 'Quitar fotograma clave de este cuadro' : 'Poner fotograma clave en este cuadro'}
      className={`w-5 h-5 grid place-items-center ${here ? 'text-amber-300' : animated ? 'text-sky-400' : 'text-neutral-600 hover:text-neutral-300'}`}
      onClick={() => toggle(ks)}
    >{here ? '◆' : '◇'}</button>
  )
}

function Row({ label, k, children }: { label: string; k: AnimProp[]; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[72px_1fr_20px] items-center gap-1">
      <span className="text-neutral-400 text-xs">{label}</span>
      <div>{children}</div>
      <KeyBtn props={k} />
    </div>
  )
}

export default function Properties(p: Props) {
  const { project, frame, selected, selKey, autoKey, commit } = p
  const el = project.elements.find(e => e.id === selected)

  if (p.selection.length > 1) {
    const els = project.elements.filter(e => p.selection.includes(e.id))
    const sameParent = els.every(e => e.parent === els[0].parent)
    return (
      <div className="p-3 space-y-3">
        <div className="font-semibold">{p.selection.length} capas seleccionadas</div>
        <button className="btn btn-primary w-full" disabled={!sameParent} onClick={p.onGroup}>Agrupar (Ctrl+G)</button>
        {!sameParent && <p className="text-[11px] text-amber-300">Solo se pueden agrupar capas que estén al mismo nivel (todas sueltas o todas dentro del mismo grupo).</p>}
        <EffectsBox {...p} />
        {p.onPasteAnim && <button className="btn text-xs w-full" onClick={p.onPasteAnim}>Pegar animación en todas (desde el cuadro {frame})</button>}
        {els.length === 2 && sameParent && (() => {
          const [lo, hi] = [...els].sort((a, b) => project.elements.indexOf(a) - project.elements.indexOf(b))
          return (
            <div className="rounded border border-pink-800/70 bg-pink-950/30 p-2 space-y-2">
              <div className="panel-title text-pink-300">Recorte (máscara)</div>
              <p className="text-[11px] text-neutral-400">«{hi.name}» (la de arriba) se vuelve invisible y «{lo.name}» solo se ve dentro de su forma.</p>
              <button className="btn w-full bg-pink-800 hover:bg-pink-700" onClick={() => {
                commit({ ...project, elements: project.elements.map(e => e.id === hi.id ? { ...e, asMask: true, maskId: undefined } : e.id === lo.id ? { ...e, maskId: hi.id } : e) })
                p.setSelected(lo.id)
              }}>Recortar «{lo.name}» con «{hi.name}»</button>
            </div>
          )
        })()}
        {els.length === 2 && <MorphBox {...p} />}
        <div className="flex gap-1">
          <button className="btn text-xs flex-1" onClick={p.onDuplicate}>Duplicar</button>
          <button className="btn text-xs flex-1 bg-red-900 hover:bg-red-800" onClick={() => { commit(removeTree(project, p.selection)); p.setSelected(null) }}>Borrar</button>
        </div>
        <p className="text-[11px] text-neutral-500">Arrastre cualquiera para mover todas. <b>K</b> pone una clave a todas en este cuadro. <b>Shift+clic</b> agrega o quita capas de la selección.</p>
        <ul className="text-xs text-neutral-400 space-y-0.5">{els.map(e => <li key={e.id} className="truncate">· {e.name}</li>)}</ul>
      </div>
    )
  }

  if (!el) return <ProjectPanel {...p} />

  const cur = propsAt(el, frame)
  const set = (vals: Partial<Record<AnimProp, number | string>>) => commit(applyProps(project, el.id, vals, frame, autoKey))
  const setEl = (fn: (e: El) => El) => commit(mapEl(project, el.id, fn))

  const keyEl = selKey && selKey.id === el.id ? selKey : null
  const keyKf = keyEl ? (() => {
    const tracks = (keyEl.prop ? [keyEl.prop] : Object.keys(el.tracks)) as AnimProp[]
    for (const t of tracks) { const k = el.tracks[t]?.find(kf => kf.frame === keyEl.frame); if (k) return k }
    return null
  })() : null
  const keyEase = keyKf?.ease ?? null

  const withEase = (ease: Ease, bez?: [number, number, number, number]) => mapEl(project, el.id, e => {
    const tracks = { ...e.tracks }
    for (const t of Object.keys(tracks) as AnimProp[]) {
      if (keyEl!.prop && t !== keyEl!.prop) continue
      tracks[t] = tracks[t]!.map(kf => (kf.frame === keyEl!.frame ? { ...kf, ease, bez } : kf))
    }
    return { ...e, tracks }
  })
  const setEase = (ease: Ease) => { if (keyEl) commit(withEase(ease, ease === 'custom' ? (keyKf?.bez ?? [0.65, 0, 0.35, 1]) : undefined)) }

  // Orden de capas entre hermanas (mismo grupo); cada una se mueve con todo lo que contiene
  const sibs = project.elements.filter(e => e.parent === el.parent)
  const si = sibs.indexOf(el)
  const reorder = (to: number) => {
    to = Math.max(0, Math.min(sibs.length - 1, to))
    if (to === si) return
    const block = subtree(el.id, project.elements)
    const ids = new Set(block.map(b => b.id))
    const rest = project.elements.filter(e => !ids.has(e.id))
    const target = subtree(sibs[to].id, project.elements)
    const at = to > si ? rest.indexOf(target[target.length - 1]) + 1 : rest.indexOf(target[0])
    commit({ ...project, elements: [...rest.slice(0, at), ...block, ...rest.slice(at)] })
  }

  const hasFill = !['line', 'svg', 'group', 'camera'].includes(el.type)
  const hasStroke = !['svg', 'group', 'camera'].includes(el.type)
  const isCam = el.type === 'camera'

  return (
    <KeyCtx.Provider value={{ el, frame, toggle: ks => commit(toggleKey(project, el.id, ks, frame)) }}>
    <div className="p-3 space-y-3">
      <div className="flex items-center gap-1">
        <input className="flex-1 font-semibold" value={el.name} onChange={e => p.live(mapEl(project, el.id, x => ({ ...x, name: e.target.value })))} onFocus={p.checkpoint} />
      </div>
      <div className="flex gap-1 flex-wrap">
        <button className="btn text-xs" onClick={() => reorder(sibs.length - 1)} title="Traer al frente">⤒</button>
        <button className="btn text-xs" onClick={() => reorder(si + 1)} title="Subir una capa">↑</button>
        <button className="btn text-xs" onClick={() => reorder(si - 1)} title="Bajar una capa">↓</button>
        <button className="btn text-xs" onClick={() => reorder(0)} title="Enviar al fondo">⤓</button>
        <button className="btn text-xs" onClick={p.onDuplicate} title="Duplicar (Ctrl+D)">Duplicar</button>
        <button className="btn text-xs bg-red-900 hover:bg-red-800" onClick={() => { commit(removeTree(project, [el.id])); p.setSelected(null) }} title="Borrar (Supr)">Borrar</button>
        {el.type === 'group' && <button className="btn text-xs" onClick={p.onUngroup} title="Ctrl+Shift+G">Desagrupar</button>}
        {el.parent && <button className="btn text-xs" onClick={() => p.setSelected(el.parent!)} title="Seleccionar el grupo que la contiene">↖ Grupo</button>}
        {!el.parent && !isCam && el.type !== 'group' && <button className="btn text-xs" title="La manda atrás de todo, la ajusta para cubrir el lienzo y la bloquea" onClick={() => {
          // Cubrir el lienzo conservando la proporción
          const k = Math.max(project.width / cur.w, project.height / cur.h)
          const bg = { ...el, name: el.name.startsWith('Fondo') ? el.name : 'Fondo · ' + el.name, locked: true, inFrame: 0, outFrame: project.frames - 1,
            base: { ...el.base, x: project.width / 2, y: project.height / 2, w: cur.w * k, h: cur.h * k, rotation: 0 }, tracks: {} }
          commit({ ...project, elements: [bg, ...project.elements.filter(x => x.id !== el.id)] })
        }}>Usar como fondo</button>}
      </div>

      {keyEl && keyEase && (
        <div className="rounded border border-amber-700/60 bg-amber-950/30 p-2 space-y-1">
          <div className="panel-title text-amber-300">Fotograma clave · cuadro {keyEl.frame}</div>
          <label className="text-xs text-neutral-400">Curva hasta la siguiente clave</label>
          <select className="w-full" value={keyEase} onChange={e => setEase(e.target.value as Ease)}>
            {EASES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            <option value="custom">Curva propia (editada a mano)</option>
          </select>
          {keyEase !== 'hold' && (
            <CurveEditor
              bez={keyEase === 'custom' ? (keyKf?.bez ?? [0.65, 0, 0.35, 1]) : EASE_BEZ[keyEase as keyof typeof EASE_BEZ]}
              onStart={p.checkpoint}
              onChange={b => p.live(withEase('custom', b))}
            />
          )}
          <div className="text-[11px] text-neutral-500">Supr borra esta clave. Arrástrela en la línea de tiempo para moverla.</div>
        </div>
      )}

      {el.type === 'text' && <TextBox {...p} />}
      <EffectsBox {...p} />
      {!isCam && <FollowBox {...p} />}
      {isCam && <p className="text-[11px] text-orange-300/90">El recuadro naranja es lo que se graba al exportar. Muévalo, cambie «Acercar» o gírelo, con claves como cualquier capa. Con «Vista de cámara» (abajo del lienzo) ve el resultado. Para quitarla, ocúltela 👁 o bórrela.</p>}
      {el.type === 'group' && <p className="text-[11px] text-amber-200/80">Grupo de {project.elements.filter(x => x.parent === el.id).length} capas. Lo que anime aquí mueve todo el conjunto; cada parte conserva su propia animación. Doble clic en el lienzo para entrar a sus partes.</p>}
      {el.parent && <p className="text-[11px] text-neutral-500">Está dentro de un grupo: su posición se mide desde el centro del grupo.</p>}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="panel-title">Transformar</span>
          <span className="text-[11px] text-neutral-500">◇ = clave</span>
        </div>
        <Row label="X" k={['x']}><Num value={cur.x} onChange={v => set({ x: v })} /></Row>
        <Row label="Y" k={['y']}><Num value={cur.y} onChange={v => set({ y: v })} /></Row>
        {isCam
          ? <Row label="Acercar" k={['w', 'h']}><Num value={(project.width / cur.w) * 100} min={5} step={10} suffix="%" onChange={v => { const w = project.width / (v / 100); set({ w, h: w * project.height / project.width }) }} /></Row>
          : <Row label="Ancho" k={['w']}><Num value={cur.w} min={1} onChange={v => set({ w: v })} /></Row>}
        {el.type !== 'line' && !isCam && <Row label="Alto" k={['h']}><Num value={cur.h} min={1} onChange={v => set({ h: v })} /></Row>}
        <Row label="Rotación" k={['rotation']}><Num value={cur.rotation} onChange={v => set({ rotation: v })} suffix="°" /></Row>
        <Row label="Opacidad" k={['opacity']}><Num value={cur.opacity * 100} min={0} max={100} onChange={v => set({ opacity: v / 100 })} suffix="%" /></Row>
        <button className="btn text-xs w-full" onClick={() => commit(toggleKey(project, el.id, ['x', 'y', 'w', 'h', 'rotation', 'opacity'], frame))} title="K">◆ Clave de todo lo de arriba (K)</button>
        <div className="flex gap-1">
          <button className="btn text-xs flex-1" disabled={!Object.keys(el.tracks).length} onClick={p.onCopyAnim} title="Ctrl+Shift+C">Copiar animación</button>
          <button className="btn text-xs flex-1" disabled={!p.onPasteAnim} onClick={p.onPasteAnim} title="Ctrl+Shift+V: desde el cuadro actual">Pegar animación</button>
        </div>
        {!isCam && (
          <div className="grid grid-cols-[72px_1fr] items-start gap-1">
            <span className="text-neutral-400 text-xs pt-1" title="Punto desde el que gira, crece y se voltea">Pivote</span>
            <div className="flex items-center gap-2">
              <div className="grid grid-cols-3 gap-0.5 w-fit">
                {[-0.5, 0, 0.5].flatMap(v => [-0.5, 0, 0.5].map(u => {
                  const on = (el.pivot?.[0] ?? 0) === u && (el.pivot?.[1] ?? 0) === v
                  return <button key={`${u}${v}`} className={`w-5 h-5 rounded-sm border ${on ? 'bg-amber-400 border-amber-300' : 'bg-neutral-800 border-neutral-600 hover:bg-neutral-600'}`} title={u === 0 && v === 0 ? 'Centro' : 'Esquina o borde'} onClick={() => commit(setPivot(project, el.id, u, v))} />
                }))}
              </div>
              <span className="text-[10px] text-neutral-500 leading-tight">También puede arrastrar el punto naranja ✛ en el lienzo.</span>
            </div>
          </div>
        )}
        <label className="text-xs flex items-center gap-1" title="Con 3 o más claves de posición, el movimiento pasa en curva suave por ellas en lugar de ir en línea recta">
          <input type="checkbox" checked={!!el.curve} onChange={e => setEl(x => ({ ...x, curve: e.target.checked }))} />Recorrido curvo (pasa suave por las claves)
        </label>
      </div>

      {(hasFill || hasStroke) && (
        <div className="space-y-1.5">
          <span className="panel-title">Apariencia</span>
          {hasFill && (
            <Row label="Relleno" k={['fill']}>
              <div className="flex items-center gap-2">
                <input type="color" value={String(cur.fill)} disabled={el.noFill} onChange={e => set({ fill: e.target.value })} />
                {el.type !== 'text' && <label className="text-xs flex items-center gap-1"><input type="checkbox" checked={!!el.noFill} onChange={e => setEl(x => ({ ...x, noFill: e.target.checked }))} />sin relleno</label>}
              </div>
            </Row>
          )}
          {hasFill && !el.noFill && (
            <div className="grid grid-cols-[72px_1fr] items-center gap-1">
              <span className="text-neutral-400 text-xs">Tipo</span>
              <div className="flex items-center gap-1">
                <select className="flex-1" value={el.gradient?.type ?? 'solid'} onChange={e => {
                  const v = e.target.value
                  setEl(x => ({ ...x, gradient: v === 'solid' ? undefined : { type: v as 'linear' | 'radial', c2: x.gradient?.c2 ?? '#1e3a8a', angle: x.gradient?.angle ?? 90 } }))
                }}>
                  <option value="solid">Color sólido</option>
                  <option value="linear">Degradado lineal</option>
                  <option value="radial">Degradado radial</option>
                </select>
                {el.gradient && <input type="color" title="Segundo color" value={el.gradient.c2} onChange={e => setEl(x => ({ ...x, gradient: { ...x.gradient!, c2: e.target.value } }))} />}
              </div>
            </div>
          )}
          {el.gradient?.type === 'linear' && !el.noFill && (
            <div className="grid grid-cols-[72px_1fr] items-center gap-1">
              <span className="text-neutral-400 text-xs">Dirección</span>
              <Num value={el.gradient.angle} step={15} suffix="°" onChange={v => setEl(x => ({ ...x, gradient: { ...x.gradient!, angle: v } }))} />
            </div>
          )}
          {hasStroke && <Row label="Borde" k={['stroke']}><input type="color" value={String(cur.stroke)} onChange={e => set({ stroke: e.target.value })} /></Row>}
          {hasStroke && <Row label="Grosor" k={['strokeWidth']}><Num value={cur.strokeWidth} min={0} onChange={v => set({ strokeWidth: v })} /></Row>}
          {hasStroke && <Row label={el.type === 'text' ? 'Escrito' : 'Dibujado'} k={['draw']}><Num value={cur.draw * 100} min={0} max={100} onChange={v => set({ draw: v / 100 })} suffix="%" /></Row>}
          {hasStroke && <p className="text-[11px] text-neutral-500">{el.type === 'text' ? '«Escrito» muestra el texto letra por letra (máquina de escribir): clave en 0 % y luego en 100 %.' : '«Dibujado» anima el contorno como si se trazara: clave en 0 % y luego en 100 %.'}</p>}
        </div>
      )}

      {el.type === 'polygon' && (
        <div className="space-y-1.5">
          <span className="panel-title">Polígono</span>
          <div className="grid grid-cols-[72px_1fr] items-center gap-1">
            <span className="text-xs text-neutral-400">Lados</span>
            <Num value={el.sides ?? 6} min={3} max={40} onChange={v => setEl(x => ({ ...x, sides: Math.round(v) }))} />
          </div>
          <label className="text-xs flex items-center gap-1"><input type="checkbox" checked={!!el.star} onChange={e => setEl(x => ({ ...x, star: e.target.checked }))} />Estrella</label>
        </div>
      )}

      {el.type === 'line' && (
        <label className="text-xs flex items-center gap-1"><input type="checkbox" checked={!!el.arrow} onChange={e => setEl(x => ({ ...x, arrow: e.target.checked }))} />Punta de flecha</label>
      )}

      {!isCam && (
        <div className="space-y-1.5">
          <span className="panel-title">Efectos de imagen</span>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
            <label className="flex items-center gap-1"><input type="checkbox" checked={!!el.shadow} onChange={e => setEl(x => ({ ...x, shadow: e.target.checked }))} />Sombra</label>
          </div>
          {(['sx', 'sy'] as const).map(k => {
            const v = Number(cur[k] ?? 1) * ((k === 'sx' ? el.flipX : el.flipY) ? -1 : 1)
            const legacy = k === 'sx' ? 'flipX' : 'flipY'
            const target = v >= 0 ? -1 : 1
            // Volteo de golpe: la clave anterior queda en «salto» para que cambie en un solo cuadro
            const snap = () => {
              let np = applyProps(project, el.id, { [k]: target * (el[legacy] ? -1 : 1) }, frame, true)
              np = mapEl(np, el.id, x => {
                const t = x.tracks[k]
                if (!t) return x
                const prev = [...t].reverse().find(kf => kf.frame < frame)
                return { ...x, tracks: { ...x.tracks, [k]: t.map(kf => (kf === prev || (prev && kf.frame === prev.frame) ? { ...kf, ease: 'hold' as const } : kf)) } }
              })
              commit(np)
            }
            // Dar la vuelta: pasa por 0 en unos cuadros, como si girara sobre sí mismo
            const turn = () => {
              const dur = Math.max(2, Math.round(project.fps * 0.4))
              const f2 = Math.min(project.frames - 1, frame + dur)
              const base = el[legacy] ? -1 : 1
              let np = applyProps(project, el.id, { [k]: Number(cur[k] ?? 1) }, frame, true)
              np = applyProps(np, el.id, { [k]: target * base }, f2, true)
              commit(np)
            }
            return (
              <Row key={k} label={k === 'sx' ? 'Voltear ↔' : 'Voltear ↕'} k={[k]}>
                <div className="flex gap-1">
                  <button className="btn text-[11px] px-1.5 flex-1" onClick={snap} title="Cambia de lado en este cuadro (clave)">{v < 0 ? 'Desvoltear' : 'Voltear'} aquí</button>
                  <button className="btn text-[11px] px-1.5 flex-1" onClick={turn} title="Da la vuelta en unos cuadros, desde este cuadro (claves)">↻ Girando</button>
                </div>
              </Row>
            )
          })}
          <Row label="Desenfoque" k={['blur']}><Num value={Number(cur.blur ?? 0)} min={0} onChange={v => set({ blur: v })} suffix="px" /></Row>
          <Row label="Brillo" k={['bright']}><Num value={Number(cur.bright ?? 100)} min={0} max={400} step={5} onChange={v => set({ bright: v })} suffix="%" /></Row>
          <Row label="Contraste" k={['contrast']}><Num value={Number(cur.contrast ?? 100)} min={0} max={400} step={5} onChange={v => set({ contrast: v })} suffix="%" /></Row>
          <Row label="Saturación" k={['sat']}><Num value={Number(cur.sat ?? 100)} min={0} max={400} step={10} onChange={v => set({ sat: v })} suffix="%" /></Row>
          <Row label="Tono" k={['hue']}><Num value={Number(cur.hue ?? 0)} step={15} onChange={v => set({ hue: v })} suffix="°" /></Row>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
            <label className="flex items-center gap-1"><input type="checkbox" checked={!!el.grayscale} onChange={e => setEl(x => ({ ...x, grayscale: e.target.checked }))} />Blanco y negro</label>
            <label className="flex items-center gap-1"><input type="checkbox" checked={!!el.sepia} onChange={e => setEl(x => ({ ...x, sepia: e.target.checked }))} />Sepia</label>
            <label className="flex items-center gap-1"><input type="checkbox" checked={!!el.invert} onChange={e => setEl(x => ({ ...x, invert: e.target.checked }))} />Invertir</label>
            <button className="text-neutral-400 hover:text-white underline" onClick={() => setEl(x => {
              const tracks = { ...x.tracks }
              for (const k of ['bright', 'contrast', 'sat', 'hue', 'blur'] as const) delete tracks[k]
              return { ...x, tracks, grayscale: false, sepia: false, invert: false, base: { ...x.base, bright: 100, contrast: 100, sat: 100, hue: 0, blur: 0 } }
            })}>Quitar filtros</button>
          </div>
          {el.type === 'svg' && (() => {
            const cols = listColors(el.svg ?? '')
            if (!cols.length) return <p className="text-[11px] text-neutral-500">{(el.svg ?? '').includes('<image') ? 'Es una foto: cambie sus colores con Tono, Saturación o Brillo.' : ''}</p>
            return (
              <div className="space-y-1">
                <span className="text-xs text-neutral-400">Colores del dibujo (cambia todas las partes de ese color)</span>
                <div className="flex flex-wrap gap-1">
                  {cols.slice(0, 24).map((c, i) => (
                    <input key={i} type="color" value={c.color} title={`${c.color} · ${c.count} parte(s)`}
                      onFocus={p.checkpoint} onPointerDown={p.checkpoint}
                      onChange={e => p.live(mapEl(project, el.id, x => ({ ...x, svg: replaceColor(x.svg ?? '', c.color, e.target.value) })))} />
                  ))}
                </div>
                <p className="text-[10px] text-neutral-500">Para cambiar una sola parte que comparte color con otras, importe el dibujo con «Separar cada parte en su propia capa».</p>
              </div>
            )
          })()}
          <div className="grid grid-cols-[72px_1fr] items-center gap-1">
            <span className="text-neutral-400 text-xs">Fusión</span>
            <select value={el.blend ?? 'normal'} onChange={e => setEl(x => ({ ...x, blend: e.target.value as El['blend'] }))}>
              <option value="normal">Normal</option>
              <option value="multiply">Multiplicar (oscurece)</option>
              <option value="screen">Trama (aclara)</option>
              <option value="overlay">Superponer</option>
              <option value="darken">Oscurecer</option>
              <option value="lighten">Aclarar</option>
              <option value="color-dodge">Sobreexponer color</option>
              <option value="difference">Diferencia</option>
            </select>
          </div>
          {el.maskId && (() => {
            const m = project.elements.find(x => x.id === el.maskId)
            return (
              <div className="rounded border border-pink-800/70 bg-pink-950/30 p-2 space-y-1 text-xs">
                <div>Recortada por «{m?.name ?? '¿?'}»</div>
                <label className="flex items-center gap-1"><input type="checkbox" checked={!!el.maskInvert} onChange={e => setEl(x => ({ ...x, maskInvert: e.target.checked }))} />Invertir (ver solo lo de afuera)</label>
                <div className="flex gap-1">
                  {m && <button className="btn text-xs flex-1" onClick={() => p.setSelected(m.id)}>Editar el recorte</button>}
                  <button className="btn text-xs flex-1" onClick={() => setEl(x => ({ ...x, maskId: undefined, maskInvert: false }))}>Quitar recorte</button>
                </div>
              </div>
            )
          })()}
          {el.asMask && (
            <div className="rounded border border-pink-800/70 bg-pink-950/30 p-2 space-y-1 text-xs">
              <div>Es un recorte (no se ve): {project.elements.filter(x => x.maskId === el.id).map(x => x.name).join(', ') || 'no recorta nada'}. Muévala o anímela para revelar o esconder.</div>
              <button className="btn text-xs w-full" onClick={() => commit({ ...project, elements: project.elements.map(x => x.id === el.id ? { ...x, asMask: false } : x.maskId === el.id ? { ...x, maskId: undefined } : x) })}>Dejar de usarla como recorte</button>
            </div>
          )}
        </div>
      )}

      <div className="space-y-1.5">
        <span className="panel-title">Aparece en pantalla</span>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs text-neutral-400">Desde el cuadro
            <Num value={el.inFrame} min={0} max={el.outFrame} onChange={v => setEl(x => ({ ...x, inFrame: Math.round(v) }))} />
          </label>
          <label className="text-xs text-neutral-400">Hasta el cuadro
            <Num value={el.outFrame} min={el.inFrame} max={project.frames - 1} onChange={v => setEl(x => ({ ...x, outFrame: Math.round(v) }))} />
          </label>
        </div>
        <div className="flex gap-1">
          <button className="btn text-xs flex-1" onClick={() => setEl(x => ({ ...x, inFrame: Math.min(frame, x.outFrame) }))}>Aparece aquí</button>
          <button className="btn text-xs flex-1" onClick={() => setEl(x => ({ ...x, outFrame: Math.max(frame, x.inFrame) }))}>Desaparece aquí</button>
        </div>
      </div>
    </div>
    </KeyCtx.Provider>
  )
}

function ProjectPanel(p: Props) {
  const { project, commit, style, setStyle } = p
  const secs = Math.round((project.frames / project.fps) * 100) / 100
  return (
    <div className="p-3 space-y-4">
      <div className="space-y-1.5">
        <span className="panel-title">Proyecto</span>
        <input className="w-full font-semibold" value={project.name} onFocus={p.checkpoint} onChange={e => p.live({ ...project, name: e.target.value })} />
        <div className="text-xs text-neutral-400">{project.width} × {project.height} px</div>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs text-neutral-400">Cuadros por segundo
            <select className="w-full" value={project.fps} onChange={e => commit(changeFps(project, Number(e.target.value)))}>
              {[12, 24, 25, 30, 50, 60].map(f => <option key={f} value={f}>{f} fps</option>)}
            </select>
          </label>
          <label className="text-xs text-neutral-400">Duración
            <Num value={secs} min={0.1} step={0.5} suffix="s" onChange={v => commit(setDuration(project, v * project.fps))} />
          </label>
        </div>
        {project.audio?.seconds && Math.abs(project.audio.seconds + project.audio.offset / project.fps - secs) > 0.05 && (
          <button className="btn text-xs w-full" onClick={() => commit(setDuration(project, Math.ceil((project.audio!.seconds! + project.audio!.offset / project.fps) * project.fps)))}>
            Ajustar al audio ({(project.audio.seconds + project.audio.offset / project.fps).toFixed(1)} s)
          </button>
        )}
        <div className="flex items-center gap-2 text-xs">
          <span className="text-neutral-400">Fondo</span>
          <input type="color" value={project.background ?? '#ffffff'} disabled={project.background === null} onChange={e => commit({ ...project, background: e.target.value })} />
          <label className="flex items-center gap-1"><input type="checkbox" checked={project.background === null} onChange={e => commit({ ...project, background: e.target.checked ? null : '#ffffff' })} />transparente</label>
        </div>
        <p className="text-[11px] text-neutral-500">Con fondo transparente, la secuencia PNG se puede poner encima de un video en DaVinci.</p>
      </div>

      <div className="space-y-1.5">
        <span className="panel-title">Estilo para lo nuevo</span>
        <div className="flex items-center gap-3 text-xs">
          <label className="flex items-center gap-1">Relleno <input type="color" value={style.fill} onChange={e => setStyle({ ...style, fill: e.target.value })} /></label>
          <label className="flex items-center gap-1">Borde <input type="color" value={style.stroke} onChange={e => setStyle({ ...style, stroke: e.target.value })} /></label>
        </div>
        <div className="grid grid-cols-[72px_1fr] items-center gap-1">
          <span className="text-xs text-neutral-400">Grosor</span>
          <Num value={style.strokeWidth} min={0} onChange={v => setStyle({ ...style, strokeWidth: v })} />
        </div>
      </div>

      <div className="text-[11px] text-neutral-500 space-y-1 border-t border-neutral-800 pt-3">
        <div className="panel-title mb-1">Atajos</div>
        <div><b>Espacio</b> reproducir · <b>← →</b> cuadro a cuadro (<b>Shift</b> ×10)</div>
        <div><b>M</b> marcador (también mientras suena el audio) · <b>, .</b> ir al marcador o clave anterior / siguiente</div>
        <div><b>K</b> clave · <b>Supr</b> borrar · <b>Ctrl+D</b> duplicar</div>
        <div><b>Ctrl+Z / Ctrl+Y</b> deshacer / rehacer</div>
        <div><b>Shift+clic</b> o arrastrar en vacío: varias capas · <b>Ctrl+A</b> todas</div>
        <div><b>Ctrl+G</b> agrupar · <b>Ctrl+Shift+G</b> desagrupar · <b>doble clic</b> entrar al grupo · <b>Alt+clic</b> la parte de adentro</div>
        <div><b>Ctrl+C / Ctrl+V</b> copiar / pegar (también pega SVG copiado de una IA)</div>
        <div><b>V</b> seleccionar · <b>R</b> rectángulo · <b>E</b> elipse · <b>P</b> lápiz · <b>T</b> texto · <b>L</b> línea · <b>A</b> flecha</div>
        <div><b>Ctrl + rueda</b> zoom del lienzo · <b>Shift</b> al arrastrar: proporción / eje</div>
      </div>
    </div>
  )
}

/** Transformar la primera capa elegida en la segunda. */
function MorphBox(p: Props) {
  const { project, frame, selection, commit } = p
  const [secs, setSecs] = useState(1)
  const [swap, setSwap] = useState(false)
  const [a, b] = selection.map(id => project.elements.find(e => e.id === id))
  if (!a || !b) return null
  const [from, to] = swap ? [b, a] : [a, b]
  const ok = MORPHABLE.includes(from.type) && MORPHABLE.includes(to.type) && from.parent === to.parent
  return (
    <div className="rounded border border-violet-700/60 bg-violet-950/30 p-2 space-y-2">
      <div className="panel-title text-violet-300">Transformar una en otra</div>
      <div className="text-xs">«{from.name}» → «{to.name}» <button className="ml-1 text-violet-300 hover:text-white" onClick={() => setSwap(!swap)} title="Invertir">⇄</button></div>
      <div className="grid grid-cols-[1fr_80px] items-center gap-2">
        <span className="text-xs text-neutral-400">Desde este cuadro ({frame}), durante</span>
        <Num value={secs} min={0.1} step={0.5} suffix="s" onChange={setSecs} />
      </div>
      <button className="btn w-full bg-violet-700 hover:bg-violet-600" disabled={!ok} onClick={() => {
        try { commit(morphInto(project, from.id, to.id, frame, Math.round(secs * project.fps))); p.setSelected(from.id) }
        catch (e) { alert((e as Error).message) }
      }}>Transformar</button>
      {!ok && <p className="text-[11px] text-amber-300">Sirve con rectángulos, elipses, polígonos, líneas y trazos del lápiz que estén al mismo nivel (no textos, SVG importados ni grupos).</p>}
      <p className="text-[11px] text-neutral-500">Cambian la forma, el lugar, el tamaño y los colores. La segunda capa queda oculta 👁 como referencia.</p>
    </div>
  )
}

/** Efectos de un clic; con varias capas se pueden escalonar. */
function EffectsBox(p: Props) {
  const { project, frame, selection, commit } = p
  const [fx, setFx] = useState('pop')
  const [secs, setSecs] = useState(0.8)
  const [stagger, setStagger] = useState(0.2)
  const many = selection.length > 1
  const groups = [...new Set(EFFECTS.map(e => e.grupo))]
  const apply = () => {
    let np = project
    const dur = Math.max(1, Math.round(secs * project.fps))
    // Orden de capas de abajo hacia arriba según la selección
    selection.forEach((id, i) => { np = applyEffect(np, id, fx, Math.min(project.frames - 2, frame + Math.round(i * stagger * project.fps)), dur) })
    commit(np)
  }
  return (
    <div className="rounded border border-emerald-800/70 bg-emerald-950/30 p-2 space-y-2">
      <div className="panel-title text-emerald-300">Efectos rápidos</div>
      <select className="w-full" value={fx} onChange={e => setFx(e.target.value)}>
        {groups.map(g => <optgroup key={g} label={g}>{EFFECTS.filter(e => e.grupo === g).map(e => <option key={e.id} value={e.id}>{e.label}</option>)}</optgroup>)}
      </select>
      <div className="grid grid-cols-[1fr_80px] items-center gap-2">
        <span className="text-xs text-neutral-400">Duración</span>
        <Num value={secs} min={0.1} step={0.1} suffix="s" onChange={setSecs} />
        {many && <><span className="text-xs text-neutral-400">Una tras otra, cada</span><Num value={stagger} min={0} step={0.1} suffix="s" onChange={setStagger} /></>}
      </div>
      <button className="btn w-full bg-emerald-700 hover:bg-emerald-600" onClick={apply}>Aplicar desde el cuadro {frame}</button>
    </div>
  )
}

/**
 * Gráfica de la curva entre dos claves: horizontal = tiempo, vertical = cuánto avanzó.
 * Se arrastran los dos puntos de control, como en el editor de curvas de DaVinci.
 */
function CurveEditor({ bez, onChange, onStart }: { bez: [number, number, number, number]; onChange: (b: [number, number, number, number]) => void; onStart: () => void }) {
  const W = 220, H = 150, pad = 30
  const sx = (x: number) => x * W
  const sy = (y: number) => pad + (1 - y) * (H - pad * 2)
  const ref = useRef<SVGSVGElement>(null)
  const drag = useRef<0 | 1 | null>(null)
  const [x1, y1, x2, y2] = bez
  const move = (e: React.PointerEvent) => {
    if (drag.current === null) return
    const r = ref.current!.getBoundingClientRect()
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))
    const y = Math.min(1.6, Math.max(-0.6, 1 - ((((e.clientY - r.top) / r.height) * H) - pad) / (H - pad * 2)))
    const rx = Math.round(x * 100) / 100, ry = Math.round(y * 100) / 100
    onChange(drag.current === 0 ? [rx, ry, x2, y2] : [x1, y1, rx, ry])
  }
  const presets: [string, [number, number, number, number]][] = [
    ['Rebote al final', [0.3, 1.45, 0.6, 1]], ['Toma impulso', [0.4, -0.45, 0.6, 1]], ['Muy suave', [0.8, 0, 0.2, 1]], ['Arranque brusco', [0, 0.9, 0.3, 1]],
  ]
  return (
    <div className="space-y-1">
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="w-full bg-neutral-900 rounded touch-none" onPointerMove={move} onPointerUp={() => (drag.current = null)} onPointerLeave={() => (drag.current = null)}>
        <rect x={0} y={sy(1)} width={W} height={sy(0) - sy(1)} fill="#ffffff08" />
        <line x1={0} y1={sy(0)} x2={W} y2={sy(0)} stroke="#555" strokeDasharray="3 3" />
        <line x1={0} y1={sy(1)} x2={W} y2={sy(1)} stroke="#555" strokeDasharray="3 3" />
        <path d={`M${sx(0)} ${sy(0)} C${sx(x1)} ${sy(y1)} ${sx(x2)} ${sy(y2)} ${sx(1)} ${sy(1)}`} fill="none" stroke="#fbbf24" strokeWidth={2.5} />
        <line x1={sx(0)} y1={sy(0)} x2={sx(x1)} y2={sy(y1)} stroke="#a3a3a3" />
        <line x1={sx(1)} y1={sy(1)} x2={sx(x2)} y2={sy(y2)} stroke="#a3a3a3" />
        {[[x1, y1], [x2, y2]].map(([x, y], i) => (
          <circle key={i} cx={sx(x)} cy={sy(y)} r={7} fill="#fff" stroke="#f59e0b" strokeWidth={2} style={{ cursor: 'grab' }}
            onPointerDown={e => { (e.currentTarget.ownerSVGElement as SVGSVGElement).setPointerCapture(e.pointerId); onStart(); drag.current = i as 0 | 1 }} />
        ))}
        <text x={4} y={sy(0) + 12} fontSize="9" fill="#888">inicio</text>
        <text x={W - 4} y={sy(1) - 4} fontSize="9" fill="#888" textAnchor="end">llega</text>
      </svg>
      <div className="flex flex-wrap gap-1">
        {presets.map(([l, b]) => <button key={l} className="btn text-[10px] px-1.5 py-0.5" onClick={() => { onStart(); onChange(b) }}>{l}</button>)}
      </div>
      <p className="text-[10px] text-neutral-500">Arrastre los puntos blancos. Si la curva sube rápido, arranca rápido; si pasa la línea de arriba, se pasa y regresa (rebote).</p>
    </div>
  )
}

/** Recorrido en bucle: la capa da vueltas por una forma (o por un trazo del lienzo). */
function FollowBox(p: Props) {
  const { project, frame, selected, commit } = p
  const el = project.elements.find(e => e.id === selected)!
  const [open, setOpen] = useState(false)
  const [o, setO] = useState<FollowOpts>({ kind: 'circle', size: 300, lapSecs: 2, from: frame, to: project.frames - 1, reverse: false, pingpong: false, orient: false, centered: false })
  const [err, setErr] = useState<string | null>(null)
  const up = (k: Partial<FollowOpts>) => setO({ ...o, ...k })
  const layers = project.elements.filter(e => e.id !== el.id && e.parent === el.parent && MORPHABLE.includes(e.type))
  const fps = project.fps
  const laps = (o.to - o.from) / (o.lapSecs * fps)
  return (
    <div className="rounded border border-teal-800/70 bg-teal-950/30 p-2 space-y-2">
      <button className="panel-title text-teal-300 w-full text-left" onClick={() => { setOpen(!open); up({ from: frame }) }}>{open ? '▾' : '▸'} Recorrido en bucle</button>
      {open && <>
        <select className="w-full" value={o.kind} onChange={e => up({ kind: e.target.value as PathKind, pingpong: ['line', 'semicircle', 'wave'].includes(e.target.value) ? true : o.pingpong })}>
          {(Object.keys(PATH_LABEL) as PathKind[]).map(k => <option key={k} value={k} disabled={k === 'layer' && !layers.length}>{PATH_LABEL[k]}{k === 'layer' && !layers.length ? ' (dibuje uno primero)' : ''}</option>)}
        </select>
        {o.kind === 'layer'
          ? <select className="w-full" value={o.layerId ?? ''} onChange={e => up({ layerId: e.target.value })}>
              <option value="" disabled>Elija la capa del recorrido…</option>
              {layers.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          : <div className="grid grid-cols-[1fr_90px] items-center gap-2 text-xs">
              <span className="text-neutral-400">Tamaño del recorrido</span>
              <Num value={o.size} min={10} step={20} suffix="px" onChange={v => up({ size: v })} />
            </div>}
        <div className="grid grid-cols-[1fr_90px] items-center gap-2 text-xs">
          <span className="text-neutral-400">Una vuelta dura</span>
          <Num value={o.lapSecs} min={0.1} step={0.25} suffix="s" onChange={v => up({ lapSecs: v })} />
          <span className="text-neutral-400">Desde el cuadro</span>
          <Num value={o.from} min={0} max={project.frames - 2} onChange={v => up({ from: Math.round(v) })} />
          <span className="text-neutral-400">Hasta el cuadro</span>
          <Num value={o.to} min={1} max={project.frames - 1} onChange={v => up({ to: Math.round(v) })} />
        </div>
        <div className="text-[11px] text-neutral-500">≈ {laps.toFixed(1)} vueltas en {((o.to - o.from) / fps).toFixed(1)} s</div>
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
          <label className="flex items-center gap-1"><input type="checkbox" checked={o.reverse} onChange={e => up({ reverse: e.target.checked })} />Al revés</label>
          <label className="flex items-center gap-1"><input type="checkbox" checked={o.pingpong} onChange={e => up({ pingpong: e.target.checked })} />Ir y volver</label>
          <label className="flex items-center gap-1"><input type="checkbox" checked={o.orient} onChange={e => up({ orient: e.target.checked })} />Girar con el camino</label>
          {(o.kind === 'circle' || o.kind === 'eight') && <label className="flex items-center gap-1"><input type="checkbox" checked={!!o.centered} onChange={e => up({ centered: e.target.checked })} />Alrededor de donde está</label>}
        </div>
        <button className="btn w-full bg-teal-700 hover:bg-teal-600" onClick={() => {
          try { setErr(null); commit(applyFollow(project, el.id, o)) } catch (e) { setErr((e as Error).message) }
        }}>Aplicar recorrido</button>
        {err && <p className="text-[11px] text-amber-300">{err}</p>}
        <p className="text-[10px] text-neutral-500">Crea claves de posición (se ven en la trayectoria naranja). Para cambiarlo, ajuste y vuelva a aplicar: reemplaza las claves de ese tramo. Con «Un trazo o figura del lienzo» dibuje antes el camino con el lápiz o una figura; luego puede ocultarlo con 👁.</p>
      </>}
    </div>
  )
}

/** Todo lo del texto: contenido, fuente, tamaño, color, estilo, alineación y espaciado. */
function TextBox(p: Props) {
  const { project, frame, selected, commit, autoKey } = p
  const el = project.elements.find(e => e.id === selected)!
  const cur = propsAt(el, frame)
  // Cambia el texto o su estilo y vuelve a medirlo; conserva la escala que tenga
  const restyle = async (changes: Partial<El>, liveOnly = false) => {
    const next = { ...el, ...changes }
    // Al escribir se mide al instante (la fuente ya está cargada) para no mover el cursor
    if (!liveOnly) await ensureFont(next.fontFamily, next.fontWeight ?? 600, !!next.italic)
    const { ow, oh } = measureText(next)
    const k = el.base.w / (el.ow || el.base.w)
    const np = mapEl(project, el.id, x => ({ ...x, ...changes, ow, oh, base: { ...x.base, w: ow * k, h: oh * k } }))
    if (liveOnly) p.live(np); else commit(np)
  }
  const tog = (on: boolean) => `btn text-xs px-2 ${on ? 'bg-sky-700 hover:bg-sky-600' : ''}`
  return (
    <div className="space-y-1.5">
      <span className="panel-title">Texto</span>
      <textarea id="prop-text" rows={3} className="w-full" value={el.text} onFocus={p.checkpoint}
        style={{ fontFamily: fontOf(el.fontFamily).css, fontStyle: el.italic ? 'italic' : undefined }}
        onChange={e => restyle({ text: e.target.value }, true)} />
      <select className="w-full" value={el.fontFamily ?? 'Sistema'} style={{ fontFamily: fontOf(el.fontFamily).css }} onChange={e => restyle({ fontFamily: e.target.value === 'Sistema' ? undefined : e.target.value })}>
        {(['Sistema', 'Google'] as const).map(gr => (
          <optgroup key={gr} label={gr === 'Sistema' ? 'Fuentes del sistema' : 'Fuentes de Google (necesitan internet la primera vez)'}>
            {FONTS.filter(f => f.group === gr).map(f => <option key={f.name} value={f.name} style={{ fontFamily: f.css }}>{f.name}</option>)}
          </optgroup>
        ))}
      </select>
      <div className="grid grid-cols-[72px_1fr] items-center gap-1">
        <span className="text-neutral-400 text-xs">Tamaño</span>
        <Num value={el.fontSize ?? 48} min={4} max={1000} step={2} suffix="px" onChange={v => restyle({ fontSize: v })} />
        <span className="text-neutral-400 text-xs">Color</span>
        <div className="flex items-center gap-2">
          <input type="color" value={String(cur.fill)} onChange={e => commit(applyProps(project, el.id, { fill: e.target.value }, frame, autoKey))} />
          <span className="text-[10px] text-neutral-500">Contorno y su grosor: en Apariencia</span>
        </div>
        <span className="text-neutral-400 text-xs">Grosor</span>
        <select value={el.fontWeight ?? 600} onChange={e => restyle({ fontWeight: Number(e.target.value) })}>
          <option value={300}>Fina</option><option value={400}>Normal</option><option value={600}>Seminegrita</option><option value={700}>Negrita</option><option value={900}>Extra negrita</option>
        </select>
      </div>
      <div className="flex gap-1 flex-wrap">
        <button className={tog((el.fontWeight ?? 600) >= 700)} title="Negrita" onClick={() => restyle({ fontWeight: (el.fontWeight ?? 600) >= 700 ? 400 : 700 })}><b>N</b></button>
        <button className={tog(!!el.italic)} title="Cursiva" onClick={() => restyle({ italic: !el.italic })}><i>K</i></button>
        <button className={tog(!!el.underline)} title="Subrayado" onClick={() => restyle({ underline: !el.underline })}><u>S</u></button>
        <span className="w-2" />
        {(['left', 'center', 'right'] as const).map(a => (
          <button key={a} className={tog((el.align ?? 'center') === a)} title={a === 'left' ? 'Alinear a la izquierda' : a === 'right' ? 'Alinear a la derecha' : 'Centrar'} onClick={() => restyle({ align: a })}>
            {a === 'left' ? '⯇≡' : a === 'right' ? '≡⯈' : '≡'}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-[72px_1fr] items-center gap-1">
        <span className="text-neutral-400 text-xs">Entre letras</span>
        <Num value={el.letterSpacing ?? 0} step={1} suffix="px" onChange={v => restyle({ letterSpacing: v })} />
        <span className="text-neutral-400 text-xs">Entre líneas</span>
        <Num value={el.lineHeight ?? 1.2} min={0.6} max={4} step={0.1} suffix="×" onChange={v => restyle({ lineHeight: v })} />
      </div>
    </div>
  )
}
