import { useRef, useState } from 'react'
import { fotoDe, guardarAjustes, leerAjustes, pedirDibujo, type Detalle, type Figura } from './ia'
import type { El } from './types'

interface Props {
  foto: El | undefined
  onFile: (file: File) => void
  onFiguras: (fotoId: string, figuras: Figura[]) => string | null
}

/** Contenido del cuadro «Proponer dibujo». La IA solo se usa al oprimir el botón. */
export default function IaDialog({ foto, onFile, onFiguras }: Props) {
  const [ajustes, setAjustes] = useState(leerAjustes)
  const [detalle, setDetalle] = useState<Detalle>('medio')
  const [texto, setTexto] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const abort = useRef<AbortController | null>(null)
  const imagen = fotoDe(foto)
  const listo = ajustes.url.trim().startsWith('https://') && !!ajustes.clave

  const up = (k: Partial<typeof ajustes>) => { const n = { ...ajustes, ...k }; setAjustes(n); guardarAjustes(n) }

  const proponer = async () => {
    if (!foto || !imagen) return
    const ctl = new AbortController()
    abort.current = ctl
    const reloj = window.setTimeout(() => ctl.abort(), 150_000)
    setOcupado(true); setError(null)
    try {
      const figuras = await pedirDibujo(ajustes, imagen, detalle, texto, ctl.signal)
      if (!ctl.signal.aborted) setError(onFiguras(foto.id, figuras))
    } catch (e) {
      setError(ctl.signal.aborted ? 'Cancelado.' : (e as Error).message)
    } finally {
      clearTimeout(reloj); setOcupado(false)
    }
  }

  return (
    <div className="space-y-3 text-xs">
      <div className="flex items-center gap-3">
        {imagen ? <img src={imagen} alt="" className="h-24 max-w-[10rem] object-contain rounded bg-neutral-800" /> : <span className="text-neutral-400">Elija una foto (o seleccione antes una que ya esté en el lienzo).</span>}
        <label className="btn cursor-pointer">{imagen ? 'Otra foto' : 'Elegir foto'}
          <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" disabled={ocupado} onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = '' }} />
        </label>
      </div>
      <label className="block text-neutral-400">Nivel de detalle
        <select className="w-full mt-0.5" value={detalle} onChange={e => setDetalle(e.target.value as Detalle)}>
          <option value="simple">Simple (ícono)</option>
          <option value="medio">Medio (libro de texto)</option>
          <option value="detallado">Detallado</option>
        </select>
      </label>
      <label className="block text-neutral-400">Indicaciones (opcional)
        <input className="w-full mt-0.5" placeholder="Ej.: solo la rana, con las patas separadas para animarlas" value={texto} onChange={e => setTexto(e.target.value)} />
      </label>
      <details open={!listo}>
        <summary className="cursor-pointer text-neutral-400">Conexión con su Supabase (se escribe una sola vez)</summary>
        <div className="space-y-2 mt-2">
          <label className="block text-neutral-400">Dirección de la función
            <input className="w-full mt-0.5" placeholder="https://xxxx.supabase.co/functions/v1/ia-dibujo" value={ajustes.url} onChange={e => up({ url: e.target.value })} />
          </label>
          <label className="block text-neutral-400">Contraseña del editor (EDITOR_CLAVE)
            <input type="password" className="w-full mt-0.5" value={ajustes.clave} onChange={e => up({ clave: e.target.value })} />
          </label>
          <p className="text-neutral-500">La clave de la IA queda en Supabase; aquí solo se guarda su contraseña, en este navegador.</p>
        </div>
      </details>
      {error && <div className="text-amber-300 whitespace-pre-wrap">{error}</div>}
      <div className="flex justify-end gap-2">
        {ocupado && <button className="btn" onClick={() => abort.current?.abort()}>Cancelar</button>}
        <button className="btn btn-primary" disabled={!imagen || !listo || ocupado} onClick={proponer}>{ocupado ? 'Dibujando… (puede tardar un minuto)' : '✨ Proponer dibujo'}</button>
      </div>
    </div>
  )
}
