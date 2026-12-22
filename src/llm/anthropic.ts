import Anthropic from '@anthropic-ai/sdk';
import type { LlmInput, LlmProvider, LlmToolCall, LlmTurn } from './types';
import { admiteSinRazonamiento, mapAnthropicStopReason, mapAnthropicUsage, toAnthropicMessages, toAnthropicSystem, toAnthropicTools } from './anthropicConvert';

import { ANTHROPIC_DEFAULT_MODEL } from './config';

export function createAnthropicProvider(apiKey: string, model = ANTHROPIC_DEFAULT_MODEL, opts: { thinking?: 'adaptive' | 'off'; effort?: 'low' | 'medium' | 'high' | 'auto' } = {}): LlmProvider {
  const client = new Anthropic({ apiKey });
  // LLM_THINKING=off no vale para Sonnet ni Opus: siempre razonan y el esfuerzo es lo único que lo limita
  const sinRazonar = opts.thinking === 'off' && admiteSinRazonamiento(model);

  return {
    name: 'anthropic',
    model,
    async runTurn(input: LlmInput, onText: (delta: string) => void): Promise<LlmTurn> {
      // Haiku 5.5: sin budget_tokens, temperature, top_p, top_k ni prefill.
      // thinking "off" (LLM_THINKING=off) quita el razonamiento previo: primer texto mucho antes.
      // Haiku 5.5 solo acepta thinking desactivado con effort <= high (usamos low).
      // cache_control de nivel superior: cachea también historial y resultados de herramientas,
      // así la 2.ª llamada del bucle reutiliza la 1.ª (más rápida y barata).
      const stream = client.messages.stream({
        model,
        // El razonamiento consume salida: con 8000 Haiku en esfuerzo alto se quedaba sin margen y cortaba la respuesta
        max_tokens: input.maxTokensDuro ?? (sinRazonar ? input.maxTokens : Math.max(input.maxTokens, 16000)),
        cache_control: { type: 'ephemeral' },
        ...(sinRazonar ? { thinking: { type: 'disabled' as const } } : {}),
        system: toAnthropicSystem(input.system),
        messages: toAnthropicMessages(input.messages) as Anthropic.MessageParam[],
        // Sin herramientas (resúmenes de un solo turno) la API rechaza tool_choice
        ...(input.tools.length ? { tools: toAnthropicTools(input.tools) as Anthropic.Tool[], tool_choice: { type: 'auto' as const } } : {}),
        output_config: { effort: input.effort ?? (!opts.effort || opts.effort === 'auto' ? 'low' : opts.effort) },
      }, input.signal ? { signal: input.signal } : undefined);
      stream.on('text', delta => onText(delta));

      const message = await stream.finalMessage();

      const toolCalls: LlmToolCall[] = message.content
        .filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use')
        .map(b => ({ id: b.id, name: b.name, args: b.input }));
      const text = message.content
        .filter((b): b is Anthropic.TextBlock => b.type === 'text')
        .map(b => b.text)
        .join('');

      return {
        text,
        toolCalls,
        stopReason: mapAnthropicStopReason(message.stop_reason),
        usage: mapAnthropicUsage(message.usage),
        // content se reenvía sin tocar (incluye bloques thinking)
        assistant: { role: 'assistant', text, toolCalls, providerData: message.content },
      };
    },
  };
}
