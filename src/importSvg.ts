import { newElement, uid } from './anim'
import type { El, Project } from './types'

/** Cambia los id internos del SVG para que no choquen al importar varias veces. */
function prefixIds(root: Element, prefix: string) {
  const all = [root, ...Array.from(root.querySelectorAll('*'))]
  const ids = new Set<string>()
  all.forEach(n => { const id = n.getAttribute('id'); if (id) { ids.add(id); n.setAttribute('id', prefix + id) } })
  if (!ids.size) return
  all.forEach(n => {
    for (const a of Array.from(n.attributes)) {
      let v = a.value
      if (v.includes('url(#')) v = v.replace(/url\(#([^)]+)\)/g, (m, id) => (ids.has(id) ? `url(#${prefix}${id})` : m))
      if ((a.name === 'href' || a.name === 'xlink:href') && v.startsWith('#') && ids.has(v.slice(1))) v = '#' + prefix + v.slice(1)
      if (v !== a.value) n.setAttribute(a.name, v)
    }
    if (n.tagName.toLowerCase() === 'style' && n.textContent) {
      n.textContent = n.textContent.replace(/#([\w-]+)/g, (m, id) => (ids.has(id) ? '#' + prefix + id : m))
    }
  })
}

function cleanup(root: Element) {
  root.querySelectorAll('script, foreignObject').forEach(n => n.remove())
  const all = [root, ...Array.from(root.querySelectorAll('*'))]
  all.forEach(n => {
    for (const a of Array.from(n.attributes)) if (/^on/i.test(a.name)) n.removeAttribute(a.name)
  })
}

export function extractSvg(text: string): string | null {
  const i = text.indexOf('<svg')
  const j = text.lastIndexOf('</svg>')
  if (i < 0 || j < 0) return null
  return text.slice(i, j + 6)
}

/**
 * Convierte el código de un SVG en elementos del proyecto.
 * Con `split`, cada grupo o figura de primer nivel queda como una capa propia para animarla por separado.
 */
export function importSvg(text: string, project: Project, split: boolean, name = 'SVG', fit = 0.6): El[] {
  const src = extractSvg(text)
  if (!src) throw new Error('No encontré ningún <svg> en el texto.')
  const doc = new DOMParser().parseFromString(src, 'image/svg+xml')
  const svg = doc.documentElement
  if (svg.querySelector('parsererror') || svg.tagName.toLowerCase() !== 'svg') throw new Error('El SVG tiene errores y no se pudo leer.')
  cleanup(svg)

  // Medimos dentro del documento real para conocer tamaños
  const host = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  host.setAttribute('style', 'position:absolute;left:-99999px;top:0;width:1px;height:1px;overflow:hidden')
  document.body.appendChild(host)
  try {
    let vb = (svg.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number)
    if (vb.length !== 4 || vb.some(isNaN)) {
      const w = parseFloat(svg.getAttribute('width') || '0'), h = parseFloat(svg.getAttribute('height') || '0')
      if (w && h) vb = [0, 0, w, h]
      else {
        const g = document.createElementNS('http://www.w3.org/2000/svg', 'g')
        g.innerHTML = svg.innerHTML
        host.appendChild(g)
        const b = g.getBBox()
        vb = [b.x, b.y, b.width || 100, b.height || 100]
        host.removeChild(g)
      }
    }
    const [vx, vy, vw, vh] = vb
    const s = Math.min((project.width * fit) / vw, (project.height * fit) / vh)
    const cx = project.width / 2, cy = project.height / 2

    const defs = Array.from(svg.children).filter(c => ['defs', 'style'].includes(c.tagName.toLowerCase()))
    const parts = Array.from(svg.children).filter(c => !['defs', 'style', 'title', 'desc', 'metadata'].includes(c.tagName.toLowerCase()))
    const serialize = (n: Element) => new XMLSerializer().serializeToString(n).replace(/ xmlns="http:\/\/www\.w3\.org\/2000\/svg"/g, '')
    const defsMarkup = defs.map(serialize).join('')
    const rootStyle = svg.getAttribute('style') || ''
    const rootAttrs = ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin']
      .map(a => (svg.getAttribute(a) ? `${a}="${svg.getAttribute(a)}"` : '')).filter(Boolean).join(' ')
    const wrap = (inner: string) => (rootAttrs || rootStyle ? `<g ${rootAttrs} style="${rootStyle}">${inner}</g>` : inner)

    const make = (inner: string, box: { x: number; y: number; w: number; h: number }, label: string): El => {
      const holder = document.createElementNS('http://www.w3.org/2000/svg', 'g')
      holder.innerHTML = inner
      prefixIds(holder, 'i' + uid() + '-')
      return newElement('svg', project, {
        name: label, svg: holder.innerHTML, ox: box.x, oy: box.y, ow: box.w, oh: box.h,
      }, {
        x: cx + (box.x + box.w / 2 - (vx + vw / 2)) * s,
        y: cy + (box.y + box.h / 2 - (vy + vh / 2)) * s,
        w: box.w * s, h: box.h * s, strokeWidth: 0,
      })
    }

    if (!split || parts.length < 2) {
      return [make(defsMarkup + wrap(parts.map(serialize).join('')), { x: vx, y: vy, w: vw, h: vh }, name)]
    }
    return parts.map((p, i) => {
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g')
      g.innerHTML = defsMarkup + wrap(serialize(p))
      host.appendChild(g)
      let b = { x: vx, y: vy, width: vw, height: vh }
      try { const bb = g.getBBox(); if (bb.width > 0 && bb.height > 0) b = bb } catch { /* sin medidas */ }
      host.removeChild(g)
      const pad = 2
      const label = p.getAttribute('id') || p.getAttribute('inkscape:label') || `${name} · parte ${i + 1}`
      return make(defsMarkup + wrap(serialize(p)), { x: b.x - pad, y: b.y - pad, w: b.width + pad * 2, h: b.height + pad * 2 }, label)
    })
  } finally {
    document.body.removeChild(host)
  }
}

export const AI_PROMPT = `Dibuja en SVG: [DESCRIBE AQUÍ LO QUE NECESITAS].
Reglas:
- Devuelve solo el código <svg>…</svg>, con viewBox y sin width/height fijos.
- Estilo plano y geométrico, colores sólidos, contornos limpios.
- Sin texto, sin <script>, sin imágenes externas.
- Agrupa cada parte que quiera animar por separado en su propio <g id="nombre-de-la-parte"> en el primer nivel del SVG (por ejemplo: membrana, núcleo, ADN).`
