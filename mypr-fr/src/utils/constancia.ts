// Lógica pura de la portada y de Estadísticas: niveles, ventana de 7 días, etiquetas y resumen de Comparar.
// Las fechas son días locales YYYY-MM-DD (los calcula el servidor con el desplazamiento horario del cliente).
// La aritmética de fechas vive en rango.ts (única fuente); aquí solo se reexporta para no cambiar los imports.
import { sumarDias, diaSemanaLunes, lunesDe, fechaLocal } from './rango';
export { sumarDias, diaSemanaLunes, lunesDe };

export interface DiaResumen { fecha: string; entrenos: number; series: number; cargaTotal: number }
export interface GrupoResumen { grupoId: number; nombre: string; series: number }
export interface ResumenEntrenos {
  hoy: string;
  desde: string;
  dias: DiaResumen[];
  racha: { actual: number; mejor: number; minDias: number };
  prs: { total: number; ultimos30: number; /** Opcional: récords de los últimos 7 días */ ultimos7?: number };
  entrenosMes: number;
  entrenosTotal: number;
  grupos: GrupoResumen[];
  /** Series distintas de los últimos 30 días (sin repetir las que cuentan en varios grupos) */
  seriesDistintas: number;
  /** Opcional: llega cuando el Worker lo incluya; sin él la tarjeta Comparar no se muestra */
  comparar?: ResumenComparar | null;
}
/** Estado de Comparar para la tarjeta de la portada */
export interface ResumenComparar { activas: number; porConfirmar: number; apodo?: string | null }

/** Series mínimas de cada nivel 1..4 (0 = sin series). Una sesión típica son 12 a 20 series. */
export const UMBRALES_NIVEL = [1, 7, 13, 19] as const;
export type Nivel = 0 | 1 | 2 | 3 | 4;

export function nivelDeSeries(series: number): Nivel {
  let n = 0;
  for (const u of UMBRALES_NIVEL) if (series >= u) n++;
  return n as Nivel;
}

const DIAS_SEMANA = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const DIAS_SEMANA_LARGO = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MESES_LARGO = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
/** Etiquetas de las filas del calendario, de lunes a domingo (X = miércoles, como en el diseño) */
export const INICIALES_SEMANA = ['L', 'M', 'X', 'J', 'V', 'S', 'D'] as const;


/** «mié 16 dic» */
export function diaCorto(fecha: string): string {
  const d = new Date(fecha + 'T00:00:00Z');
  return `${DIAS_SEMANA[d.getUTCDay()]} ${d.getUTCDate()} ${MESES[d.getUTCMonth()]}`;
}
/** «lun 21 dic», con el año cuando no es el de `hoy` (fechas de la lista de entrenos) */
export function fechaLista(fecha: string, hoy: string): string {
  return fecha.slice(0, 4) === hoy.slice(0, 4) ? diaCorto(fecha) : `${diaCorto(fecha)} ${fecha.slice(0, 4)}`;
}
/** Fecha de una fila de la lista a partir de sus segundos epoch; «-» si falta o no es una fecha */
export function fechaFilaEntreno(timestamp: number | null | undefined, hoy: string): string {
  if (!timestamp) return '-';
  const d = new Date(timestamp * 1000);
  return isNaN(d.getTime()) ? '-' : fechaLista(fechaLocal(d), hoy);
}
/** «Diciembre» */
export function nombreMes(fecha: string): string {
  const m = MESES_LARGO[Number(fecha.slice(5, 7)) - 1];
  return m.charAt(0).toUpperCase() + m.slice(1);
}
/** «miércoles 16 de diciembre» */
export function diaLargo(fecha: string): string {
  const d = new Date(fecha + 'T00:00:00Z');
  return `${DIAS_SEMANA_LARGO[d.getUTCDay()]} ${d.getUTCDate()} de ${MESES_LARGO[d.getUTCMonth()]}`;
}
/** «DIC» para los marcadores (abreviatura del mes de `hoy`) */
export const mesAbreviado = (fecha: string) => MESES[Number(fecha.slice(5, 7)) - 1];

export interface CeldaDia {
  fecha: string;
  entrenos: number;
  series: number;
  nivel: Nivel;
  hoy: boolean;
  futuro: boolean;
  /** Carga del día en kg (solo la rellenan las ventanas que la necesitan) */
  cargaTotal?: number;
  /** El resumen disponible es anterior a este día: no hay información (no es «sin entreno») */
  sinDatos?: boolean;
  /** Índice de semana (columna) y de día (fila, 0 = lunes) */
  col: number;
  fila: number;
}

export function celdaDe(fecha: string, hoy: string, dato?: DiaResumen): CeldaDia {
  const series = dato?.series ?? 0;
  const entrenos = dato?.entrenos ?? 0;
  return { fecha, entrenos, series, nivel: nivelDeSeries(series), hoy: fecha === hoy, futuro: fecha > hoy, col: 0, fila: diaSemanaLunes(fecha) };
}

/**
 * Los últimos `n` días (7 por defecto) que terminan en `hoy`, del más antiguo al más reciente: hoy es siempre el último.
 * `hastaDatos` es el último día que cubre el resumen (su `hoy`): los posteriores se marcan `sinDatos`
 * (instantánea guardada de hace unos días). Sin él se entiende que el resumen llega hasta `hoy`.
 */
export function ultimosDias(dias: DiaResumen[], hoy: string, n = 7, hastaDatos: string = hoy): CeldaDia[] {
  const porFecha = new Map(dias.map((d) => [d.fecha, d]));
  return Array.from({ length: n }, (_, i) => {
    const fecha = sumarDias(hoy, i - (n - 1));
    const dato = porFecha.get(fecha);
    const c = celdaDe(fecha, hoy, dato);
    c.col = i;
    c.cargaTotal = dato?.cargaTotal ?? 0;
    if (fecha > hastaDatos) c.sinDatos = true;
    return c;
  });
}

/** Sesiones, series y volumen (toneladas) de una ventana de celdas */
export function totalesCeldas(celdas: CeldaDia[]): { sesiones: number; series: number; volumenT: number } {
  let sesiones = 0, series = 0, kg = 0;
  for (const c of celdas) { sesiones += c.entrenos; series += c.series; kg += c.cargaTotal ?? 0; }
  return { sesiones, series, volumenT: kg / 1000 };
}

/**
 * Totales de los `n` días anteriores a la ventana que termina en `hoy` (de `hoy`−2n+1 a `hoy`−n).
 * `null` si el resumen (de `desde` a `hastaDatos`) no cubre ese tramo entero: un tramo sin datos no es un 0.
 * Si la instantánea es de un día pasado, ese día puede estar a medias y tampoco puede ser parte del tramo.
 */
export function totalesVentanaAnterior(dias: DiaResumen[], hoy: string, desde: string, hastaDatos: string = hoy, n = 7) {
  const inicio = sumarDias(hoy, -(2 * n - 1));
  const fin = sumarDias(hoy, -n);
  if (!desde || inicio < desde || fin > hastaDatos || (hastaDatos < hoy && fin >= hastaDatos)) return null;
  return totalesCeldas(ultimosDias(dias, fin, n));
}

/** Último día con entreno que no pasa de `hoy` (null si no hay ninguno en los días del resumen) */
export function ultimoDiaEntrenado(dias: DiaResumen[], hoy: string): string | null {
  let r: string | null = null;
  for (const d of dias) if (d.entrenos > 0 && d.fecha <= hoy && (r === null || d.fecha > r)) r = d.fecha;
  return r;
}

/** Toneladas con un decimal y coma: «21,4» */
export const formatoToneladas = (t: number) => (Math.round(t * 10) / 10).toFixed(1).replace('.', ',');

/** Etiqueta accesible: «mié 16 dic: 14 series, nivel 3». */
export function etiquetaCelda(c: CeldaDia): string {
  if (c.futuro) return `${diaCorto(c.fecha)}: aún no`;
  const hoy = c.hoy ? ' (hoy)' : '';
  if (c.sinDatos) return `${diaCorto(c.fecha)}${hoy}: sin datos`;
  if (c.series === 0 && c.entrenos === 0) return `${diaCorto(c.fecha)}${hoy}: sin entreno, nivel 0`;
  const entr = c.entrenos > 1 ? `${c.entrenos} entrenos, ` : '';
  return `${diaCorto(c.fecha)}${hoy}: ${entr}${c.series} ${c.series === 1 ? 'serie' : 'series'}, nivel ${c.nivel}`;
}

export const pluralSeries = (n: number) => `${n} ${n === 1 ? 'serie' : 'series'}`;

/** Días con entreno y días transcurridos de la ventana (hasta hoy incluido): «44 de 82». */
export function diasEntrenados(celdas: CeldaDia[]): { entrenados: number; transcurridos: number } {
  let entrenados = 0;
  let transcurridos = 0;
  for (const c of celdas) {
    if (c.futuro) continue;
    transcurridos++;
    if (c.entrenos > 0) entrenados++;
  }
  return { entrenados, transcurridos };
}

/** «1 semana» / «6 semanas» */
export const etiquetaRacha = (n: number) => `${n} ${n === 1 ? 'semana' : 'semanas'}`;

/** Segmentos encendidos de una barra LED de `total` segmentos (al menos 1 si hay valor). */
export function segmentosEncendidos(valor: number, maximo: number, total = 24): number {
  if (valor <= 0 || maximo <= 0) return 0;
  return Math.max(1, Math.min(total, Math.round((valor / maximo) * total)));
}

/** Desplazamiento UTC del dispositivo en minutos al este (España en invierno: 60) */
export const desplazamientoLocalMin = () => -new Date().getTimezoneOffset();

/** ¿Ninguno de los días de la ventana tiene información? (instantánea más antigua que la ventana) */
export const ventanaSinInfo = (celdas: CeldaDia[]) => celdas.length > 0 && celdas.every((c) => c.sinDatos);

/** Línea de «último entreno»: siempre cierta aunque `dias` solo recoja sesiones con series */
export const textoUltimoEntreno = (ultimo: string | null) =>
  ultimo ? `Último entreno: ${diaCorto(ultimo)}` : 'Sin entrenos en las últimas 12 semanas';

/** Texto secundario de la tarjeta Comparar de la portada (§2.4) */
export function textoComparar(c: ResumenComparar): string {
  const nombre = c.apodo?.trim();
  if (c.porConfirmar > 0) return nombre ? `${nombre} ha usado tu código` : 'Una persona ha usado tu código';
  if (c.activas === 1) return nombre ? `Con ${nombre}` : 'Con 1 persona';
  if (c.activas > 1) return `Con ${c.activas} personas`;
  return 'Tus semanas frente a las de otra persona';
}

/**
 * Copia del resumen apta para guardar en el dispositivo: de Comparar solo quedan contadores anónimos.
 * El apodo de la otra persona vive únicamente en memoria (respuesta en vivo), nunca en la instantánea sin red.
 */
export function resumenParaGuardar<T extends { comparar?: ResumenComparar | null }>(r: T): T {
  if (!r.comparar) return r;
  return { ...r, comparar: { activas: r.comparar.activas, porConfirmar: r.comparar.porConfirmar } };
}
