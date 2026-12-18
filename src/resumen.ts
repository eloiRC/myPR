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

const DIA = 86400;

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
  prs: { total: number; ultimos30: number };
  entrenosMes: number;
  /** Entrenos de todo el historial (0 = cuenta sin entrenos: la portada muestra el estado vacío) */
  entrenosTotal: number;
  /** Series por grupo muscular en los últimos 30 días (una serie cuenta en cada grupo de su ejercicio) */
  grupos: GrupoResumen[];
  /** Series distintas de los últimos 30 días (cada serie una sola vez, sin la multiplicidad de los grupos) */
  seriesDistintas: number;
}

/** YYYY-MM-DD del día local de un instante (segundos Unix) con desplazamiento en minutos. */
export function diaLocal(segundos: number, offsetMin: number): string {
  return new Date((segundos + offsetMin * 60) * 1000).toISOString().slice(0, 10);
}

/** Número de día desde 1970-01-01 de una fecha YYYY-MM-DD. */
export function numeroDia(fecha: string): number {
  return Math.round(Date.parse(fecha + 'T00:00:00Z') / (DIA * 1000));
}

export function fechaDeNumero(n: number): string {
  return new Date(n * DIA * 1000).toISOString().slice(0, 10);
}

/** Índice de semana con lunes como primer día (1970-01-01 fue jueves). */
export function indiceSemana(fecha: string): number {
  return Math.floor((numeroDia(fecha) + 3) / 7);
}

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
const all = async (db: any, sql: string, ...args: unknown[]) => (((await db.prepare(sql).bind(...args).all()).results ?? []) as any[]);

export async function calcularResumen(db: any, userId: number, ahoraSeg: number, offsetMin = 0): Promise<Resumen> {
  const hoy = diaLocal(ahoraSeg, offsetMin);
  const nHoy = numeroDia(hoy);
  const lunesHoy = nHoy - ((nHoy + 3) % 7);
  const desde = fechaDeNumero(lunesHoy - (SEMANAS_CALENDARIO - 1) * 7);
  const hace30 = fechaDeNumero(nHoy - (DIAS_RECIENTES - 1));
  const mes = hoy.slice(0, 7);
  const off = offsetMin * 60;
  // Inicio (segundos Unix) del día local YYYY-MM-DD. Las ventanas se filtran con rangos sobre Entreno.Data (usa el
  // índice (UserId, Data)); los entrenos con fecha futura quedan fuera porque el fin de todas las ventanas es el fin de hoy.
  const inicio = (fecha: string) => numeroDia(fecha) * DIA - off;
  const finHoy = inicio(fechaDeNumero(nHoy + 1));
  const iDesde = inicio(desde);
  const iHace30 = inicio(hace30);
  const iMes = inicio(mes + '-01');

  // Entrenos de la ventana con su número de series (un solo recorrido: Entreno por rango y Series por (UserId, EntrenoId))
  const porDia = new Map<string, DiaResumen>();
  for (const r of await all(db, `
    SELECT E.Data AS data, COALESCE(E.CargaTotal, 0) AS carga, COUNT(S.SerieId) AS ns
    FROM Entreno E LEFT JOIN Series S ON S.UserId = E.UserId AND S.EntrenoId = E.EntrenoId
    WHERE E.UserId = ? AND E.Data >= ? AND E.Data < ?
    GROUP BY E.EntrenoId`, userId, iDesde, finHoy)) {
    const fecha = diaLocal(Number(r.data), offsetMin);
    const d = porDia.get(fecha) ?? { fecha, entrenos: 0, series: 0, cargaTotal: 0 };
    d.entrenos += 1; d.series += Number(r.ns); d.cargaTotal += Number(r.carga);
    porDia.set(fecha, d);
  }
  const dias = [...porDia.values()].sort((a, b) => (a.fecha < b.fecha ? -1 : 1));

  const historial = (await all(db, 'SELECT Data AS data FROM Entreno WHERE UserId = ? AND Data < ?', userId, finHoy))
    .map((r) => diaLocal(Number(r.data), offsetMin));
  const racha = calcularRacha(historial, hoy);

  // Récord: por ejercicio cuenta UNA vez, en el primer entreno donde se alcanzó la marca máxima vigente (Series.PR=1 solo
  // queda en las series que igualan el máximo actual: peso si el ejercicio usa peso, cantidad si no; ver medidas.ts).
  // Las repeticiones de esa misma marca en entrenos posteriores (empates) no suman.
  const records = await all(db, `
    SELECT S.ExerciciId AS ejercicio, MIN(E.Data) AS primera
    FROM Series S JOIN Entreno E ON E.UserId = S.UserId AND E.EntrenoId = S.EntrenoId
    WHERE S.UserId = ? AND S.PR = 1 AND E.Data < ?
    GROUP BY S.ExerciciId`, userId, finHoy);
  const prs = { total: records.length, ultimos30: records.filter((r) => Number(r.primera) >= iHace30).length };

  const delMes = await first(db, 'SELECT COUNT(*) AS n FROM Entreno WHERE UserId = ? AND Data >= ? AND Data < ?', userId, iMes, finHoy);
  const total = await first(db, 'SELECT COUNT(*) AS n FROM Entreno WHERE UserId = ?', userId);

  // Series de los últimos 30 días por ejercicio (una pasada) y reparto en los grupos de cada ejercicio
  const porEjercicio = await all(db, `
    SELECT S.ExerciciId AS ejercicio, COUNT(*) AS n,
      X.GrupMuscular1 AS g1, X.GrupMuscular2 AS g2, X.GrupMuscular3 AS g3, X.GrupMuscular4 AS g4, X.GrupMuscular5 AS g5
    FROM Entreno E
      JOIN Series S ON S.UserId = E.UserId AND S.EntrenoId = E.EntrenoId
      LEFT JOIN Exercici X ON X.ExerciciId = S.ExerciciId AND X.UserId = S.UserId
    WHERE E.UserId = ? AND E.Data >= ? AND E.Data < ?
    GROUP BY S.ExerciciId`, userId, iHace30, finHoy);
  const nombres = new Map<number, string>();
  for (const g of await all(db, 'SELECT GrupMuscularId AS id, Nom AS nombre FROM GrupMuscular')) nombres.set(Number(g.id), String(g.nombre));
  const porGrupo = new Map<number, number>();
  let seriesDistintas = 0;
  for (const r of porEjercicio) {
    seriesDistintas += Number(r.n);
    for (const gid of [r.g1, r.g2, r.g3, r.g4, r.g5]) {
      if (gid != null && nombres.has(Number(gid))) porGrupo.set(Number(gid), (porGrupo.get(Number(gid)) ?? 0) + Number(r.n));
    }
  }
  const grupos = [...porGrupo.entries()]
    .map(([grupoId, series]) => ({ grupoId, nombre: nombres.get(grupoId)!, series }))
    .sort((a, b) => b.series - a.series || (a.nombre < b.nombre ? -1 : a.nombre > b.nombre ? 1 : 0));

  return {
    hoy, desde, dias, racha: { ...racha, minDias: MIN_DIAS_SEMANA_RACHA },
    prs, entrenosMes: Number(delMes?.n ?? 0), entrenosTotal: Number(total?.n ?? 0), grupos, seriesDistintas,
  };
}
