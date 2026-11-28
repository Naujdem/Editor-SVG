import { renderToStaticMarkup } from 'react-dom/server'
import { createElement as h } from 'react'
import { writeFileSync, mkdirSync } from 'node:fs'
const repo = process.argv[2], out = process.argv[3]
const { ILUSTRACIONES_SVG } = await import(repo + '/src/components/ilustraciones/index.ts')
const L = await import(repo + '/src/components/lab/dibujos.tsx')
mkdirSync(out, { recursive: true })
const items: { id: string; svg: string; grupo: string }[] = []
let fail = 0
for (const [id, C] of Object.entries(ILUSTRACIONES_SVG)) {
  try {
    let s = renderToStaticMarkup(h(C as any))
    // quitar el fondo crema del Lienzo para que quede transparente
    s = s.replace(/<rect x="-1500" y="-1500" width="3400" height="3300" fill="#f4efe4"><\/rect>/, '')
    items.push({ id, svg: s, grupo: 'escenas' })
  } catch (e) { fail++; console.error('X', id, (e as Error).message) }
}
const lab: [string, any, any][] = [
  ['gotero', L.Gotero, { color: '#7c3aed', etiqueta: 'AZUL' }], ['piseta', L.Piseta, {}],
  ['portaobjetos', L.Portaobjetos, {}], ['microscopio', L.MicroscopioMini, {}], ['caneca', L.Caneca, {}],
  ['cebolla', L.Cebolla, {}], ['palillo', L.Palillo, {}], ['papa', L.Papa, {}], ['pinza', L.Pinza, {}],
  ['aguja', L.Aguja, {}], ['papel-absorbente', L.PapelAbsorbente, {}], ['cubreobjetos', L.Cubreobjetos, {}],
  ['vaso', L.Vaso, {}], ['balanza', L.Balanza, { lectura: '0,00 g' }], ['elodea', L.Elodea, {}],
  ['tubo', L.Tubo, { color: '#93c5fd' }], ['bano-maria', L.BanoMaria, {}], ['gradilla', L.AsaGradilla, {}],
]
for (const [id, C, p] of lab) {
  try { items.push({ id: 'lab-' + id, svg: `<svg xmlns="http://www.w3.org/2000/svg">${renderToStaticMarkup(h(C, p))}</svg>`, grupo: 'laboratorio' }) }
  catch (e) { fail++; console.error('X', id, (e as Error).message) }
}
writeFileSync(out + '/raw.json', JSON.stringify(items))
console.log('ok', items.length, 'fallos', fail)
