// Interfaz neutral de proveedor LLM. El bucle de herramientas, las herramientas y la memoria
// solo conocen estos tipos; cada adaptador (anthropic.ts / openai.ts) los convierte a su API.

export interface LlmToolDef {
  name: string;
  description: string;
  /** JSON Schema del input (type: object, additionalProperties: false) */
  parameters: Record<string, unknown>;
}

export interface LlmToolCall {
  id: string;
  name: string;
  /** Argumentos ya parseados (undefined si el JSON era inválido: ver argsError) */
  args: unknown;
  argsError?: string;
}

export type LlmAssistantMessage = {
  role: 'assistant';
  text: string;
  toolCalls: LlmToolCall[];
  /** Contenido nativo del proveedor (p. ej. bloques thinking de Anthropic) que debe reenviarse intacto */
  providerData?: unknown;
};

export type LlmMessage =
  | { role: 'user'; text: string }
  | LlmAssistantMessage
  | { role: 'tool_results'; results: { id: string; content: string; isError: boolean }[] };

export type LlmStopReason = 'end' | 'tool_use' | 'max_tokens' | 'refusal' | 'schema_failed';

export interface LlmUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  /** Coste REAL en USD que informa el proveedor (OpenRouter: usage.cost). Ausente si el proveedor no lo da. */
  costeRealUsd?: number;
  /** true si en algún turno faltó el coste real: el total no es fiable y se trata como estimado */
  costeRealParcial?: boolean;
}

export interface LlmInput {
  system: {
    /** Persona y reglas: idéntico byte a byte entre peticiones (se cachea) */
    stable: string;
    /** Contexto por petición: análisis, series de hoy, fecha, memoria */
    volatile: string;
  };
  messages: LlmMessage[];
  tools: LlmToolDef[];
  maxTokens: number;
  /** Solo resúmenes de un turno: esfuerzo de razonamiento que sustituye al del modelo. El chat no lo usa */
  effort?: 'low' | 'medium' | 'high';
  /** Solo resúmenes de un turno: tope DURO de tokens de salida (razonamiento incluido), sin el mínimo de 16000 de Anthropic. El chat no lo usa */
  maxTokensDuro?: number;
  /** Cancela la llamada al modelo (plazo máximo del plan con Pro). Solo lo respeta el proveedor OpenAI/OpenRouter */
  signal?: AbortSignal;
}

export interface LlmTurn {
  text: string;
  toolCalls: LlmToolCall[];
  stopReason: LlmStopReason;
  usage: LlmUsage;
  /** Mensaje de asistente listo para añadir a la conversación neutral */
  assistant: LlmAssistantMessage;
}

export interface LlmProvider {
  readonly name: 'anthropic' | 'openai' | 'openrouter';
  readonly model: string;
  runTurn(input: LlmInput, onText: (delta: string) => void): Promise<LlmTurn>;
}

export const EMPTY_USAGE: LlmUsage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };

const sinTokens = (u: LlmUsage) => u.inputTokens + u.outputTokens + u.cacheReadTokens + u.cacheWriteTokens === 0;

/** ¿El coste real acumulado cubre TODOS los turnos? */
export const costeRealFiable = (u: LlmUsage): boolean => u.costeRealUsd !== undefined && !u.costeRealParcial;

export function addUsage(a: LlmUsage, b: LlmUsage): LlmUsage {
  const suma: LlmUsage = {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
  };
  // Un acumulador vacío no cuenta como «turno sin coste»
  const aVacio = sinTokens(a) && a.costeRealUsd === undefined;
  const aTiene = aVacio || costeRealFiable(a);
  const bTiene = b.costeRealUsd !== undefined && !b.costeRealParcial;
  if (aTiene && bTiene) suma.costeRealUsd = (aVacio ? 0 : a.costeRealUsd!) + b.costeRealUsd!;
  else if (a.costeRealUsd !== undefined || b.costeRealUsd !== undefined) {
    suma.costeRealUsd = (a.costeRealUsd ?? 0) + (b.costeRealUsd ?? 0);
    suma.costeRealParcial = true;
  }
  return suma;
}

/** Formato único de log de uso para ambos proveedores. */
export function formatUsage(provider: string, model: string, u: LlmUsage): string {
  return `[coach-usage] provider=${provider} model=${model} input_tokens=${u.inputTokens} output_tokens=${u.outputTokens} cache_read_input_tokens=${u.cacheReadTokens} cache_creation_input_tokens=${u.cacheWriteTokens}`;
}
