// Fuentes para los textos: las del sistema y algunas de Google Fonts.
// Las de Google se cargan en la página para verlas y se meten dentro de cada cuadro al exportar
// (un SVG dibujado como imagen no puede pedir fuentes de internet por su cuenta).

import type { El, Project } from './types'

export interface FontDef { name: string; css: string; google?: string; group: 'Sistema' | 'Google' }

const sys = (name: string, fallback: string): FontDef => ({ name, css: `'${name}', ${fallback}`, group: 'Sistema' })
const g = (name: string, spec: string, fallback = 'sans-serif'): FontDef => ({ name, css: `'${name}', ${fallback}`, google: `${name.replace(/ /g, '+')}:${spec}`, group: 'Google' })

export const FONTS: FontDef[] = [
  { name: 'Sistema', css: 'system-ui, sans-serif', group: 'Sistema' },
  sys('Arial', 'Helvetica, sans-serif'), sys('Verdana', 'sans-serif'), sys('Trebuchet MS', 'sans-serif'),
  sys('Georgia', 'serif'), sys('Times New Roman', 'serif'), sys('Courier New', 'monospace'),
  sys('Impact', 'sans-serif'), sys('Comic Sans MS', 'cursive'),
  g('Roboto', 'ital,wght@0,300;0,400;0,700;0,900;1,400;1,700'),
  g('Montserrat', 'ital,wght@0,300;0,400;0,700;0,900;1,400;1,700'),
  g('Poppins', 'ital,wght@0,300;0,400;0,700;0,900;1,400;1,700'),
  g('Nunito', 'ital,wght@0,300;0,400;0,700;0,900;1,400;1,700'),
  g('Merriweather', 'ital,wght@0,300;0,400;0,700;0,900;1,400;1,700', 'serif'),
  g('Comic Neue', 'ital,wght@0,300;0,400;0,700;1,400;1,700', 'cursive'),
  g('Fredoka', 'wght@300;400;700'),
  g('Baloo 2', 'wght@400;700;800'),
  g('Patrick Hand', 'wght@400', 'cursive'),
  g('Lobster', 'wght@400', 'cursive'),
  g('Pacifico', 'wght@400', 'cursive'),
  g('Bangers', 'wght@400', 'cursive'),
]

export const fontOf = (name?: string) => FONTS.find(f => f.name === name) ?? FONTS[0]
const cssUrl = (f: FontDef) => `https://fonts.googleapis.com/css2?family=${f.google}&display=swap`

/** Carga la fuente en la página (para el lienzo y para medir el texto). */
export async function ensureFont(name: string | undefined, weight = 400, italic = false): Promise<void> {
  const f = fontOf(name)
  if (f.google && !document.querySelector(`link[data-font="${f.name}"]`)) {
    const l = document.createElement('link')
    l.rel = 'stylesheet'; l.href = cssUrl(f); l.dataset.font = f.name
    document.head.appendChild(l)
  }
  try { await document.fonts.load(`${italic ? 'italic ' : ''}${weight} 32px ${f.css}`) } catch { /* sin conexión: queda la de respaldo */ }
}

const embedded = new Map<string, Promise<string>>()
const toDataUrl = (b: Blob) => new Promise<string>(res => { const r = new FileReader(); r.onload = () => res(r.result as string); r.readAsDataURL(b) })

/** @font-face con los archivos dentro (data:), para exportar. Sin conexión devuelve lo que pueda. */
function embedFont(f: FontDef): Promise<string> {
  if (!f.google) return Promise.resolve('')
  let pr = embedded.get(f.name)
  if (!pr) {
    pr = (async () => {
      try {
        let css = await (await fetch(cssUrl(f))).text()
        const urls = [...new Set([...css.matchAll(/url\((https:[^)]+)\)/g)].map(m => m[1]))]
        for (const u of urls) css = css.split(u).join(await toDataUrl(await (await fetch(u)).blob()))
        return css
      } catch { embedded.delete(f.name); return '' }
    })()
    embedded.set(f.name, pr)
  }
  return pr
}

/** CSS de todas las fuentes de Google usadas en el proyecto, para meterlo en lo exportado. */
export async function projectFontCSS(p: Project): Promise<string> {
  const used = new Set(p.elements.filter(e => e.type === 'text' && e.fontFamily).map(e => e.fontFamily!))
  const parts = await Promise.all([...used].map(n => embedFont(fontOf(n))))
  return parts.join('\n')
}

/** Mide el texto con su fuente real: tamaño de referencia (ow × oh). */
export function measureText(el: Pick<El, 'text' | 'fontSize' | 'fontWeight' | 'fontFamily' | 'italic' | 'letterSpacing' | 'lineHeight'>): { ow: number; oh: number } {
  const fs = el.fontSize ?? 48
  const lines = (el.text ?? '').split('\n')
  const c = document.createElement('canvas').getContext('2d')!
  c.font = `${el.italic ? 'italic ' : ''}${el.fontWeight ?? 600} ${fs}px ${fontOf(el.fontFamily).css}`
  const ls = el.letterSpacing ?? 0
  const w = Math.max(fs * 0.5, ...lines.map(l => c.measureText(l || ' ').width + ls * Math.max(0, l.length - 1)))
  return { ow: Math.ceil(w + fs * 0.1), oh: Math.ceil(lines.length * fs * (el.lineHeight ?? 1.2)) }
}

/** Carga las fuentes de Google de un proyecto abierto. */
export function loadProjectFonts(p: Project) {
  for (const e of p.elements) if (e.type === 'text' && e.fontFamily) ensureFont(e.fontFamily, e.fontWeight ?? 600, !!e.italic)
}
