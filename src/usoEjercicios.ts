// Uso de los ejercicios (solo lectura): última fecha de cada uno (orden «Recientes» de la lista) y últimas sesiones de uno
// (detalle del ejercicio). Todo se filtra por el UserId del JWT.
//
// Serie que cuenta como hecha, igual que en historial y estadísticas: Completada = 1; o cualquier serie de un entreno de un
// día ANTERIOR a hoy en el que no se marcó ninguna (historial anterior a la marca «Completada»).
import { SERIE_VALIDA_SQL } from './coachResumen'

export const MAX_SESIONES_EJERCICIO = 5
/** Tope de filas de series devueltas (5 sesiones de un ejercicio quedan muy por debajo) */
const MAX_SERIES = 300

/** Inicio (segundos epoch) del día local del cliente. `tzOffsetMin`: minutos al este de UTC. */
export function inicioDeHoy(ahoraSeg: number, tzOffsetMin: number): number {
  const off = tzOffsetMin * 60
  return Math.floor((ahoraSeg + off) / 86400) * 86400 - off
}

/** ExerciciId → `Data` del último entreno con una serie hecha de ese ejercicio */
export async function ultimoUsoPorEjercicio(db: D1Database, userId: number, hoyDesde: number): Promise<Map<number, number>> {
  // Una sola pasada: qué entrenos tienen alguna serie marcada y, sobre eso, el máximo por ejercicio
  const { results } = await db.prepare(`
    WITH V AS (SELECT EntrenoId AS id, MAX(COALESCE(Completada, 0)) AS hay FROM Series WHERE UserId = ? GROUP BY EntrenoId)
    SELECT S.ExerciciId AS id, MAX(E.Data) AS ultimo
    FROM Series S
    JOIN V ON V.id = S.EntrenoId
    JOIN Entreno E ON E.EntrenoId = S.EntrenoId AND E.UserId = S.UserId
    WHERE S.UserId = ? AND (S.Completada = 1 OR (V.hay = 0 AND E.Data < ?))
    GROUP BY S.ExerciciId`).bind(userId, userId, hoyDesde).all<{ id: number; ultimo: number }>()
  return new Map((results ?? []).map((r) => [Number(r.id), Number(r.ultimo)]))
}

export interface SerieSesion { kg: number; reps: number; rir: number | null; pr: boolean }
export interface SesionEjercicio { entrenoId: number; data: number; nombre: string; series: SerieSesion[] }

const sinColumnaRir = (e: unknown) => /no such column:?\s*(S\.|Series\.)?Rir/i.test(String((e as any)?.message ?? e))

/** Las últimas sesiones (entrenos) con series hechas de un ejercicio, la más reciente primero */
export async function ultimasSesiones(db: D1Database, userId: number, exerciciId: number, hoyDesde: number): Promise<SesionEjercicio[]> {
  const hecha = `(${SERIE_VALIDA_SQL} AND (S.Completada = 1 OR E.Data < ?))`
  const consulta = (rir: string) => db.prepare(`
    SELECT E.EntrenoId AS entrenoId, E.Data AS data, E.Nom AS nombre, S.Kg AS kg, S.Reps AS reps, S.PR AS pr, ${rir} AS rir
    FROM Series S JOIN Entreno E ON E.UserId = S.UserId AND E.EntrenoId = S.EntrenoId
    WHERE S.UserId = ? AND S.ExerciciId = ? AND ${hecha}
      AND E.EntrenoId IN (
        SELECT E.EntrenoId FROM Series S JOIN Entreno E ON E.UserId = S.UserId AND E.EntrenoId = S.EntrenoId
        WHERE S.UserId = ? AND S.ExerciciId = ? AND ${hecha}
        GROUP BY E.EntrenoId ORDER BY E.Data DESC, E.EntrenoId DESC LIMIT ?)
    ORDER BY E.Data DESC, E.EntrenoId DESC, COALESCE(S.Orden, S.SerieId), S.SerieId
    LIMIT ?`)
    .bind(userId, exerciciId, hoyDesde, userId, exerciciId, hoyDesde, MAX_SESIONES_EJERCICIO, MAX_SERIES).all<any>()

  let filas
  try {
    filas = await consulta('S.Rir')
  } catch (e) {
    // Migración 0019 sin aplicar: sin RIR
    if (!sinColumnaRir(e)) throw e
    filas = await consulta('NULL')
  }

  const porEntreno = new Map<number, SesionEjercicio>()
  for (const r of filas.results ?? []) {
    const id = Number(r.entrenoId)
    const sesion = porEntreno.get(id) ?? { entrenoId: id, data: Number(r.data), nombre: String(r.nombre ?? ''), series: [] }
    sesion.series.push({ kg: Number(r.kg) || 0, reps: Number(r.reps) || 0, rir: r.rir === null || r.rir === undefined ? null : Number(r.rir), pr: Number(r.pr) === 1 })
    porEntreno.set(id, sesion)
  }
  return [...porEntreno.values()]
}
