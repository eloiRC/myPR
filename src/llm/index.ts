import type { LlmProvider } from './types';
import { createAnthropicProvider } from './anthropic';
import { createOpenAiProvider } from './openai';
import { resolveModelConfig, type LlmEnv } from './config';

export * from './types';
export * from './config';
export * from './models';
export * from './cost';

export function createProvider(env: LlmEnv, modelId?: string | null, overrides?: { effort?: 'low' | 'medium' | 'high' }): LlmProvider {
  const cfg = resolveModelConfig(env, modelId, overrides);
  if (cfg.provider === 'anthropic') return createAnthropicProvider(cfg.apiKey, cfg.model, { thinking: cfg.thinking, effort: cfg.effort });
  if (cfg.provider === 'openrouter') return createOpenAiProvider(cfg.apiKey, cfg.model, { baseURL: 'https://openrouter.ai/api/v1', name: 'openrouter', thinking: cfg.thinking, effort: cfg.effort, routing: cfg.routing });
  return createOpenAiProvider(cfg.apiKey, cfg.model);
}
