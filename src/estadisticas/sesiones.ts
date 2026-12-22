// FUENTE ÚNICA de qué cuenta como serie, sesión y día de entreno (docs/DISENO-estadisticas-comparar.md §1.3, §5.3).
//   · Serie que cuenta: Completada = 1; o cualquier serie de un entreno de un día ANTERIOR a hoy en el que no se marcó
//     ninguna (entrenos antiguos o de quien no marca). En un entreno de hoy solo cuentan las marcadas.
//   · Sesión: entreno con al menos una serie que cuenta. Un entreno vacío no es una sesión.
//   · Día de entreno: día local con al menos una sesión.
// Todas las consultas filtran por UserId. No usan nada de la columna Series.FetaEl salvo la duración, y funcionan sin ella.
import { diaLocal } from './fechas';

/** Fila del detalle: un entreno y un ejercicio. Las columnas `…Hechas` solo cuentan las series marcadas. */
export interface FilaDetalle {
  entrenoId: number;
  data: number;
  ejercicioId: number;
  n: number;
  nHechas: number;
  carga: number;
  cargaHechas: number;
  topPeso: number | null;
  topPesoHechas: number | null;
  topCant: number | null;
  topCantHechas: number | null;
  nHoras: number;
  primera: number | null;
  ultima: number | null;
}

/** Mejor serie con peso codificada en un entero: más kg y, a igual peso, más cantidad. kg = floor(v / 1e6) / 100; cantidad = v % 1e6. */
export const CODIGO_PESO = 1000000;

/** 2000-01-01 (segundos Unix): los entrenos con Data anterior (p. ej. 0 en datos antiguos) no son sesiones ni marcas. */
export const DATA_MINIMA = 946684800;

const HORAS = `COUNT(CASE WHEN S.Completada = 1 THEN S.FetaEl END) AS nHoras,
    MIN(CASE WHEN S.Completada = 1 THEN S.FetaEl END) AS primera,
    MAX(CASE WHEN S.Completada = 1 THEN S.FetaEl END) AS ultima`;
const SIN_HORAS = `0 AS nHoras, NULL AS primera, NULL AS ultima`;

export const sqlDetalle = (conHoras: boolean) => `
  SELECT E.EntrenoId AS entrenoId, E.Data AS data, S.ExerciciId AS ejercicioId,
    COUNT(S.SerieId) AS n,
    SUM(CASE WHEN S.Completada = 1 THEN 1 ELSE 0 END) AS nHechas,
    SUM(COALESCE(S.Carga, 0)) AS carga,
    SUM(CASE WHEN S.Completada = 1 THEN COALESCE(S.Carga, 0) ELSE 0 END) AS cargaHechas,
    MAX(ROUND(S.Kg * 100) * ${CODIGO_PESO} + S.Reps) AS topPeso,
    MAX(CASE WHEN S.Completada = 1 THEN ROUND(S.Kg * 100) * ${CODIGO_PESO} + S.Reps END) AS topPesoHechas,
    MAX(S.Reps) AS topCant,
    MAX(CASE WHEN S.Completada = 1 THEN S.Reps END) AS topCantHechas,
    ${conHoras ? HORAS : SIN_HORAS}
  FROM Entreno E
  JOIN Series S ON S.UserId = E.UserId AND S.EntrenoId = E.EntrenoId
  WHERE E.UserId = ? AND E.Data >= ? AND E.Data < ?
  GROUP BY E.EntrenoId, S.ExerciciId`;

/** Fechas (segundos) de los entrenos que son sesión: con alguna serie que cuente (?2 = inicio de hoy, ?3 = fin de hoy). */
export const SQL_FECHAS_SESION = `
  SELECT E.Data AS data FROM Entreno E
  WHERE E.UserId = ? AND E.Data >= ${DATA_MINIMA} AND E.Data < ?
    AND EXISTS (SELECT 1 FROM Series S WHERE S.UserId = E.UserId AND S.EntrenoId = E.EntrenoId AND (S.Completada = 1 OR E.Data < ?))`;

/**
 * Mejor marca de cada ejercicio en los entrenos anteriores a ?2. El CTE evita un NOT EXISTS por serie en cuentas
 * que no marcan series: solo cuentan las marcadas, salvo en los entrenos sin ninguna marcada.
 */
export const SQL_MARCA_PREVIA = `
  WITH V AS (
    SELECT S.EntrenoId AS id, MAX(COALESCE(S.Completada, 0)) AS hay
    FROM Entreno E JOIN Series S ON S.UserId = E.UserId AND S.EntrenoId = E.EntrenoId
    WHERE E.UserId = ?1 AND E.Data >= ${DATA_MINIMA} AND E.Data < ?2
    GROUP BY S.EntrenoId
  )
  SELECT S.ExerciciId AS ejercicioId, MAX(ROUND(S.Kg * 100) * ${CODIGO_PESO} + S.Reps) AS topPeso, MAX(S.Reps) AS topCant
  FROM V JOIN Series S ON S.UserId = ?1 AND S.EntrenoId = V.id
  WHERE S.Completada = 1 OR V.hay = 0
  GROUP BY S.ExerciciId`;

const sinColumnaHora = (e: unknown) => /FetaEl/i.test(String((e as any)?.message ?? e));
/** Aviso si una consulta lee demasiado (D1 factura por filas leídas). */
const UMBRAL_FILAS = 100000;
export const avisarLecturas = (meta: any, que: string) => {
  const n = Number(meta?.rows_read ?? 0);
  if (n > UMBRAL_FILAS) console.warn(`${que}: ${n} filas leídas`);
};

export async function consultar(db: any, sql: string, ...args: unknown[]): Promise<any[]> {
  const r = await db.prepare(sql).bind(...args).all();
  avisarLecturas(r.meta, 'estadísticas');
  return (r.results ?? []) as any[];
}

/** Detalle de los entrenos con `Data` en [desdeSeg, hastaSeg). Sin la columna FetaEl (0023 sin aplicar) repite sin las horas. */
export async function leerFilas(db: any, userId: number, desdeSeg: number, hastaSeg: number): Promise<FilaDetalle[]> {
  desdeSeg = Math.max(desdeSeg, DATA_MINIMA);
  let filas: any[];
  try {
    filas = await consultar(db, sqlDetalle(true), userId, desdeSeg, hastaSeg);
  } catch (e) {
    if (!sinColumnaHora(e)) throw e;
    filas = await consultar(db, sqlDetalle(false), userId, desdeSeg, hastaSeg);
  }
  const num = (v: unknown) => (v == null ? null : Number(v));
  return filas.map((r) => ({
    entrenoId: Number(r.entrenoId), data: Number(r.data), ejercicioId: Number(r.ejercicioId),
    n: Number(r.n), nHechas: Number(r.nHechas ?? 0), carga: Number(r.carga ?? 0), cargaHechas: Number(r.cargaHechas ?? 0),
    topPeso: num(r.topPeso), topPesoHechas: num(r.topPesoHechas), topCant: num(r.topCant), topCantHechas: num(r.topCantHechas),
    nHoras: Number(r.nHoras ?? 0), primera: num(r.primera), ultima: num(r.ultima),
  }));
}

/** Resumen de un ejercicio dentro de una sesión (solo las series que cuentan). */
export interface LineaEjercicio {
  ejercicioId: number;
  series: number;
  carga: number;
  topPeso: number | null;
  topCant: number | null;
}

export interface Sesion {
  entrenoId: number;
  data: number;
  /** Día local YYYY-MM-DD */
  fecha: string;
  series: number;
  carga: number;
  lineas: LineaEjercicio[];
  /** Segundos entre la primera y la última serie marcada; null si no se puede medir */
  duracionSeg: number | null;
  /** Unix s de la primera serie marcada con hora real (FetaEl); null si no hay */
  inicioSeg?: number | null;
}

export const DURACION_MIN_SEG = 10 * 60;
export const DURACION_MAX_SEG = 4 * 3600;
export const DURACION_MIN_HORAS = 3;

/**
 * Duración de una sesión: última - primera hora de serie marcada, solo con 3 horas o más, al menos el 80 % de las series
 * hechas con hora y un resultado entre 10 minutos y 4 horas. Fuera de eso no se mide (no se recorta el valor).
 */
export function duracionValida(nHechas: number, nHoras: number, primera: number | null, ultima: number | null): number | null {
  if (primera == null || ultima == null || nHoras < DURACION_MIN_HORAS || nHoras < 0.8 * nHechas) return null;
  const d = ultima - primera;
  return d >= DURACION_MIN_SEG && d <= DURACION_MAX_SEG ? d : null;
}

/** Redondeo a un decimal (cargas). */
export const r1 = (v: number) => Math.round(v * 10) / 10;

/**
 * Agrupa el detalle en sesiones aplicando la regla de «serie que cuenta». `hoy` es el día local de hoy.
 * Devuelve las sesiones ordenadas por fecha y id de entreno.
 */
export function construirSesiones(filas: FilaDetalle[], hoy: string, offsetMin: number): Sesion[] {
  const porEntreno = new Map<number, FilaDetalle[]>();
  for (const f of filas) {
    const l = porEntreno.get(f.entrenoId);
    if (l) l.push(f); else porEntreno.set(f.entrenoId, [f]);
  }
  const sesiones: Sesion[] = [];
  for (const [entrenoId, fs] of porEntreno) {
    const data = fs[0].data;
    const fecha = diaLocal(data, offsetMin);
    const hechas = fs.reduce((n, f) => n + f.nHechas, 0);
    // Con series marcadas cuentan solo ellas; sin ninguna, cuentan todas si el día es anterior a hoy y ninguna si es hoy
    const soloHechas = hechas > 0;
    if (!soloHechas && fecha >= hoy) continue;
    const lineas: LineaEjercicio[] = [];
    let series = 0;
    let carga = 0;
    let nHoras = 0;
    let primera: number | null = null;
    let ultima: number | null = null;
    for (const f of fs) {
      const n = soloHechas ? f.nHechas : f.n;
      if (n <= 0) continue;
      const c = soloHechas ? f.cargaHechas : f.carga;
      lineas.push({
        ejercicioId: f.ejercicioId, series: n, carga: c,
        topPeso: soloHechas ? f.topPesoHechas : f.topPeso, topCant: soloHechas ? f.topCantHechas : f.topCant,
      });
      series += n; carga += c;
      if (soloHechas) {
        nHoras += f.nHoras;
        if (f.primera != null && (primera == null || f.primera < primera)) primera = f.primera;
        if (f.ultima != null && (ultima == null || f.ultima > ultima)) ultima = f.ultima;
      }
    }
    if (series === 0) continue;
    sesiones.push({
      entrenoId, data, fecha, series, carga: r1(carga), lineas,
      duracionSeg: soloHechas ? duracionValida(hechas, nHoras, primera, ultima) : null,
      inicioSeg: soloHechas && nHoras >= 1 ? primera : null,
    });
  }
  return sesiones.sort((a, b) => a.data - b.data || a.entrenoId - b.entrenoId);
}

/** Fechas locales (una por entreno-sesión) de toda la historia hasta hoy incluido. */
export async function leerFechasSesion(db: any, userId: number, inicioHoy: number, finHoy: number, offsetMin: number): Promise<string[]> {
  const filas = await consultar(db, SQL_FECHAS_SESION, userId, finHoy, inicioHoy);
  return filas.map((r) => diaLocal(Number(r.data), offsetMin));
}
