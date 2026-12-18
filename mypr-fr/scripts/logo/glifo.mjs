// Marca MyPR: «P» de marcador LED (siete segmentos) con punto decimal. Paleta D: lima sobre pizarra.
export const LIME = '#C8F23A', OFF = '#232733', BG = '#12151B', EDGE = '#2A2F3B'
const T = 44, L = 150, X0 = 176, Y0 = 96
const h = (x, y, l, t, f) => `<polygon fill="${f}" points="${x},${y} ${x + t / 2},${y - t / 2} ${x + l - t / 2},${y - t / 2} ${x + l},${y} ${x + l - t / 2},${y + t / 2} ${x + t / 2},${y + t / 2}"/>`
const v = (x, y, l, t, f) => `<polygon fill="${f}" points="${x},${y} ${x + t / 2},${y + t / 2} ${x + t / 2},${y + l - t / 2} ${x},${y + l} ${x - t / 2},${y + l - t / 2} ${x - t / 2},${y + t / 2}"/>`
/** Cuerpo del glifo en coordenadas 512; caja ≈ x140..420, y74..450. lit/apagado/punto configurables. */
export function glifo({ lit = LIME, off = OFF, mostrarApagados = true } = {}) {
  const s = (f) => ({ a: h(X0 + 8, Y0, L, T, f), g: h(X0 + 8, Y0 + L + 16, L, T, f), d: h(X0 + 8, Y0 + 2 * L + 32, L, T, f),
    f: v(X0 - 4, Y0 + 12, L, T, f), b: v(X0 + L + 20, Y0 + 12, L, T, f), e: v(X0 - 4, Y0 + L + 28, L, T, f), c: v(X0 + L + 20, Y0 + L + 28, L, T, f) })
  const on = s(lit), of = s(off)
  return ['a', 'b', 'e', 'f', 'g'].map(k => on[k]).join('') +
    (mostrarApagados ? ['c', 'd'].map(k => of[k]).join('') : '') +
    `<circle cx="${X0 + L + 70}" cy="${Y0 + 2 * L + 32}" r="14" fill="${lit}"/>`
}
export const CAJA = { x: 140, y: 64, w: 280, h: 396 } // caja centrada del glifo
/** SVG cuadrado; escala = fracción del lado que ocupa el alto del glifo. */
export function svgMarca({ lado = 512, fondo = BG, redondeo = 112, borde = true, escala = 0.74, glyph = glifo() } = {}) {
  const k = (lado * escala) / CAJA.h
  const tx = lado / 2 - (CAJA.x + CAJA.w / 2) * k, ty = lado / 2 - (CAJA.y + CAJA.h / 2) * k
  const r = redondeo * lado / 512
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${lado}" height="${lado}" viewBox="0 0 ${lado} ${lado}">` +
    (fondo ? `<rect width="${lado}" height="${lado}" rx="${r}" fill="${fondo}"/>` : '') +
    (borde && fondo ? `<rect x="${lado * 6 / 512}" y="${lado * 6 / 512}" width="${lado * 500 / 512}" height="${lado * 500 / 512}" rx="${r * 106 / 112}" fill="none" stroke="${EDGE}" stroke-width="${lado * 4 / 512}"/>` : '') +
    `<g transform="translate(${tx} ${ty}) scale(${k})">${glyph}</g></svg>`
}
