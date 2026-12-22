import { describe, it, expect, vi } from 'vitest';
import { modeloParaPlan, modeloRespaldoPlan } from '../llm/models';
import { sinColumnaModeloPlan, leerModeloPlan, mensajeErrorJob } from '../index';
import { updateLlmModel } from '../schema';

const FLASH = 'deepseek-v4.1-flash', PRO = 'deepseek-v4-pro', HAIKU = 'claude-haiku-5-5', SONNET = 'claude-sonnet-5-5';
/** Claves disponibles: ambas, solo Anthropic o solo OpenRouter (DeepSeek) */
const CLAVES = {
  ambas: () => true,
  anthropic: (id: string) => id.startsWith('claude'),
  openrouter: (id: string) => id.startsWith('deepseek'),
};
type Claves = keyof typeof CLAVES;
const PLAN_PRO = { forzado: true, effort: 'high', maxTokens: 32000, plazoMs: 8 * 60_000 };

describe('modeloParaPlan: chat × plan × COACH_PLAN_PRO × claves', () => {
  // [modelo del chat, COACH_PLAN_PRO, modelo del plan elegido, claves] -> modelo con el que se ejecuta el plan y si va forzado (Pro/alto o el elegido)
  const casos: Array<[string | null, string | undefined, string | null, Claves, string | null, boolean]> = [
    // Plan automático: solo los usuarios DeepSeek suben a Pro; Haiku/Sonnet respetan su elección; «off» lo apaga
    [FLASH, undefined, null, 'ambas', PRO, true],
    [FLASH, 'on', null, 'ambas', PRO, true],
    [FLASH, 'off', null, 'ambas', FLASH, false],
    [FLASH, ' OFF ', null, 'ambas', FLASH, false],
    [PRO, undefined, null, 'ambas', PRO, true],
    [PRO, 'off', null, 'ambas', PRO, false],
    [HAIKU, undefined, null, 'ambas', HAIKU, false],
    [HAIKU, 'off', null, 'ambas', HAIKU, false],
    [SONNET, undefined, null, 'ambas', SONNET, false],
    [SONNET, 'off', null, 'ambas', SONNET, false],
    [null, undefined, null, 'ambas', PRO, true], // sin modelo guardado: el por defecto es Flash, así que sube a Pro
    [null, 'off', null, 'ambas', null, false],
    // Plan elegido y disponible: manda sobre el chat y sobre COACH_PLAN_PRO (que solo apaga el automático)
    [FLASH, undefined, SONNET, 'ambas', SONNET, true],
    [FLASH, 'off', SONNET, 'ambas', SONNET, true],
    [HAIKU, undefined, PRO, 'ambas', PRO, true],
    [HAIKU, 'off', PRO, 'ambas', PRO, true],
    [SONNET, undefined, HAIKU, 'ambas', HAIKU, true],
    [PRO, undefined, FLASH, 'ambas', FLASH, true],
    [null, undefined, SONNET, 'ambas', SONNET, true],
    // Plan elegido sin clave del proveedor: cae al automático
    [FLASH, undefined, SONNET, 'openrouter', PRO, true],
    [FLASH, 'off', SONNET, 'openrouter', FLASH, false],
    [HAIKU, undefined, PRO, 'anthropic', HAIKU, false],
    [SONNET, 'off', PRO, 'anthropic', SONNET, false],
    // Con la clave del proveedor del plan elegido sí se usa, aunque falte la otra
    [FLASH, undefined, PRO, 'openrouter', PRO, true],
    [HAIKU, undefined, SONNET, 'anthropic', SONNET, true],
    // Plan elegido desconocido (modelo retirado del catálogo): automático
    [FLASH, undefined, 'no-existe', 'ambas', PRO, true],
    [HAIKU, undefined, 'no-existe', 'ambas', HAIKU, false],
  ];
  it.each(casos)('chat %s, COACH_PLAN_PRO=%s, plan %s, claves %s -> %s (forzado: %s)', (chat, off, plan, claves, esperado, forzado) => {
    const r = modeloParaPlan(chat, off, plan, CLAVES[claves]);
    expect(r.modelId).toBe(esperado);
    expect(r.forzado).toBe(forzado);
    // Cuando va forzado siempre es con esfuerzo alto, el tope de salida y el plazo del plan; si no, sin ajustes especiales
    if (forzado) expect(r).toMatchObject(PLAN_PRO);
    else expect(r).toEqual({ modelId: esperado, forzado: false });
  });
  it('sin función de disponibilidad se asume disponible', () => {
    expect(modeloParaPlan(HAIKU, undefined, SONNET).modelId).toBe(SONNET);
  });
});

describe('modeloRespaldoPlan', () => {
  it.each([
    // [usado, chat, claves, esperado]
    [FLASH, FLASH, 'ambas', PRO],
    [HAIKU, HAIKU, 'ambas', PRO],
    [PRO, PRO, 'ambas', FLASH],
    [PRO, PRO, 'anthropic', HAIKU],             // sin OpenRouter queda Haiku como último respaldo
    [PRO, SONNET, 'ambas', SONNET],             // prefiere el modelo del chat si es distinto
    [SONNET, SONNET, 'anthropic', HAIKU],       // salta los que no tienen clave
    [HAIKU, FLASH, 'anthropic', null],          // ni Flash ni Pro tienen clave y Haiku es el usado
    ['x', HAIKU, null, null],
  ] as Array<[string, string, Claves | null, string | null]>)('usado %s, chat %s, claves %s -> %s', (usado, chat, claves, esperado) => {
    expect(modeloRespaldoPlan(usado, chat, claves ? CLAVES[claves] : () => false)).toBe(esperado);
  });
});

describe('columna LlmModelPlan', () => {
  it('detecta el error de columna ausente', () => {
    expect(sinColumnaModeloPlan(new Error('D1_ERROR: no such column: LlmModelPlan'))).toBe(true);
    expect(sinColumnaModeloPlan(new Error('otro fallo'))).toBe(false);
  });
  it('leerModeloPlan devuelve null si falta la columna y relanza otros errores', async () => {
    const db = (err?: Error, val?: any) => ({ prepare: () => ({ bind: () => ({ first: async () => { if (err) throw err; return val; } }) }) }) as any;
    expect(await leerModeloPlan(db(new Error('no such column: LlmModelPlan')), 1)).toBeNull();
    expect(await leerModeloPlan(db(undefined, { LlmModelPlan: PRO }), 1)).toBe(PRO);
    await expect(leerModeloPlan(db(new Error('boom')), 1)).rejects.toThrow('boom');
  });
});

describe('schema updateLlmModel', () => {
  it('exige al menos uno y admite null/auto para el plan', () => {
    expect(updateLlmModel.safeParse({}).success).toBe(false);
    expect(updateLlmModel.safeParse({ modelId: 'a' }).success).toBe(true);
    expect(updateLlmModel.safeParse({ planModelId: null }).success).toBe(true);
    expect(updateLlmModel.safeParse({ planModelId: 'auto' }).success).toBe(true);
  });
});

describe('errores del trabajo y proveedor', () => {
  it('traduce el plazo vencido', () => {
    expect(mensajeErrorJob(new Error('Request was aborted.'))).toMatch(/tardó demasiado/);
    expect(mensajeErrorJob(new Error('otro'))).toBe('otro');
    expect(mensajeErrorJob({})).toBe('Error desconocido');
  });
  it('el proveedor Anthropic pasa input.signal a messages.stream', async () => {
    const stream = vi.fn(() => ({ on: () => {}, finalMessage: async () => ({ content: [], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } }) }));
    vi.resetModules();
    vi.doMock('@anthropic-ai/sdk', () => ({ default: class { messages = { stream }; } }));
    try {
      const { createAnthropicProvider } = await import('../llm/anthropic');
      const ac = new AbortController();
      await createAnthropicProvider('k', HAIKU).runTurn({ system: { stable: 's', volatile: '' }, messages: [], tools: [], maxTokens: 100, signal: ac.signal } as any, () => {});
      expect((stream.mock.calls[0] as any)[1]).toEqual({ signal: ac.signal });
      await createAnthropicProvider('k', HAIKU).runTurn({ system: { stable: 's', volatile: '' }, messages: [], tools: [], maxTokens: 100 } as any, () => {});
      expect((stream.mock.calls[1] as any)[1]).toBeUndefined();
    } finally { vi.doUnmock('@anthropic-ai/sdk'); vi.resetModules(); }
  });
});
