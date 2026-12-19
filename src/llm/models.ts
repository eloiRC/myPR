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
  // Sonnet 5.5: 2 / 10 USD por MTok, lectura de caché 0,10 (5 % de la entrada). Sin thinking desactivado ni tool_choice forzado (dan 400)
  { id: 'claude-sonnet-5-5', model: 'claude-sonnet-5-5', route: 'anthropic', label: 'Claude Sonnet 5.5', group: 'Anthropic', inputPrice: 2, outputPrice: 10, cacheReadPrice: 0.1, note: 'Razonamiento adaptativo · medio', effort: 'medium', thinking: 'adaptive' },
  // DeepSeek V4.1 Flash 1017: 0,10 / 0,40 y caché 0,002 USD por MTok (OpenRouter /api/v1/models, 2026-12-19).
  // Se mantiene el 1017 (el que usa hoy el usuario 13); existe un 1214 más caro (0,15 / 0,60) pendiente de evaluar.
  { id: 'deepseek-v4.1-flash', model: 'deepseek/deepseek-v4.1-flash-1017', route: 'openrouter', label: 'DeepSeek V4.1 Flash', group: 'DeepSeek', inputPrice: 0.1, outputPrice: 0.4, cacheReadPrice: 0.002, note: 'Razonamiento adaptativo; fuera de hora punta', routing: DEEPSEEK_ROUTING },
  // DeepSeek V4 Pro (GA, 0813): 0,66 / 1,98 y caché 0,022 USD por MTok; tarifa doble en hora punta. Id y precios leídos de
  // https://openrouter.ai/api/v1/models el 2026-12-19 (docs/research/coach-v2-precios-y-busqueda-2026-12-19.md).
  { id: 'deepseek-v4-pro', model: 'deepseek/deepseek-v4-pro-0813', route: 'openrouter', label: 'DeepSeek V4 Pro', group: 'DeepSeek', inputPrice: 0.66, outputPrice: 1.98, cacheReadPrice: 0.022, note: 'Razonamiento adaptativo; más capaz, más caro que Flash', routing: DEEPSEEK_ROUTING },
];

export const DEFAULT_MODEL_ID = 'claude-haiku-5-5';

export const findModel = (id: string | null | undefined): CatalogModel | undefined =>
  MODEL_CATALOG.find(m => m.id === id);
