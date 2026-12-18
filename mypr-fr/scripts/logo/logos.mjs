// Propuestas de logo MyPR en paleta D (pizarra y lima), estilo marcador LED. Salida: SVG + PNG.
import sharp from 'sharp'
import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../../docs/research/logo')
import { mkdir } from 'node:fs/promises'
await mkdir(out, { recursive: true })
const LIME = '#C8F23A', OFF = '#232733', BG = '#12151B', EDGE = '#2A2F3B'
// segmento horizontal / vertical con puntas (hexágono alargado), en un lienzo de 512
const h = (x, y, l, t) => `<polygon fill="FILL" points="${x},${y} ${x + t / 2},${y - t / 2} ${x + l - t / 2},${y - t / 2} ${x + l},${y} ${x + l - t / 2},${y + t / 2} ${x + t / 2},${y + t / 2}"/>`
const v = (x, y, l, t) => `<polygon fill="FILL" points="${x},${y} ${x + t / 2},${y + t / 2} ${x + t / 2},${y + l - t / 2} ${x},${y + l} ${x - t / 2},${y + l - t / 2} ${x - t / 2},${y + t / 2}"/>`
const on = s => s.replace('FILL', LIME), off = s => s.replace('FILL', OFF)
const tile = (inner, extra = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="${BG}"/><rect x="6" y="6" width="500" height="500" rx="106" fill="none" stroke="${EDGE}" stroke-width="4"/>${inner}${extra}</svg>`

// A: «P» de siete segmentos con los segmentos apagados visibles y punto decimal
const T = 44, L = 150, X0 = 176, Y0 = 96
// construcción explícita de A
const seg = { a: h(X0 + 8, Y0, L, T), g: h(X0 + 8, Y0 + L + 16, L, T), d: h(X0 + 8, Y0 + 2 * L + 32, L, T),
  f: v(X0 - 4, Y0 + 8 + 4, L, T), b: v(X0 + L + 20, Y0 + 12, L, T), e: v(X0 - 4, Y0 + L + 28, L, T), c: v(X0 + L + 20, Y0 + L + 28, L, T) }
const A2 = tile(
  ['a', 'b', 'e', 'f', 'g'].map(k => on(seg[k])).join('') + ['c', 'd'].map(k => off(seg[k])).join('') +
  `<circle cx="${X0 + L + 70}" cy="${Y0 + 2 * L + 32}" r="14" fill="${LIME}"/>`)

// B: mancuerna hecha de segmentos LED (discos = barras verticales graduadas, barra central)
const bar = (x, hgt) => on(`<rect x="${x}" y="${256 - hgt / 2}" width="34" height="${hgt}" rx="12" fill="FILL"/>`)
const B = tile(
  `<rect x="96" y="246" width="320" height="20" rx="10" fill="${LIME}" opacity="0.9"/>` +
  bar(86, 120) + bar(130, 190) + bar(172, 250).replace(LIME, LIME) +
  bar(512 - 86 - 34, 120) + bar(512 - 130 - 34, 190) + bar(512 - 172 - 34, 250) +
  `<rect x="150" y="400" width="212" height="14" rx="7" fill="${OFF}"/><rect x="150" y="400" width="140" height="14" rx="7" fill="${LIME}"/>`)

// C: «PR» en segmentos: P completa y r minúscula, con barra de récord (triángulo ▲)
const T2 = 34, L2 = 104
const px = 112, py = 118
const p = { a: h(px + 8, py, L2, T2), g: h(px + 8, py + L2 + 12, L2, T2), f: v(px - 4, py + 6, L2, T2), b: v(px + L2 + 20, py + 6, L2, T2),
  e: v(px - 4, py + L2 + 22, L2, T2), d: h(px + 8, py + 2 * L2 + 24, L2, T2), c: v(px + L2 + 20, py + L2 + 22, L2, T2) }
const rx = 292
const r = { a: h(rx + 8, py, L2, T2), g: h(rx + 8, py + L2 + 12, L2, T2), f: v(rx - 4, py + 6, L2, T2), b: v(rx + L2 + 20, py + 6, L2, T2),
  e: v(rx - 4, py + L2 + 22, L2, T2), c: v(rx + L2 + 20, py + L2 + 22, L2, T2), d: h(rx + 8, py + 2 * L2 + 24, L2, T2) }
const C = tile(
  ['a', 'b', 'e', 'f', 'g'].map(k => on(p[k])).join('') + ['c', 'd'].map(k => off(p[k])).join('') +
  ['a', 'b', 'c', 'e', 'f'].map(k => on(r[k])).join('') + ['g', 'd'].map(k => off(r[k])).join('') +
  `<polygon points="256,418 296,468 216,468" fill="${LIME}" transform="translate(150,-8) scale(0.5) translate(-256,-440) translate(256,440)" opacity="0"/>` +
  `<rect x="112" y="440" width="288" height="12" rx="6" fill="${OFF}"/><rect x="112" y="440" width="200" height="12" rx="6" fill="${LIME}"/>`)

for (const [n, svg] of Object.entries({ A: A2, B, C })) {
  await writeFile(path.join(out, `logo-${n}.svg`), svg)
  await sharp(Buffer.from(svg)).resize(512, 512).png().toFile(path.join(out, `logo-${n}.png`))
}
const trio = await Promise.all(['A', 'B', 'C'].map(n => sharp(path.join(out, `logo-${n}.png`)).toBuffer()))
await sharp({ create: { width: 1632, height: 560, channels: 4, background: '#0E1014' } })
  .composite(trio.map((b, i) => ({ input: b, left: 24 + i * 536, top: 24 }))).png().toFile(path.join(out, 'propuestas-logo.png'))
console.log('ok')
