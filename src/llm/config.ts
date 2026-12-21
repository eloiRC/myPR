import { DEFAULT_MODEL_ID, findModel, type Routing } from './models';

export const ANTHROPIC_DEFAULT_MODEL = 'claude-haiku-5-5';
export const OPENAI_DEFAULT_MODEL = 'gpt-6-luna';

export interface LlmEnv {
  LLM_PROVIDER?: string;
  LLM_MODEL?: string;
  /** "off" desactiva el razonamiento previo (más rápido); cualquier otro valor = adaptativo */
  LLM_THINKING?: string;
  ANTHROPIC_API_KEY?: string;
  OPENAI_API_KEY?: string;
  OPENROUTER_API_KEY?: string;
}

export interface ProviderConfig {
  provider: 'anthropic' | 'openai' | 'openrouter';
  model: string;
  apiKey: string;
  thinking: 'adaptive' | 'off';
  /** Esfuerzo de razonamiento fijo del modelo elegido (si el catálogo lo define) */
  effort?: 'low' | 'medium' | 'high' | 'auto';
  /** Preferencias de enrutado (solo OpenRouter) */
  routing?: Routing;
}

/** Resuelve proveedor, modelo y clave desde el entorno; lanza un error en español si falta la clave. */
export function resolveProviderConfig(env: LlmEnv): ProviderConfig {
  const raw = (env.LLM_PROVIDER || 'anthropic').trim().toLowerCase();
  if (raw !== 'anthropic' && raw !== 'openai') {
    throw new Error(`LLM_PROVIDER no válido: "${env.LLM_PROVIDER}". Usa "anthropic" u "openai".`);
  }
  const model = env.LLM_MODEL?.trim() || (raw === 'anthropic' ? ANTHROPIC_DEFAULT_MODEL : OPENAI_DEFAULT_MODEL);
  const apiKey = raw === 'anthropic' ? env.ANTHROPIC_API_KEY : env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error(`El entrenador IA no está configurado: falta ${raw === 'anthropic' ? 'ANTHROPIC_API_KEY' : 'OPENAI_API_KEY'}.`);
  }
  const thinking = env.LLM_THINKING?.trim().toLowerCase() === 'off' ? 'off' : 'adaptive';
  return { provider: raw, model, apiKey, thinking };
}

/** ¿Hay clave para usar este modelo del catálogo? (el selector deshabilita los que no se pueden usar) */
export function modelAvailable(env: LlmEnv, modelId: string): boolean {
  const m = findModel(modelId);
  if (!m) return false;
  return m.route === 'anthropic' ? !!env.ANTHROPIC_API_KEY : !!env.OPENROUTER_API_KEY;
}

/**
 * Configuración para el modelo elegido por el usuario. Si no eligió ninguno (o ya no existe en el catálogo)
 * se usa el del entorno (LLM_PROVIDER / LLM_MODEL), como antes.
 */
export function resolveModelConfig(env: LlmEnv, modelId?: string | null, overrides: { effort?: 'low' | 'medium' | 'high' } = {}): ProviderConfig {
  // Sin elección, o un modelo que ya no está en el catálogo: el por defecto (lo mismo que muestra el selector)
  const m = findModel(modelId) ?? findModel(DEFAULT_MODEL_ID);
  if (!m) return resolveProviderConfig(env);
  const thinking = m.thinking ?? (env.LLM_THINKING?.trim().toLowerCase() === 'off' ? 'off' : 'adaptive');
  const key = m.route === 'anthropic' ? env.ANTHROPIC_API_KEY : env.OPENROUTER_API_KEY;
  if (!key) {
    throw new Error(`El modelo ${m.label} no está disponible: falta ${m.route === 'anthropic' ? 'ANTHROPIC_API_KEY' : 'OPENROUTER_API_KEY'}.`);
  }
  const effort = overrides.effort ?? m.effort ?? (m.route === 'openrouter' ? 'auto' as const : undefined);
  return { provider: m.route, model: m.model, apiKey: key, thinking, ...(effort ? { effort } : {}), ...(m.routing ? { routing: m.routing } : {}) };
}

export { DEFAULT_MODEL_ID };
