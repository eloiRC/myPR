// Lógica pura de la portada «Constancia»: niveles, calendario de 12 semanas, tira semanal y etiquetas.
// Las fechas son días locales YYYY-MM-DD (los calcula el servidor con el desplazamiento horario del cliente).

export interface DiaResumen { fecha: string; entrenos: number; series: number; cargaTotal: number }
export interface GrupoResumen { grupoId: number; nombre: string; series: number }
export interface ResumenEntrenos {
  hoy: string;
  desde: string;
  dias: DiaResumen[];
  racha: { actual: number; mejor: number; minDias: number };
  prs: { total: number; ultimos30: number };
  entrenosMes: number;
  entrenosTotal: number;
  grupos: GrupoResumen[];
  /** Series distintas de los últimos 30 días (sin repetir las que cuentan en varios grupos) */
  seriesDistintas: number;
}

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

const DIA_MS = 86400000;
export const numeroDia = (fecha: string) => Math.round(Date.parse(fecha + 'T00:00:00Z') / DIA_MS);
export const fechaDeNumero = (n: number) => new Date(n * DIA_MS).toISOString().slice(0, 10);
export const sumarDias = (fecha: string, n: number) => fechaDeNumero(numeroDia(fecha) + n);
/** 0 = lunes … 6 = domingo */
export const diaSemanaLunes = (fecha: string) => (numeroDia(fecha) + 3) % 7;
export const lunesDe = (fecha: string) => sumarDias(fecha, -diaSemanaLunes(fecha));

/** «mié 16 dic» */
export function diaCorto(fecha: string): string {
  const d = new Date(fecha + 'T00:00:00Z');
  return `${DIAS_SEMANA[d.getUTCDay()]} ${d.getUTCDate()} ${MESES[d.getUTCMonth()]}`;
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
 * Calendario de `semanas` columnas (por defecto 12) que termina en la semana de `hoy`; lunes arriba.
 * Devuelve las celdas por semanas: celdas[col * 7 + fila]. Los días posteriores a hoy van marcados como futuro.
 */
export function construirCalendario(r: Pick<ResumenEntrenos, 'hoy' | 'dias'>, semanas = 12): CeldaDia[] {
  const inicio = sumarDias(lunesDe(r.hoy), -(semanas - 1) * 7);
  const porFecha = new Map(r.dias.map((d) => [d.fecha, d]));
  const out: CeldaDia[] = [];
  for (let i = 0; i < semanas * 7; i++) {
    const c = celdaDe(sumarDias(inicio, i), r.hoy, porFecha.get(sumarDias(inicio, i)));
    c.col = Math.floor(i / 7);
    out.push(c);
  }
  return out;
}

/** Semana en curso, de lunes a domingo. */
export function construirSemana(r: Pick<ResumenEntrenos, 'hoy' | 'dias'>): CeldaDia[] {
  const lunes = lunesDe(r.hoy);
  const porFecha = new Map(r.dias.map((d) => [d.fecha, d]));
  return Array.from({ length: 7 }, (_, i) => {
    const f = sumarDias(lunes, i);
    return celdaDe(f, r.hoy, porFecha.get(f));
  });
}

/** Etiqueta accesible: «mié 16 dic: 14 series, nivel 3». */
export function etiquetaCelda(c: CeldaDia): string {
  if (c.futuro) return `${diaCorto(c.fecha)}: aún no`;
  const hoy = c.hoy ? ' (hoy)' : '';
  if (c.series === 0 && c.entrenos === 0) return `${diaCorto(c.fecha)}${hoy}: sin entreno, nivel 0`;
  const entr = c.entrenos > 1 ? `${c.entrenos} entrenos, ` : '';
  return `${diaCorto(c.fecha)}${hoy}: ${entr}${c.series} ${c.series === 1 ? 'serie' : 'series'}, nivel ${c.nivel}`;
}

export const pluralSeries = (n: number) => `${n} ${n === 1 ? 'serie' : 'series'}`;
export const pluralEntrenos = (n: number) => `${n} ${n === 1 ? 'entreno' : 'entrenos'}`;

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
/** Pie de los marcadores: regla de la racha, en pocas palabras. */
export const reglaRacha = (minDias: number) => `Racha: semanas seguidas (lun a dom) con ${minDias} o más días de entreno`;

/** Segmentos encendidos de una barra LED de `total` segmentos (al menos 1 si hay valor). */
export function segmentosEncendidos(valor: number, maximo: number, total = 24): number {
  if (valor <= 0 || maximo <= 0) return 0;
  return Math.max(1, Math.min(total, Math.round((valor / maximo) * total)));
}

// Preferencia de vista del calendario
export type ModoCalendario = 'detallada' | 'color';
export const CLAVE_MODO_CALENDARIO = 'mypr_calendario_modo';
export function leerModoCalendario(): ModoCalendario {
  try { return localStorage.getItem(CLAVE_MODO_CALENDARIO) === 'color' ? 'color' : 'detallada'; } catch { return 'detallada'; }
}
export function guardarModoCalendario(m: ModoCalendario) {
  try { localStorage.setItem(CLAVE_MODO_CALENDARIO, m); } catch { /* sin almacenamiento: no se guarda */ }
}

/** Desplazamiento UTC del dispositivo en minutos al este (España en invierno: 60) */
export const desplazamientoLocalMin = () => -new Date().getTimezoneOffset();
