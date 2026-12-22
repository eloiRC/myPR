// Rangos de fechas de Estadísticas y Comparar. Puro: sin acceso al reloj ni al DOM (el «hoy» siempre llega por parámetro).
// Fechas = días locales YYYY-MM-DD, inclusivas. Ver docs/DISENO-estadisticas-comparar.md §3.2 y §4.5.

export type PresetRango = '7d' | '30d' | '90d' | '1a' | 'todo';
export const PRESET_DEFECTO: PresetRango = '30d';
/** `desde: null` = todo el historial (el servidor lo entiende así) */
export interface Rango { desde: string | null; hasta: string }

/** Opción del selector: `valor` es lo que viaja en `v-model` (y en la URL para Estadísticas) */
export interface OpcionRango { valor: string; etiqueta: string; nombre: string }

export const OPCIONES_ESTADISTICAS: OpcionRango[] = [
  { valor: '7d', etiqueta: '7 D', nombre: 'Últimos 7 días' },
  { valor: '30d', etiqueta: '30 D', nombre: 'Últimos 30 días' },
  { valor: '90d', etiqueta: '90 D', nombre: 'Últimos 90 días' },
  { valor: '1a', etiqueta: '1 AÑO', nombre: '1 año: último año' },
  { valor: 'todo', etiqueta: 'TODO', nombre: 'Todo el historial' },
];

/** Comparar: períodos en semanas cerradas (4, 12 por defecto, 52 y todo con tope de 156) */
export const OPCIONES_COMPARAR: OpcionRango[] = [
  { valor: '4s', etiqueta: '4 SEM', nombre: 'Últimas 4 semanas' },
  { valor: '12s', etiqueta: '12 SEM', nombre: 'Últimas 12 semanas' },
  { valor: '52s', etiqueta: '1 AÑO', nombre: '1 año: último año' },
  { valor: 'todo', etiqueta: 'TODO', nombre: 'Todo el historial' },
];
export const MAX_SEMANAS_COMPARAR = 156;

/** Valor del selector de Comparar → `semanas` de /api/comparar/datos (null = todo). Un valor desconocido equivale a 12. */
export function semanasDeValor(valor: string): 4 | 12 | 52 | null {
  if (valor === 'todo') return null;
  if (valor === '4s') return 4;
  if (valor === '52s') return 52;
  return 12;
}

/** Fecha más antigua admitida (misma que el servidor): evita calendarios de siglos con una URL manipulada */
export const FECHA_MINIMA = '2000-01-01';

const DIAS_PRESET: Record<Exclude<PresetRango, 'todo'>, number> = { '7d': 7, '30d': 30, '90d': 90, '1a': 365 };
const RE_FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_DIA = 86_400_000;

/** true solo para fechas reales (rechaza 2026-02-30, 2027-02-29, etc.) */
export function esFechaValida(f: unknown): f is string {
  if (typeof f !== 'string') return false;
  const m = RE_FECHA.exec(f);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d && f >= FECHA_MINIMA;
}

const aNumero = (f: string) => Math.round(Date.parse(f + 'T00:00:00Z') / MS_DIA);
const deNumero = (n: number) => new Date(n * MS_DIA).toISOString().slice(0, 10);

/** Fecha local del dispositivo (YYYY-MM-DD) del instante dado */
export function fechaLocal(ahora: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${ahora.getFullYear()}-${p(ahora.getMonth() + 1)}-${p(ahora.getDate())}`;
}

export const sumarDias = (f: string, n: number): string => deNumero(aNumero(f) + n);
/** Días entre dos fechas, inclusivos (mismo día = 1) */
export const diasEntre = (desde: string, hasta: string): number => aNumero(hasta) - aNumero(desde) + 1;
/** Lunes (0) a domingo (6) */
export const diaSemanaLunes = (f: string): number => (((aNumero(f) + 3) % 7) + 7) % 7;
export const lunesDe = (f: string): string => sumarDias(f, -diaSemanaLunes(f));
export const domingoDe = (f: string): string => sumarDias(lunesDe(f), 6);

/** Rango de un preset. «todo» no tiene inicio (lo resuelve el servidor con la primera sesión). */
export function rangoDePreset(preset: PresetRango, hoy: string): Rango {
  if (preset === 'todo') return { desde: null, hasta: hoy };
  return { desde: sumarDias(hoy, -(DIAS_PRESET[preset] - 1)), hasta: hoy };
}

export function esPreset(v: unknown): v is PresetRango {
  return v === '7d' || v === '30d' || v === '90d' || v === '1a' || v === 'todo';
}

/** Resultado de validar unas fechas escritas a mano */
export interface RangoManual { ok: boolean; rango?: Rango; error?: string; /** Campo al que se refiere el error */ campo?: 'desde' | 'hasta'; /** `hasta` era futuro y se recortó a hoy */ recortado?: boolean }

/** Valida «Desde» y «Hasta» de la hoja de fechas. `hasta` posterior a hoy se recorta a hoy (no es un error). */
export function validarRangoManual(desde: string, hasta: string, hoy: string): RangoManual {
  if (!esFechaValida(desde)) return { ok: false, campo: 'desde', error: 'Elige una fecha de inicio válida.' };
  if (!esFechaValida(hasta)) return { ok: false, campo: 'hasta', error: 'Elige una fecha de fin válida.' };
  if (desde > hoy) return { ok: false, campo: 'desde', error: 'La fecha de inicio no puede ser futura.' };
  const recortado = hasta > hoy;
  const h = recortado ? hoy : hasta;
  if (desde > h) return { ok: false, campo: 'desde', error: 'La fecha de inicio debe ser anterior o igual a la de fin.' };
  return { ok: true, rango: { desde, hasta: h }, recortado };
}

/** Estado del selector de Estadísticas tal como vive en la URL (`?r=` o `?desde=&hasta=`) */
export type SeleccionRango = { preset: PresetRango } | { preset: 'personalizado'; desde: string; hasta: string };

type Consulta = Record<string, unknown>;
const primero = (v: unknown): string | undefined => (Array.isArray(v) ? (typeof v[0] === 'string' ? v[0] : undefined) : (typeof v === 'string' ? v : undefined));

/** Lee la URL. Cualquier valor inválido equivale a 30 días. Un `hasta` futuro se recorta a hoy. */
export function seleccionDeConsulta(q: Consulta, hoy: string): SeleccionRango {
  const r = primero(q.r);
  if (esPreset(r)) return { preset: r };
  const d = primero(q.desde);
  const h = primero(q.hasta);
  if (d !== undefined && h !== undefined) {
    const v = validarRangoManual(d, h, hoy);
    if (v.ok && v.rango && v.rango.desde) return { preset: 'personalizado', desde: v.rango.desde, hasta: v.rango.hasta };
  }
  return { preset: PRESET_DEFECTO };
}

export function consultaDeSeleccion(s: SeleccionRango): Record<string, string> {
  return s.preset === 'personalizado' ? { desde: s.desde, hasta: s.hasta } : { r: s.preset };
}

export function rangoDeSeleccion(s: SeleccionRango, hoy: string): Rango {
  return s.preset === 'personalizado' ? { desde: s.desde, hasta: s.hasta } : rangoDePreset(s.preset, hoy);
}

/** Clave estable del rango para la caché local (`mypr_estadisticas:<userId>:<clave>`) */
export function claveRango(s: SeleccionRango): string {
  return s.preset === 'personalizado' ? `${s.desde}_${s.hasta}` : s.preset;
}

/* ----------------------------- Comparar: semanas cerradas ----------------------------- */

/** Último domingo ya terminado: si hoy es domingo todavía no cuenta (la semana sigue en curso). */
export function ultimoDomingoCerrado(hoy: string): string {
  const d = diaSemanaLunes(hoy);
  return sumarDias(hoy, -(d + 1));
}

/**
 * `finRecortado`: el final se cortó en el último domingo cerrado. `topeAplicado`: había más de 156 semanas y se conservó el final.
 * No confundir con `periodo.recortado` de /api/comparar/datos, que indica que el servidor retrasó el INICIO (§4.5).
 */
export interface RangoSemanas { desde: string; hasta: string; semanas: number; finRecortado: boolean; topeAplicado: boolean }

/**
 * Amplía unas fechas al lunes y al domingo de sus semanas y las recorta al último domingo cerrado.
 * Devuelve null si no queda ninguna semana completa (p. ej. todo el rango cae en la semana en curso).
 * Con más de 156 semanas se conserva el final (igual que «Todo»). En Estadísticas no hay tope: allí el rango manual es libre.
 */
export function ampliarASemanas(desde: string, hasta: string, hoy: string): RangoSemanas | null {
  if (!esFechaValida(desde) || !esFechaValida(hasta) || desde > hasta) return null;
  const tope = ultimoDomingoCerrado(hoy);
  const ini = lunesDe(desde);
  let fin = domingoDe(hasta);
  let finRecortado = false;
  if (fin > tope) { fin = tope; finRecortado = true; }
  if (ini > fin) return null;
  let inicio = ini;
  let topeAplicado = false;
  if (diasEntre(inicio, fin) / 7 > MAX_SEMANAS_COMPARAR) { inicio = sumarDias(fin, -(MAX_SEMANAS_COMPARAR * 7 - 1)); topeAplicado = true; }
  return { desde: inicio, hasta: fin, semanas: diasEntre(inicio, fin) / 7, finRecortado, topeAplicado };
}

/** Últimas N semanas cerradas (N ≥ 1). `null` = todo, con tope de 156 semanas. */
export function ultimasSemanas(semanas: number | null, hoy: string): RangoSemanas {
  const n = Math.max(1, Math.min(semanas ?? MAX_SEMANAS_COMPARAR, MAX_SEMANAS_COMPARAR));
  const hasta = ultimoDomingoCerrado(hoy);
  return { desde: sumarDias(hasta, -(n * 7 - 1)), hasta, semanas: n, finRecortado: false, topeAplicado: false };
}

/* ----------------------------- Texto ----------------------------- */

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
/** «22 nov» (con año si se indica) */
export function fechaCorta(f: string, conAnio = false): string {
  const [y, m, d] = f.split('-').map(Number);
  return `${d} ${MESES[m - 1]}${conAnio ? ` ${y}` : ''}`;
}

/** Con año si los extremos son de años distintos o alguno no es del año de `hoy` */
const llevaAnio = (desde: string, hasta: string, hoy: string) => desde.slice(0, 4) !== hasta.slice(0, 4) || desde.slice(0, 4) !== hoy.slice(0, 4);

/** «22 nov – 21 dic» (con año cuando no es el actual). Sirve para el texto de Comparar. */
export function textoPeriodo(desde: string, hasta: string, hoy: string): string {
  const a = llevaAnio(desde, hasta, hoy);
  return `${fechaCorta(desde, a)} – ${fechaCorta(hasta, a)}`;
}

/** «22 nov – 21 dic · 30 días». Con `desde` nulo: «Todo el historial · hasta 21 dic». (No es el `textoRango` de utils/bloque.) */
export function textoRangoFechas(r: Rango, hoy: string): string {
  if (r.desde === null) return `Todo el historial · hasta ${fechaCorta(r.hasta, r.hasta.slice(0, 4) !== hoy.slice(0, 4))}`;
  const n = diasEntre(r.desde, r.hasta);
  return `${textoPeriodo(r.desde, r.hasta, hoy)} · ${n} ${n === 1 ? 'día' : 'días'}`;
}

/** Resultado de `ajustar` del selector (Comparar): fechas ampliadas a semanas y texto que se enseña antes de aplicar */
export interface AjusteRango { desde: string; hasta: string; texto: string }
