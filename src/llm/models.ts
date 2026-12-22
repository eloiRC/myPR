// Catálogo cerrado de modelos que el usuario puede elegir para el entrenador. Los de Anthropic van por su
// API directa (caché de prefijo y razonamiento adaptativo); el resto, por OpenRouter (API compatible con OpenAI).
// Precios en USD por 1M tokens (entrada / salida), revisados el 2026-12-19: revisar de vez en cuando.

export type ModelRoute = 'anthropic' | 'openrouter';

export interface CatalogModel {
  id: string;
  /** Identificador real en la API del proveedor */
  model: string;
  route: ModelRoute;
  label: string;
  group: string;
  inputPrice: number;
  outputPrice: number;
  /** USD por 1M tokens de lectura de caché; sin él se asume el 10 % de inputPrice */
  cacheReadPrice?: number;
  note?: string;
  /** Esfuerzo de razonamiento fijo para este modelo (OpenRouter); sin él se usa el global (LLM_THINKING) */
  effort?: 'low' | 'medium' | 'high' | 'auto';
  /** Enrutado en OpenRouter (proveedor, calidad y rendimiento mínimo). Sin él: reparto automático de OpenRouter */
  routing?: Routing;
  /** Razonamiento previo (Anthropic): sustituye al global LLM_THINKING para este modelo */
  thinking?: 'adaptive' | 'off';
  /** Ya no se ofrece a quien no lo tenga elegido; quien lo tiene lo conserva (selector y funcionamiento) */
  retirado?: boolean;
}

export interface Routing {
  /** Proveedores a probar antes que el resto, por orden */
  order?: string[];
  /** Cuantizaciones admitidas (se descartan, p. ej., los fp4) */
  quantizations?: string[];
  /** Los que den menos tokens/s pasan al final de la cola */
  minThroughput?: number;
  /** Los que tarden más (s, mediana) al primer token pasan al final de la cola */
  maxLatency?: number;
}

// DeepSeek: reparto automático de OpenRouter (precio, velocidad, fiabilidad y herramientas), sin los fp4 y
// mandando al final a los que no lleguen a 60 tok/s o tarden más de 3 s al primer token: el más barato que sea rápido.
const DEEPSEEK_ROUTING: Routing = { quantizations: ['fp8', 'bf16', 'unknown'], minThroughput: 60, maxLatency: 3 };

export const MODEL_CATALOG: CatalogModel[] = [
  // Haiku: razonamiento adaptativo con tope medio (en alto agotaba la salida y cortaba la respuesta)
  { id: 'claude-haiku-5-5', model: 'claude-haiku-5-5', route: 'anthropic', label: 'Claude Haiku 5.5', group: 'Anthropic', inputPrice: 0.1, outputPrice: 0.5, cacheReadPrice: 0.01, note: 'Razonamiento adaptativo', effort: 'medium', thinking: 'adaptive' },
  // Sonnet 5.6 (2026-12-21): 2 / 10 USD por MTok, lectura de caché 0,10. Siempre razona (adaptativo), sin tool_choice forzado, y da 400
  // si se edita el historial que precede a un bloque thinking: el bucle de herramientas solo añade mensajes (ver loop.ts)
  { id: 'claude-sonnet-5-6', model: 'claude-sonnet-5-6', route: 'anthropic', label: 'Claude Sonnet 5.6', group: 'Anthropic', inputPrice: 2, outputPrice: 10, cacheReadPrice: 0.1, note: 'Razonamiento adaptativo · medio', effort: 'medium', thinking: 'adaptive' },
  // Sonnet 5.5 (sustituido por el 5.6): 2 / 10 USD por MTok, lectura de caché 0,10 (5 % de la entrada). Sin thinking desactivado ni tool_choice forzado (dan 400)
  { id: 'claude-sonnet-5-5', model: 'claude-sonnet-5-5', route: 'anthropic', label: 'Claude Sonnet 5.5', group: 'Anthropic', inputPrice: 2, outputPrice: 10, cacheReadPrice: 0.1, note: 'Razonamiento adaptativo · medio', effort: 'medium', thinking: 'adaptive', retirado: true },
  // DeepSeek V4.1 Flash 1017: 0,10 / 0,40 y caché 0,002 USD por MTok (OpenRouter /api/v1/models, 2026-12-19).
  // Se mantiene el 1017 (el que usa hoy el usuario 13); existe un 1214 más caro (0,15 / 0,60) pendiente de evaluar.
  { id: 'deepseek-v4.1-flash', model: 'deepseek/deepseek-v4.1-flash-1017', route: 'openrouter', label: 'DeepSeek V4.1 Flash', group: 'DeepSeek', inputPrice: 0.1, outputPrice: 0.4, cacheReadPrice: 0.002, note: 'Razonamiento adaptativo; fuera de hora punta', routing: DEEPSEEK_ROUTING },
  // DeepSeek V4 Pro (GA, 0813): 0,66 / 1,98 y caché 0,022 USD por MTok; tarifa doble en hora punta. Id y precios leídos de
  // https://openrouter.ai/api/v1/models el 2026-12-19 (docs/research/coach-v2-precios-y-busqueda-2026-12-19.md).
  { id: 'deepseek-v4-pro', model: 'deepseek/deepseek-v4-pro-0813', route: 'openrouter', label: 'DeepSeek V4 Pro', group: 'DeepSeek', inputPrice: 0.66, outputPrice: 1.98, cacheReadPrice: 0.022, note: 'Razonamiento adaptativo; más capaz, más caro que Flash', routing: DEEPSEEK_ROUTING },
];

/** Modelos que ve un usuario en el selector: los vigentes y, si tiene elegido uno retirado, también ese */
export const modelosOfrecidos = (...elegidos: (string | null | undefined)[]): CatalogModel[] =>
  MODEL_CATALOG.filter(m => !m.retirado || elegidos.includes(m.id));

/** Modelo de quien no ha elegido ninguno (o tiene guardado uno que ya no existe) */
export const DEFAULT_MODEL_ID = 'deepseek-v4.1-flash';

/** Último respaldo del plan: va por otro proveedor, por si falla OpenRouter o falta su clave */
const RESPALDO_FINAL_ID = 'claude-haiku-5-5';

/**
 * Creación de planes (chat en modo plan): modelo grande con razonamiento alto. Un bloque son semanas, ejes, rangos y
 * volumen coherentes entre sí y Flash falla más a menudo (por eso antes solo era el respaldo). Decisión de alcance:
 * - Usuario con un modelo DeepSeek (Flash o Pro) o sin modelo elegido (el por defecto es Flash): todo el trabajo en modo plan va con Pro + esfuerzo alto
 *   (también las preguntas de la entrevista que hace el plan; el coste extra se acepta porque es poco frecuente).
 * - Usuario con Haiku/Sonnet: se respeta su elección (ya la hizo a propósito y Anthropic razona de forma adaptativa).
 * COACH_PLAN_PRO=off en el entorno lo desactiva (vuelve al modelo del usuario con el respaldo Flash -> Pro).
 */
export const PLAN_PRO = {
  modelId: 'deepseek-v4-pro',
  effort: 'high' as const,
  /**
   * Tope de salida por turno: el razonamiento alto consume parte y debe quedar margen real para la propuesta.
   * Coste máximo estimado del peor caso: 6 turnos (maxIterations del plan) x 32000 tokens x 1,98 USD/MTok ≈ 0,38 USD de
   * salida + la entrada (~15-25k tokens x 6 x 0,66 USD/MTok ≈ 0,1 USD) ≈ 0,5 USD por job; el normal ronda 0,05-0,15 USD.
   * El plazo (PLAN_PRO.plazoMs) y el límite de iteraciones acotan el peor caso.
   */
  maxTokens: 32000,
  /** Plazo total del intento con Pro; pasado, se cancela la llamada y se prueba con el modelo del usuario */
  plazoMs: 8 * 60_000,
  /** Solo se fuerza cuando el modelo elegido por el usuario pertenece a este grupo del catálogo */
  soloGrupo: 'DeepSeek',
};

export interface ModeloPlan { modelId: string | null | undefined; forzado: boolean; effort?: 'high'; maxTokens?: number; plazoMs?: number }

/**
 * Modelo con el que se ejecuta un trabajo en modo plan (ver PLAN_PRO). `off` = COACH_PLAN_PRO del entorno.
 * Si el usuario eligió un modelo concreto para el plan (Users.LlmModelPlan) y está en el catálogo y disponible, manda
 * sobre el automático (con esfuerzo alto y el tope de salida del plan); si ya no existe o no está disponible, cae al automático.
 * `disponible` indica si hay clave del proveedor (sin él se asume disponible).
 */
export function modeloParaPlan(
  userModelId: string | null | undefined,
  off?: string | null,
  planModelId?: string | null,
  disponible?: (id: string) => boolean,
): ModeloPlan {
  const propio = findModel(planModelId);
  if (propio && (!disponible || disponible(propio.id))) {
    return { modelId: propio.id, forzado: true, effort: PLAN_PRO.effort, maxTokens: PLAN_PRO.maxTokens, plazoMs: PLAN_PRO.plazoMs };
  }
  const pro = findModel(PLAN_PRO.modelId);
  if (!pro || off?.trim().toLowerCase() === 'off') return { modelId: userModelId, forzado: false };
  const elegido = findModel(userModelId) ?? findModel(DEFAULT_MODEL_ID);
  if (elegido?.group !== PLAN_PRO.soloGrupo) return { modelId: userModelId, forzado: false };
  return { modelId: pro.id, forzado: true, effort: PLAN_PRO.effort, maxTokens: PLAN_PRO.maxTokens, plazoMs: PLAN_PRO.plazoMs };
}

/**
 * Respaldo del modo plan: primer candidato distinto del modelo usado y con clave entre
 * [modelo del chat, DeepSeek V4 Pro, modelo por defecto, Haiku]. null si no hay ninguno.
 */
export function modeloRespaldoPlan(usadoId: string | null | undefined, chatId: string | null | undefined, disponible?: (id: string) => boolean): string | null {
  for (const id of [chatId, PLAN_PRO.modelId, DEFAULT_MODEL_ID, RESPALDO_FINAL_ID]) {
    const m = findModel(id);
    if (m && m.id !== usadoId && (!disponible || disponible(m.id))) return m.id;
  }
  return null;
}

export const findModel = (id: string | null | undefined): CatalogModel | undefined =>
  MODEL_CATALOG.find(m => m.id === id);
