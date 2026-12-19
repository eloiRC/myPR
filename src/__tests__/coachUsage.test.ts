import { describe, it, expect, beforeEach, vi } from 'vitest';
import { app } from '../index';
import { crearD1 } from './helpers/d1Fake';
import { esquemaCon0017 } from './helpers/esquema';
import { generateJWT } from '../jwt';
import { costeUsd, EUR_POR_USD, usdAEur } from '../llm/cost';
import { findModel } from '../llm/models';
import { medirProveedor, registrarUso, leerUso, inicioVentana } from '../coachUsage';
import type { LlmProvider } from '../llm/types';

const ts = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const AHORA = ts('2026-12-16T12:00:00Z');
let db: any;

beforeEach(() => {
  db = crearD1(esquemaCon0017());
});

describe('costeUsd', () => {
  it('aplica entrada, salida, lectura (10 %) y escritura (125 %) de caché', () => {
    const m = { inputPrice: 2, outputPrice: 10 };
    const u = { inputTokens: 1_000_000, outputTokens: 1_000_000, cacheReadTokens: 1_000_000, cacheWriteTokens: 1_000_000 };
    expect(costeUsd(m, u)).toBeCloseTo(2 + 10 + 0.2 + 2.5, 10);
  });
  it('tarifa de lectura de caché propia del modelo (Sonnet 0,10, Haiku 0,01) y 10 % por defecto', () => {
    const u = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 1_000_000, cacheWriteTokens: 0 };
    expect(costeUsd(findModel('claude-sonnet-5-5')!, u)).toBeCloseTo(0.1, 10);
    expect(costeUsd(findModel('claude-haiku-5-5')!, u)).toBeCloseTo(0.01, 10);
    expect(costeUsd({ inputPrice: 2, outputPrice: 10 }, u)).toBeCloseTo(0.2, 10);
    expect(costeUsd(findModel('deepseek-v4-pro')!, u)).toBeCloseTo(0.022, 10);
    expect(costeUsd(findModel('claude-sonnet-5-5')!, { ...u, cacheReadTokens: 0, cacheWriteTokens: 1_000_000 })).toBeCloseTo(2.5, 10);
  });
  it('con el catálogo real y sin uso es 0', () => {
    expect(costeUsd(findModel('claude-haiku-5-5')!, { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 })).toBe(0);
  });
  it('euros con la constante única', () => {
    expect(usdAEur(10)).toBeCloseTo(10 * EUR_POR_USD, 10);
    expect(EUR_POR_USD).toBe(0.86);
  });
});

describe('medirProveedor', () => {
  const turno = (n: number) => ({ text: '', toolCalls: [], stopReason: 'end' as const, usage: { inputTokens: n, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 }, assistant: { role: 'assistant' as const, text: '', toolCalls: [] } });
  it('suma las vueltas y cuenta las llamadas, también si una falla', async () => {
    let i = 0;
    const p: LlmProvider = { name: 'anthropic', model: 'm', async runTurn() { if (++i === 3) throw new Error('boom'); return turno(i * 10); } };
    const { provider, total } = medirProveedor(p);
    await provider.runTurn({} as any, () => {});
    await provider.runTurn({} as any, () => {});
    await expect(provider.runTurn({} as any, () => {})).rejects.toThrow('boom');
    expect(total().calls).toBe(2);
    expect(total().usage.inputTokens).toBe(30);
    expect(provider.model).toBe('m');
  });
});

describe('registrarUso', () => {
  const uso = { inputTokens: 1000, outputTokens: 500, cacheReadTokens: 2000, cacheWriteTokens: 0 };
  it('inserta una fila con coste USD y EUR estimados', async () => {
    await registrarUso(db, { userId: 1, requestId: 'r1', modelId: 'claude-sonnet-5-5', provider: 'openrouter', usage: uso, calls: 3, mode: 'entrevista', nowSec: AHORA });
    const f = await db.prepare('SELECT * FROM CoachUsage').first();
    const usd = costeUsd(findModel('claude-sonnet-5-5')!, uso);
    expect(f).toMatchObject({ UserId: 1, RequestId: 'r1', ModelId: 'claude-sonnet-5-5', Calls: 3, Mode: 'entrevista', InputTokens: 1000, CacheReadTokens: 2000, CreatedAt: AHORA });
    expect(f.CostUsd).toBeCloseTo(usd, 10);
    expect(f.CostEur).toBeCloseTo(usd * EUR_POR_USD, 10);
  });
  it('no inserta si no hubo tokens', async () => {
    await registrarUso(db, { userId: 1, modelId: 'x', provider: 'p', usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }, calls: 1, nowSec: AHORA });
    expect((await db.prepare('SELECT COUNT(*) n FROM CoachUsage').first()).n).toBe(0);
  });
  it('nunca lanza si la base de datos falla', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const roto = { prepare: () => { throw new Error('sin tabla'); } } as any;
    await expect(registrarUso(roto, { userId: 1, modelId: 'x', provider: 'p', usage: uso, calls: 1, nowSec: AHORA })).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('leerUso', () => {
  it('agrupa por mes y modelo, filtra por usuario y por ventana', async () => {
    const u = { inputTokens: 1_000_000, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
    const reg = (userId: number, modelId: string, iso: string) => registrarUso(db, { userId, modelId, provider: 'p', usage: u, calls: 1, nowSec: ts(iso) });
    await reg(1, 'claude-sonnet-5-5', '2026-12-10T10:00:00Z');
    await reg(1, 'claude-sonnet-5-5', '2026-12-11T10:00:00Z');
    await reg(1, 'claude-haiku-5-5', '2026-11-30T23:00:00Z');
    await reg(1, 'claude-sonnet-5-5', '2025-01-01T00:00:00Z'); // fuera de ventana
    await reg(2, 'claude-sonnet-5-5', '2026-12-12T10:00:00Z'); // otro usuario
    const r = await leerUso(db, 1, 2, AHORA);
    expect(r.meses.map(m => m.mes)).toEqual(['2026-12', '2026-11']);
    expect(r.meses[0]).toMatchObject({ consultas: 2, tokens: 2_000_000 });
    expect(r.meses[0].costeUsd).toBeCloseTo(4, 10);
    expect(r.meses[0].costeEur).toBeCloseTo(4 * EUR_POR_USD, 10);
    expect(r.total.consultas).toBe(3);
    expect(inicioVentana(AHORA, 1)).toBe(ts('2026-12-01T00:00:00Z'));
  });
});

describe('GET /api/coach/usage', () => {
  const llamar = async (userId: number | null, qs = '', coach = '1,2') => {
    const token = userId ? await generateJWT({ email: 'x@y.com', UserId: userId }, 'secreto-de-pruebas') : '';
    const res = await app.fetch(new Request(`https://mypr.test/api/coach/usage${qs}`, { headers: { Authorization: `Bearer ${token}` } }),
      { DB: db, jwt_secret: 'secreto-de-pruebas', COACH_USER_IDS: coach } as any);
    return { status: res.status, body: await res.json().catch(() => null) as any };
  };
  it('exige autenticación y permiso de coach', async () => {
    expect((await llamar(null)).status).toBe(401);
    expect((await llamar(1, '', '2')).status).toBe(403);
  });
  it('valida meses', async () => {
    expect((await llamar(1, '?meses=0')).status).toBe(400);
    expect((await llamar(1, '?meses=abc')).status).toBe(400);
  });
  it('devuelve solo las filas del usuario autenticado', async () => {
    const now = Math.floor(Date.now() / 1000);
    const u = { inputTokens: 1000, outputTokens: 1000, cacheReadTokens: 0, cacheWriteTokens: 0 };
    await registrarUso(db, { userId: 1, modelId: 'claude-sonnet-5-5', provider: 'openrouter', usage: u, calls: 2, nowSec: now });
    await registrarUso(db, { userId: 2, modelId: 'claude-sonnet-5-5', provider: 'openrouter', usage: { ...u, inputTokens: 5_000_000 }, calls: 1, nowSec: now });
    const a = await llamar(1);
    expect(a.status).toBe(200);
    expect(a.body.total.consultas).toBe(1);
    expect(a.body.total.tokens).toBe(2000);
    expect(a.body.meses[0].modelos[0]).toMatchObject({ modelId: 'claude-sonnet-5-5', llamadas: 2 });
    expect(a.body.total.costeEur).toBeCloseTo(a.body.total.costeUsd * EUR_POR_USD, 10);
    const b = await llamar(2);
    expect(b.body.total.tokens).toBe(5_001_000);
  });
});

describe('idempotencia por RequestId', () => {
  const uso = { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 };
  const n = async () => (await db.prepare('SELECT COUNT(*) n FROM CoachUsage').first()).n;
  it('el mismo (UserId, RequestId) no se registra dos veces, pero otro usuario sí', async () => {
    const r = { modelId: 'claude-sonnet-5-5', provider: 'p', usage: uso, calls: 1, nowSec: AHORA };
    await registrarUso(db, { ...r, userId: 1, requestId: 'dup' });
    await registrarUso(db, { ...r, userId: 1, requestId: 'dup' });
    expect(await n()).toBe(1);
    await registrarUso(db, { ...r, userId: 2, requestId: 'dup' });
    expect(await n()).toBe(2);
  });
  it('RequestId NULL no se deduplica', async () => {
    const r = { userId: 1, requestId: null, modelId: 'claude-sonnet-5-5', provider: 'p', usage: uso, calls: 1, nowSec: AHORA };
    await registrarUso(db, r); await registrarUso(db, r);
    expect(await n()).toBe(2);
  });
});

describe('coste real de OpenRouter', () => {
  const u0 = { inputTokens: 100, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0 };
  it('mapOpenAiUsage lee usage.cost solo si es número finito >= 0', async () => {
    const { mapOpenAiUsage } = await import('../llm/openaiConvert');
    expect(mapOpenAiUsage({ prompt_tokens: 1, completion_tokens: 1, cost: 0.0123 }).costeRealUsd).toBe(0.0123);
    expect(mapOpenAiUsage({ prompt_tokens: 1, cost: 0 }).costeRealUsd).toBe(0);
    for (const mal of [-1, NaN, Infinity, '0.1', null, undefined]) expect(mapOpenAiUsage({ prompt_tokens: 1, cost: mal }).costeRealUsd).toBeUndefined();
  });
  it('addUsage suma el real, y lo marca parcial si falta en algún turno', async () => {
    const { addUsage, EMPTY_USAGE, costeRealFiable } = await import('../llm/types');
    const a = addUsage(addUsage(EMPTY_USAGE, { ...u0, costeRealUsd: 0.01 }), { ...u0, costeRealUsd: 0.02 });
    expect(a.costeRealUsd).toBeCloseTo(0.03, 10);
    expect(costeRealFiable(a)).toBe(true);
    const p = addUsage(a, u0);
    expect(costeRealFiable(p)).toBe(false);
    expect(costeRealFiable(addUsage(addUsage(EMPTY_USAGE, u0), { ...u0, costeRealUsd: 0.5 }))).toBe(false);
    expect(addUsage(addUsage(EMPTY_USAGE, u0), u0).costeRealUsd).toBeUndefined();
  });
  it('registrarUso guarda el real con CostReal=1, o la estimación con 0', async () => {
    await registrarUso(db, { userId: 1, requestId: 'a', modelId: 'claude-sonnet-5-5', provider: 'openrouter', usage: { ...u0, costeRealUsd: 0.5 }, calls: 1, nowSec: AHORA });
    await registrarUso(db, { userId: 1, requestId: 'b', modelId: 'claude-sonnet-5-5', provider: 'openrouter', usage: u0, calls: 1, nowSec: AHORA });
    await registrarUso(db, { userId: 1, requestId: 'c', modelId: 'claude-sonnet-5-5', provider: 'openrouter', usage: { ...u0, costeRealUsd: 0.5, costeRealParcial: true }, calls: 2, nowSec: AHORA });
    const f = await db.prepare('SELECT RequestId, CostUsd, CostEur, CostReal FROM CoachUsage ORDER BY RequestId').all();
    const [a, b, c] = f.results;
    expect(a).toMatchObject({ CostUsd: 0.5, CostReal: 1 });
    expect(a.CostEur).toBeCloseTo(0.5 * EUR_POR_USD, 10);
    expect(b.CostReal).toBe(0);
    expect(c.CostReal).toBe(0);
    expect(c.CostUsd).toBeCloseTo(b.CostUsd, 10);
  });
  it('leerUso: costeReal solo si todas las filas del grupo son reales', async () => {
    const r = (id: string, modelId: string, real?: number) => registrarUso(db, { userId: 1, requestId: id, modelId, provider: 'p', usage: { ...u0, ...(real === undefined ? {} : { costeRealUsd: real }) }, calls: 1, nowSec: AHORA });
    await r('1', 'claude-sonnet-5-5', 0.1); await r('2', 'claude-sonnet-5-5', 0.2);
    await r('3', 'deepseek-v4.1-flash', 0.1); await r('4', 'deepseek-v4.1-flash');
    await r('5', 'claude-haiku-5-5');
    const res = await leerUso(db, 1, 1, AHORA);
    const por = Object.fromEntries(res.meses[0].modelos.map(m => [m.modelId, m.costeReal]));
    expect(por).toEqual({ 'claude-sonnet-5-5': true, 'deepseek-v4.1-flash': false, 'claude-haiku-5-5': false });
    expect(res.meses[0].costeReal).toBe(false);
    expect(res.total.costeReal).toBe(false);
  });
});
