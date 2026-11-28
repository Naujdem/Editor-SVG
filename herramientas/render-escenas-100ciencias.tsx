// Saca a SVG cada escena de las lecciones de 100ciencias, en cada una de sus fases.
// Uso: copiar a la raíz del repo 100cias- como _render2.tsx y correr
//   npx tsx ./_render2.tsx <ruta-100cias> <salida>
// Luego pasar <salida>/escenas-raw.json a public/biblioteca/ (un archivo por grupo + index.json con nombres).
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement as h } from 'react'
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
const repo = process.argv[2], out = process.argv[3]
const { ESCENAS } = await import(repo + '/src/components/escenas/index.ts')
const root = join(repo, 'src/data/materias')
const files: string[] = []
const walk = (d: string) => readdirSync(d).forEach(f => { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : f.endsWith('.json') && files.push(p) })
walk(root)
const items: { id: string; nombre: string; grupo: string; svg: string; tema: string }[] = []
const seen = new Set<string>()
const visit = (o: any, ctx: { titulo?: string }, grupo: string, tema: string) => {
  if (!o || typeof o !== 'object') return
  if (Array.isArray(o)) { o.forEach(x => visit(x, ctx, grupo, tema)); return }
  const titulo = typeof o.titulo === 'string' ? o.titulo : ctx.titulo
  if (o.tipo === 'escena' && typeof o.id === 'string' && ESCENAS[o.id]) {
    const fases = Array.isArray(o.fases) && o.fases.length ? o.fases : [{ id: '', nombre: titulo }]
    for (const f of fases) {
      try {
        let s = renderToStaticMarkup(h(ESCENAS[o.id], { fase: f.id }))
        const m = s.match(/<svg[\s\S]*<\/svg>/)
        if (!m) continue
        s = m[0].replace(/<rect x="-1500" y="-1500" width="3400" height="3300"[^>]*>(<\/rect>)?/g, '')
          // puntos de avance de las escenas con zoom
          .replace(/<circle cx="[\d.]+" cy="2[789]\d(?:\.\d+)?" r="(?:3\.5|4|5)"[^>]*style="transition:all 0\.5s"><\/circle>/g, '')
        if (seen.has(s)) continue
        seen.add(s)
        items.push({ id: `${o.id}-${f.id}`, nombre: f.nombre || titulo || o.id, grupo, svg: s, tema })
      } catch { /* escena que no se puede dibujar sola */ }
    }
  }
  for (const v of Object.values(o)) visit(v, { titulo }, grupo, tema)
}
for (const f of files) {
  const rel = relative(root, f).split('/')
  const data = JSON.parse(readFileSync(f, 'utf8'))
  visit(data, {}, rel.slice(0, 2).join('/'), typeof data.titulo === 'string' ? data.titulo : rel[rel.length - 1])
}
mkdirSync(out, { recursive: true })
writeFileSync(out + '/escenas-raw.json', JSON.stringify(items))
console.log('escenas', items.length)
