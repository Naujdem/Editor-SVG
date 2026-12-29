import { useCallback, useEffect, useRef, useState } from 'react'
import { cloneTree, newElement, subtree } from './anim'
import { copyAnim, setDuration, deleteKeys, groupEls, mapEl, pasteAnim, removeTree, toggleKey, ungroup, type AnimClip } from './edit'
import { exportFramePng, exportHtml, exportMp4, exportPngSequence } from './exporter'
import { buildPrompt, extractSvg, importSvg, type PromptOpts } from './importSvg'
import { loadProjectFonts } from './fonts'
import IaDialog from './IaDialog'
import { aceptarPropuesta, descartarPropuesta, figurasACapas, ponerPropuesta, type Figura as FiguraIa } from './ia'
import Library, { MIME, type Figura } from './Library'
import Properties from './Properties'
import Stage, { type Tool } from './Stage'
import { download, getAudio, loadLocal, loadStored, projectFile, putAudio, readProjectFile, saveLocal } from './storage'
import Timeline, { type SelKey } from './Timeline'
import type { El, Project } from './types'

const blank = (name = 'Mi animación', width = 1920, height = 1080, fps = 30, secs = 5): Project => ({
  name, width, height, fps, frames: Math.round(fps * secs), background: '#ffffff', elements: [], audio: null,
})

const TOOLS: [Tool, string, string][] = [
  ['select', '➤', 'Seleccionar y mover (V)'],
  ['rect', '▭', 'Rectángulo (R)'],
  ['ellipse', '◯', 'Elipse (E)'],
  ['polygon', '⬡', 'Polígono / estrella'],
  ['line', '╱', 'Línea (L)'],
  ['arrow', '➝', 'Flecha (A)'],
  ['pen', '✎', 'Lápiz: dibujo libre (P)'],
  ['text', 'T', 'Texto (T)'],
]

async function computePeaks(blob: Blob, fps: number): Promise<Float32Array> {
  const ctx = new OfflineAudioContext(1, 44100, 44100)
  const buf = await ctx.decodeAudioData(await blob.arrayBuffer())
  const per = buf.sampleRate / fps
  const n = Math.ceil(buf.length / per)
  const out = new Float32Array(n)
  const chans = Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i))
  let max = 0
  for (let i = 0; i < n; i++) {
    let m = 0
    const a = Math.floor(i * per), b = Math.min(buf.length, Math.floor((i + 1) * per))
    for (const ch of chans) for (let j = a; j < b; j += 4) { const v = Math.abs(ch[j]); if (v > m) m = v }
    out[i] = m
    if (m > max) max = m
  }
  if (max > 0) for (let i = 0; i < n; i++) out[i] /= max
  return out
}

export default function App() {
  const [project, setProject] = useState<Project | null>(() => loadLocal())
  const past = useRef<Project[]>([])
  const future = useRef<Project[]>([])
  const [, force] = useState(0)
  const [frame, setFrameRaw] = useState(0)
  const [selection, setSelectionRaw] = useState<string[]>([])
  const selected = selection[selection.length - 1] ?? null
  const [selKey, setSelKey] = useState<SelKey | null>(null)
  const [tool, setTool] = useState<Tool>('select')
  const [autoKey, setAutoKey] = useState(true)
  const [onion, setOnion] = useState(false)
  const [loop, setLoop] = useState(true)
  const [scrubAudio, setScrubAudio] = useState(true)
  const [playing, setPlaying] = useState(false)
  const [style, setStyle] = useState({ fill: '#38bdf8', stroke: '#0f172a', strokeWidth: 4 })
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null)
  const [peaks, setPeaks] = useState<Float32Array | null>(null)
  const [dialog, setDialog] = useState<null | 'new' | 'svg' | 'export' | 'ia'>(() => (loadLocal() ? null : 'new'))
  const [toast, setToast] = useState<string | null>(null)
  const [panel, setPanel] = useState<'props' | 'lib'>('props')
  const [noText, setNoText] = useState(false)
  const audioEl = useRef<HTMLAudioElement | null>(null)
  const clip = useRef<El[] | null>(null)
  const animClip = useRef<AnimClip | null>(null)
  const pastingAnim = useRef(false)
  const [hasAnimClip, setHasAnimClip] = useState(false)
  const projRef = useRef(project)
  projRef.current = project

  const say = (m: string) => { setToast(m); setTimeout(() => setToast(t => (t === m ? null : t)), 3500) }

  // --- Historial ---
  const checkpoint = useCallback(() => {
    if (!projRef.current) return
    past.current.push(projRef.current)
    if (past.current.length > 200) past.current.shift()
    future.current = []
  }, [])
  const live = useCallback((p: Project) => { projRef.current = p; setProject(p) }, [])
  const commit = useCallback((p: Project) => { checkpoint(); live(p) }, [checkpoint, live])
  const undo = () => { const prev = past.current.pop(); if (prev && project) { future.current.push(project); live(prev); force(x => x + 1) } }
  const redo = () => { const nx = future.current.pop(); if (nx && project) { past.current.push(project); live(nx); force(x => x + 1) } }

  const setSelection = (ids: string[]) => { setSelectionRaw(ids); const last = ids[ids.length - 1]; if (!last || selKey?.id !== last) setSelKey(null) }
  const setSelected = (id: string | null) => setSelection(id ? [id] : [])
  const toggleSelect = (id: string) => setSelection(selection.includes(id) ? selection.filter(i => i !== id) : [...selection, id])

  /** Duplica las capas indicadas (con lo que contengan) y deja seleccionadas las copias. */
  const duplicate = (p: Project, ids0: string[], dx = 20) => {
    // La cámara es una sola: no se duplica
    const ids = ids0.filter(id => p.elements.find(e => e.id === id)?.type !== 'camera')
    if (!ids.length) return
    let els = [...p.elements]
    const news: string[] = []
    for (const id of ids) {
      const copy = cloneTree(id, p.elements)
      const root = copy.find(c => c.parent === p.elements.find(e => e.id === id)?.parent)!
      root.name += ' copia'
      root.base.x += dx; root.base.y += dx
      const lastIdx = els.indexOf(subtree(id, els).slice(-1)[0])
      els = [...els.slice(0, lastIdx + 1), ...copy, ...els.slice(lastIdx + 1)]
      news.push(root.id)
    }
    commit({ ...p, elements: els }); setSelection(news)
  }
  const doCopyAnim = () => {
    const p = projRef.current, s = p?.elements.find(e => e.id === selected)
    if (!s) return
    const c = copyAnim(s)
    if (!c) { say('Esa capa no tiene animación para copiar.'); return }
    animClip.current = c; setHasAnimClip(true)
    say('Animación copiada. Seleccione otras capas, vaya al cuadro de inicio y péguela (Ctrl+Shift+V).')
  }
  const doPasteAnim = () => {
    const p = projRef.current
    if (!p || !animClip.current || !selection.length) return
    let np = p
    for (const id of selection) np = pasteAnim(np, id, animClip.current, frameRef.current)
    commit(np); say('Animación pegada desde el cuadro ' + frameRef.current)
  }
  const doGroup = () => {
    const p = projRef.current
    if (!p || !selection.length) return
    const r = groupEls(p, selection.filter(id => p.elements.find(e => e.id === id)?.type !== 'camera'), frameRef.current)
    if (r) { commit(r.project); setSelected(r.groupId); say('Grupo creado. Doble clic sobre él para entrar a sus partes.') }
  }
  const doUngroup = () => {
    const p = projRef.current
    const g = p?.elements.find(e => e.id === selected)
    if (!p || !g || g.type !== 'group') return
    const kids = p.elements.filter(e => e.parent === g.id).map(e => e.id)
    if (Object.keys(g.tracks).length) say('El grupo tenía animación: las partes quedan como se ven en este cuadro.')
    commit(ungroup(p, g.id, frameRef.current)); setSelection(kids)
  }

  // Al deshacer o borrar, la selección no puede apuntar a capas que ya no existen
  useEffect(() => {
    if (!project) return
    const ok = selection.filter(id => project.elements.some(e => e.id === id))
    if (ok.length !== selection.length) setSelection(ok)
  }, [project]) // eslint-disable-line react-hooks/exhaustive-deps

  // Fuentes de Google del proyecto (al abrir o recargar)
  const fontsFor = useRef<string>('')
  useEffect(() => {
    if (!project) return
    const key = project.elements.filter(e => e.type === 'text' && e.fontFamily).map(e => e.fontFamily).join(',')
    if (key !== fontsFor.current) { fontsFor.current = key; loadProjectFonts(project) }
  }, [project])

  // Guardado automático
  useEffect(() => {
    if (!project) return
    const t = setTimeout(() => saveLocal(project), 400)
    return () => clearTimeout(t)
  }, [project])

  // Copia completa del proyecto (la de localStorage puede faltar si tiene fotos pesadas)
  useEffect(() => {
    loadStored().then(p => {
      if (!p) return
      const cur = projRef.current
      if (!cur || JSON.stringify(cur) !== JSON.stringify(p)) { live(p); setDialog(null) }
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Audio guardado
  useEffect(() => { getAudio().then(b => { if (b) setAudioBlob(b) }).catch(() => {}) }, [])
  useEffect(() => {
    if (!audioBlob) { audioEl.current = null; setPeaks(null); return }
    const url = URL.createObjectURL(audioBlob)
    const a = new Audio(url)
    a.preload = 'auto'
    audioEl.current = a
    return () => { a.pause(); URL.revokeObjectURL(url) }
  }, [audioBlob])
  useEffect(() => {
    if (!audioBlob || !project) return
    computePeaks(audioBlob, project.fps).then(setPeaks).catch(() => say('No se pudo leer el audio de ese archivo. Pruebe con MP3, WAV o un MP4 normal.'))
  }, [audioBlob, project?.fps]) // eslint-disable-line react-hooks/exhaustive-deps

  // Si la pista es un video, se puede ver detrás del lienzo
  const [refVideoUrl, setRefVideoUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!audioBlob || !audioBlob.type.startsWith('video/')) { setRefVideoUrl(null); return }
    const u = URL.createObjectURL(audioBlob)
    setRefVideoUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [audioBlob])

  // --- Reproducción ---
  const frameRef = useRef(frame)
  frameRef.current = frame
  const scrubTimer = useRef<number | undefined>(undefined)
  const setFrame = (f: number) => {
    setFrameRaw(f)
    const a = audioEl.current, p = projRef.current
    if (!playing && scrubAudio && a && p?.audio) {
      const t = (f - p.audio.offset) / p.fps
      if (t >= 0 && t < a.duration) {
        a.currentTime = t
        a.volume = p.audio.volume
        a.play().catch(() => {})
        clearTimeout(scrubTimer.current)
        scrubTimer.current = window.setTimeout(() => a.pause(), Math.max(60, 1000 / p.fps * 1.5))
      }
    }
  }

  useEffect(() => {
    if (!playing || !project) return
    const a = audioEl.current
    const fps = project.fps
    let startFrame = frameRef.current >= project.frames - 1 ? 0 : frameRef.current
    let t0 = performance.now()
    let audioTimer: number | undefined
    const syncAudio = (f: number) => {
      if (!a || !project.audio) return
      a.pause()
      clearTimeout(audioTimer)
      a.volume = project.audio.volume
      const t = (f - project.audio.offset) / fps
      if (t >= 0) { if (t < a.duration) { a.currentTime = t; a.play().catch(() => {}) } }
      else audioTimer = window.setTimeout(() => { a.currentTime = 0; a.play().catch(() => {}) }, -t * 1000)
    }
    syncAudio(startFrame)
    let raf = 0
    const tick = () => {
      let f = startFrame + Math.floor(((performance.now() - t0) / 1000) * fps)
      if (f >= project.frames) {
        if (loop) { startFrame = 0; t0 = performance.now(); f = 0; syncAudio(0) }
        else { setFrameRaw(project.frames - 1); setPlaying(false); return }
      }
      if (f !== frameRef.current) setFrameRaw(f)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(raf); clearTimeout(audioTimer); a?.pause() }
  }, [playing, loop, project?.fps, project?.frames, project?.audio?.offset]) // eslint-disable-line react-hooks/exhaustive-deps

  const togglePlay = () => setPlaying(p => !p)

  // --- Importar ---
  const doImport = (text: string, split: boolean, name?: string, fit?: number, at?: [number, number]) => {
    if (!project) return
    try {
      let els = importSvg(text, project, split, name, fit)
      if (at) {
        // centrar el conjunto donde se soltó
        const cx = els.reduce((a, e) => a + e.base.x, 0) / els.length, cy = els.reduce((a, e) => a + e.base.y, 0) / els.length
        els = els.map(e => ({ ...e, base: { ...e.base, x: Math.round(e.base.x + at[0] - cx), y: Math.round(e.base.y + at[1] - cy) } }))
      }
      commit({ ...project, elements: [...project.elements, ...els] })
      setSelected(els[els.length - 1].id)
      say(els.length > 1 ? `Importado en ${els.length} capas` : 'SVG importado')
      return true
    } catch (e) { say((e as Error).message); return false }
  }

  /** Foto o imagen como capa; las muy grandes se reducen para que el proyecto no pese tanto. */
  const addImage = async (file: Blob, name: string) => {
    const p = projRef.current
    if (!p) return
    const url = URL.createObjectURL(file)
    try {
      const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url })
      const k = Math.min(1, 2048 / Math.max(img.naturalWidth, img.naturalHeight))
      const w = Math.round(img.naturalWidth * k), h = Math.round(img.naturalHeight * k)
      const c = document.createElement('canvas'); c.width = w; c.height = h
      c.getContext('2d')!.drawImage(img, 0, 0, w, h)
      const data = c.toDataURL(file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png', 0.9)
      const s = Math.min((p.width * 0.6) / w, (p.height * 0.6) / h)
      const el = newElement('svg', p, { name, svg: `<image href="${data}" width="${w}" height="${h}" preserveAspectRatio="none"/>`, ow: w, oh: h }, { w: w * s, h: h * s, strokeWidth: 0 })
      commit({ ...p, elements: [...p.elements, el] }); setSelected(el.id)
      say('Imagen agregada')
    } catch { say('No se pudo abrir esa imagen.') } finally { URL.revokeObjectURL(url) }
  }

  // --- Dibujo propuesto por la IA ---
  const ponerFiguras = (fotoId: string, figuras: FiguraIa[]): string | null => {
    const p = projRef.current
    const foto = p?.elements.find(e => e.id === fotoId)
    if (!p || !foto) return 'La foto ya no está en el lienzo.'
    const capas = figurasACapas(p, foto, figuras, frameRef.current)
    if (!capas.length) return 'La respuesta no traía figuras que se pudieran dibujar. Pruebe otra vez.'
    commit(ponerPropuesta(p, fotoId, capas))
    setSelected(capas[capas.length - 1].id); setTool('select'); setDialog(null)
    return null
  }
  const aceptarIa = () => {
    const p = projRef.current
    if (!p) return
    const r = aceptarPropuesta(p, frameRef.current)
    commit(r.project); setSelected(r.grupo)
    say('Dibujo aceptado. La foto quedó oculta (👁 en la línea de tiempo para verla).')
  }
  const descartarIa = (otra: boolean) => {
    const p = projRef.current
    if (!p?.propuesta) return
    const foto = p.propuesta.foto
    commit(descartarPropuesta(p))
    setSelected(foto)
    if (otra) setDialog('ia')
  }

  const addFigura = (f: Figura, split: boolean, at?: [number, number]) =>
    doImport(noText ? f.svg.replace(/<text[\s\S]*?<\/text>/g, '') : f.svg, split, f.nombre, f.grupo === 'Laboratorio' ? 0.3 : 0.6, at)

  /** Agrega capas guardadas o copiadas (con sus grupos), con id nuevos. */
  const addMine = (src: El[], dx = 0) => {
    const p = projRef.current
    if (!p) return
    // Una sola cámara por proyecto
    if (p.elements.some(e => e.type === 'camera')) src = src.filter(e => e.type !== 'camera')
    if (!src.length) return
    const ids = new Set(src.map(e => e.id))
    const roots = src.filter(e => !e.parent || !ids.has(e.parent))
    const all = roots.flatMap(r => cloneTree(r.id, src))
    const newRoots = all.filter(e => !e.parent || !all.some(o => o.id === e.parent))
    for (const e of all) {
      e.inFrame = Math.min(e.inFrame, p.frames - 1)
      e.outFrame = Math.min(Math.max(e.outFrame, e.inFrame), p.frames - 1)
      // Si se copió desde dentro de un grupo que sigue existiendo, se pega en ese mismo grupo
      if (newRoots.includes(e)) { if (!p.elements.some(o => o.id === e.parent)) e.parent = undefined; e.base.x += dx; e.base.y += dx }
    }
    commit({ ...p, elements: [...p.elements, ...all] })
    setSelection(newRoots.map(r => r.id))
  }

  const dropAt = (e: React.DragEvent): [number, number] | undefined => {
    const svg = document.querySelector('svg[data-stage]') as SVGSVGElement | null
    if (!svg) return
    const r = svg.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse())
    return [pt.x, pt.y]
  }

  const loadAudioFile = async (f: File) => {
    if (!project) return
    await putAudio(f).catch(() => {})
    setAudioBlob(f)
    // La animación dura lo mismo que el audio (se puede cambiar después)
    const secs = await new Promise<number>(res => {
      const a = document.createElement(f.type.startsWith('video/') ? 'video' : 'audio')
      const u = URL.createObjectURL(f)
      a.preload = 'metadata'
      a.onloadedmetadata = () => { res(isFinite(a.duration) ? a.duration : 0); URL.revokeObjectURL(u) }
      a.onerror = () => { res(0); URL.revokeObjectURL(u) }
      a.src = u
    })
    const p0 = projRef.current!
    let np: Project = { ...p0, audio: { name: f.name, offset: 0, volume: 1, seconds: secs || undefined } }
    if (secs > 0) {
      np = setDuration(np, Math.ceil(secs * p0.fps))
      say(`La animación ahora dura ${secs.toFixed(1)} s, igual que el audio.`)
    }
    commit(np)
  }
  const removeAudio = async () => {
    if (!project) return
    await putAudio(null).catch(() => {})
    setAudioBlob(null)
    commit({ ...project, audio: null })
  }

  const openFile = async (f: File) => {
    try {
      if (f.name.toLowerCase().endsWith('.svg')) { doImport(await f.text(), true, f.name.replace(/\.svg$/i, '')); return }
      if (f.type.startsWith('image/')) { await addImage(f, f.name.replace(/\.[^.]+$/, '')); return }
      // Un video (MP4, MOV…) también sirve: se usa su audio para cuadrar la animación
      if (f.type.startsWith('audio/') || f.type.startsWith('video/') || /\.(mp3|wav|ogg|m4a|aac|flac|mp4|mov|webm|mkv)$/i.test(f.name)) { loadAudioFile(f); return }
      const { project: p, audio } = await readProjectFile(f)
      past.current = []; future.current = []
      live(p); setFrameRaw(0); setSelected(null)
      await putAudio(audio).catch(() => {})
      setAudioBlob(audio)
      say('Proyecto abierto')
    } catch (e) { say((e as Error).message) }
  }

  // --- Teclado y portapapeles ---
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || dialog) return
      const p = projRef.current
      if (!p) return
      const ctrl = e.ctrlKey || e.metaKey
      const sel = p.elements.find(x => x.id === selected)
      if (e.key === ' ') { e.preventDefault(); togglePlay() }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); setFrame(Math.max(0, frameRef.current - (e.shiftKey ? 10 : 1))) }
      else if (e.key === 'ArrowRight') { e.preventDefault(); setFrame(Math.min(p.frames - 1, frameRef.current + (e.shiftKey ? 10 : 1))) }
      else if (!ctrl && e.key.toLowerCase() === 'm') {
        // Marcador: se puede poner mientras se reproduce, al ritmo del audio
        const f = frameRef.current, ms = p.markers ?? []
        commit({ ...p, markers: ms.includes(f) ? ms.filter(x => x !== f) : [...ms, f].sort((a, b) => a - b) })
      }
      else if (e.key === ',' || e.key === '.') {
        // Saltar al marcador o clave anterior / siguiente
        const stops = new Set<number>(p.markers ?? [])
        const s = p.elements.find(x => x.id === selected)
        if (s) Object.values(s.tracks).forEach(t => t?.forEach(k => stops.add(k.frame)))
        const list = [...stops].sort((a, b) => a - b)
        const f = frameRef.current
        const to = e.key === ',' ? list.filter(x => x < f).pop() : list.find(x => x > f)
        if (to !== undefined) setFrame(to)
      }
      else if (e.key === 'Home') setFrame(0)
      else if (e.key === 'End') setFrame(p.frames - 1)
      else if (ctrl && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo() }
      else if (ctrl && e.key.toLowerCase() === 'y') { e.preventDefault(); redo() }
      else if (ctrl && e.key.toLowerCase() === 's') { e.preventDefault(); saveFile() }
      else if (ctrl && e.key.toLowerCase() === 'd' && sel) { e.preventDefault(); duplicate(p, selection) }
      else if (ctrl && e.key.toLowerCase() === 'g') { e.preventDefault(); if (e.shiftKey) doUngroup(); else doGroup() }
      else if (ctrl && e.key.toLowerCase() === 'a') { e.preventDefault(); const parent = sel?.parent; setSelection(p.elements.filter(x => x.parent === parent && !x.locked).map(x => x.id)) }
      else if (ctrl && e.shiftKey && e.key.toLowerCase() === 'c' && sel) { e.preventDefault(); doCopyAnim() }
      else if (ctrl && e.shiftKey && e.key.toLowerCase() === 'v' && sel) { e.preventDefault(); pastingAnim.current = true; setTimeout(() => { pastingAnim.current = false }, 300); doPasteAnim() }
      else if (ctrl && e.key.toLowerCase() === 'c' && sel) clip.current = selection.flatMap(id => subtree(id, p.elements)).filter((x, i, a) => a.findIndex(y => y.id === x.id) === i).map(x => structuredClone(x))
      else if ((e.key === 'Delete' || e.key === 'Backspace') && selKey && sel && selKey.id === sel.id) {
        commit(mapEl(p, sel.id, x => deleteKeys(x, selKey.frame, selKey.prop))); setSelKey(null)
      }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { commit(removeTree(p, selection)); setSelected(null) }
      else if (e.key === 'Escape') { if (tool !== 'select') setTool('select'); else setSelected(null) }
      else if (!ctrl && e.key.toLowerCase() === 'k' && sel) {
        let np = p
        for (const id of selection) np = toggleKey(np, id, ['x', 'y', 'w', 'h', 'rotation', 'opacity'], frameRef.current)
        commit(np)
      }
      else if (!ctrl && !e.altKey) {
        const map: Record<string, Tool> = { v: 'select', r: 'rect', e: 'ellipse', p: 'pen', t: 'text', l: 'line', a: 'arrow' }
        const tl = map[e.key.toLowerCase()]
        if (tl) setTool(tl)
      }
    }
    const onPaste = (e: ClipboardEvent) => {
      if (pastingAnim.current) { pastingAnim.current = false; e.preventDefault(); return }
      const t = e.target as HTMLElement
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || dialog) return
      const p = projRef.current
      if (!p) return
      const text = e.clipboardData?.getData('text') ?? ''
      if (extractSvg(text)) { e.preventDefault(); doImport(text, true); return }
      const file = Array.from(e.clipboardData?.files ?? []).find(f => f.type === 'image/svg+xml')
      if (file) { e.preventDefault(); file.text().then(s => doImport(s, true)); return }
      const img = Array.from(e.clipboardData?.files ?? []).find(f => f.type.startsWith('image/'))
      if (img) { e.preventDefault(); addImage(img, 'Imagen pegada'); return }
      if (clip.current?.length) addMine(clip.current, 20)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('paste', onPaste)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('paste', onPaste) }
  })

  const saveFile = async () => {
    if (!project) return
    download(await projectFile(project, audioBlob), `${project.name || 'animacion'}.anim.json`)
  }

  const fileInput = useRef<HTMLInputElement>(null)

  if (!project) return <NewDialog onCreate={p => { live(p); setDialog(null) }} />

  const sel = project.elements.find(e => e.id === selected)

  return (
    <div
      className="h-full flex flex-col"
      onDragOver={e => e.preventDefault()}
      onDrop={async e => {
        e.preventDefault()
        const fig = e.dataTransfer.getData(MIME)
        if (fig) {
          const { fig: f, split } = JSON.parse(fig) as { fig: Figura; split: boolean }
          addFigura(f, split, dropAt(e))
          return
        }
        const f = e.dataTransfer.files[0]; if (f) openFile(f)
      }}
    >
      {/* Barra superior */}
      <div className="flex items-center gap-1.5 px-2 py-1.5 border-b border-neutral-700 bg-neutral-800/60">
        <span className="font-bold text-sky-400 mr-2">▶ Editor de animaciones</span>
        <button className="btn" onClick={() => setDialog('new')}>Nuevo</button>
        <button className="btn" onClick={() => fileInput.current?.click()} title="Proyecto (.anim.json), SVG o audio">Abrir…</button>
        <button className="btn" onClick={saveFile} title="Ctrl+S">Guardar archivo</button>
        <span className="w-px h-6 bg-neutral-700 mx-1" />
        <button className="btn" onClick={() => setDialog('svg')}>Importar / pegar SVG</button>
        <label className="btn cursor-pointer" title="PNG, JPG… También puede arrastrarla o pegarla con Ctrl+V">
          🖼 Imagen
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) addImage(f, f.name.replace(/\.[^.]+$/, '')); e.target.value = '' }} />
        </label>
        <button className="btn" title="La IA propone un dibujo a partir de una foto; usted lo corrige con los nodos" disabled={!!project.propuesta} onClick={() => { setPlaying(false); setDialog('ia') }}>✨ Dibujar foto</button>
        <button className="btn" title="Agrega una cámara para acercarse, seguir algo o girar la escena" onClick={() => {
          const cam = project.elements.find(e => e.type === 'camera')
          if (cam) { setSelected(cam.id); return }
          const c = newElement('camera', project, { name: 'Cámara' }, { w: project.width, h: project.height, strokeWidth: 0 })
          commit({ ...project, elements: [...project.elements, c] }); setSelected(c.id)
          say('Cámara agregada: el recuadro naranja es lo que se graba. Anímelo como cualquier capa.')
        }}>🎥 Cámara</button>
        <label className="btn cursor-pointer">
          ♪ {project.audio ? 'Cambiar audio' : 'Agregar audio'}
          <input type="file" accept="audio/*,video/*" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) loadAudioFile(f); e.target.value = '' }} />
        </label>
        {project.audio && (
          <span className="flex items-center gap-1 text-xs">
            <span className="text-neutral-400">vol</span>
            <input type="range" min={0} max={1} step={0.05} value={project.audio.volume} className="w-16 p-0 border-0 bg-transparent" onChange={e => live({ ...project, audio: { ...project.audio!, volume: Number(e.target.value) } })} />
            <button className="text-neutral-400 hover:text-red-400" title="Quitar audio" onClick={removeAudio}>✕</button>
          </span>
        )}
        <span className="w-px h-6 bg-neutral-700 mx-1" />
        <button className="btn" onClick={undo} disabled={!past.current.length} title="Ctrl+Z">↶</button>
        <button className="btn" onClick={redo} disabled={!future.current.length} title="Ctrl+Y">↷</button>
        <div className="flex-1" />
        <button className="btn btn-primary" onClick={() => { setPlaying(false); setDialog('export') }}>Exportar…</button>
        <input ref={fileInput} type="file" className="hidden" accept=".json,.svg,audio/*,video/*,image/*" onChange={e => { const f = e.target.files?.[0]; if (f) openFile(f); e.target.value = '' }} />
      </div>

      {project.propuesta && (
        <div className="flex flex-wrap items-center gap-2 px-3 py-1.5 bg-purple-950/60 border-b border-purple-800 text-xs">
          <span className="flex-1">✨ <b>Propuesta de la IA.</b> Toque una figura y arrastre sus nodos. Supr borra las que sobren.</span>
          <button className="btn btn-primary" onClick={aceptarIa}>✓ Aceptar</button>
          <button className="btn" onClick={() => descartarIa(true)}>↻ Pedir otra</button>
          <button className="btn" onClick={() => descartarIa(false)}>✕ Descartar</button>
        </div>
      )}

      <div className="flex-1 flex min-h-0">
        {/* Herramientas */}
        <div className="w-11 flex flex-col items-center gap-1 py-2 border-r border-neutral-700 bg-neutral-900">
          {TOOLS.map(([t, icon, label]) => (
            <button key={t} className={`tool ${tool === t ? 'tool-on' : ''}`} title={label} onClick={() => setTool(t)}>{icon}</button>
          ))}
        </div>

        <Stage
          refVideo={refVideoUrl && project.audio ? { url: refVideoUrl, offset: project.audio.offset } : null} playing={playing}
          project={project} frame={frame} selected={selected} selection={selection} setSelection={setSelection} tool={tool} autoKey={autoKey} onion={onion} style={style}
          setSelected={setSelected} setTool={setTool} checkpoint={checkpoint} live={live}
        />

        {/* Propiedades */}
        <div className="w-72 border-l border-neutral-700 bg-neutral-900 flex flex-col min-h-0">
          <div className="flex border-b border-neutral-700 text-xs">
            {([['props', 'Propiedades'], ['lib', 'Biblioteca']] as const).map(([k, l]) => (
              <button key={k} className={`flex-1 py-1.5 ${panel === k ? 'bg-neutral-800 text-white border-b-2 border-sky-500' : 'text-neutral-400 hover:text-neutral-200'}`} onClick={() => setPanel(k)}>{l}</button>
            ))}
          </div>
          <div className="flex-1 overflow-y-auto">
          {panel === 'lib' ? <Library project={project} noText={noText} setNoText={setNoText} onAdd={(f, sp) => addFigura(f, sp)} onAddMine={els => addMine(els)} selectedTree={selection.flatMap(id => subtree(id, project.elements))} say={say} /> : <Properties
            key={selection.length > 1 ? 'varias' : sel?.id ?? 'proyecto'}
            project={project} frame={frame} selected={selected} setSelected={setSelected} selKey={selKey}
            onCopyAnim={doCopyAnim} onPasteAnim={hasAnimClip ? doPasteAnim : undefined}
            selection={selection} onGroup={doGroup} onUngroup={doUngroup} onDuplicate={() => duplicate(project, selection)}
            autoKey={autoKey} commit={commit} checkpoint={checkpoint} live={live} style={style} setStyle={setStyle}
          />}
          </div>
        </div>
      </div>

      <Timeline
        project={project} frame={frame} setFrame={setFrame} selected={selected} setSelected={setSelected} selection={selection} toggleSelect={toggleSelect}
        selKey={selKey} setSelKey={setSelKey} checkpoint={checkpoint} live={live} peaks={peaks}
        playing={playing} togglePlay={togglePlay} loop={loop} setLoop={setLoop}
        autoKey={autoKey} setAutoKey={setAutoKey} onion={onion} setOnion={setOnion}
        scrubAudio={scrubAudio} setScrubAudio={setScrubAudio}
      />

      {dialog === 'new' && <NewDialog onCancel={() => setDialog(null)} onCreate={p => {
        past.current = []; future.current = []
        live(p); setFrameRaw(0); setSelection([]); setDialog(null)
        putAudio(null).catch(() => {}); setAudioBlob(null)
      }} />}
      {dialog === 'svg' && <SvgDialog onCancel={() => setDialog(null)} onImport={(t, split) => { if (doImport(t, split)) setDialog(null) }} />}
      {dialog === 'ia' && (
        <Modal title="Dibujar a partir de una foto" onClose={() => setDialog(null)}>
          <IaDialog foto={sel} onFile={file => addImage(file, file.name.replace(/\.[^.]+$/, ''))} onFiguras={ponerFiguras} />
        </Modal>
      )}
      {dialog === 'export' && <ExportDialog project={project} frame={frame} audio={audioBlob} onClose={() => setDialog(null)} />}

      {toast && <div className="fixed bottom-80 left-1/2 -translate-x-1/2 bg-neutral-800 border border-neutral-600 rounded px-3 py-2 shadow-xl z-50">{toast}</div>}
    </div>
  )
}

function Modal({ title, children, onClose }: { title: string; children: React.ReactNode; onClose?: () => void }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/60 grid place-items-center p-4" onPointerDown={e => { if (e.target === e.currentTarget) onClose?.() }}>
      <div className="bg-neutral-900 border border-neutral-700 rounded-lg shadow-2xl w-full max-w-lg p-5 space-y-4 max-h-full overflow-y-auto">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">{title}</h2>
          {onClose && <button className="text-neutral-400 hover:text-white" onClick={onClose}>✕</button>}
        </div>
        {children}
      </div>
    </div>
  )
}

function NewDialog({ onCreate, onCancel }: { onCreate: (p: Project) => void; onCancel?: () => void }) {
  const [name, setName] = useState('Mi animación')
  const [size, setSize] = useState('1920x1080')
  const [fps, setFps] = useState(30)
  const [secs, setSecs] = useState(5)
  const [transparent, setTransparent] = useState(false)
  const [w, h] = size.split('x').map(Number)
  return (
    <Modal title="Nueva animación" onClose={onCancel}>
      <label className="block text-xs text-neutral-400">Nombre<input className="w-full mt-1" value={name} onChange={e => setName(e.target.value)} /></label>
      <label className="block text-xs text-neutral-400">Tamaño
        <select className="w-full mt-1" value={size} onChange={e => setSize(e.target.value)}>
          <option value="1920x1080">1920 × 1080 · video horizontal (YouTube)</option>
          <option value="3840x2160">3840 × 2160 · 4K horizontal</option>
          <option value="1080x1920">1080 × 1920 · vertical (Shorts / Reels)</option>
          <option value="1080x1080">1080 × 1080 · cuadrado</option>
          <option value="1280x720">1280 × 720 · HD liviano</option>
        </select>
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-xs text-neutral-400">Cuadros por segundo
          <select className="w-full mt-1" value={fps} onChange={e => setFps(Number(e.target.value))}>
            {[12, 24, 25, 30, 50, 60].map(f => <option key={f} value={f}>{f} fps</option>)}
          </select>
        </label>
        <label className="block text-xs text-neutral-400">Duración (segundos)
          <input type="number" min={0.5} step={0.5} className="w-full mt-1" value={secs} onChange={e => setSecs(Number(e.target.value))} />
        </label>
      </div>
      <p className="text-[11px] text-neutral-500 leading-relaxed">
        Use los mismos fps que su proyecto de DaVinci para que los cuadros coincidan. Para verlos en DaVinci Resolve: menú
        <b> Archivo → Configuración del proyecto → Configuración maestra → Velocidad de fotogramas de la línea de tiempo</b>. Si no lo ha cambiado, suele ser 24 o 30.
        Se puede cambiar después sin perder la animación.
      </p>
      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={transparent} onChange={e => setTransparent(e.target.checked)} />Fondo transparente (para poner la animación encima de un video)</label>
      <div className="flex justify-end gap-2">
        {onCancel && <button className="btn" onClick={onCancel}>Cancelar</button>}
        <button className="btn btn-primary" onClick={() => onCreate({ ...blank(name, w, h, fps, Math.max(0.5, secs || 5)), background: transparent ? null : '#ffffff' })}>Crear</button>
      </div>
    </Modal>
  )
}

function SvgDialog({ onImport, onCancel }: { onImport: (text: string, split: boolean) => void; onCancel: () => void }) {
  const [text, setText] = useState('')
  const [split, setSplit] = useState(true)
  return (
    <Modal title="Importar o pegar SVG" onClose={onCancel}>
      <PromptBuilder />
      <textarea className="w-full h-40 font-mono text-xs" placeholder="<svg viewBox=...>…</svg>" value={text} onChange={e => setText(e.target.value)} />
      <div className="flex items-center gap-2 text-xs">
        <label className="btn cursor-pointer">Elegir archivo .svg
          <input type="file" accept=".svg,image/svg+xml" className="hidden" onChange={async e => { const f = e.target.files?.[0]; if (f) setText(await f.text()) }} />
        </label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={split} onChange={e => setSplit(e.target.checked)} />Separar cada grupo en su propia capa</label>
      </div>
      <p className="text-[11px] text-neutral-500">Con las capas separadas puede animar cada parte del dibujo por su cuenta (por ejemplo, mover el núcleo y dejar quieta la membrana).</p>
      <div className="flex justify-end gap-2">
        <button className="btn" onClick={onCancel}>Cancelar</button>
        <button className="btn btn-primary" disabled={!text.trim()} onClick={() => onImport(text, split)}>Importar</button>
      </div>
    </Modal>
  )
}

function ExportDialog({ project, frame, audio, onClose }: { project: Project; frame: number; audio: Blob | null; onClose: () => void }) {
  const [busy, setBusy] = useState<string | null>(null)
  const [prog, setProg] = useState(0)
  const [scale, setScale] = useState(1)
  const [bg, setBg] = useState(project.background !== null)
  const [msg, setMsg] = useState<string | null>(null)
  const abort = useRef<AbortController | null>(null)
  const fname = (project.name || 'animacion').replace(/[\\/:*?"<>|]/g, '')

  const run = async (label: string, fn: (s: AbortSignal) => Promise<void>) => {
    abort.current = new AbortController()
    setBusy(label); setProg(0); setMsg(null)
    try { await fn(abort.current.signal) } catch (e) { setMsg((e as Error).message) }
    setBusy(null)
  }
  const onProgress = (d: number, t: number) => setProg(d / t)
  const secs = (project.frames / project.fps).toFixed(1)

  return (
    <Modal title="Exportar" onClose={busy ? undefined : onClose}>
      <div className="text-xs text-neutral-400">{project.frames} cuadros · {project.fps} fps · {secs} s</div>
      <label className="block text-xs text-neutral-400">Resolución
        <select className="w-full mt-1" value={scale} onChange={e => setScale(Number(e.target.value))} disabled={!!busy}>
          <option value={1}>100 % · {project.width} × {project.height}</option>
          <option value={0.5}>50 % · {Math.round(project.width / 2)} × {Math.round(project.height / 2)} (prueba rápida)</option>
          {project.width <= 1920 && <option value={2}>200 % · {project.width * 2} × {project.height * 2}</option>}
        </select>
      </label>

      <div className="space-y-2">
        <div className="rounded border border-neutral-700 p-3 space-y-2">
          <div className="font-semibold">Secuencia PNG (recomendado para DaVinci)</div>
          <p className="text-xs text-neutral-400">Un .zip con una imagen por cuadro. En DaVinci, descomprima e importe la carpeta: la toma como un solo clip, cuadro por cuadro exacto y con transparencia.</p>
          <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={bg} onChange={e => setBg(e.target.checked)} disabled={!!busy} />Incluir el fondo (desmarque para transparencia)</label>
          <button className="btn btn-primary" disabled={!!busy} onClick={() => run('png', async s => download(await exportPngSequence(project, { scale, bg }, onProgress, s), `${fname}_png.zip`))}>Exportar secuencia PNG</button>
        </div>
        <div className="rounded border border-neutral-700 p-3 space-y-2">
          <div className="font-semibold">Video MP4</div>
          <p className="text-xs text-neutral-400">Para compartir o verlo rápido. Siempre con fondo{project.background === null ? ' (negro, porque el proyecto es transparente)' : ''}. Incluye el audio si el navegador puede codificarlo (Chrome o Edge).</p>
          <button className="btn btn-primary" disabled={!!busy} onClick={() => run('mp4', async s => {
            const r = await exportMp4(project, audio, { scale }, onProgress, s)
            download(r.blob, `${fname}.mp4`)
            if (audio && !r.audioIncluded) setMsg('El video se exportó sin audio: este navegador no pudo codificarlo.')
          })}>Exportar MP4</button>
        </div>
        <div className="rounded border border-neutral-700 p-3 space-y-2">
          <div className="font-semibold">Página web (HTML)</div>
          <p className="text-xs text-neutral-400">Un solo archivo que reproduce la animación con su audio en cualquier navegador, sin perder calidad al acercar. Sirve para 100ciencias, Genially o una presentación.</p>
          <button className="btn btn-primary" disabled={!!busy} onClick={() => run('html', async () => download(await exportHtml(project, audio, onProgress), `${fname}.html`))}>Exportar HTML</button>
        </div>
        <div className="flex gap-2">
          <button className="btn text-xs" disabled={!!busy} onClick={() => run('frame', async () => download(await exportFramePng(project, frame, bg), `${fname}_cuadro${frame}.png`))}>Cuadro actual (PNG)</button>
        </div>
      </div>

      {busy && (
        <div className="space-y-1">
          <div className="h-2 rounded bg-neutral-800 overflow-hidden"><div className="h-full bg-sky-500 transition-all" style={{ width: `${prog * 100}%` }} /></div>
          <div className="flex justify-between text-xs text-neutral-400">
            <span>Exportando… {Math.round(prog * 100)} %</span>
            <button className="hover:text-white" onClick={() => abort.current?.abort()}>Cancelar</button>
          </div>
        </div>
      )}
      {msg && <div className="text-xs text-amber-300">{msg}</div>}
    </Modal>
  )
}

const PROMPT_KEY = 'editor-animaciones:instruccion'

/** Arma la instrucción para Claude u otra IA; se recuerda lo último escrito. */
function PromptBuilder() {
  const [o, setO] = useState<PromptOpts>(() => {
    try { return { que: '', partes: '', estilo: 'plano', colores: '', forma: 'horizontal', rotulos: false, uso: '', ...JSON.parse(localStorage.getItem(PROMPT_KEY) || '{}') } }
    catch { return { que: '', partes: '', estilo: 'plano', colores: '', forma: 'horizontal', rotulos: false, uso: '' } }
  })
  const [open, setOpen] = useState(true)
  const [copied, setCopied] = useState(false)
  const up = (k: Partial<PromptOpts>) => { const n = { ...o, ...k }; setO(n); setCopied(false); try { localStorage.setItem(PROMPT_KEY, JSON.stringify(n)) } catch { /* nada */ } }
  const prompt = buildPrompt(o)
  return (
    <div className="rounded border border-sky-800 bg-sky-950/40 p-3 space-y-2 text-xs">
      <button className="font-semibold text-sky-300 w-full text-left" onClick={() => setOpen(!open)}>{open ? '▾' : '▸'} Pedirle el dibujo a una IA</button>
      {open && <>
        <p className="text-neutral-300">Llene lo que quiera, copie la instrucción, péguela en Claude y luego pegue aquí abajo el SVG que le devuelva (o Ctrl+V sobre el editor).</p>
        <label className="block text-neutral-400">¿Qué dibujar?
          <textarea rows={2} className="w-full mt-0.5" placeholder="Ej.: una célula animal en corte con núcleo, mitocondrias y retículo" value={o.que} onChange={e => up({ que: e.target.value })} />
        </label>
        <label className="block text-neutral-400">Partes que quiere animar por separado (separadas por coma)
          <input className="w-full mt-0.5" placeholder="Ej.: membrana, núcleo, mitocondria 1, mitocondria 2, ADN" value={o.partes} onChange={e => up({ partes: e.target.value })} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-neutral-400">Estilo
            <select className="w-full mt-0.5" value={o.estilo} onChange={e => up({ estilo: e.target.value as PromptOpts['estilo'] })}>
              <option value="plano">Plano (como 100ciencias)</option>
              <option value="contorno">Solo contorno</option>
              <option value="detallado">Más detallado</option>
              <option value="icono">Ícono simple</option>
            </select>
          </label>
          <label className="text-neutral-400">Forma
            <select className="w-full mt-0.5" value={o.forma} onChange={e => up({ forma: e.target.value as PromptOpts['forma'] })}>
              <option value="horizontal">Horizontal</option><option value="cuadrado">Cuadrada</option><option value="vertical">Vertical</option>
            </select>
          </label>
        </div>
        <label className="block text-neutral-400">Colores (opcional)
          <input className="w-full mt-0.5" placeholder="Ej.: membrana rosada, núcleo morado, mitocondrias naranja" value={o.colores} onChange={e => up({ colores: e.target.value })} />
        </label>
        <label className="block text-neutral-400">Para qué es (opcional, da contexto)
          <input className="w-full mt-0.5" placeholder="Ej.: un video de YouTube para estudiantes de 9.°" value={o.uso} onChange={e => up({ uso: e.target.value })} />
        </label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={o.rotulos} onChange={e => up({ rotulos: e.target.checked })} />Con rótulos (nombres de las partes)</label>
        <details><summary className="cursor-pointer text-neutral-400">Ver la instrucción</summary><pre className="whitespace-pre-wrap bg-neutral-900 rounded p-2 mt-1 text-[11px] text-neutral-300 select-text">{prompt}</pre></details>
        <button className="btn btn-primary text-xs" onClick={() => { navigator.clipboard.writeText(prompt); setCopied(true) }}>{copied ? '✓ Copiada: péguela en Claude' : 'Copiar instrucción'}</button>
      </>}
    </div>
  )
}
