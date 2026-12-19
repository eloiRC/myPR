// Herramientas de solo lectura del coach: historial de un ejercicio y búsqueda en el catálogo.
// Sin dependencias de coachTools (lo importa él). userId siempre del JWT, nunca del modelo.
import { medidaDe } from './medidas';
import { SERIE_VALIDA_SQL } from './coachResumen';
import { fmtSeries, objetivoHoy, incrementosDeMemoria, type Exposicion, type Incrementos } from './progresion';

export const MAX_HISTORY_SESSIONS = 10;
export const MAX_SEARCH_RESULTS = 15;
const DAY = 86400;

interface Db { prepare(sql: string): { bind(...a: unknown[]): { all<T = any>(): Promise<{ results?: T[] }> } } }

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
const FILLER = new Set(['de', 'del', 'con', 'en', 'a', 'al', 'la', 'el', 'los', 'las', 'y', 'para', 'un', 'una']);
const sing = (w: string) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
const tokens = (s: string) => norm(s).filter(w => !FILLER.has(w)).map(sing);

/** Puntuación de coincidencia entre la consulta y un nombre de ejercicio (0 = no coincide) */
export function puntuaNombre(consulta: string, nombre: string): number {
  const q = tokens(consulta);
  const t = tokens(nombre);
  if (!q.length || !t.length) return 0;
  if (q.join(' ') === t.join(' ')) return 100;
  const tienen = q.filter(w => t.some(x => x === w || x.startsWith(w) || w.startsWith(x))).length;
  if (tienen < q.length) return 0;
  return 50 + Math.round(40 * q.length / t.length);
}

export interface EjercicioFila {
  ExerciciId: number; Nom: string; Unitat?: string | null; UsaPes?: number | null; Archivat?: number | null;
  GrupMuscular1?: number | null; GrupMuscular2?: number | null; GrupMuscular3?: number | null; GrupMuscular4?: number | null; GrupMuscular5?: number | null;
}

async function ejerciciosDe(db: Db, userId: number): Promise<EjercicioFila[]> {
  const { results } = await db.prepare('SELECT ExerciciId, Nom, Unitat, UsaPes, Archivat, GrupMuscular1, GrupMuscular2, GrupMuscular3, GrupMuscular4, GrupMuscular5 FROM Exercici WHERE UserId = ?').bind(userId).all<EjercicioFila>();
  return (results ?? []) as EjercicioFila[];
}

const gruposDe = (e: EjercicioFila) => [e.GrupMuscular1, e.GrupMuscular2, e.GrupMuscular3, e.GrupMuscular4, e.GrupMuscular5].filter((g): g is number => typeof g === 'number' && g > 0);
const iso = (ts: number) => new Date(ts * 1000).toISOString().slice(0, 10);

export interface SearchResult { exerciseId: number; name: string; muscleGroupIds: number[]; unit: string; usesWeight: boolean; archived: boolean }

/** search_exercises: busca en el catálogo completo del usuario por nombre y/o grupo muscular */
export async function searchExercises(db: Db, userId: number, args: { query?: string; muscleGroupId?: number }): Promise<{ results: SearchResult[]; total: number }> {
  const todos = await ejerciciosDe(db, userId);
  let lista = todos.filter(e => args.muscleGroupId === undefined || gruposDe(e).includes(args.muscleGroupId));
  const q = args.query?.trim();
  const puntuados = lista.map(e => ({ e, p: q ? puntuaNombre(q, e.Nom) : 1 })).filter(x => x.p > 0);
  puntuados.sort((a, b) => b.p - a.p || Number(a.e.Archivat === 1) - Number(b.e.Archivat === 1) || a.e.Nom.localeCompare(b.e.Nom, 'es'));
  const results = puntuados.slice(0, MAX_SEARCH_RESULTS).map(({ e }) => {
    const m = medidaDe(e);
    return { exerciseId: e.ExerciciId, name: e.Nom, muscleGroupIds: gruposDe(e), unit: m.unitat, usesWeight: m.usaPes, archived: Number(e.Archivat) === 1 };
  });
  return { results, total: puntuados.length };
}

export type HistoryOutcome =
  | { ok: true; data: unknown }
  | { ok: false; error: string };

/**
 * get_exercise_history: últimas N sesiones de un ejercicio (por nombre) con sus series de trabajo y el objetivo de hoy.
 * Excluye el entreno actual. Si el nombre es ambiguo devuelve los candidatos.
 */
export async function getExerciseHistory(
  db: Db, userId: number, entrenoActual: number,
  args: { name: string; sessions?: number },
  memorias: { Text: string }[] = [], ahora = Math.floor(Date.now() / 1000),
): Promise<HistoryOutcome> {
  const todos = await ejerciciosDe(db, userId);
  const cands = todos.map(e => ({ e, p: puntuaNombre(args.name, e.Nom) })).filter(x => x.p > 0).sort((a, b) => b.p - a.p);
  if (!cands.length) return { ok: false, error: `Ningún ejercicio del catálogo coincide con "${args.name}". Usa search_exercises para buscarlo.` };
  if (cands.length > 1 && cands[0].p === cands[1].p && cands[0].p < 100) {
    return { ok: false, error: `"${args.name}" es ambiguo; repite con el nombre exacto de uno de estos: ${cands.slice(0, 6).map(c => `${c.e.Nom} (exerciseId ${c.e.ExerciciId})`).join('; ')}.` };
  }
  const ej = cands[0].e;
  const n = Math.min(Math.max(Math.trunc(args.sessions ?? 5) || 5, 1), MAX_HISTORY_SESSIONS);
  const { results } = await db.prepare(`
    SELECT E.EntrenoId AS entrenoId, E.Data AS data, S.Kg AS kg, S.Reps AS reps
    FROM Series S JOIN Entreno E ON E.UserId = S.UserId AND E.EntrenoId = S.EntrenoId
    WHERE S.UserId = ? AND S.ExerciciId = ? AND E.EntrenoId != ? AND ${SERIE_VALIDA_SQL}
      AND E.EntrenoId IN (
        SELECT E2.EntrenoId FROM Entreno E2 JOIN Series S2 ON S2.UserId = E2.UserId AND S2.EntrenoId = E2.EntrenoId
        WHERE E2.UserId = ? AND S2.ExerciciId = ? AND E2.EntrenoId != ? GROUP BY E2.EntrenoId ORDER BY E2.Data DESC, E2.EntrenoId DESC LIMIT ?)
    ORDER BY E.Data DESC, E.EntrenoId DESC, COALESCE(S.Orden, S.SerieId), S.SerieId`
  ).bind(userId, ej.ExerciciId, entrenoActual, userId, ej.ExerciciId, entrenoActual, n).all<any>();
  const porEntreno = new Map<number, Exposicion>();
  for (const r of results ?? []) {
    const id = Number(r.entrenoId);
    const x = porEntreno.get(id) ?? { fecha: Number(r.data), sets: [] };
    x.sets.push({ kg: Number(r.kg) || 0, reps: Number(r.reps) || 0 });
    porEntreno.set(id, x);
  }
  const exposiciones = Array.from(porEntreno.values());
  const medida = medidaDe(ej);
  const inc: Incrementos = incrementosDeMemoria(memorias);
  const o = objetivoHoy(exposiciones, medida, ej.Nom, inc);
  return {
    ok: true,
    data: {
      exerciseId: ej.ExerciciId,
      name: ej.Nom,
      unit: medida.unitat,
      usesWeight: medida.usaPes,
      archived: Number(ej.Archivat) === 1,
      sessions: exposiciones.map(x => ({ date: iso(x.fecha), daysAgo: Math.max(0, Math.floor((ahora - x.fecha) / DAY)), sets: fmtSeries(x.sets, medida) })),
      todayTarget: o.ultima ? { type: o.tipo, range: o.rango, sets: fmtSeries(o.objetivo, medida), note: o.aviso } : null,
    },
  };
}
