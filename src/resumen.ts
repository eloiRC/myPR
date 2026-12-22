// Resumen de constancia de la página principal (solo lectura).
// Todas las consultas van filtradas por UserId. Los días se calculan en la zona horaria del cliente:
// el cliente envía su desplazamiento UTC en minutos (positivo al este, p. ej. +60 en invierno en España)
// y el servidor calcula en JS los límites (segundos Unix) de cada ventana en esa zona: filtra Entreno.Data por rangos
// (índice (UserId, Data), migración 0015) y convierte a «día local» sumando el desplazamiento.

/** Días de entreno distintos que hacen falta para que una semana (lunes a domingo) cuente en la racha. */
export const MIN_DIAS_SEMANA_RACHA = 2;
/** Semanas que muestra el calendario (la actual incluida) y ventana de «recientes» en días. */
export const SEMANAS_CALENDARIO = 12;
export const DIAS_RECIENTES = 30;

import { diaLocal, fechaDeNumero, indiceSemana, inicioDia, numeroDia } from './estadisticas/fechas';
import { construirSesiones, consultar, leerFechasSesion, leerFilas, SQL_MARCA_PREVIA } from './estadisticas/sesiones';
import { previaDesdeFilas, recordsEnRango } from './estadisticas/records';
import { medidaDe, type Medida } from './medidas';
import { resumenComparar } from './comparar/db';

export interface DiaResumen { fecha: string; entrenos: number; series: number; cargaTotal: number }
export interface GrupoResumen { grupoId: number; nombre: string; series: number }
export interface Resumen {
  /** Día local de hoy (YYYY-MM-DD) y primer día de la ventana del calendario (lunes de hace 11 semanas) */
  hoy: string;
  desde: string;
  /** Solo los días con entreno de la ventana; el cliente rellena los vacíos. cargaTotal en kg */
  dias: DiaResumen[];
  racha: { actual: number; mejor: number; minDias: number };
  /** Récords por ejercicio: total = ejercicios con récord; ultimos30 = ejercicios cuya marca vigente se alcanzó por primera vez en los últimos 30 días */
  prs: { total: number; ultimos30: number; /** Ejercicios con récord (y sesión anterior) en los últimos 7 días */ ultimos7?: number };
  entrenosMes: number;
  /** Entrenos de todo el historial (0 = cuenta sin entrenos: la portada muestra el estado vacío) */
  entrenosTotal: number;
  /** Series por grupo muscular en los últimos 30 días (una serie cuenta en cada grupo de su ejercicio) */
  grupos: GrupoResumen[];
  /** Series distintas de los últimos 30 días (cada serie una sola vez, sin la multiplicidad de los grupos) */
  seriesDistintas: number;
  /** Comparar (docs §5.4): relaciones activas y personas que han usado un código de esta cuenta y esperan su confirmación. Falta si la migración 0024 no está aplicada. */
  comparar?: { activas: number; porConfirmar: number; apodo?: string };
}

export { diaLocal, numeroDia, fechaDeNumero, indiceSemana };

/**
 * Racha en semanas consecutivas (lunes a domingo) con al menos `minDias` días de entreno distintos.
 * La semana en curso no rompe la racha mientras no termine: si todavía no cumple, la racha se cuenta
 * desde la semana anterior; si ya cumple, suma una. La mejor racha recorre todo el historial.
 */
export function calcularRacha(fechas: string[], hoy: string, minDias = MIN_DIAS_SEMANA_RACHA): { actual: number; mejor: number } {
  const dias = new Set(fechas);
  const porSemana = new Map<number, number>();
  for (const f of dias) {
    const s = indiceSemana(f);
    porSemana.set(s, (porSemana.get(s) ?? 0) + 1);
  }
  const cumple = (s: number) => (porSemana.get(s) ?? 0) >= minDias;
  const semanaHoy = indiceSemana(hoy);
  let actual = 0;
  for (let s = cumple(semanaHoy) ? semanaHoy : semanaHoy - 1; cumple(s); s--) actual++;
  let mejor = 0;
  let corrida = 0;
  let previa: number | null = null;
  for (const s of [...porSemana.keys()].filter(cumple).sort((a, b) => a - b)) {
    corrida = previa !== null && s === previa + 1 ? corrida + 1 : 1;
    if (corrida > mejor) mejor = corrida;
    previa = s;
  }
  return { actual, mejor: Math.max(mejor, actual) };
}

const first = async (db: any, sql: string, ...args: unknown[]) => (await db.prepare(sql).bind(...args).first()) as any;

export async function calcularResumen(db: any, userId: number, ahoraSeg: number, offsetMin = 0): Promise<Resumen> {
  const hoy = diaLocal(ahoraSeg, offsetMin);
  const nHoy = numeroDia(hoy);
  const lunesHoy = nHoy - ((nHoy + 3) % 7);
  const desde = fechaDeNumero(lunesHoy - (SEMANAS_CALENDARIO - 1) * 7);
  const hace30 = fechaDeNumero(nHoy - (DIAS_RECIENTES - 1));
  const hace7 = fechaDeNumero(nHoy - 6);
  const mesDesde = hoy.slice(0, 7) + '-01';
  // Inicio (segundos Unix) del día local. Las ventanas se filtran con rangos sobre Entreno.Data (usa el índice (UserId, Data));
  // los entrenos con fecha futura quedan fuera porque el fin de todas las ventanas es el fin de hoy.
  const inicio = (fecha: string) => inicioDia(fecha, offsetMin);
  const inicioHoy = inicio(hoy);
  const finHoy = inicio(fechaDeNumero(nHoy + 1));
  const iDesde = inicio(desde);
  const iHace30 = inicio(hace30);
  const iHace7 = inicio(hace7);

  // Qué cuenta (src/estadisticas/sesiones.ts, fuente única): solo las series hechas; en entrenos de días anteriores sin
  // ninguna marcada, todas. Un entreno vacío no es una sesión y las series planificadas de hoy sin hacer no cuentan.
  const sesiones = construirSesiones(await leerFilas(db, userId, iDesde, finHoy), hoy, offsetMin);
  const porDia = new Map<string, DiaResumen>();
  for (const s of sesiones) {
    const d = porDia.get(s.fecha) ?? { fecha: s.fecha, entrenos: 0, series: 0, cargaTotal: 0 };
    d.entrenos += 1; d.series += s.series; d.cargaTotal += s.carga;
    porDia.set(s.fecha, d);
  }
  const dias = [...porDia.values()].sort((a, b) => (a.fecha < b.fecha ? -1 : 1)).map((d) => ({ ...d, cargaTotal: Math.round(d.cargaTotal * 10) / 10 }));

  const racha = calcularRacha(await leerFechasSesion(db, userId, inicioHoy, finHoy, offsetMin), hoy);

  // Récord: por ejercicio cuenta UNA vez, en el primer entreno donde se alcanzó la marca máxima vigente (Series.PR=1 solo
  // queda en las series que igualan el máximo actual: peso si el ejercicio usa peso, cantidad si no; ver medidas.ts).
  // Las repeticiones de esa misma marca en entrenos posteriores (empates) no suman.
  const records = await consultar(db, `
    SELECT S.ExerciciId AS ejercicio, MIN(E.Data) AS primera
    FROM Series S JOIN Entreno E ON E.UserId = S.UserId AND E.EntrenoId = S.EntrenoId
    WHERE S.UserId = ? AND S.PR = 1 AND E.Data < ?
    GROUP BY S.ExerciciId`, userId, finHoy);
  const prs: Resumen['prs'] = { total: records.length, ultimos30: records.filter((r) => Number(r.primera) >= iHace30).length };

  // Ejercicios del usuario (medida y grupos): los usan los récords de 7 días y el reparto por grupos
  const gruposDe = new Map<number, unknown[]>();
  const medidas = new Map<number, Medida>();
  for (const x of await consultar(db, 'SELECT ExerciciId AS id, Unitat, UsaPes, GrupMuscular1 AS g1, GrupMuscular2 AS g2, GrupMuscular3 AS g3, GrupMuscular4 AS g4, GrupMuscular5 AS g5 FROM Exercici WHERE UserId = ?', userId)) {
    gruposDe.set(Number(x.id), [x.g1, x.g2, x.g3, x.g4, x.g5]);
    medidas.set(Number(x.id), medidaDe(x));
  }

  // Récords de los últimos 7 días con la MISMA definición que Estadísticas (records.ts): superar estrictamente la mejor marca
  // de las series hechas anteriores. Solo se lee la marca previa si hay sesiones en la ventana.
  let ultimos7 = 0;
  if (sesiones.some((s) => s.fecha >= hace7)) {
    const previa = previaDesdeFilas(await consultar(db, SQL_MARCA_PREVIA, userId, iDesde), medidas);
    ultimos7 = recordsEnRango(sesiones, medidas, previa, hace7, hoy).records.length;
  }
  prs.ultimos7 = ultimos7;

  const total = await first(db, 'SELECT COUNT(*) AS n FROM Entreno WHERE UserId = ?', userId);

  // Series de los últimos 30 días por ejercicio y reparto en los grupos de cada ejercicio
  const porEjercicio = new Map<number, number>();
  let entrenosMes = 0;
  for (const s of sesiones) {
    if (s.fecha >= mesDesde) entrenosMes += 1;
    if (s.fecha >= hace30) for (const l of s.lineas) porEjercicio.set(l.ejercicioId, (porEjercicio.get(l.ejercicioId) ?? 0) + l.series);
  }
  const nombres = new Map<number, string>();
  for (const g of await consultar(db, 'SELECT GrupMuscularId AS id, Nom AS nombre FROM GrupMuscular')) nombres.set(Number(g.id), String(g.nombre));
  const porGrupo = new Map<number, number>();
  let seriesDistintas = 0;
  for (const [ejercicio, n] of porEjercicio) {
    seriesDistintas += n;
    for (const gid of gruposDe.get(ejercicio) ?? []) {
      if (gid != null && nombres.has(Number(gid))) porGrupo.set(Number(gid), (porGrupo.get(Number(gid)) ?? 0) + n);
    }
  }
  const grupos = [...porGrupo.entries()]
    .map(([grupoId, series]) => ({ grupoId, nombre: nombres.get(grupoId)!, series }))
    .sort((a, b) => b.series - a.series || (a.nombre < b.nombre ? -1 : a.nombre > b.nombre ? 1 : 0));

  // Comparar: en su propio try/catch; si falta la tabla (0024 sin aplicar) se omite y el resumen responde igual
  let comparar: Resumen['comparar'];
  try { comparar = await resumenComparar(db, userId, ahoraSeg); } catch { comparar = undefined; }

  return {
    hoy, desde, dias, racha: { ...racha, minDias: MIN_DIAS_SEMANA_RACHA },
    prs, entrenosMes, entrenosTotal: Number(total?.n ?? 0), grupos, seriesDistintas,
    ...(comparar ? { comparar } : {}),
  };
}
