// Genera una imagen PNG con la pantalla de entreno en dos paletas (C2 y D). Solo para revisar diseño.
// Uso: node scripts/maqueta-paleta.mjs <salida.png>
import sharp from 'sharp';

const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abdeg', 3: 'abcdg', 4: 'bcfg', 5: 'acdfg', 6: 'acdefg', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' };
function pts(t) {
  const L = 10, R = 50, A = 10, M = 50, B = 90, G = 2;
  const h = (x1, x2, y) => `${x1},${y} ${x1 + t / 2},${y - t / 2} ${x2 - t / 2},${y - t / 2} ${x2},${y} ${x2 - t / 2},${y + t / 2} ${x1 + t / 2},${y + t / 2}`;
  const v = (x, y1, y2) => `${x},${y1} ${x + t / 2},${y1 + t / 2} ${x + t / 2},${y2 - t / 2} ${x},${y2} ${x - t / 2},${y2 - t / 2} ${x - t / 2},${y1 + t / 2}`;
  return { a: h(L + G, R - G, A), b: v(R, A + G, M - G), c: v(R, M + G, B - G), d: h(L + G, R - G, B), e: v(L, M + G, B - G), f: v(L, A + G, M - G), g: h(L + G, R - G, M) };
}
// Dibuja un número de 7 segmentos con esquina superior izquierda (x, y), alto h. Devuelve [svg, ancho].
function num(s, x, y, h, T, on, off) {
  const p = pts(T);
  let cx = x, out = '';
  const k = h / 100;
  for (const ch of String(s)) {
    if (ch === '.' || ch === ':') {
      const r = (yy, w) => `<rect x="${cx + 3 * k}" y="${y + yy * k}" width="${w * k}" height="${w * k}" fill="${on}"/>`;
      out += ch === '.' ? r(82, T) : r(28, T - 2) + r(62, T - 2);
      cx += 16 * k + h * 0.08;
      continue;
    }
    out += `<g transform="translate(${cx} ${y}) scale(${k})">` + 'abcdefg'.split('').map((q) => `<polygon points="${p[q]}" fill="${SEG[ch].includes(q) ? on : off}"/>`).join('') + '</g>';
    cx += 60 * k + h * 0.08;
  }
  return [out, cx - x];
}

const O = [
  { n: 'C2 · violeta tinta', bg: '#F6F2EA', card: '#FFFFFF', band: '#EFE9DD', ink: '#241B2F', dig: '#3A1A66', off: '#ECE5D8', cap: '#4A3F59', btn: '#5F2D94', bt: '#FFFFFF', bd: '#CFC6B6', rest: '#B3342A', pr: '#3A1A66' },
  { n: 'D · pizarra y lima', bg: '#0E1014', card: '#171A21', band: '#12151B', ink: '#F2F4F8', dig: '#C8F23A', off: '#232733', cap: '#AEB6C4', btn: '#C8F23A', bt: '#0E1014', bd: '#2A2F3B', rest: '#FF7A6B', pr: '#C8F23A' },
];
const filas = [['1', '80', '8', 1], ['2', '82.5', '8', 2], ['3', '82.5', '8', 0]];
const W = 420, H = 760, GAP = 24;
const F = 'font-family="Arial, Helvetica, sans-serif"';

function pantalla(o, ox) {
  let s = `<g transform="translate(${ox} 0)"><rect x="0" y="0" width="${W}" height="${H}" rx="26" fill="${o.bg}"/>`;
  s += `<text x="20" y="34" ${F} font-size="15" font-weight="bold" fill="${o.cap}">${o.n.toUpperCase()}</text>`;
  s += `<rect x="16" y="52" width="${W - 32}" height="104" fill="${o.band}" stroke="${o.bd}"/>`;
  s += `<text x="30" y="80" ${F} font-size="13" fill="${o.cap}">SESIÓN</text>`;
  s += num('0:42', 30, 90, 40, 14, o.dig, o.off)[0];
  s += `<text x="${W - 30}" y="80" ${F} font-size="13" fill="${o.rest}" text-anchor="end">DESCANSO</text>`;
  const [r, w] = num('1:30', 0, 0, 56, 14, o.rest, o.off);
  s += `<g transform="translate(${W - 30 - w} 88)">${r}</g>`;
  s += `<text x="20" y="190" ${F} font-size="22" font-weight="bold" fill="${o.ink}">Press banca</text>`;
  s += `<text x="20" y="212" ${F} font-size="13" fill="${o.cap}">PECHO · RÉCORD 85 KG</text>`;
  filas.forEach((f, i) => {
    const y = 228 + i * 78;
    s += `<rect x="16" y="${y}" width="${W - 32}" height="68" rx="6" fill="${o.card}" stroke="${f[3] ? o.bd : o.dig}" stroke-width="${f[3] ? 1 : 2}"/>`;
    s += `<text x="30" y="${y + 40}" ${F} font-size="14" fill="${o.cap}">${f[0]}</text>`;
    const [a, aw] = num(f[1], 60, y + 16, 36, 14, o.dig, o.off);
    s += a + `<text x="${60 + aw + 6}" y="${y + 48}" ${F} font-size="13" fill="${o.cap}">KG</text>`;
    const [b, bw] = num(f[2], 220, y + 16, 36, 14, o.dig, o.off);
    s += b + `<text x="${220 + bw + 6}" y="${y + 48}" ${F} font-size="13" fill="${o.cap}">REPS</text>`;
    const et = f[3] === 2 ? 'PR' : f[3] ? 'hecha' : '';
    s += `<text x="${W - 30}" y="${y + 40}" ${F} font-size="14" font-weight="bold" fill="${f[3] === 2 ? o.pr : o.cap}" text-anchor="end">${et}</text>`;
  });
  s += `<rect x="16" y="470" width="${W - 32}" height="58" rx="6" fill="${o.btn}"/>`;
  s += `<text x="${W / 2}" y="506" ${F} font-size="17" font-weight="bold" fill="${o.bt}" text-anchor="middle">Marcar serie 3 como hecha</text>`;
  s += `<line x1="16" x2="${W - 16}" y1="${H - 70}" y2="${H - 70}" stroke="${o.bd}"/>`;
  ['Entreno', 'Ejercicios', 'Historial', 'Perfil'].forEach((t, i) => {
    s += `<text x="${16 + (W - 32) * (i + 0.5) / 4}" y="${H - 38}" ${F} font-size="14" ${i === 0 ? 'font-weight="bold"' : ''} fill="${i === 0 ? o.ink : o.cap}" text-anchor="middle">${t}</text>`;
  });
  return s + '</g>';
}

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W * 2 + GAP * 3}" height="${H + GAP * 2}" viewBox="${-GAP} ${-GAP} ${W * 2 + GAP * 3} ${H + GAP * 2}"><rect x="${-GAP}" y="${-GAP}" width="100%" height="100%" fill="#888"/>${pantalla(O[0], 0)}${pantalla(O[1], W + GAP)}</svg>`;
await sharp(Buffer.from(svg)).png().toFile(process.argv[2] ?? 'maqueta-paleta.png');
console.log('ok');
