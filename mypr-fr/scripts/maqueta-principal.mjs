// Maquetas de la página principal (Entrenos) en tres direcciones. Solo para revisar diseño.
// Uso: node scripts/maqueta-principal.mjs [carpeta-salida]
// Genera direccion-A.png, direccion-B.png y direccion-C.png (840 x 1640, móvil de 375 px a 2x).
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const aqui = dirname(fileURLToPath(import.meta.url));
const OUT = process.argv[2] ?? resolve(aqui, '../../docs/research/diseno-pagina-principal');
mkdirSync(OUT, { recursive: true });

// ---------- paleta D ----------
const C = {
  n0: '#0E1014', n1: '#171A21', n2: '#12151B', n3: '#2A2F3B', n4: '#3A4150', n5: '#6F7889',
  n6: '#8F98A8', n7: '#AEB6C4', n8: '#F2F4F8', lime: '#C8F23A', coral: '#FF7A6B', off: '#232733',
};
const F = 'font-family="Arial, Helvetica, sans-serif"';

// ---------- 7 segmentos (de maqueta-paleta.mjs) ----------
const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abdeg', 3: 'abcdg', 4: 'bcfg', 5: 'acdfg', 6: 'acdefg', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' };
function pts(t) {
  const L = 10, R = 50, A = 10, M = 50, B = 90, G = 2;
  const h = (x1, x2, y) => `${x1},${y} ${x1 + t / 2},${y - t / 2} ${x2 - t / 2},${y - t / 2} ${x2},${y} ${x2 - t / 2},${y + t / 2} ${x1 + t / 2},${y + t / 2}`;
  const v = (x, y1, y2) => `${x},${y1} ${x + t / 2},${y1 + t / 2} ${x + t / 2},${y2 - t / 2} ${x},${y2} ${x - t / 2},${y2 - t / 2} ${x - t / 2},${y1 + t / 2}`;
  return { a: h(L + G, R - G, A), b: v(R, A + G, M - G), c: v(R, M + G, B - G), d: h(L + G, R - G, B), e: v(L, M + G, B - G), f: v(L, A + G, M - G), g: h(L + G, R - G, M) };
}
// Devuelve [svg, ancho]; esquina superior izquierda (x, y), alto h
function num(s, x, y, h, T, on, off = C.off) {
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
  return [out, cx - x - h * 0.08];
}
// Ancho previo (para alinear a la derecha)
const numW = (s, h) => num(s, 0, 0, h, 14, '#000')[1];
const numR = (s, xr, y, h, on, T = 14) => num(s, xr - numW(s, h), y, h, T, on)[0];

// ---------- primitivas ----------
const T = (x, y, s, o = {}) =>
  `<text x="${x}" y="${y}" ${F} font-size="${o.size ?? 12}" font-weight="${o.w ?? 'normal'}" fill="${o.fill ?? C.n7}" text-anchor="${o.a ?? 'start'}" letter-spacing="${o.ls ?? 0}">${s}</text>`;
const LBL = (x, y, s, o = {}) => T(x, y, s, { size: 10.5, w: 'bold', fill: C.n6, ls: 1.6, ...o });
const R = (x, y, w, h, fill, o = {}) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" ${o.stroke ? `stroke="${o.stroke}" stroke-width="${o.sw ?? 1}"` : ''} ${o.rx ? `rx="${o.rx}"` : ''} ${o.dash ? `stroke-dasharray="${o.dash}"` : ''}/>`;
const panel = (x, y, w, h, o = {}) => R(x + 0.5, y + 0.5, w - 1, h - 1, o.fill ?? C.n1, { stroke: o.stroke ?? C.n3, rx: 6 }) + `<line x1="${x + 6}" x2="${x + w - 6}" y1="${y + 1.5}" y2="${y + 1.5}" stroke="${C.n4}" stroke-width="1"/>`;
const tri = (cx, y, c) => `<polygon points="${cx - 3.5},${y} ${cx + 3.5},${y} ${cx},${y + 6}" fill="${c}"/>`;
const chev = (x, y, c = C.n5) => `<path d="M${x} ${y - 5} L${x + 5} ${y} L${x} ${y + 5}" fill="none" stroke="${c}" stroke-width="2"/>`;
const dots = (x, y) => [-5, 0, 5].map((d) => `<circle cx="${x}" cy="${y + d}" r="1.6" fill="${C.n6}"/>`).join('');
const plus = (x, y, c, s = 6) => `<path d="M${x - s} ${y} H${x + s} M${x} ${y - s} V${y + s}" stroke="${c}" stroke-width="2.4"/>`;

// ---------- datos de ejemplo (hoy = vie 18 dic 2026) ----------
const HOY = new Date(Date.UTC(2026, 11, 18));
const DS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const fecha = (d) => { const x = new Date(HOY - d * 864e5); return `${DS[x.getUTCDay()]} ${x.getUTCDate()} ${MS[x.getUTCMonth()]}`; };
// [díasAtrás, nombre, toneladas, PRs]
const W = [
  [0, 'Torso A', 4.2, 0], [2, 'Pierna', 9.8, 1], [3, 'Empuje', 5.1, 0], [5, 'Tirón', 6.3, 2], [7, 'Pierna', 8.9, 0],
  [9, 'Torso A', 4.6, 0], [10, 'Empuje', 5.4, 1], [12, 'Tirón', 5.9, 0], [14, 'Pierna', 10.4, 3], [16, 'Torso A', 4.4, 0],
  [17, 'Empuje', 5.0, 0], [19, 'Tirón', 6.0, 0], [21, 'Pierna', 9.1, 0], [23, 'Torso A', 4.0, 0], [24, 'Empuje', 4.8, 0],
  [26, 'Tirón', 5.6, 1], [28, 'Pierna', 8.6, 0],
];
const porDia = new Map(W.map((w) => [w[0], w]));
// 82 días para el calendario: relleno determinista antes del día 29
let seed = 7; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const cal = new Map(porDia);
for (let d = 29; d <= 81; d++) {
  const dow = new Date(HOY - d * 864e5).getUTCDay();
  const p = [0.1, 0.8, 0.2, 0.75, 0.25, 0.7, 0.3][dow];
  if (rnd() < p) cal.set(d, [d, '', 3.5 + rnd() * 7, rnd() < 0.12 ? 1 : 0]);
}
const media = W.slice(1).reduce((a, w) => a + w[2], 0) / W.slice(1).length; // sin la de hoy (en curso)

// Barras de LED: columnas con segmentos que se encienden de abajo arriba.
// opts: x, base, pitch, bw, sh (alto segmento), gap, max, valores(d->t), nCols, sel
function ecualizador(o) {
  let s = '';
  for (let i = 0; i < o.n; i++) {
    const d = o.n - 1 - i; // días atrás
    const w = porDia.get(d);
    const lit = w ? Math.max(1, Math.round(w[2])) : 0;
    const x = o.x + i * o.pitch;
    const hoy = d === 0;
    for (let k = 0; k < o.max; k++) {
      const y = o.base - (k + 1) * o.sh - k * o.gap;
      const on = k < lit;
      const fill = !on ? C.off : hoy ? C.lime : w[3] ? C.n8 : C.n7;
      s += R(x, y, o.bw, o.sh, fill);
    }
    if (w && w[3]) s += tri(x + o.bw / 2, o.base - lit * (o.sh + o.gap) - 10, C.n8);
    if (o.sel === d) s += R(x - 2, o.base - o.max * (o.sh + o.gap) - 14, o.bw + 4, o.max * (o.sh + o.gap) + 18, 'none', { stroke: C.lime, sw: 1.5 });
  }
  return s;
}
const lineaMedia = (x1, x2, base, sh, gap, v) => {
  const y = base - v * (sh + gap) + gap / 2;
  return `<line x1="${x1}" x2="${x2}" y1="${y}" y2="${y}" stroke="${C.n8}" stroke-width="1.2" stroke-dasharray="4 3"/>`;
};

// ---------- piezas comunes ----------
function nav() {
  const y = 760;
  let s = R(0, y, 375, 60, C.n0) + `<line x1="0" x2="375" y1="${y + 0.5}" y2="${y + 0.5}" stroke="${C.n3}"/>`;
  s += R(0, y, 125, 3, C.lime);
  const items = [['ENTRENOS', C.lime], ['EJERCICIOS', C.n6], ['PERFIL', C.n6]];
  items.forEach(([t, c], i) => {
    const cx = 62.5 + i * 125;
    if (i === 0) s += R(cx - 9, y + 12, 4, 14, 'none', { stroke: c, sw: 2 }) + R(cx - 5, y + 16, 10, 6, c) + R(cx + 5, y + 12, 4, 14, 'none', { stroke: c, sw: 2 });
    if (i === 1) s += [0, 6, 12].map((q) => R(cx - 9, y + 12 + q, 18, 2.6, c)).join('');
    if (i === 2) s += `<circle cx="${cx}" cy="${y + 16}" r="5" fill="none" stroke="${c}" stroke-width="2.2"/><path d="M${cx - 9} ${y + 28} Q${cx} ${y + 16} ${cx + 9} ${y + 28}" fill="none" stroke="${c}" stroke-width="2.2"/>`;
    s += T(cx, y + 47, t, { size: 10.5, w: 'bold', fill: c, a: 'middle', ls: 1.2 });
  });
  return s;
}
function fila(y, nombre, fechaS, t, o = {}) {
  const h = o.h ?? 56;
  let s = panel(16, y, 343, h, { stroke: o.vivo ? C.lime : C.n3 });
  const x0 = o.lead ?? 30;
  s += T(x0, y + 24, nombre.toUpperCase(), { size: 17, w: 'bold', fill: C.n8, ls: 0.6 });
  s += T(x0, y + 42, fechaS, { size: 11.5, fill: C.n6 });
  if (o.pr) { const px = x0 + 8 + nombre.length * 10.4 + 20; s += R(px, y + 12, 40, 16, 'none', { stroke: C.n8, rx: 3 }) + T(px + 20, y + 24, 'PR' + (o.pr > 1 ? ' ×' + o.pr : ''), { size: 10, w: 'bold', fill: C.n8, a: 'middle', ls: 1 }); }
  if (o.extra) s += o.extra;
  s += numR(String(t), 275, y + h / 2 - 11, 22, C.n8, 14) + T(281, y + h / 2 + 10, 'T', { size: 11, w: 'bold', fill: C.n6 });
  s += chev(300, y + h / 2, C.n5) + `<line x1="315" x2="315" y1="${y + 1}" y2="${y + h - 1}" stroke="${C.n3}"/>` + dots(337, y + h / 2);
  return s;
}
function marco(cuerpo) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="840" height="1640" viewBox="0 0 420 820"><rect width="420" height="820" fill="#06070A"/><g transform="translate(22.5 0)"><rect width="375" height="820" fill="${C.n0}"/>${cuerpo}${nav()}</g></svg>`;
}
function cabecera(accion) {
  return T(16, 50, 'MIS ENTRENOS', { size: 26, w: 'bold', fill: C.n8, ls: 1.6 }) + accion;
}
const btnMas = R(311, 22, 48, 44, C.n1, { stroke: C.n4, rx: 4 }) + plus(335, 44, C.n7);
const btnNuevo = R(255, 20, 104, 40, C.lime, { rx: 4 }) + plus(276, 40, C.n0, 5) + T(291, 45, 'NUEVO', { size: 13, w: 'bold', fill: C.n0, ls: 1 });

// ---------- DIRECCIÓN A · «Hoy» + ecualizador ----------
function pantallaA() {
  let s = cabecera(btnMas);
  // hero
  s += panel(16, 66, 343, 188, { stroke: C.n4 });
  s += `<circle cx="32" cy="87" r="4" fill="${C.lime}"/>` + LBL(42, 91, 'HOY · VIE 18 DIC') + T(343, 91, 'EN CURSO', { size: 10.5, w: 'bold', fill: C.lime, a: 'end', ls: 1.6 });
  s += T(30, 128, 'TORSO A', { size: 30, w: 'bold', fill: C.n8, ls: 1 });
  s += T(30, 148, 'Press banca · Remo · Press militar +3', { size: 12, fill: C.n7 });
  s += R(280, 100, 66, 54, C.n0, { rx: 4 }) + num('6', 301, 106, 42, 14, C.lime)[0] + T(344, 150, '/14', { size: 10, w: 'bold', fill: C.n6, a: 'end' });
  for (let i = 0; i < 14; i++) {
    const x = 30 + i * 22.6, done = i < 6, cur = i === 6;
    const h = cur ? 12 : 6;
    s += R(x, 182 - h, 17, h, done ? C.n8 : cur ? C.lime : C.n3);
  }
  s += R(30, 194, 315, 46, C.lime, { rx: 4 }) + T(187, 223, 'CONTINUAR ENTRENO', { size: 15, w: 'bold', fill: C.n0, a: 'middle', ls: 1.2 }) + chev(300, 217, C.n0);
  // semana
  s += panel(16, 266, 343, 100);
  s += LBL(30, 288, 'ESTA SEMANA · 3 DE 4') + numR('19.1', 330, 276, 22, C.n8) + T(345, 298, 'T', { size: 11, w: 'bold', fill: C.n6, a: 'end' });
  const sem = [['L', 0], ['M', 1], ['X', 2], ['J', 0], ['V', -1], ['S', null], ['D', null]]; // niveles
  const niv = [0, 2, 3, 0, 1, 0, 0];
  sem.forEach(([l], i) => {
    const cx = 30 + 22 + i * 45.2;
    const hoy = i === 4, futuro = i > 4;
    for (let k = 0; k < 3; k++) {
      const on = k < niv[i];
      s += R(cx - 13, 349 - 12 - (k + 1) * 5 - k * 2 + 12, 26, 5, on ? (hoy ? C.lime : C.n7) : futuro ? C.n2 : C.off);
    }
    if (hoy) s += R(cx - 18, 308, 36, 44, 'none', { stroke: C.lime, sw: 1.5, rx: 3 });
    s += T(cx, 362, l, { size: 11, w: 'bold', fill: hoy ? C.lime : C.n6, a: 'middle' });
  });
  // gráfica
  s += panel(16, 378, 343, 232);
  s += LBL(30, 400, 'CARGA · 30 DÍAS');
  s += R(256, 387, 54, 20, 'none', { stroke: C.lime, rx: 3 }) + T(283, 401, 'GRÁFICA', { size: 9, w: 'bold', fill: C.lime, a: 'middle', ls: 1 });
  s += R(314, 387, 36, 20, 'none', { stroke: C.n4, rx: 3 }) + T(332, 401, 'TABLA', { size: 8.5, w: 'bold', fill: C.n7, a: 'middle', ls: 0.8 });
  const base = 566, sh = 9, gap = 2;
  s += ecualizador({ x: 50, base, pitch: 10, bw: 7, sh, gap, max: 11, n: 30 });
  s += lineaMedia(46, 348, base, sh, gap, media);
  [[10, 'dic'], [5, ''], [0, '']].forEach(([v]) => s += T(40, base - v * (sh + gap) + 3, String(v), { size: 9, fill: C.n6, a: 'end' }));
  [[25, '14'], [18, '7'], [11, '30 nov'], [4, '23']].forEach(([i, t]) => s += T(50 + i * 10 + 3.5, 583, t, { size: 9, fill: C.n6, a: 'middle' }));
  s += tri(46, 590, C.n8) + T(54, 597, 'PR', { size: 9, w: 'bold', fill: C.n7 });
  s += `<line x1="76" x2="92" y1="594" y2="594" stroke="${C.n8}" stroke-dasharray="4 3"/>` + T(98, 597, `MEDIA ${media.toFixed(1).replace('.', ',')} T`, { size: 9, w: 'bold', fill: C.n7 });
  s += T(345, 597, '1 SEG = 1 T', { size: 9, w: 'bold', fill: C.n6, a: 'end' });
  // lista
  s += T(16, 636, '16 ENTRENOS ANTERIORES', { size: 12, w: 'bold', fill: C.n7, ls: 1.4 });
  s += fila(646, 'Pierna', fecha(2), 9.8, { pr: 1 });
  s += fila(708, 'Empuje', fecha(3), 5.1);
  return s;
}

// ---------- DIRECCIÓN B · Constancia: calendario de calor ----------
function pantallaB() {
  let s = cabecera(btnNuevo);
  // marcadores
  s += panel(16, 66, 343, 100, { stroke: C.n4 });
  const cols = [[30, 'RACHA', '6', 'SEMANAS'], [140, 'ENTRENOS DIC', '11', 'ESTE MES'], [250, 'PRS 30 D', '8', '↑ 3 VS. ANT.']];
  cols.forEach(([x, l, n, sub], i) => {
    s += LBL(x, 88, l, { size: 9.5 });
    s += R(x, 96, i === 1 ? 72 : 44, 52, C.n0, { rx: 3 }) + num(n, x + 8, 102, 40, 14, i === 2 ? C.n8 : C.n8)[0];
    if (i) s += `<line x1="${x - 14}" x2="${x - 14}" y1="80" y2="154" stroke="${C.n3}"/>`;
  });
  [[30, 'SEMANAS'], [140, 'ESTE MES'], [250, 'VS. 5 ANTERIORES']].forEach(([x, t]) => s += T(x, 160, t, { size: 8.5, w: 'bold', fill: C.n6, ls: 0.8 }));
  // calendario
  s += panel(16, 178, 343, 242);
  s += LBL(30, 200, 'ÚLTIMAS 12 SEMANAS') + T(345, 200, `${[...cal.keys()].filter((d) => d <= 81).length} DE 82 DÍAS`, { size: 10.5, w: 'bold', fill: C.n7, a: 'end', ls: 1 });
  const gx = 52, gy = 214, pitch = 23.5, cw = 20;
  ['L', 'M', 'X', 'J', 'V', 'S', 'D'].forEach((l, r) => s += T(40, gy + r * 23 + 14, l, { size: 9, w: 'bold', fill: C.n6, a: 'end' }));
  for (let wk = 0; wk < 12; wk++) {
    for (let r = 0; r < 7; r++) {
      const abs = wk * 7 + r;
      const d = 11 * 7 + 4 - abs;
      const x = gx + wk * pitch, y = gy + r * 23;
      if (d < 0) { s += R(x + 0.5, y + 0.5, cw - 1, 19, 'none', { stroke: C.n3, dash: '2 2' }); continue; }
      const w = cal.get(d);
      const nivel = !w ? 0 : w[2] < 5 ? 1 : w[2] < 8 ? 2 : 3;
      const hoy = d === 0;
      s += R(x, y, cw, 20, C.n2, { stroke: hoy ? C.lime : 'none', sw: 1.5 });
      for (let k = 0; k < 3; k++) {
        const on = k < nivel;
        s += R(x + 2, y + 14 - k * 6 - 0.5, cw - 4, 4, on ? (hoy ? C.lime : C.n7) : C.off);
      }
      if (w && w[3]) s += `<polygon points="${x + cw - 6},${y} ${x + cw},${y} ${x + cw},${y + 6}" fill="${C.n8}"/>`;
    }
  }
  [[0, 'sep'], [4, 'oct'], [8, 'nov'], [11, 'dic']].forEach(([wk, m]) => s += T(gx + wk * pitch, 389, m, { size: 9, fill: C.n6 }));
  // leyenda
  const lx = 150, ly = 8;
  s += T(lx - 4, 404 + ly, 'MENOS', { size: 8.5, w: 'bold', fill: C.n6, a: 'end' });
  for (let n = 0; n < 4; n++) { for (let k = 0; k < 3; k++) s += R(lx + n * 22, 396 + ly + (2 - k) * 4 - 6, 16, 3, k < n ? C.n7 : C.off); }
  s += T(lx + 90, 404 + ly, 'MÁS CARGA', { size: 8.5, w: 'bold', fill: C.n6 });
  s += `<polygon points="${293},${396 + ly} ${299},${396 + ly} ${299},${402 + ly}" fill="${C.n8}"/>` + T(303, 404 + ly, 'PR', { size: 8.5, w: 'bold', fill: C.n6 });
  // grupos musculares
  s += panel(16, 430, 343, 180);
  s += LBL(30, 451, 'SERIES POR GRUPO · 30 DÍAS') + T(345, 451, '214', { size: 10.5, w: 'bold', fill: C.n7, a: 'end' });
  const grupos = [['PIERNA', 27], ['ESPALDA', 24], ['PECHO', 21], ['HOMBRO', 14], ['BRAZO', 14]];
  grupos.forEach(([n, p], i) => {
    const y = 462 + i * 28;
    s += T(30, y + 14, n, { size: 11, w: 'bold', fill: C.n7, ls: 1 });
    const lit = Math.round((p / 27) * 24);
    for (let k = 0; k < 24; k++) s += R(100 + k * 8.2, y + 3, 6.2, 14, k < lit ? (i === 0 ? C.n8 : C.n7) : C.off);
    s += numR(String(p), 345, y + 1, 18, C.n8, 14) + T(349, y + 16, '', {});
  });
  s += T(30, 608, '', {});
  // lista
  s += T(16, 636, '17 ENTRENOS', { size: 12, w: 'bold', fill: C.n7, ls: 1.4 });
  const chips = (y, arr) => arr.map((a, i) => R(30 + i * 62, y, 56, 15, 'none', { stroke: C.n4, rx: 3 }) + T(58 + i * 62, y + 11, a, { size: 9, w: 'bold', fill: C.n7, a: 'middle', ls: 0.8 })).join('');
  s += fila(646, 'Pierna', fecha(2), 9.8, { pr: 1, h: 56 });
  s += fila(708, 'Empuje', fecha(3), 5.1, { h: 46 });
  return s;
}

// ---------- DIRECCIÓN C · Progreso: gráfica protagonista ----------
function mini(x, y, ts, sel = true) {
  let s = '';
  ts.forEach((t, i) => {
    const lit = Math.max(1, Math.round(t / 2));
    for (let k = 0; k < 5; k++) s += R(x + i * 7, y + (4 - k) * 4, 5, 3, k < lit ? (i === ts.length - 1 ? C.n8 : C.n6) : C.off);
  });
  return s;
}
function pantallaC() {
  let s = cabecera(btnNuevo);
  // periodo
  s += R(16, 66, 343, 38, C.n2, { stroke: C.n5, rx: 4 });
  s += `<path d="M30 85 l6 -6 M30 85 l6 6" stroke="${C.n6}" stroke-width="2" fill="none"/>`;
  [['7 D', 84], ['30 D', 161], ['90 D', 238]].forEach(([l, x], i) => {
    s += R(x - 2, 68, 72, 32, i === 1 ? C.n3 : 'none', { stroke: i === 1 ? C.lime : 'none', rx: 3 }) + T(x + 34, 90, l, { size: 14, w: 'bold', fill: i === 1 ? C.lime : C.n6, a: 'middle', ls: 1 });
  });
  s += `<path d="M345 79 l6 6 l-6 6" stroke="${C.n5}" stroke-width="2" fill="none"/>`;
  // lectura seleccionada
  s += panel(16, 110, 343, 276, { stroke: C.n4 });
  s += R(30, 122, 112, 56, C.n0, { rx: 4 }) + num('10.4', 38, 128, 44, 14, C.n8)[0] + T(150, 168, 'T', { size: 13, w: 'bold', fill: C.n6 });
  s += T(176, 140, 'PIERNA', { size: 17, w: 'bold', fill: C.n8, ls: 0.8 }) + T(176, 157, fecha(14) + ' · 22 series', { size: 11.5, fill: C.n7 });
  s += R(176, 165, 66, 16, 'none', { stroke: C.n8, rx: 3 }) + T(209, 177, '3 PR', { size: 10, w: 'bold', fill: C.n8, a: 'middle', ls: 1 });
  s += `<circle cx="258" cy="173" r="5" fill="${C.n8}"/><circle cx="276" cy="173" r="5" fill="${C.n8}"/><circle cx="294" cy="173" r="5" fill="${C.n8}"/>`;
  s += T(345, 140, 'MEDIA', { size: 9, w: 'bold', fill: C.n6, a: 'end', ls: 1.2 }) + T(345, 157, media.toFixed(1).replace('.', ',') + ' T', { size: 13, w: 'bold', fill: C.n7, a: 'end' });
  const base = 346, sh = 11, gap = 2;
  s += ecualizador({ x: 50, base, pitch: 10, bw: 7.4, sh, gap, max: 11, n: 30, sel: 14 });
  s += lineaMedia(46, 348, base, sh, gap, media);
  [[10, ''], [5, ''], [0, '']].forEach(([v]) => s += T(40, base - v * (sh + gap) + 3, String(v), { size: 9, fill: C.n6, a: 'end' }));
  [[25, '14'], [18, '7'], [11, '30 nov'], [4, '23']].forEach(([i, t]) => s += T(50 + i * 10 + 3.5, 362, t, { size: 9, fill: C.n6, a: 'middle' }));
  s += tri(36, 371, C.n8) + T(44, 378, 'PR', { size: 9, w: 'bold', fill: C.n7 });
  s += `<line x1="64" x2="80" y1="375" y2="375" stroke="${C.n8}" stroke-dasharray="4 3"/>` + T(86, 378, 'MEDIA', { size: 9, w: 'bold', fill: C.n7 });
  s += T(150, 378, '▮ HOY', { size: 9, w: 'bold', fill: C.lime }) + T(345, 378, 'DESLIZA PARA LEER · 1 SEG = 1 T', { size: 8.5, w: 'bold', fill: C.n6, a: 'end' });
  // tres lecturas
  s += panel(16, 396, 343, 84);
  const L3 = [[30, 'TOTAL 30 D', '110.1', 'T'], [168, 'SESIONES', '17', ''], [262, 'RÉCORDS', '8', '']];
  L3.forEach(([x, l, n, u], i) => {
    s += LBL(x, 416, l, { size: 9.5 }) + R(x, 424, i === 0 ? 100 : 52, 42, C.n0, { rx: 3 }) + num(n, x + 8, 430, 30, 14, C.n8)[0] + (u ? T(x + 106, 462, u, { size: 11, w: 'bold', fill: C.n6 }) : '');
    if (i) s += `<line x1="${x - 12}" x2="${x - 12}" y1="406" y2="470" stroke="${C.n3}"/>`;
  });
  // anillo de grupos
  s += panel(16, 490, 343, 124);
  s += LBL(30, 510, 'GRUPOS · SERIES');
  const cx = 86, cy = 566, runs = [13, 12, 10, 6, 7], names = ['PIERNA', 'ESPALDA', 'PECHO', 'HOMBRO', 'BRAZO'], pct = [27, 24, 21, 14, 14];
  let tick = 0;
  runs.forEach((n, g) => {
    for (let k = 0; k < n; k++, tick++) {
      const a = (tick / 48) * Math.PI * 2 - Math.PI / 2;
      const len = g % 2 ? 9 : 14, r1 = 40, c = g % 2 ? C.n7 : C.n8;
      s += `<line x1="${cx + Math.cos(a) * (r1 - len)}" y1="${cy + Math.sin(a) * (r1 - len)}" x2="${cx + Math.cos(a) * r1}" y2="${cy + Math.sin(a) * r1}" stroke="${k === n - 1 && g < 4 ? C.off : c}" stroke-width="3.2"/>`;
    }
  });
  s += num('214', cx - 19, cy - 8, 16, 14, C.n8)[0];
  names.forEach((n, g) => {
    const y = 526 + g * 17.5;
    s += `<line x1="160" x2="${g % 2 ? 169 : 174}" y1="${y + 4}" y2="${y + 4}" stroke="${g % 2 ? C.n7 : C.n8}" stroke-width="3.2"/>`;
    s += T(182, y + 8, n, { size: 11, w: 'bold', fill: C.n7, ls: 1 }) + T(345, y + 8, pct[g] + ' %', { size: 12, w: 'bold', fill: C.n8, a: 'end' });
  });
  // lista con sparkline
  s += T(16, 640, '17 ENTRENOS', { size: 12, w: 'bold', fill: C.n7, ls: 1.4 });
  s += fila(650, 'Pierna', fecha(2), 9.8, { pr: 1, h: 52, extra: mini(172, 663, [8.6, 9.1, 8.9, 10.4, 9.8]) });
  s += fila(708, 'Empuje', fecha(3), 5.1, { h: 46, extra: mini(172, 718, [4.8, 5.0, 5.4, 5.1]) });
  return s;
}

for (const [k, f] of [['A', pantallaA], ['B', pantallaB], ['C', pantallaC]]) {
  await sharp(Buffer.from(marco(f()))).png().toFile(resolve(OUT, `direccion-${k}.png`));
  console.log('ok', k);
}
