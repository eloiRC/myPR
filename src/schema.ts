import { z } from 'zod'
import { CLIENT_ID_RE } from './offline'

// Descanso en segundos: rango válido 15-900 (compartido con las herramientas del coach)
export const REST_MIN_SEG = 15;
export const REST_MAX_SEG = 900;
export const restSegSchema = z.number().int().min(REST_MIN_SEG).max(REST_MAX_SEG);
/**
 * Descanso de una serie o de un ejercicio:
 * - null  = sin fijar (hereda del ejercicio o del ajuste global)
 * - 0     = sin descanso a propósito (superseries, circuitos): el temporizador no arranca
 * - 15-900 = segundos de descanso
 */
export const restSegOrNoneSchema = z.union([z.literal(0), restSegSchema]);
/** Opcional en la petición; null = borrar el valor; ausente = no tocar (clientes antiguos) */
const descansoOpt = restSegOrNoneSchema.nullable().optional();

/** RIR (repeticiones en reserva) de una serie: 0-10. null = borrar; ausente = no tocar (clientes antiguos). */
export const rirSchema = z.number().int().min(0).max(10);
const rirOpt = rirSchema.nullable().optional();

const passwordSchema = z.string()
  .min(8, 'Mínimo 8 caracteres')
  .regex(/[A-Za-z]/, 'Debe contener al menos una letra')
  .regex(/\d/, 'Debe contener al menos un número');

export const login = z.object({
  email: z.string().email(),
  password: passwordSchema
});

export const signup = z.object({
  email: z.string().email(),
  password: passwordSchema
})

export const petition = z.object({})

export const getGrupsMusculars = z.object({})

// Medida del ejercicio: qué significa «reps» (repeticiones, segundos o metros) y si usa peso. Ausente = no tocar / por defecto
export const unitatOpt = z.enum(['reps', 's', 'm']).optional()
export const usaPesOpt = z.boolean().optional()

export const nouExercici = z.object({
  nom: z.string().min(3),
  grupsMusculars: z.number().int().positive().array().min(1).max(5),
  unitat: unitatOpt,
  usaPes: usaPesOpt
})

export const editExercici = z.object({
  exerciciId: z.number().min(1),
  nom: z.string().min(3),
  grupsMusculars: z.number().int().positive().array().min(1).max(5),
  descansoSeg: descansoOpt,
  unitat: unitatOpt,
  usaPes: usaPesOpt
})

export const getEntreno = z.object({
  entrenoId: z.number().min(0)
})

export const getEntrenos = z.object({
  dataInici: z.number().min(1704294132).max(2529450460),
  dataFi: z.number().min(1704294132).max(2529450460)
}).refine(data => data.dataInici < data.dataFi, {
  message: "la fecha de fin es mas pequeña que la de inicio"
})

export const nouEntreno = z.object({
  nom: z.string().min(1),
  descripcio: z.string().optional(),
  puntuacio: z.number().min(1).max(5).optional()
})

export const editEntreno = z.object({
  entrenoId: z.number().min(1),
  nom: z.string().min(1).optional(),
  descripcio: z.string().optional(),
  puntuacio: z.number().min(1).max(5).optional()
})

/** Identificador de cliente (UUID o similar) para que los reintentos de la cola offline sean idempotentes. */
const clientIdSchema = z.string().regex(CLIENT_ID_RE, 'clientId no válido');
/** Fecha del cliente (segundos/milisegundos Unix o ISO 8601); el servidor la acota con resolverDataCliente. */
const dataClienteSchema = z.union([z.string().max(40), z.number()]);

export const novaSerie = z.object({
  // entrenoId o entrenoClientId (entreno creado offline, se resuelve en el servidor)
  entrenoId: z.number().min(1).optional(),
  entrenoClientId: clientIdSchema.optional(),
  exerciciId: z.number().min(1),
  kg: z.number().min(0).max(1000),
  reps: z.number().int().positive().max(100000),
  descansoSeg: descansoOpt,
  rir: rirOpt,
  clientId: clientIdSchema.optional(),
  data: dataClienteSchema.optional()
}).refine(d => d.entrenoId !== undefined || d.entrenoClientId !== undefined, { message: 'Indica entrenoId o entrenoClientId' })

/** Cuerpo opcional de nouEntreno (los clientes antiguos mandan {}). */
export const nouEntrenoOffline = z.object({
  clientId: clientIdSchema.optional(),
  data: dataClienteSchema.optional()
})

/** Fija el orden de las series de un entreno de forma idempotente (sustituye a reorderSerie en la cola offline). */
export const setOrdenSeries = z.object({
  entrenoId: z.number().int().min(1),
  serieIds: z.array(z.number().int().min(1)).max(1000)
})

export const editSerie = z.object({
  serieId: z.number().min(1),
  entrenoId: z.number().min(1),
  exerciciId: z.number().min(1),
  kg: z.number().min(0).max(1000),
  reps: z.number().int().positive().max(100000),
  descansoSeg: descansoOpt,
  rir: rirOpt
})

export const deleteSerie = z.object({
  serieId: z.number().min(1)
})

export const deleteEntreno = z.object({
  entrenoId: z.number().min(1)
})

export const getExercici = z.object({
  exerciciId: z.number().min(1)
})

// Archivar / desarchivar un ejercicio (se oculta de listas y del coach; su historial se conserva)
export const archivarExercici = z.object({
  exerciciId: z.number().int().min(1),
  archivat: z.boolean()
})

export const getPesosHistorial = z.object({
  exerciciId: z.number().min(1)
})

export const getCargaHistorial = z.object({
  exerciciId: z.number().min(1)
})

export const reorderSerie = z.object({
  entrenoId: z.number().min(1),
  serieId: z.number().min(1),
  newIndex: z.number().min(0)
})

export const getUser = z.object({})

// Actualización parcial de los ajustes del temporizador de descanso (por usuario)
// modelId (chat) y planModelId (creación del plan; null o 'auto' = automático) son opcionales, pero al menos uno
export const updateLlmModel = z.object({
  modelId: z.string().min(1).max(60).optional(),
  planModelId: z.string().min(1).max(60).nullable().optional(),
}).refine(d => d.modelId !== undefined || d.planModelId !== undefined, { message: 'Indica al menos un modelo' })

export const updateRestTimer = z.object({
  enabled: z.boolean().optional(),
  defaultSec: restSegSchema.optional(),
  autoStart: z.boolean().optional()
}).refine(d => d.enabled !== undefined || d.defaultSec !== undefined || d.autoStart !== undefined, { message: 'Indica al menos un ajuste' })

export const toggleSerieCompletada = z.object({
  serieId: z.number().min(1),
  completada: z.boolean(),
  rir: rirOpt,
  // Instante real (ms epoch) en que se marcó como hecha; opcional: los clientes antiguos no lo mandan
  fetaEl: z.number().nullable().optional()
})

export const chatStatus = z.object({
  jobId: z.string()
})

export const chatGPT = z.object({
  message: z.string().min(1),
  requestId: z.string().optional(),
  // 'entrevista': conversación para conocer al usuario, sin entreno asociado
  // 'plan': chat de planificación (bloques), sin entreno abierto
  mode: z.enum(['entreno', 'entrevista', 'plan']).optional(),
  // Desplazamiento UTC del cliente en minutos (como Date.getTimezoneOffset con el signo del servidor): fija el día local
  tzOffsetMin: z.number().int().min(-840).max(840).optional(),
  currentTraining: z.object({
    entreno: z.object({
      EntrenoId: z.number(),
      UserId: z.number(),
      Data: z.number(),
      CargaTotal: z.number(),
      Nom: z.string(),
      Descripcio: z.string().nullish(),
      Puntuacio: z.number().nullish()
    }),
    series: z.array(z.object({
      SerieId: z.number(),
      UserId: z.number(),
      EntrenoId: z.number(),
      ExerciciId: z.number(),
      Kg: z.number(),
      Reps: z.number(),
      Carga: z.number(),
      PR: z.union([z.number(), z.boolean()]),
      Data: z.number()
    })).nullish(),
    ejercicios: z.array(z.object({
      ExerciciId: z.number(),
      Nom: z.string(),
      UserId: z.number(),
      PR: z.union([z.number(), z.boolean()]),
      GrupMuscular1: z.number().nullable(),
      GrupMuscular2: z.number().nullable(),
      GrupMuscular3: z.number().nullable(),
      GrupMuscular4: z.number().nullable(),
      GrupMuscular5: z.number().nullable(),
    })).nullish()
  }).optional(),
  previousTrainings: z.array(z.object({
    EntrenoId: z.number(),
    UserId: z.number(),
    Data: z.number(),
    CargaTotal: z.number(),
    Nom: z.string(),
    Descripcio: z.string().nullish(),
    Puntuacio: z.number().nullish(),
    series: z.array(z.object({
      SerieId: z.number(),
      UserId: z.number(),
      EntrenoId: z.number(),
      ExerciciId: z.number(),
      Kg: z.number(),
      Reps: z.number(),
      Carga: z.number(),
      PR: z.union([z.number(), z.boolean()]),
      Data: z.number()
    })).nullish(),
    ejercicios: z.array(z.object({
      ExerciciId: z.number(),
      Nom: z.string(),
      UserId: z.number(),
      PR: z.union([z.number(), z.boolean()]),
      GrupMuscular1: z.number().nullable(),
      GrupMuscular2: z.number().nullable(),
      GrupMuscular3: z.number().nullable(),
      GrupMuscular4: z.number().nullable(),
      GrupMuscular5: z.number().nullable(),
    })).nullish()
  })).nullish(),
  chatId: z.string().nullish(),
  // Historial: formato nuevo { role, content } o antiguo de Gemini { role: 'user'|'model', parts: [{ text }] }
  history: z.array(z.union([
    z.object({ role: z.enum(['user', 'assistant']), content: z.string() }),
    z.object({ role: z.enum(['user', 'model']), parts: z.array(z.object({ text: z.string().optional() }).passthrough()) }),
  ])).nullish()
}).refine(v => v.mode === 'entrevista' || v.mode === 'plan' || !!v.currentTraining, { message: 'Falta el entreno actual', path: ['currentTraining'] })

export const memoryList = z.object({})

const memoryKind = z.enum(['lesion', 'objetivo', 'preferencia', 'nota'])

export const memoryCreate = z.object({
  kind: memoryKind,
  text: z.string().trim().min(3).max(500)
})

export const memoryUpdate = z.object({
  memoryId: z.number().int().min(1),
  kind: memoryKind.optional(),
  text: z.string().trim().min(3).max(500).optional(),
  status: z.enum(['activa', 'resuelta']).optional()
}).refine(d => d.text !== undefined || d.status !== undefined || d.kind !== undefined, { message: 'Indica texto, tipo o estado' })

export const memoryDelete = z.object({
  memoryId: z.number().int().min(1)
})

// Resumen de constancia de la portada. tzOffsetMin: minutos al este de UTC del cliente (-getTimezoneOffset()); sin él, UTC
export const getResumenEntrenos = z.object({
  tzOffsetMin: z.number().int().min(-840).max(840).optional()
})

// Lista de ejercicios y últimas sesiones de uno. tzOffsetMin fija el día local para decidir qué series cuentan como hechas
export const getExercicis = z.object({
  tzOffsetMin: z.number().int().min(-840).max(840).optional()
})
export const getUltimasSesiones = z.object({
  exerciciId: z.number().int().min(1),
  tzOffsetMin: z.number().int().min(-840).max(840).optional()
})

// Consumo del coach IA: ?meses=N (1..60, por defecto 12)
// Bloques de entrenamiento: lectura del bloque activo y botones Activar / Descartar de la tarjeta de propuesta
export const blockQuery = z.object({
  tzOffsetMin: z.coerce.number().int().min(-840).max(840).default(0)
})
export const blockAction = z.object({
  blockId: z.number().int().positive()
})
export const blockProposalAction = z.object({
  proposalId: z.number().int().positive()
})

export const coachUsageQuery = z.object({
  meses: z.coerce.number().int().min(1).max(60).default(12)
})

// Resumen del entrenador IA al terminar un entreno (idempotente por entreno). soloLeer: no genera, solo devuelve lo guardado y las cifras
export const resumenEntreno = z.object({
  entrenoId: z.number().int().positive(),
  regenerar: z.boolean().optional(),
  soloLeer: z.boolean().optional(),
  // Desplazamiento UTC del cliente (minutos): fija el día local de los objetivos del bloque
  tzOffsetMin: z.number().int().min(-840).max(840).optional()
})

// Revisión semanal del entrenador IA. `lunes` (YYYY-MM-DD) o `semana` ('anterior' = la última completa, por defecto; 'actual' = en curso)
export const revisionSemanal = z.object({
  lunes: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  semana: z.enum(['actual', 'anterior']).optional(),
  tzOffsetMin: z.number().int().min(-840).max(840).optional(),
  regenerar: z.boolean().optional(),
  soloLeer: z.boolean().optional()
})
