import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { apiFetch, apiFetchRaw, ApiError, setUnauthorizedHandler } from '../services/api';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('apiFetch', () => {
  const handler = vi.fn();

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('token', 'tok');
    handler.mockReset();
    setUnauthorizedHandler(handler);
  });
  afterEach(() => {
    setUnauthorizedHandler(null);
    vi.unstubAllGlobals();
  });

  it('devuelve el JSON y envía el token', async () => {
    const f = vi.fn().mockResolvedValue(json(200, { ok: 1 }));
    vi.stubGlobal('fetch', f);
    expect(await apiFetch('/api/x', { a: 1 })).toEqual({ ok: 1 });
    expect(f.mock.calls[0][1].headers.Authorization).toBe('Bearer tok');
    expect(f.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });

  it('error HTTP: ApiError kind http con el mensaje del servidor', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(400, { message: 'Datos mal' })));
    const e = await apiFetch('/api/x', {}).catch(x => x);
    expect(e).toBeInstanceOf(ApiError);
    expect(e).toBeInstanceOf(Error);
    expect(e.kind).toBe('http');
    expect(e.status).toBe(400);
    expect(e.message).toBe('Datos mal');
    expect(handler).not.toHaveBeenCalled();
  });

  it('401 autenticado: kind auth y llama al manejador', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(401, { message: 'No autorizado' })));
    const e = await apiFetch('/api/x', {}).catch(x => x);
    expect(e.kind).toBe('auth');
    expect(e.status).toBe(401);
    expect(e.message).toBe('No autorizado');
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('401 sin token o con skipAuth no llama al manejador', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => json(401, { message: 'x' })));
    await apiFetch('/api/x', {}, { skipAuth: true }).catch(() => {});
    localStorage.removeItem('token');
    await apiFetch('/api/x', {}).catch(() => {});
    expect(handler).not.toHaveBeenCalled();
  });

  it('fallo de red: kind red y NO llama al manejador de 401', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    const e = await apiFetch('/api/x', {}).catch(x => x);
    expect(e).toBeInstanceOf(ApiError);
    expect(e.kind).toBe('red');
    expect(e.status).toBeNull();
    expect(handler).not.toHaveBeenCalled();
  });

  it('timeout: aborta la petición, kind timeout y sin manejador', async () => {
    vi.stubGlobal('fetch', vi.fn((_u: string, init: RequestInit) => new Promise((_res, rej) => {
      init.signal!.addEventListener('abort', () => rej(init.signal!.reason));
    })));
    const e = await apiFetch('/api/x', {}, { timeoutMs: 20 }).catch(x => x);
    expect(e).toBeInstanceOf(ApiError);
    expect(e.kind).toBe('timeout');
    expect(handler).not.toHaveBeenCalled();
  });

  it('apiFetchRaw: 401 avisa, red lanza ApiError', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json(401, {})));
    const res = await apiFetchRaw('/api/x', {});
    expect(res.status).toBe(401);
    expect(handler).toHaveBeenCalledTimes(1);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('x')));
    await expect(apiFetchRaw('/api/x', {})).rejects.toMatchObject({ kind: 'red' });
    expect(handler).toHaveBeenCalledTimes(1);
  });
});
