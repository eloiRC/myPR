import { describe, it, expect, vi } from 'vitest';
import { calentarChat, debeCalentar, WARMUP_TTL_MS } from '../utils/chatWarmup';

const almacenDe = (init: Record<string, string> = {}) => {
  const m = { ...init };
  return { getItem: (k: string) => m[k] ?? null, setItem: (k: string, v: string) => { m[k] = v; }, m };
};

describe('precalentamiento del chat', () => {
  it('primera vez o caducado: sí; reciente: no', () => {
    expect(debeCalentar(1000, null)).toBe(true);
    expect(debeCalentar(1000 + WARMUP_TTL_MS, 1000)).toBe(true);
    expect(debeCalentar(1000 + WARMUP_TTL_MS - 1, 1000)).toBe(false);
    expect(debeCalentar(500, 1000)).toBe(true);
  });
  it('lanza un GET ligero a /api/coach/warmup una sola vez por sesión', () => {
    const p = vi.fn().mockResolvedValue({ ok: true });
    const a = almacenDe();
    expect(calentarChat(p, a, 10_000)).toBe(true);
    expect(p).toHaveBeenCalledWith('/api/coach/warmup', undefined, expect.objectContaining({ method: 'GET' }));
    expect(calentarChat(p, a, 20_000)).toBe(false);
    expect(p).toHaveBeenCalledTimes(1);
  });
  it('tolera fallos de red, de almacenamiento y excepciones síncronas', async () => {
    const mala = vi.fn().mockRejectedValue(new Error('403'));
    expect(calentarChat(mala, almacenDe(), 1)).toBe(true);
    const lanza = vi.fn(() => { throw new Error('boom'); });
    expect(() => calentarChat(lanza as any, null, 1)).not.toThrow();
    const roto = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('y'); } };
    expect(() => calentarChat(mala, roto, 1)).not.toThrow();
    await Promise.resolve();
  });
});
