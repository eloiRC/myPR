// Herramientas del coach IA. Todas se ejecutan en el servidor.
// userId y entrenoId vienen SIEMPRE del JWT y del entreno actual, nunca del modelo.
import { z } from 'zod';
import type { LlmToolDef } from './llm/types';
import { restSegOrNoneSchema, rirSchema, REST_MIN_SEG, REST_MAX_SEG } from './schema';
import { cargaDe, medidaDe, validarSerie, etiquetaUnitat, type Medida } from './medidas';
import { MEMORY_KINDS, MEMORY_STATUSES, MAX_MEMORY_TEXT, deleteMemory, insertMemory, updateMemory, listActiveMemories } from './coachMemory';
import { getExerciseHistory, searchExercises, MAX_HISTORY_SESSIONS, MAX_SEARCH_RESULTS } from './coachHistorial';
import { diaLocal } from './resumen';
import {
  proposeBlockInput, proposeBlockChangeInput, normalizarPropuesta, aplicarCambio, resumenPlan, resumenCambio, zodErrores, indiceSemanaDe,
  OBJETIVOS_BLOQUE, TIPOS_SEMANA, PROGRESIONES, TIPOS_AJUSTE, type BloqueMeta,
} from './bloques/plan';
import { cargarBloque, cargarContextoPlan, confirmarPropuesta, crearPropuesta, esErrorSinMigracion, historialCambios, marcarSesion, type BloqueFila } from './bloques/db';
import { cargarContextoBloque } from './bloques/contexto';
import { construirVistaBloque } from './bloques/vista';

export const MAX_SETS_PER_CALL = 30;
export const MAX_ACTIVE_MEMORIES = 50;
export const AUTO_NAME_REGEX = /^Entreno #\d+$/;

// ---------- Schemas de entrada (zod) ----------

const kgSchema = z.number().min(0).max(1000);
// «reps» es la cantidad de la serie: repeticiones, segundos o metros según el ejercicio (el tope real lo pone validarSerie)
const repsSchema = z.number().int().positive().max(100000);
const idSchema = z.number().int().positive();
// Descanso en segundos (15-900). En edit_set / set_exercise_rest, null = borrar el valor.
const restSchema = restSegOrNoneSchema;

export const addSetsInput = z.object({
  sets: z.array(z.object({ exerciseId: idSchema, kg: kgSchema, reps: repsSchema, restSec: restSchema.nullable().optional(), rir: rirSchema.optional() })).min(1).max(MAX_SETS_PER_CALL),
});
export const editSetInput = z.object({
  serieId: idSchema,
  exerciseId: idSchema.optional(),
  kg: kgSchema.optional(),
  reps: repsSchema.optional(),
  restSec: restSchema.nullable().optional(),
  rir: rirSchema.nullable().optional(),
}).refine(v => v.exerciseId !== undefined || v.kg !== undefined || v.reps !== undefined || v.restSec !== undefined || v.rir !== undefined, { message: 'Indica al menos un campo a cambiar' });
export const setExerciseRestInput = z.object({ exerciseId: idSchema, restSec: restSchema.nullable() });
export const reorderExercisesInput = z.object({
  exerciseIds: z.array(idSchema).min(1).max(30),
});
export const deleteSetInput = z.object({ serieId: idSchema });
export const updateWorkoutInput = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  description: z.string().max(500).optional(),
  rating: z.number().int().min(1).max(5).optional(),
}).refine(v => v.name !== undefined || v.description !== undefined || v.rating !== undefined, { message: 'Indica al menos un campo a cambiar' });
export const createExerciseInput = z.object({
  name: z.string().trim().min(3).max(80),
  // Medida del ejercicio: qué mide «reps» y si usa peso (por defecto, repeticiones con peso)
  unit: z.enum(['reps', 's', 'm']).optional(),
  usesWeight: z.boolean().optional(),
  muscleGroupIds: z.array(idSchema).min(1).max(5),
  /** true solo si el usuario confirmó que es distinto de los ejercicios parecidos que devolvió el aviso */
  confirmedNew: z.boolean().optional(),
});
export const saveMemoryInput = z.object({
  kind: z.enum(MEMORY_KINDS),
  text: z.string().trim().min(3).max(MAX_MEMORY_TEXT),
});
export const updateMemoryInput = z.object({
  id: idSchema,
  text: z.string().trim().min(3).max(MAX_MEMORY_TEXT).optional(),
  status: z.enum(MEMORY_STATUSES).optional(),
}).refine(v => v.text !== undefined || v.status !== undefined, { message: 'Indica texto o estado' });
export const deleteMemoryInput = z.object({ id: idSchema });
export const getExerciseHistoryInput = z.object({
  name: z.string().trim().min(2).max(80),
  sessions: z.number().int().min(1).max(MAX_HISTORY_SESSIONS).optional(),
});
export const searchExercisesInput = z.object({
  query: z.string().trim().min(2).max(80).optional(),
  muscleGroupId: idSchema.optional(),
}).refine(v => v.query !== undefined || v.muscleGroupId !== undefined, { message: 'Indica query o muscleGroupId' });
export const getBlockInput = z.object({ incluir: z.enum(['semana', 'todo', 'historial']).optional() });
export const confirmBlockProposalInput = z.object({ proposalId: idSchema });
export const markBlockSessionInput = z.object({
  sesion: z.string().trim().min(1).max(10),
  ajusteTipo: z.enum(TIPOS_AJUSTE).optional(),
  ajusteMotivo: z.string().trim().transform(t => t.slice(0, 120)).optional(),
});
export const MAX_QUICK_REPLY_LENGTH = 40;
export const suggestRepliesInput = z.object({
  options: z.array(z.string().trim().min(1).max(MAX_QUICK_REPLY_LENGTH)).min(2).max(4),
});

// ---------- Definiciones JSON Schema para el modelo ----------
// Sin minimum/maximum/maxItems: algunos proveedores no los admiten en modo estricto; los rangos se validan con zod.

const obj = (properties: Record<string, unknown>, required: string[]) => ({
  type: 'object', properties, required, additionalProperties: false,
});

export const TOOL_DEFS: LlmToolDef[] = [
  {
    name: 'add_sets',
    description: `Añade series al entreno actual. Una entrada por serie individual (4 series iguales = 4 entradas). Máximo ${MAX_SETS_PER_CALL} por llamada. Usa SOLO exerciseId del catálogo del usuario (o de un ejercicio creado antes con create_exercise). kg con máximo 1 decimal; reps es la CANTIDAD de la serie, entero positivo, y su unidad depende del ejercicio (en el catálogo: sin marca = repeticiones, "[segundos]" = segundos, "[metros]" = metros) y los ejercicios marcados "sin peso" llevan kg 0. restSec (opcional, úsalo solo cuando aporte algo): descanso en segundos de ESA serie (${REST_MIN_SEG} a ${REST_MAX_SEG}), o 0 para "sin descanso" (superserie/circuito: el temporizador no arranca). Omítelo para heredar el del ejercicio o el del usuario. rir (opcional, 0 a 10): repeticiones en reserva de la serie, solo si el usuario te lo ha dicho.`,
    parameters: obj({
      sets: { type: 'array', items: obj({ exerciseId: { type: 'integer' }, kg: { type: 'number' }, reps: { type: 'integer' }, restSec: { type: ['integer', 'null'] }, rir: { type: 'integer' } }, ['exerciseId', 'kg', 'reps']) },
    }, ['sets']),
  },
  {
    name: 'edit_set',
    description: `Modifica una serie del entreno actual (ejercicio, kg, reps y/o descanso). serieId sale de "Series ya realizadas hoy". Solo envía los campos que cambian. restSec: descanso propio de la serie en segundos (${REST_MIN_SEG} a ${REST_MAX_SEG}), 0 = sin descanso; null lo borra y la serie vuelve a heredar el del ejercicio. rir (0 a 10): repeticiones en reserva; null lo borra.`,
    parameters: obj({ serieId: { type: 'integer' }, exerciseId: { type: 'integer' }, kg: { type: 'number' }, reps: { type: 'integer' }, restSec: { type: ['integer', 'null'] }, rir: { type: ['integer', 'null'] } }, ['serieId']),
  },
  {
    name: 'set_exercise_rest',
    description: `Fija el descanso POR DEFECTO de un ejercicio del catálogo del usuario (segundos, ${REST_MIN_SEG} a ${REST_MAX_SEG}, o 0 = sin descanso); se aplica a sus series que no tengan descanso propio. restSec null borra el valor y vuelve al descanso global del usuario. Úsalo solo para valores estables del ejercicio (ej. peso muerto pesado 180 s), no para una sesión concreta.`,
    parameters: obj({ exerciseId: { type: 'integer' }, restSec: { type: ['integer', 'null'] } }, ['exerciseId', 'restSec']),
  },
  {
    name: 'delete_set',
    description: 'Borra una serie del entreno actual. Acción destructiva: antes pide confirmación al usuario en el chat y llama a esta herramienta solo tras un sí claro.',
    parameters: obj({ serieId: { type: 'integer' } }, ['serieId']),
  },
  {
    name: 'update_workout',
    description: 'Actualiza nombre, descripción y/o puntuación (1 a 5) del entreno actual. El nombre solo se pone automáticamente si el actual sigue siendo automático ("Entreno #N"), salvo que el usuario pida cambiarlo.',
    parameters: obj({ name: { type: 'string' }, description: { type: 'string' }, rating: { type: 'integer' } }, []),
  },
  {
    name: 'create_exercise',
    description: 'Crea un ejercicio nuevo en el catálogo del usuario. Úsalo solo si no existe uno equivalente en el catálogo. unit: lo que mide la cantidad de cada serie: "reps" (repeticiones, por defecto), "s" (segundos, isométricos) o "m" (metros, acarreos, trineo, remo, ski erg). usesWeight: false si el ejercicio no lleva carga externa (plancha, remo ergómetro, burpee broad jump); por defecto true. muscleGroupIds: de 1 a 5 ids del catálogo de grupos musculares. Devuelve el exerciseId para usarlo en add_sets. Si el nombre se parece a ejercicios existentes, falla y los lista: usa uno de ellos o, solo si el usuario confirma que es un ejercicio realmente distinto, repite la llamada con confirmedNew: true.',
    parameters: obj({ name: { type: 'string' }, muscleGroupIds: { type: 'array', items: { type: 'integer' } }, unit: { type: 'string', enum: ['reps', 's', 'm'] }, usesWeight: { type: 'boolean' }, confirmedNew: { type: 'boolean' } }, ['name', 'muscleGroupIds']),
  },
  {
    name: 'save_memory',
    description: 'Guarda un dato duradero e importante del usuario (lesión o dolor, objetivo, restricción de material u horario, preferencia fuerte). No guardes trivialidades. Si ya existe una memoria parecida usa update_memory en lugar de duplicar.',
    parameters: obj({ kind: { type: 'string', enum: [...MEMORY_KINDS] }, text: { type: 'string' } }, ['kind', 'text']),
  },
  {
    name: 'update_memory',
    description: 'Actualiza el texto de una memoria existente y/o su estado (activa o resuelta). Marca como resuelta una lesión cuando el usuario diga que ya está bien.',
    parameters: obj({ id: { type: 'integer' }, text: { type: 'string' }, status: { type: 'string', enum: [...MEMORY_STATUSES] } }, ['id']),
  },
  {
    name: 'delete_memory',
    description: 'Elimina una memoria. Úsalo solo si el usuario lo pide o la memoria es claramente errónea.',
    parameters: obj({ id: { type: 'integer' } }, ['id']),
  },
  {
    name: 'get_exercise_history',
    description: `Consulta (solo lectura) las últimas sesiones de UN ejercicio del usuario por nombre: series de trabajo de cada sesión (kg×cantidad) y el objetivo de hoy calculado con doble progresión. Úsala cuando necesites más historia de la que trae PROGRESIÓN POR EJERCICIO (p. ej. un ejercicio que no aparece ahí o para decidir si cambiarlo). name: nombre del ejercicio (si es ambiguo devuelve los candidatos); sessions: cuántas sesiones, 1 a ${MAX_HISTORY_SESSIONS} (por defecto 5). No cambia ningún dato.`,
    parameters: obj({ name: { type: 'string' }, sessions: { type: 'integer' } }, ['name']),
  },
  {
    name: 'search_exercises',
    description: `Busca (solo lectura) en el catálogo COMPLETO del usuario por nombre y/o grupo muscular (devuelve hasta ${MAX_SEARCH_RESULTS} con su exerciseId, medida y si están archivados). Úsala para encontrar un ejercicio concreto o alternativas de un músculo antes de proponerlo. query: texto del nombre; muscleGroupId: id del catálogo de grupos musculares. Indica al menos uno. No cambia ningún dato.`,
    parameters: obj({ query: { type: 'string' }, muscleGroupId: { type: 'integer' } }, []),
  },
  {
    name: 'suggest_replies',
    description: `Muestra al usuario botones de respuesta rápida bajo tu mensaje. Llámala AL FINAL del turno (tras tu texto) cuando propongas algo que necesita su confirmación o una elección. options: de 2 a 4 respuestas cortas en español (máximo ${MAX_QUICK_REPLY_LENGTH} caracteres cada una), tal como las escribiría el usuario; la primera, una confirmación positiva. No cambia ningún dato.`,
    parameters: obj({ options: { type: 'array', items: { type: 'string' } } }, ['options']),
  },
  {
    name: 'reorder_exercises',
    description: 'Reordena los EJERCICIOS del entreno actual (solo con entreno abierto). exerciseIds: los ejercicios que el usuario quiere colocar primero, en el orden deseado (ids del entreno de "Series ya realizadas hoy"); los que no listes conservan su orden relativo detrás. Las series de cada ejercicio siguen juntas y en su orden. No cambia kg, reps ni nada más. Úsala cuando el usuario pida cambiar el orden («pon las sentadillas primero»).',
    parameters: obj({ exerciseIds: { type: 'array', items: { type: 'integer' } } }, ['exerciseIds']),
  },
  {
    name: 'get_block',
    description: 'Lee (solo lectura) el BLOQUE ACTIVO con más detalle que el contexto: semanas, ejes, sesiones de esta semana, volumen hecho frente a su objetivo, cumplimiento, señales y, con incluir "historial" o "todo", los cambios aplicados. incluir: "semana" (por defecto), "todo" o "historial". Sin bloque activo lo dice. No cambia ningún dato.',
    parameters: obj({ incluir: { type: 'string', enum: ['semana', 'todo', 'historial'] } }, []),
  },
  {
    name: 'propose_block',
    description: 'Propone un BLOQUE NUEVO de entrenamiento (3-8 semanas, hasta 12 con fecha de competición). El código valida, completa semanas, RIR y volumen, y escribe el resumen; la app lo muestra con botones Activar y Descartar. NO se activa solo: el usuario confirma con el botón o en su siguiente mensaje. Si falla, devuelve TODOS los errores con su corrección: corrígelos y vuelve a llamarla. sesiones: sesiones tipo (clave de 1-3 caracteres, nombre, grupos musculares y 2-4 ejercicios EJE con su rango de repeticiones). Omite volumen y semanasPersonalizadas salvo que el usuario pida algo concreto. fechaInicio (lunes YYYY-MM-DD) y hyroxFecha son opcionales (null).',
    parameters: obj({
      nombre: { type: 'string' },
      objetivo: { type: 'string', enum: [...OBJETIVOS_BLOQUE] },
      semanas: { type: 'integer' },
      diasSemana: { type: 'integer' },
      fechaInicio: { type: ['string', 'null'] },
      hyroxFecha: { type: ['string', 'null'] },
      hyroxCategoria: { type: ['string', 'null'] },
      sesiones: { type: 'array', items: obj({
        clave: { type: 'string' }, nombre: { type: 'string' }, grupos: { type: 'array', items: { type: 'integer' } },
        ejes: { type: 'array', items: obj({ exerciseId: { type: 'integer' }, repsMin: { type: 'integer' }, repsMax: { type: 'integer' }, progresion: { type: 'string', enum: [...PROGRESIONES] }, incrementoKg: { type: 'number' } }, ['exerciseId', 'repsMin', 'repsMax']) },
      }, ['clave', 'nombre', 'grupos', 'ejes']) },
      volumen: { type: 'array', items: obj({ grupoId: { type: 'integer' }, min: { type: 'integer' }, max: { type: 'integer' } }, ['grupoId', 'min', 'max']) },
      semanasPersonalizadas: { type: 'array', items: obj({ n: { type: 'integer' }, tipo: { type: 'string', enum: [...TIPOS_SEMANA] }, rir: { type: 'integer' }, nota: { type: 'string' } }, ['n']) },
      notas: { type: 'string' },
      motivo: { type: 'string' },
    }, ['nombre', 'objetivo', 'semanas', 'diasSemana', 'sesiones', 'motivo']),
  },
  {
    name: 'propose_block_change',
    description: 'Propone un CAMBIO del bloque activo (no se aplica hasta que el usuario lo confirme con el botón o en su siguiente mensaje). Campos (además de motivo, al menos uno): semanas (solo la actual y futuras: tipo, rir, factorVolumen, nota), volumen (series por semana de un grupo), ejes (cambiar, anadir o quitar un ejercicio eje), desplazarSemanas (1-3: repite la semana actual o la saltada y retrasa el resto), descargaAhora (mete una descarga), diasSemana, hyroxFecha (null la quita) y hyroxCategoria, extenderSemanas, cerrar (completa el bloque antes de tiempo, solo). Adaptar la sesión de HOY no es un cambio del plan: usa mark_block_session.',
    parameters: obj({
      motivo: { type: 'string' },
      semanas: { type: 'array', items: obj({ n: { type: 'integer' }, tipo: { type: 'string', enum: [...TIPOS_SEMANA] }, rir: { type: 'integer' }, factorVolumen: { type: 'number' }, nota: { type: 'string' } }, ['n']) },
      volumen: { type: 'array', items: obj({ grupoId: { type: 'integer' }, min: { type: 'integer' }, max: { type: 'integer' } }, ['grupoId', 'min', 'max']) },
      ejes: { type: 'array', items: obj({ accion: { type: 'string', enum: ['cambiar', 'anadir', 'quitar'] }, exerciseId: { type: 'integer' }, nuevoExerciseId: { type: 'integer' }, sesion: { type: 'string' }, repsMin: { type: 'integer' }, repsMax: { type: 'integer' } }, ['accion', 'exerciseId']) },
      desplazarSemanas: { type: 'integer' },
      descargaAhora: { type: 'boolean' },
      diasSemana: { type: 'integer' },
      hyroxFecha: { type: ['string', 'null'] },
      hyroxCategoria: { type: ['string', 'null'] },
      extenderSemanas: { type: 'integer' },
      cerrar: { type: 'boolean' },
    }, ['motivo']),
  },
  {
    name: 'confirm_block_proposal',
    description: 'Aplica una propuesta de bloque (PROPUESTA PENDIENTE del contexto) que el usuario acepta con un mensaje ("sí, actívalo"). Solo funciona con propuestas creadas en una respuesta ANTERIOR: nunca la llames en la misma respuesta en la que propones. Si el usuario toca el botón de la tarjeta, no hace falta llamarla.',
    parameters: obj({ proposalId: { type: 'integer' } }, ['proposalId']),
  },
  {
    name: 'mark_block_session',
    description: 'Con un bloque activo, enlaza el entreno actual con su sesión tipo y guarda cómo lo adaptaste hoy. Llámala en el MISMO turno que add_sets. sesion: clave de la sesión tipo, o "libre" si no encaja. ajusteTipo: ninguno, menos_volumen, menos_tiempo, cambio_sesion, sustitucion, dolor, mas_carga u otro; ajusteMotivo: máximo 120 caracteres. Adaptar el día NO es cambiar el plan y no pide confirmación.',
    parameters: obj({ sesion: { type: 'string' }, ajusteTipo: { type: 'string', enum: [...TIPOS_AJUSTE] }, ajusteMotivo: { type: 'string' } }, ['sesion']),
  },
];

// ---------- Contexto y ejecución ----------

export interface ToolDeps {
  /** plan: kg y cantidad con que el coach crea la serie (Series.PlanKg/PlanReps, para comparar lo prescrito con lo hecho) */
  addSerie(exerciciId: number, kg: number, reps: number, restSec?: number | null, rir?: number | null, plan?: { planKg: number; planReps: number }): Promise<{ serieId: number; newPr: boolean; cargaTotal: number }>;
  checkPr(exerciciId: number, kg: number): Promise<unknown>;
  updateCargaTotal(entrenoId: number): Promise<{ results?: any[] }>;
}

export interface ToolContext {
  db: D1Database;
  userId: number;
  entrenoId: number;
  validExerciseIds: Set<number>;
  /** Ejercicios archivados del usuario (opcional): add_sets / edit_set los rechazan */
  archivedExerciseIds?: Set<number>;
  validMuscleGroupIds: Set<number>;
  deps: ToolDeps;
  state: {
    workoutUpdated: boolean;
    /** respuestas rápidas sugeridas (la última llamada gana) */
    quickReplies?: string[];
    /** propose_block / propose_block_change rechazadas por validación en este job y propuestas creadas (para decidir el reintento con otro modelo) */
    propuestasFallidas?: number;
    propuestasCreadas?: number;
  };
  /** Job del chat en curso: confirm_block_proposal rechaza las propuestas creadas en el mismo job */
  jobId?: string;
  /** 'plan': chat de planificación, sin entreno abierto */
  modo?: 'entreno' | 'plan';
  /** Desplazamiento UTC del cliente en minutos (día local del usuario) */
  tzOffsetMin?: number;
  /** Día local de hoy (YYYY-MM-DD); por defecto se calcula con tzOffsetMin */
  hoy?: string;
}

export interface ToolResult { content: string; isError: boolean }

const ok = (data: unknown): ToolResult => ({ content: JSON.stringify(data), isError: false });
const fail = (error: string): ToolResult => ({ content: JSON.stringify({ error }), isError: true });

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Capitaliza la primera letra de cada palabra (igual que el frontend). */
export function capitalizeName(s: string): string {
  return s.trim().replace(/\s+/g, ' ').replace(/(^|\s)(\p{L})/gu, (_, sp, ch) => sp + ch.toUpperCase());
}

export function normalizeName(s: string): string {
  return s.trim().replace(/\s+/g, ' ').toLowerCase();
}

// ---------- Detección de ejercicios parecidos (create_exercise) ----------

// Palabras de relleno que no distinguen un ejercicio de otro ("press de banca" = "press banca")
const FILLER_WORDS = new Set(['de', 'del', 'con', 'en', 'a', 'al', 'la', 'el', 'lo', 'los', 'las', 'y', 'e', 'por', 'para', 'un', 'una']);

/** Singularización simple: "mancuernas" → "mancuerna", "dorsales" → "dorsal", "poleas" → "polea". */
function singular(w: string): string {
  if (w.length <= 3 || !w.endsWith('s') || w.endsWith('ss')) return w;
  // consonante + "es" ("dorsales", "lumbares", "aductores"): se quita "es"
  if (w.length > 4 && /[^aeiou]es$/.test(w) && /[lrnd]es$/.test(w)) return w.slice(0, -2);
  return w.slice(0, -1);
}

/** Tokens normalizados de un nombre: minúsculas, sin acentos ni puntuación, sin relleno y en singular. */
export function exerciseTokens(name: string): string[] {
  return name
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(w => w && !FILLER_WORDS.has(w))
    .map(singular);
}

/** Nombre normalizado para comparar (tokens unidos por espacio). */
export function normalizeExerciseName(name: string): string {
  return exerciseTokens(name).join(' ');
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

export type ExerciseSimilarity = 'exact' | 'similar' | 'different';

/**
 * Compara dos nombres de ejercicio tras normalizarlos.
 * exact: mismo nombre normalizado. similar: Jaccard de tokens ≥ 0.6, un nombre contenido en el otro
 * (todos los tokens de uno están en el otro) o ratio de Levenshtein ≥ 0.8.
 */
export function compareExerciseNames(a: string, b: string): ExerciseSimilarity {
  const ta = exerciseTokens(a);
  const tb = exerciseTokens(b);
  const na = ta.join(' ');
  const nb = tb.join(' ');
  if (na === nb) return 'exact';
  if (!na || !nb) return 'different';
  const sa = new Set(ta);
  const sb = new Set(tb);
  const inter = [...sa].filter(t => sb.has(t)).length;
  const union = new Set([...sa, ...sb]).size;
  if (inter / union >= 0.6) return 'similar';
  if (inter && (inter === sa.size || inter === sb.size)) return 'similar';
  const ratio = 1 - levenshtein(na, nb) / Math.max(na.length, nb.length);
  if (ratio >= 0.8) return 'similar';
  return 'different';
}

/** Ejercicios del catálogo con el mismo nombre normalizado (exact) o parecido (similar). */
export function findSimilarExercises<T extends { ExerciciId: number; Nom: string }>(name: string, catalog: T[]): { exact: T[]; similar: T[] } {
  const exact: T[] = [];
  const similar: T[] = [];
  for (const ex of catalog) {
    const r = compareExerciseNames(name, ex.Nom || '');
    if (r === 'exact') exact.push(ex);
    else if (r === 'similar') similar.push(ex);
  }
  return { exact, similar };
}

/** Devuelve los ids que no están en el catálogo válido. */
export function findInvalidExerciseIds(ids: number[], valid: Set<number>): number[] {
  return Array.from(new Set(ids.filter(id => !valid.has(id))));
}

function archivedMessage(ids: number[]): string {
  const quien = ids.length > 1 ? `Los ejercicios con exerciseId ${ids.join(', ')} están archivados` : `El ejercicio con exerciseId ${ids[0]} está archivado`;
  return `${quien} (el usuario ya no lo tiene disponible, p. ej. cambió de gimnasio). Elige otro del catálogo; si el usuario quiere volver a usarlo, puede desarchivarlo en Ejercicios.`;
}

function zodMessage(e: z.ZodError): string {
  return e.issues.map(i => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ');
}

/** Medidas (unidad y uso de peso) de varios ejercicios del usuario, por id */
async function medidasDe(ctx: ToolContext, ids: number[]): Promise<Map<number, Medida>> {
  const out = new Map<number, Medida>();
  const uniq = Array.from(new Set(ids));
  if (!uniq.length) return out;
  try {
    const { results } = await ctx.db.prepare(`SELECT ExerciciId, Unitat, UsaPes FROM Exercici WHERE UserId = ? AND ExerciciId IN (${uniq.map(() => '?').join(',')})`).bind(ctx.userId, ...uniq).all();
    for (const r of (results || []) as any[]) out.set(Number(r.ExerciciId), medidaDe(r));
  } catch (e) {
    // Sin lectura de medidas se asume repeticiones con peso; addSerie vuelve a validar con la medida real
    console.error('No se pudieron leer las medidas de los ejercicios:', e);
  }
  return out;
}

async function getOwnSet(ctx: ToolContext, serieId: number) {
  return ctx.db.prepare('SELECT * FROM Series WHERE SerieId = ? AND UserId = ? AND EntrenoId = ?')
    .bind(serieId, ctx.userId, ctx.entrenoId).first<any>();
}

/** Herramientas que necesitan un entreno abierto: en el chat del plan se rechazan (siguen en TOOL_DEFS para no romper la caché) */
const SOLO_CON_ENTRENO: ReadonlySet<string> = new Set(['add_sets', 'edit_set', 'delete_set', 'update_workout', 'set_exercise_rest', 'reorder_exercises', 'mark_block_session']);
const SIGUIENTE_PASO = 'La app muestra la propuesta con botones. En tu texto explica en 2-4 líneas lo esencial y por qué. NO llames a confirm_block_proposal ahora: el usuario confirma con el botón o en su próximo mensaje.';
export const MENSAJE_SIN_ENTRENO = 'No hay entreno abierto en el chat del plan. Para entrenar, abre el entreno de hoy desde la pantalla Plan.';

const BLOQUES_NO_DISPONIBLES = 'Los bloques todavía no están disponibles (falta aplicar la migración 0020 o 0021). Dilo al usuario.';
const SIN_BLOQUE_ACTIVO = 'No hay bloque activo: usa propose_block para crear uno.';
const diaDe = (ctx: ToolContext) => ctx.hoy ?? diaLocal(Math.floor(Date.now() / 1000), ctx.tzOffsetMin ?? 0);
const bloqueAMeta = (b: BloqueFila): BloqueMeta => ({ nombre: b.nombre, objetivo: b.objetivo, fechaInicio: b.fechaInicio, fechaFin: b.fechaFin, diasSemana: b.diasSemana, fechaCompeticion: b.fechaCompeticion, categoriaCompeticion: b.categoriaCompeticion });
const erroresPropuesta = (errores: string[]) => `Errores en la propuesta (corrige TODOS y vuelve a llamar a la herramienta):\n${errores.map(e => `- ${e}`).join('\n')}`;

export async function executeTool(ctx: ToolContext, name: string, rawArgs: unknown): Promise<ToolResult> {
  try {
    if (ctx.modo === 'plan' && SOLO_CON_ENTRENO.has(name)) return fail(MENSAJE_SIN_ENTRENO);
    switch (name) {
      case 'add_sets': {
        const p = addSetsInput.safeParse(rawArgs);
        if (!p.success) return fail(zodMessage(p.error));
        const invalid = findInvalidExerciseIds(p.data.sets.map(s => s.exerciseId), ctx.validExerciseIds);
        if (invalid.length) return fail(`exerciseId no válidos (no están en el catálogo): ${invalid.join(', ')}. No se ha añadido ninguna serie.`);
        const archived = Array.from(new Set(p.data.sets.map(s => s.exerciseId).filter(id => ctx.archivedExerciseIds?.has(id))));
        if (archived.length) return fail(`${archivedMessage(archived)} No se ha añadido ninguna serie.`);
        const medidas = await medidasDe(ctx, p.data.sets.map(s => s.exerciseId));
        for (const [i, s] of p.data.sets.entries()) {
          const m = medidas.get(s.exerciseId) ?? medidaDe(null);
          const err = validarSerie(m.usaPes ? round1(s.kg) : 0, s.reps, m);
          if (err) return fail(`Serie ${i + 1} (exerciseId ${s.exerciseId}, la cantidad se mide en ${etiquetaUnitat(m.unitat)}${m.usaPes ? '' : ', ejercicio sin peso'}): ${err} No se ha añadido ninguna serie.`);
        }
        const added: { serieId: number; exerciseId: number; kg: number; reps: number; restSec: number | null; newPr: boolean }[] = [];
        let cargaTotal = 0;
        try {
          for (const s of p.data.sets) {
            // Sin peso: kg 0 aunque el modelo (o el historial antiguo con un 1 kg de relleno) mande otro valor
            const kg = (medidas.get(s.exerciseId) ?? medidaDe(null)).usaPes ? round1(s.kg) : 0;
            const restSec = s.restSec ?? null;
            const r = await ctx.deps.addSerie(s.exerciseId, kg, s.reps, restSec, s.rir, { planKg: kg, planReps: s.reps });
            ctx.state.workoutUpdated = true;
            cargaTotal = r.cargaTotal;
            added.push({ serieId: r.serieId, exerciseId: s.exerciseId, kg, reps: s.reps, restSec, newPr: r.newPr });
          }
        } catch (e: any) {
          return fail(`Error tras añadir ${added.length} series: ${e?.message || 'error de base de datos'}`);
        }
        return ok({ added, cargaTotal });
      }

      case 'edit_set': {
        const p = editSetInput.safeParse(rawArgs);
        if (!p.success) return fail(zodMessage(p.error));
        const row = await getOwnSet(ctx, p.data.serieId);
        if (!row) return fail('Serie no encontrada en el entreno actual.');
        const exerciseId = p.data.exerciseId ?? row.ExerciciId;
        if (!ctx.validExerciseIds.has(exerciseId)) return fail(`exerciseId no válido: ${exerciseId}`);
        // Pasar una serie a un ejercicio archivado no; corregir kg/reps de una serie que ya era de él, sí
        if (exerciseId !== row.ExerciciId && ctx.archivedExerciseIds?.has(exerciseId)) return fail(`${archivedMessage([exerciseId])} No se ha modificado la serie.`);
        const medida = (await medidasDe(ctx, [exerciseId])).get(exerciseId) ?? medidaDe(null);
        const kg = medida.usaPes ? round1(p.data.kg ?? row.Kg) : 0;
        const reps = p.data.reps ?? row.Reps;
        const errSerie = validarSerie(kg, reps, medida);
        if (errSerie) return fail(`${errSerie} (la cantidad de este ejercicio se mide en ${etiquetaUnitat(medida.unitat)}${medida.usaPes ? '' : ', ejercicio sin peso'}). No se ha modificado la serie.`);
        const carga = medida.usaPes ? cargaDe(kg, reps, medida.unitat) : 0;
        // Mirror de /api/editSerie
        // restSec: ausente = no tocar, null = borrar, número = fijar
        const restSec = p.data.restSec === undefined ? (row.DescansoSeg ?? null) : p.data.restSec;
        await ctx.db.prepare('UPDATE Series SET ExerciciId=?, Kg=?, Reps=?, Carga=?, DescansoSeg=? WHERE UserId=? AND SerieId=? AND EntrenoId=?')
          .bind(exerciseId, kg, reps, carga, restSec, ctx.userId, row.SerieId, ctx.entrenoId).run();
        // rir: ausente = no tocar, null = borrar
        if (p.data.rir !== undefined) {
          try { await ctx.db.prepare('UPDATE Series SET Rir=? WHERE UserId=? AND SerieId=?').bind(p.data.rir, ctx.userId, row.SerieId).run(); }
          catch (e: any) { if (!/no such column:?\s*(Series\.)?Rir/i.test(String(e?.message ?? e))) throw e; console.warn('Series.Rir no existe: aplica la migracion 0019'); }
        }
        const pr = await ctx.deps.checkPr(exerciseId, kg) as { prUpdated?: boolean; serieId?: number } | undefined;
        // Si cambió de ejercicio, el PR del ejercicio anterior también se recalcula
        if (exerciseId !== row.ExerciciId) await ctx.deps.checkPr(row.ExerciciId, 0);
        const ct = await ctx.deps.updateCargaTotal(ctx.entrenoId);
        ctx.state.workoutUpdated = true;
        return ok({ serieId: row.SerieId, exerciseId, kg, reps, restSec, rir: p.data.rir !== undefined ? p.data.rir : (row.Rir ?? null), newPr: pr?.serieId === row.SerieId, cargaTotal: ct.results?.[0]?.CargaTotal ?? 0 });
      }

      case 'set_exercise_rest': {
        const p = setExerciseRestInput.safeParse(rawArgs);
        if (!p.success) return fail(zodMessage(p.error));
        if (!ctx.validExerciseIds.has(p.data.exerciseId)) return fail(`exerciseId no válido: ${p.data.exerciseId}`);
        const res = await ctx.db.prepare('UPDATE Exercici SET DescansoSeg = ? WHERE ExerciciId = ? AND UserId = ?')
          .bind(p.data.restSec, p.data.exerciseId, ctx.userId).run();
        if (!(res.meta.changes ?? 0)) return fail('Ejercicio no encontrado.');
        ctx.state.workoutUpdated = true; // el front recarga el catálogo y recoge el nuevo descanso
        return ok({ exerciseId: p.data.exerciseId, restSec: p.data.restSec });
      }

      case 'reorder_exercises': {
        const p = reorderExercisesInput.safeParse(rawArgs);
        if (!p.success) return fail(zodMessage(p.error));
        const { results } = await ctx.db.prepare('SELECT SerieId, ExerciciId FROM Series WHERE EntrenoId = ? AND UserId = ? ORDER BY COALESCE(Orden, SerieId) ASC, SerieId ASC')
          .bind(ctx.entrenoId, ctx.userId).all<{ SerieId: number; ExerciciId: number }>();
        const filas = results ?? [];
        const enEntreno = new Set(filas.map(f => f.ExerciciId));
        const ajenos = [...new Set(p.data.exerciseIds)].filter(id => !enEntreno.has(id));
        if (ajenos.length) return fail(`Estos exerciseId no están en el entreno actual: ${ajenos.join(', ')}. No se ha cambiado el orden.`);
        const pedidos = [...new Set(p.data.exerciseIds)];
        const sonPedidos = new Set(pedidos);
        // Los pedidos pasan delante como bloque (cada uno con sus series en su orden); el resto conserva su secuencia EXACTA
        // (incluida la intercalación de series entre ejercicios, p. ej. trineo empuje/arrastre)
        const nuevo = [
          ...pedidos.flatMap(ej => filas.filter(f => f.ExerciciId === ej).map(f => f.SerieId)),
          ...filas.filter(f => !sonPedidos.has(f.ExerciciId)).map(f => f.SerieId),
        ];
        const orden = [...new Set([...pedidos, ...filas.map(f => f.ExerciciId)])];
        // Con el orden ya igual al pedido no se escribe nada
        if (nuevo.every((id, i) => id === filas[i].SerieId)) return ok({ reordered: false, orden });
        await ctx.db.batch(nuevo.map((id, i) => ctx.db.prepare('UPDATE Series SET Orden = ? WHERE SerieId = ? AND UserId = ? AND EntrenoId = ?').bind(i + 1, id, ctx.userId, ctx.entrenoId)));
        ctx.state.workoutUpdated = true;
        return ok({ reordered: true, orden });
      }

      case 'delete_set': {
        const p = deleteSetInput.safeParse(rawArgs);
        if (!p.success) return fail(zodMessage(p.error));
        const row = await getOwnSet(ctx, p.data.serieId);
        if (!row) return fail('Serie no encontrada en el entreno actual.');
        // Mirror de /api/deleteSerie
        await ctx.db.prepare('DELETE FROM Series WHERE SerieId=? AND UserId=? AND EntrenoId=?').bind(row.SerieId, ctx.userId, ctx.entrenoId).run();
        await ctx.deps.checkPr(row.ExerciciId, 0);
        const ct = await ctx.deps.updateCargaTotal(ctx.entrenoId);
        ctx.state.workoutUpdated = true;
        return ok({ deleted: row.SerieId, cargaTotal: ct.results?.[0]?.CargaTotal ?? 0 });
      }

      case 'update_workout': {
        const p = updateWorkoutInput.safeParse(rawArgs);
        if (!p.success) return fail(zodMessage(p.error));
        const res = await ctx.db.prepare(
          'UPDATE Entreno SET Nom = COALESCE(?, Nom), Descripcio = COALESCE(?, Descripcio), Puntuacio = COALESCE(?, Puntuacio) WHERE EntrenoId = ? AND UserId = ?'
        ).bind(p.data.name ?? null, p.data.description ?? null, p.data.rating ?? null, ctx.entrenoId, ctx.userId).run();
        if (!(res.meta.changes ?? 0)) return fail('Entreno no encontrado.');
        ctx.state.workoutUpdated = true;
        return ok({ updated: true, ...p.data });
      }

      case 'create_exercise': {
        const p = createExerciseInput.safeParse(rawArgs);
        if (!p.success) return fail(zodMessage(p.error));
        const groups = Array.from(new Set(p.data.muscleGroupIds));
        const badGroups = groups.filter(g => !ctx.validMuscleGroupIds.has(g));
        if (badGroups.length) return fail(`muscleGroupIds no válidos: ${badGroups.join(', ')}`);
        const nombre = capitalizeName(p.data.name);
        // Duplicados y parecidos en TODO el catálogo del usuario (archivados incluidos), comparando en JS
        // (el LOWER de SQLite solo cubre ASCII y no quita acentos)
        const { results } = await ctx.db.prepare('SELECT ExerciciId, Nom, Archivat FROM Exercici WHERE UserId = ?').bind(ctx.userId).all();
        const catalog = (results || []) as { ExerciciId: number; Nom: string; Archivat?: number | null }[];
        const archivado = (r: typeof catalog[number]) => Number(r.Archivat) === 1;
        const label = (r: typeof catalog[number]) => `"${r.Nom}" (exerciseId ${r.ExerciciId}${archivado(r) ? ', archivado' : ''})`;
        const { exact, similar } = findSimilarExercises(nombre, catalog);
        if (exact.length) {
          const dup = exact[0];
          return fail(`Ya existe el ejercicio ${label(dup)}. Úsalo en lugar de crear otro${archivado(dup) ? '; está archivado: si el usuario lo vuelve a tener, puede desarchivarlo en Ejercicios' : ''}.`);
        }
        if (similar.length && !p.data.confirmedNew) {
          return fail(`No se ha creado "${nombre}": se parece a ${similar.slice(0, 5).map(label).join(', ')}. Usa uno de ellos con su exerciseId. Solo si el usuario confirma que es un ejercicio realmente distinto, vuelve a llamar a create_exercise con confirmedNew: true.`);
        }
        const [g1, g2, g3, g4, g5] = groups;
        const unidad = p.data.unit ?? 'reps';
        const usaPes = p.data.usesWeight ?? true;
        const ins = await ctx.db.prepare(
          'INSERT INTO Exercici (Nom, UserId, PR, GrupMuscular1, GrupMuscular2, GrupMuscular3, GrupMuscular4, GrupMuscular5, Unitat, UsaPes) VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?, ?)'
        ).bind(nombre, ctx.userId, g1 ?? null, g2 ?? null, g3 ?? null, g4 ?? null, g5 ?? null, unidad, usaPes ? 1 : 0).run();
        const exerciseId = Number(ins.meta.last_row_id);
        ctx.validExerciseIds.add(exerciseId); // válido para el resto del bucle
        ctx.state.workoutUpdated = true;
        return ok({ exerciseId, name: nombre, unit: unidad, usesWeight: usaPes });
      }

      case 'save_memory': {
        const p = saveMemoryInput.safeParse(rawArgs);
        if (!p.success) return fail(zodMessage(p.error));
        const count = await ctx.db.prepare(`SELECT COUNT(*) AS n FROM CoachMemory WHERE UserId = ? AND Status = 'activa'`).bind(ctx.userId).first<{ n: number }>();
        if ((count?.n ?? 0) >= MAX_ACTIVE_MEMORIES) return fail('Demasiadas memorias activas. Actualiza o borra alguna antes de guardar otra.');
        const id = await insertMemory(ctx.db, ctx.userId, p.data.kind, p.data.text);
        return ok({ id, saved: true });
      }

      case 'update_memory': {
        const p = updateMemoryInput.safeParse(rawArgs);
        if (!p.success) return fail(zodMessage(p.error));
        const done = await updateMemory(ctx.db, ctx.userId, p.data.id, { text: p.data.text, status: p.data.status });
        return done ? ok({ id: p.data.id, updated: true }) : fail('Memoria no encontrada.');
      }

      case 'delete_memory': {
        const p = deleteMemoryInput.safeParse(rawArgs);
        if (!p.success) return fail(zodMessage(p.error));
        const done = await deleteMemory(ctx.db, ctx.userId, p.data.id);
        return done ? ok({ id: p.data.id, deleted: true }) : fail('Memoria no encontrada.');
      }

      case 'get_exercise_history': {
        const p = getExerciseHistoryInput.safeParse(rawArgs);
        if (!p.success) return fail(zodMessage(p.error));
        const memorias = await listActiveMemories(ctx.db, ctx.userId).catch(() => []);
        const r = await getExerciseHistory(ctx.db as any, ctx.userId, ctx.entrenoId, p.data, memorias);
        return r.ok ? ok(r.data) : fail(r.error);
      }

      case 'search_exercises': {
        const p = searchExercisesInput.safeParse(rawArgs);
        if (!p.success) return fail(zodMessage(p.error));
        return ok(await searchExercises(ctx.db as any, ctx.userId, p.data));
      }

      case 'get_block': {
        const p = getBlockInput.safeParse(rawArgs);
        if (!p.success) return fail(zodMessage(p.error));
        const nowSec = Math.floor(Date.now() / 1000);
        const memorias = await listActiveMemories(ctx.db, ctx.userId).catch(() => []);
        const c = await cargarContextoBloque(ctx.db, ctx.userId, { hoy: diaDe(ctx), tzOffsetMin: ctx.tzOffsetMin ?? 0, nowSec, excluirEntrenoId: ctx.entrenoId || null, memorias });
        if (!c.disponible) return ok({ bloque: null, nota: 'Los bloques todavía no están disponibles.' });
        if (!c.bloque) return ok({ bloque: null, nota: 'No hay bloque activo. Si el usuario quiere uno, usa propose_block.', propuestaPendiente: c.propuesta ? { proposalId: c.propuesta.proposalId, tipo: c.propuesta.tipo, resumen: c.propuesta.resumen } : null });
        const cambios = p.data.incluir === 'historial' || p.data.incluir === 'todo' ? await historialCambios(ctx.db, ctx.userId, c.bloque.blockId) : [];
        return ok(construirVistaBloque(c, { cambios, compacto: true, todasLasSemanas: p.data.incluir === 'todo' }));
      }

      case 'propose_block': {
        const p = proposeBlockInput.safeParse(rawArgs);
        if (!p.success) { ctx.state.propuestasFallidas = (ctx.state.propuestasFallidas ?? 0) + 1; return fail(erroresPropuesta(zodErrores(p.error))); }
        const nowSec = Math.floor(Date.now() / 1000);
        let cp;
        try { cp = await cargarContextoPlan(ctx.db, ctx.userId, diaDe(ctx), nowSec); } catch (e) { if (esErrorSinMigracion(e)) return fail(BLOQUES_NO_DISPONIBLES); throw e; }
        const r = normalizarPropuesta(p.data, cp);
        if (!r.ok) { ctx.state.propuestasFallidas = (ctx.state.propuestasFallidas ?? 0) + 1; return fail(erroresPropuesta(r.errores)); }
        const resumen = resumenPlan(r.plan, r.meta, cp.catalogo, cp.grupos);
        const avisos = [...r.avisos];
        try {
          const activo = (await cargarBloque(ctx.db, ctx.userId, diaDe(ctx), nowSec)).bloque;
          if (activo) avisos.push(`Ya hay un bloque activo («${activo.nombre}»): al activar este se cerrará el actual.`);
          const c = await crearPropuesta(ctx.db, { userId: ctx.userId, blockId: null, tipo: 'crear', baseVersion: null, propuesta: { meta: r.meta, plan: r.plan }, resumen, motivo: p.data.motivo, avisos, jobId: ctx.jobId ?? null, nowSec });
          if (!c.ok) return fail(c.error);
          ctx.state.workoutUpdated = true; // el cliente consulta GET /api/block y pinta la tarjeta
          ctx.state.propuestasCreadas = (ctx.state.propuestasCreadas ?? 0) + 1;
          return ok({ proposalId: c.proposalId, tipo: 'crear', resumen, avisos, siguientePaso: SIGUIENTE_PASO });
        } catch (e) { if (esErrorSinMigracion(e)) return fail(BLOQUES_NO_DISPONIBLES); throw e; }
      }

      case 'propose_block_change': {
        const p = proposeBlockChangeInput.safeParse(rawArgs);
        if (!p.success) { ctx.state.propuestasFallidas = (ctx.state.propuestasFallidas ?? 0) + 1; return fail(erroresPropuesta(zodErrores(p.error))); }
        const nowSec = Math.floor(Date.now() / 1000);
        try {
          const memorias = await listActiveMemories(ctx.db, ctx.userId).catch(() => []);
          const c = await cargarContextoBloque(ctx.db, ctx.userId, { hoy: diaDe(ctx), tzOffsetMin: ctx.tzOffsetMin ?? 0, nowSec, excluirEntrenoId: ctx.entrenoId || null, memorias });
          if (!c.disponible) return fail(BLOQUES_NO_DISPONIBLES);
          if (!c.bloque || !c.estado) return fail(SIN_BLOQUE_ACTIVO);
          const cp = await cargarContextoPlan(ctx.db, ctx.userId, diaDe(ctx), nowSec);
          const plan = c.bloque.plan;
          const previa = c.estado.idx > 0 ? plan.semanas[c.estado.idx - 1] : undefined;
          const meta = bloqueAMeta(c.bloque);
          const r = aplicarCambio({ plan, meta }, p.data, {
            ...cp, entrenosEstaSemana: c.estado.sesionesHechas,
            ...(previa && c.estado.semanasSinEntrenos.includes(previa.n) ? { tipoRepetir: previa.tipo } : {}),
          });
          if (!r.ok) { ctx.state.propuestasFallidas = (ctx.state.propuestasFallidas ?? 0) + 1; return fail(erroresPropuesta(r.errores)); }
          const resumen = r.tipo === 'cerrar'
            ? `Cerrar el bloque «${meta.nombre}» antes de tiempo${c.estado.semana ? ` (semana ${c.estado.semana.n} de ${c.estado.total})` : ''}.`
            : resumenCambio({ plan, meta }, { plan: r.plan, meta: r.meta }, cp.catalogo, cp.grupos);
          const g = await crearPropuesta(ctx.db, { userId: ctx.userId, blockId: c.bloque.blockId, tipo: r.tipo, baseVersion: c.bloque.version, propuesta: r.tipo === 'cerrar' ? null : { meta: r.meta, plan: r.plan }, resumen, motivo: p.data.motivo, avisos: r.avisos, jobId: ctx.jobId ?? null, nowSec });
          if (!g.ok) return fail(g.error);
          ctx.state.workoutUpdated = true;
          ctx.state.propuestasCreadas = (ctx.state.propuestasCreadas ?? 0) + 1;
          return ok({ proposalId: g.proposalId, tipo: r.tipo, resumen, avisos: r.avisos, siguientePaso: SIGUIENTE_PASO });
        } catch (e) { if (esErrorSinMigracion(e)) return fail(BLOQUES_NO_DISPONIBLES); throw e; }
      }

      case 'confirm_block_proposal': {
        const p = confirmBlockProposalInput.safeParse(rawArgs);
        if (!p.success) return fail(zodMessage(p.error));
        try {
          const r = await confirmarPropuesta(ctx.db, { userId: ctx.userId, proposalId: p.data.proposalId, via: { jobId: ctx.jobId ?? '' }, nowSec: Math.floor(Date.now() / 1000) });
          if (!r.ok) return fail(r.error);
          ctx.state.workoutUpdated = true;
          return ok({ aplicada: true, yaAplicada: r.yaAplicada, tipo: r.tipo, resumen: r.resumen });
        } catch (e) { if (esErrorSinMigracion(e)) return fail(BLOQUES_NO_DISPONIBLES); throw e; }
      }

      case 'mark_block_session': {
        const p = markBlockSessionInput.safeParse(rawArgs);
        if (!p.success) return fail(zodMessage(p.error));
        if (!ctx.entrenoId) return fail(MENSAJE_SIN_ENTRENO);
        const hoy = diaDe(ctx);
        try {
          const { bloque } = await cargarBloque(ctx.db, ctx.userId, hoy, Math.floor(Date.now() / 1000));
          if (!bloque) return fail('No hay bloque activo: no hace falta llamarla.');
          const claves = bloque.plan.sesiones.map(x => x.clave);
          if (p.data.sesion !== 'libre' && !claves.includes(p.data.sesion)) return fail(`sesion "${p.data.sesion}" no existe. Claves del bloque: ${claves.join(', ')} o "libre".`);
          const idx = indiceSemanaDe(bloque.plan, hoy);
          const semana = idx >= 0 ? bloque.plan.semanas[idx].n : 0;
          const tipo = p.data.ajusteTipo ?? 'ninguno';
          const ajuste = tipo === 'ninguno' && !p.data.ajusteMotivo ? null : { tipo, ...(p.data.ajusteMotivo ? { motivo: p.data.ajusteMotivo } : {}) };
          const hecho = await marcarSesion(ctx.db, { userId: ctx.userId, entrenoId: ctx.entrenoId, blockId: bloque.blockId, semana, sesion: p.data.sesion, ajuste });
          if (!hecho) return fail('Entreno no encontrado.');
          ctx.state.workoutUpdated = true;
          // Entrenos de la semana con series (el actual cuenta aunque aún no tenga series hechas)
          let hechas = 1;
          if (idx >= 0) {
            const lunes = bloque.plan.semanas[idx].lunes;
            const off = (ctx.tzOffsetMin ?? 0) * 60;
            const ini = Math.floor(Date.parse(lunes + 'T00:00:00Z') / 1000) - off;
            const { results } = await ctx.db.prepare('SELECT DISTINCT E.EntrenoId AS id FROM Entreno E JOIN Series S ON S.UserId = E.UserId AND S.EntrenoId = E.EntrenoId WHERE E.UserId = ? AND E.Data >= ? AND E.Data < ?')
              .bind(ctx.userId, ini, ini + 7 * 86400).all<{ id: number }>();
            const ids = new Set((results ?? []).map(r => Number(r.id)));
            ids.add(ctx.entrenoId);
            hechas = ids.size;
          }
          return ok({ semana, sesion: p.data.sesion, sesionesSemana: `${hechas} de ${bloque.diasSemana}` });
        } catch (e) { if (esErrorSinMigracion(e)) return fail(BLOQUES_NO_DISPONIBLES); throw e; }
      }

      case 'suggest_replies': {
        const p = suggestRepliesInput.safeParse(rawArgs);
        if (!p.success) return fail(zodMessage(p.error));
        // Sin duplicados (ignorando mayúsculas); no toca datos ni workoutUpdated
        const seen = new Set<string>();
        const options = p.data.options.filter(o => { const k = o.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
        ctx.state.quickReplies = options;
        return ok({ shown: options.length });
      }

      default:
        return fail(`Herramienta desconocida: ${name}`);
    }
  } catch (e: any) {
    console.error(`Error en herramienta ${name}:`, e);
    return fail(e?.message || 'Error interno');
  }
}

/**
 * Herramientas tras las que no hace falta otra llamada al modelo si ya escribió su frase
 * (ver runToolLoop.terminalTools). create_exercise NO: suele ir seguida de add_sets.
 */
export const TERMINAL_TOOLS: ReadonlySet<string> = new Set([
  'add_sets', 'edit_set', 'delete_set', 'update_workout', 'set_exercise_rest', 'reorder_exercises',
  'save_memory', 'update_memory', 'delete_memory', 'suggest_replies',
  // Bloques: tras una propuesta la app pinta la tarjeta; get_block NO es terminal (el modelo debe usar lo que lee)
  'propose_block', 'propose_block_change', 'confirm_block_proposal', 'mark_block_session',
]);
