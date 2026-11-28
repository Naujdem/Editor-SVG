// Colores de un dibujo SVG: verlos como muestras y cambiar todas las partes de un color a la vez.

const SKIP = /^(none|transparent|currentcolor|inherit|url\()/i
const cache = new Map<string, string | null>()
let ctx: CanvasRenderingContext2D | null = null

/** Pasa cualquier color CSS (#abc, rgb(), nombres) a #rrggbb; null si no es un color sólido. */
export function normColor(v: string): string | null {
  const k = v.trim()
  if (!k || SKIP.test(k)) return null
  if (cache.has(k)) return cache.get(k)!
  ctx ??= document.createElement('canvas').getContext('2d')
  let out: string | null = null
  if (ctx) {
    ctx.fillStyle = '#010203'
    ctx.fillStyle = k
    const r = String(ctx.fillStyle)
    if (r.startsWith('#')) out = r === '#010203' && k.toLowerCase() !== '#010203' ? null : r.toLowerCase()
    else {
      const m = r.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/)
      if (m && (m[4] === undefined || Number(m[4]) > 0)) out = '#' + [m[1], m[2], m[3]].map(x => Math.round(Number(x)).toString(16).padStart(2, '0')).join('')
    }
  }
  cache.set(k, out)
  return out
}

// Atributos fill="…", stroke="…", stop-color="…" y lo mismo dentro de style="…" o <style>
const PATTERN = /((?:fill|stroke|stop-color|color)\s*(?:=\s*"|:\s*))([^";}]+)/gi

/** Colores usados en el dibujo, de más a menos usado. */
export function listColors(svg: string): { color: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const m of svg.matchAll(PATTERN)) {
    const c = normColor(m[2])
    if (c) counts.set(c, (counts.get(c) ?? 0) + 1)
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([color, count]) => ({ color, count }))
}

/** Cambia todas las apariciones de un color por otro. */
export function replaceColor(svg: string, from: string, to: string): string {
  return svg.replace(PATTERN, (m, head: string, val: string) => (normColor(val) === from ? head + to : m))
}
