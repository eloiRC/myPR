// Análisis precalculado para el coach IA.
// En lugar de pasar cientos de filas crudas al modelo (que acaba copiando la última sesión),
// le damos señales ya digeridas: frescura por grupo muscular, estancamientos,
// candidatos de rotación y un enfoque de sesión que va cambiando.

import { medidaDe, repsEquivalentes, type Medida } from './medidas';

export interface HistoryRow {
  EntrenoId: number;
  Nom: string | null;
  Data: number; // unix seconds
  ExerciciId: number | null;
  NomExercici: string | null;
  Kg: number | null;
  /** Cantidad de la serie: repeticiones, segundos o metros según la medida del ejercicio */
  Reps: number | null;
  /** Medida del ejercicio (ausente = repeticiones con peso) */
  Unitat?: string | null;
  UsaPes?: number | null;
}

export interface ExerciseRow {
  ExerciciId: number;
  Nom: string;
  PR: number | null;
  /** Qué mide la cantidad de sus series ('reps' | 's' | 'm') y si usa peso (1/0); ausente = repeticiones con peso */
  Unitat?: string | null;
  UsaPes?: number | null;
  /** Descanso por defecto del ejercicio (s); null/ausente = usa el global */
  DescansoSeg?: number | null;
  /** 1 = archivado (ya no está disponible, p. ej. cambio de gimnasio); su historial se conserva */
  Archivat?: number | null;
  GrupMuscular1?: number | null;
  GrupMuscular2?: number | null;
  GrupMuscular3?: number | null;
  GrupMuscular4?: number | null;
  GrupMuscular5?: number | null;
}

interface SetInfo { kg: number; reps: number; medida: Medida }
interface Session {
  entrenoId: number;
  nom: string;
  data: number;
  // ExerciciId -> series de trabajo, en orden
  exercises: Map<number, SetInfo[]>;
}

const DAY = 86400;

export const SESSION_FOCUSES = [
  { nom: 'FUERZA', reps: '3-6 reps', descanso: '2-4 min', rir: 'RIR 1-2', nota: 'Básicos pesados, menos series accesorias.' },
  { nom: 'HIPERTROFIA', reps: '8-12 reps', descanso: '60-120 s', rir: 'RIR 1-2', nota: 'Volumen moderado, variantes de ángulo y unilaterales.' },
  { nom: 'METABÓLICO / BOMBEO', reps: '12-20 reps', descanso: '45-75 s', rir: 'RIR 0-2', nota: 'Máquinas, poleas, superseries o drop sets en el último set.' },
] as const;

export const isArchived = (ex: Pick<ExerciseRow, 'Archivat'>): boolean => Number(ex.Archivat) === 1;

export function muscleGroupsOf(ex: ExerciseRow): number[] {
  return [ex.GrupMuscular1, ex.GrupMuscular2, ex.GrupMuscular3, ex.GrupMuscular4, ex.GrupMuscular5]
    .filter((g): g is number => typeof g === 'number' && g > 0);
}

export function buildSessions(rows: HistoryRow[]): Session[] {
  const map = new Map<number, Session>();
  for (const r of rows) {
    let s = map.get(r.EntrenoId);
    if (!s) {
      s = { entrenoId: r.EntrenoId, nom: r.Nom || '', data: Number(r.Data) || 0, exercises: new Map() };
      map.set(r.EntrenoId, s);
    }
    if (r.ExerciciId && r.Reps) {
      const list = s.exercises.get(r.ExerciciId) || [];
      const medida = medidaDe(r);
      list.push({ kg: medida.usaPes ? Number(r.Kg) || 0 : 0, reps: Number(r.Reps) || 0, medida });
      s.exercises.set(r.ExerciciId, list);
    }
  }
  // Filtro anti-ruido: descarta series de aproximación (<50% del peso máximo de ese ejercicio en la sesión)
  for (const s of map.values()) {
    for (const [id, sets] of s.exercises) {
      const max = Math.max(...sets.map(x => x.kg));
      const working = max > 0 ? sets.filter(x => x.kg >= max * 0.5) : sets;
      s.exercises.set(id, working);
    }
  }
  return Array.from(map.values())
    .filter(s => s.exercises.size > 0)
    .sort((a, b) => b.data - a.data);
}

function daysAgo(ts: number, now: number): number {
  return Math.max(0, Math.floor((now - ts) / DAY));
}

/** Una serie en texto compacto según la medida del ejercicio: 80kg×8 · 20kg×45s · 100kg×25m · 60s · 500m */
export function fmtSerie(kg: number, cantidad: number, m: Medida): string {
  if (m.unitat === 'reps') return m.usaPes ? `${kg}kg×${cantidad}` : `${cantidad} reps sin peso`;
  const u = m.unitat === 's' ? 's' : 'm';
  return m.usaPes ? `${kg}kg×${cantidad}${u}` : `${cantidad}${u}`;
}

function fmtSets(sets: SetInfo[]): string {
  // Agrupa series consecutivas iguales: 80kg×8 ×3
  const out: string[] = [];
  let i = 0;
  while (i < sets.length) {
    let j = i;
    while (j + 1 < sets.length && sets[j + 1].kg === sets[i].kg && sets[j + 1].reps === sets[i].reps) j++;
    const n = j - i + 1;
    out.push(`${n > 1 ? n + '×' : ''}${fmtSerie(sets[i].kg, sets[i].reps, sets[i].medida)}`);
    i = j + 1;
  }
  return out.join(', ');
}

// Puntuación de una serie para detectar progreso: e1RM de Epley con repeticiones equivalentes si usa peso
// (segundos y metros se convierten en repeticiones) y, sin peso, la propia cantidad (más tiempo o distancia = mejor)
const e1rm = (s: SetInfo) => (s.medida.usaPes ? s.kg * (1 + repsEquivalentes(s.reps, s.medida.unitat) / 30) : s.reps); // Epley

function bestSet(sets: SetInfo[]): SetInfo {
  return sets.reduce((best, s) => (e1rm(s) > e1rm(best) ? s : best), sets[0]);
}

function bestE1RM(sets: SetInfo[]): number {
  return sets.length ? e1rm(bestSet(sets)) : 0;
}

export interface CoachAnalysis {
  focus: typeof SESSION_FOCUSES[number];
  text: string;
  validExerciseIds: Set<number>;
  /** Ejercicios archivados: no se ofrecen al modelo y add_sets/edit_set los rechazan con un error claro */
  archivedExerciseIds: Set<number>;
}

export function analyzeTraining(opts: {
  rows: HistoryRow[];
  exercises: ExerciseRow[];
  muscleGroups: { GrupMuscularId: number; Nom: string }[];
  now?: number; // unix seconds
}): CoachAnalysis {
  const now = opts.now ?? Math.floor(Date.now() / 1000);
  const sessions = buildSessions(opts.rows);
  const exById = new Map(opts.exercises.map(e => [e.ExerciciId, e]));
  const gmName = new Map(opts.muscleGroups.map(g => [g.GrupMuscularId, g.Nom]));
  const exName = (id: number) => { const ex = exById.get(id); return ex ? (isArchived(ex) ? `${ex.Nom} (archivado)` : ex.Nom) : `#${id}`; };
  // Los archivados siguen nombrándose en el historial, pero no se proponen (catálogo, rotación, estancados...)
  const active = opts.exercises.filter(e => !isArchived(e));
  const isActiveId = (id: number) => { const ex = exById.get(id); return !!ex && !isArchived(ex); };

  // --- Uso por ejercicio ---
  const lastUsed = new Map<number, number>();
  const perExerciseHistory = new Map<number, SetInfo[][]>(); // más reciente primero
  for (const s of sessions) {
    for (const [id, sets] of s.exercises) {
      if (!lastUsed.has(id)) lastUsed.set(id, s.data);
      const h = perExerciseHistory.get(id) || [];
      h.push(sets);
      perExerciseHistory.set(id, h);
    }
  }

  // --- Frescura y volumen por grupo muscular ---
  const gmLast = new Map<number, number>();
  const gmSets7 = new Map<number, number>();
  for (const s of sessions) {
    for (const [id, sets] of s.exercises) {
      const ex = exById.get(id);
      if (!ex) continue;
      for (const g of muscleGroupsOf(ex)) {
        if (!gmLast.has(g)) gmLast.set(g, s.data);
        if (now - s.data <= 7 * DAY) gmSets7.set(g, (gmSets7.get(g) || 0) + sets.length);
      }
    }
  }
  const usedGroups = new Set(active.flatMap(muscleGroupsOf));
  const gmLines = Array.from(usedGroups)
    .map(g => ({ g, days: gmLast.has(g) ? daysAgo(gmLast.get(g)!, now) : Infinity, sets: gmSets7.get(g) || 0 }))
    .sort((a, b) => b.days - a.days)
    .map(x => `- ${gmName.get(x.g) ?? 'Grupo ' + x.g}: ${x.days === Infinity ? 'nunca/sin datos' : `hace ${x.days} días`} · ${x.sets} series efectivas últimos 7 días`);

  // --- Estancamientos (e1RM sin mejorar en las 3 últimas sesiones del ejercicio) ---
  const stagnant: string[] = [];
  const progressing: string[] = [];
  for (const [id, hist] of perExerciseHistory) {
    if (hist.length < 3 || !isActiveId(id)) continue;
    const [a, b, c, d] = hist.map(bestE1RM);
    const ref = d ?? c;
    if (a <= ref * 1.005 && b <= ref * 1.005) {
      stagnant.push(`${exName(id)} (${d !== undefined ? 4 : 3} sesiones sin mejorar, mejor serie reciente ${fmtSets([bestSet(hist[0])])})`);
    }
    else if (a > c * 1.01) progressing.push(exName(id));
  }

  // --- Candidatos de rotación: ejercicios del catálogo no usados en 21+ días ---
  const rotationByGroup = new Map<string, string[]>();
  for (const ex of active) {
    const last = lastUsed.get(ex.ExerciciId);
    const days = last ? daysAgo(last, now) : Infinity;
    if (days < 21) continue;
    const g = muscleGroupsOf(ex)[0];
    const key = g ? (gmName.get(g) ?? 'Otros') : 'Otros';
    const list = rotationByGroup.get(key) || [];
    list.push(`${ex.Nom}${days === Infinity ? ' (nunca usado)' : ` (hace ${days}d)`}`);
    rotationByGroup.set(key, list);
  }
  const rotationLines = Array.from(rotationByGroup.entries()).map(([g, l]) => `- ${g}: ${l.slice(0, 6).join('; ')}`);

  // --- Enfoque de la sesión (periodización ondulante diaria) ---
  const sessionsLast7 = sessions.filter(s => now - s.data <= 7 * DAY).length;
  const focus = SESSION_FOCUSES[(sessions.length + sessionsLast7) % SESSION_FOCUSES.length];

  // --- Catálogo: TODOS los ejercicios activos (para poder elegir cualquiera), en formato compacto.
  // El uso reciente ya está resumido en frescura, estancados, progresando y rotación.
  const catalog = active.map(ex => {
    const groups = muscleGroupsOf(ex).map(g => gmName.get(g) ?? g).join('/') || 'sin grupo';
    const m = medidaDe(ex);
    const etiquetaMedida = [
      m.unitat === 's' ? 'segundos' : m.unitat === 'm' ? 'metros' : '',
      m.usaPes ? '' : 'sin peso',
    ].filter(Boolean).join(', ');
    const extra = [
      etiquetaMedida,
      ex.PR ? `PR ${ex.PR} ${m.usaPes ? 'kg' : m.unitat === 's' ? 's' : m.unitat === 'm' ? 'm' : 'reps'}` : '',
      ex.DescansoSeg != null ? (ex.DescansoSeg === 0 ? 'sin descanso' : `descanso ${ex.DescansoSeg} s`) : '',
    ].filter(Boolean).join(' · ');
    return `- ${ex.ExerciciId}: ${ex.Nom} [${groups}]${extra ? ` · ${extra}` : ''}`;
  });

  // --- Últimas sesiones: las 6 más recientes con sus series; de la 7.ª a la 12.ª solo los ejercicios ---
  const DETAILED_SESSIONS = 6;
  const recent = sessions.slice(0, 12).map((s, i) => {
    const head = `- hace ${daysAgo(s.data, now)}d · ${s.nom || 'Sin nombre'} →`;
    if (i < DETAILED_SESSIONS) {
      return `${head} ${Array.from(s.exercises.entries()).map(([id, sets]) => `${exName(id)}: ${fmtSets(sets)}`).join(' | ')}`;
    }
    return `${head} ${Array.from(s.exercises.keys()).map(exName).join(', ')}`;
  });

  // Ejercicios de las 2 últimas sesiones: no copiarlos como accesorios
  const recentlyUsed = new Set<number>();
  sessions.slice(0, 2).forEach(s => s.exercises.forEach((_, id) => recentlyUsed.add(id)));

  const section = (title: string, lines: string[], empty = 'Sin datos.') =>
    `### ${title}\n${lines.length ? lines.join('\n') : empty}`;

  const text = [
    section('ENFOQUE SUGERIDO PARA HOY (rotación ondulante)', [
      `${focus.nom}: ${focus.reps}, descanso ${focus.descanso}, ${focus.rir}. ${focus.nota}`,
    ]),
    section('FRESCURA POR GRUPO MUSCULAR (más descansado primero)', gmLines),
    section('ÚLTIMAS SESIONES (las 6 primeras con series de trabajo; las anteriores solo ejercicios)', recent),
    section('EJERCICIOS ESTANCADOS (candidatos a cambiar variante o esquema)', stagnant, 'Ninguno detectado.'),
    section('EJERCICIOS PROGRESANDO (mantener)', progressing, 'Ninguno detectado.'),
    section('CANDIDATOS DE ROTACIÓN (no usados en 21+ días)', rotationLines, 'Ninguno: el usuario usa todo su catálogo.'),
    section('USADOS EN LAS 2 ÚLTIMAS SESIONES (evita repetirlos como accesorios)', Array.from(recentlyUsed).map(id => `- ${exName(id)}`), 'Ninguno.'),
    section('CATÁLOGO DE EJERCICIOS (formato "ID: nombre [grupos]"; usa SOLO estos IDs)', catalog),
  ].join('\n\n');

  return {
    focus,
    text,
    // validExerciseIds incluye los archivados (son del usuario): así las herramientas pueden dar un error específico
    validExerciseIds: new Set(opts.exercises.map(e => e.ExerciciId)),
    archivedExerciseIds: new Set(opts.exercises.filter(isArchived).map(e => e.ExerciciId)),
  };
}

export interface SerieHoyRow {
  SerieId: number;
  ExerciciId: number;
  NomExercici: string | null;
  Kg: number;
  Reps: number;
  PR?: number | boolean | null;
  Unitat?: string | null;
  UsaPes?: number | null;
  Completada?: number | null;
  DescansoSeg?: number | null;
}

/**
 * Series del entreno actual en texto compacto para el modelo (antes iban en JSON con todos los campos).
 * Conserva lo necesario para editar/borrar: id de serie, ejercicio (nombre e id), kg×reps, hecha, PR y descanso.
 */
export function formatSeriesHoy(rows: SerieHoyRow[]): string {
  if (!rows.length) return 'Ninguna todavía.';
  const hechas = rows.filter(r => r.Completada).length;
  return `(${hechas} de ${rows.length} hechas; las no marcadas como "hecha" están pendientes)\n` + rows.map(r => {
    const flags = [
      r.Completada ? 'hecha' : '',
      r.PR ? 'PR' : '',
      r.DescansoSeg != null ? (r.DescansoSeg === 0 ? 'sin descanso' : `descanso ${r.DescansoSeg} s`) : '',
    ].filter(Boolean).join(' · ');
    return `- serie ${r.SerieId}: ${r.NomExercici ?? 'Ejercicio'} (ej. ${r.ExerciciId}) ${fmtSerie(r.Kg, r.Reps, medidaDe(r))}${flags ? ` · ${flags}` : ''}`;
  }).join('\n');
}
