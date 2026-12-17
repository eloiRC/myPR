import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { setActivePinia, createPinia } from 'pinia';
import { apiFetch, setTokenRenovadoHandler } from '../services/api';
import { useAuthStore } from '../stores/auth';

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

// JWT de pega con la forma que lee el store (payload con UserId y exp)
const jwt = (exp = Math.floor(Date.now() / 1000) + 3600) => `h.${btoa(JSON.stringify({ email: 'a@b.com', UserId: 1, exp }))}.s`;

describe('cabeceras y renovación de token en apiFetch', () => {
  beforeEach(() => { localStorage.clear(); localStorage.setItem('token', 'viejo'); });
  afterEach(() => { setTokenRenovadoHandler(null); vi.unstubAllGlobals(); });

  it('envía X-Cliente: web', async () => {
    const f = vi.fn().mockResolvedValue(json(200, {}));
    vi.stubGlobal('fetch', f);
    await apiFetch('/api/x', {});
    expect(f.mock.calls[0][1].headers['X-Cliente']).toBe('web');
  });

  it('guarda el token de X-Token-Renovado en localStorage', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(200, {}, { 'X-Token-Renovado': 'nuevo' })));
    await apiFetch('/api/x', {});
    expect(localStorage.getItem('token')).toBe('nuevo');
  });

  it('usa el manejador registrado (store) si existe', async () => {
    const h = vi.fn();
    setTokenRenovadoHandler(h);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(200, {}, { 'X-Token-Renovado': 'nuevo' })));
    await apiFetch('/api/x', {});
    expect(h).toHaveBeenCalledWith('nuevo');
  });

  it('no resucita una sesión cerrada mientras volaba la petición', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => {
      localStorage.removeItem('token');
      return json(200, {}, { 'X-Token-Renovado': 'nuevo' });
    }));
    await apiFetch('/api/x', {});
    expect(localStorage.getItem('token')).toBeNull();
  });

  it('sin renovación no toca el token', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(200, {})));
    await apiFetch('/api/x', {});
    expect(localStorage.getItem('token')).toBe('viejo');
  });
});

describe('store de auth', () => {
  beforeEach(() => { localStorage.clear(); setActivePinia(createPinia()); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('login y registro usan /api/auth/* con X-Cliente', async () => {
    const f = vi.fn().mockImplementation(async () => json(200, { token: jwt() }));
    vi.stubGlobal('fetch', f);
    const auth = useAuthStore();
    await auth.login({ email: 'a@b.com', password: 'x' });
    await auth.register({ email: 'a@b.com', password: 'x' });
    expect(f.mock.calls[0][0]).toMatch(/\/api\/auth\/login$/);
    expect(f.mock.calls[1][0]).toMatch(/\/api\/auth\/signup$/);
    expect(f.mock.calls[0][1].headers['X-Cliente']).toBe('web');
    expect(auth.isAuthenticated).toBe(true);
  });

  it('login: el 401 y el 429 dan mensajes en español', async () => {
    const auth = useAuthStore();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('invalid credentials', { status: 401 })));
    await expect(auth.login({ email: 'a', password: 'b' })).rejects.toThrow('Email o contraseña incorrectos.');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Demasiados intentos. Espera unos minutos antes de volver a probar.', { status: 429 })));
    await expect(auth.login({ email: 'a', password: 'b' })).rejects.toThrow('Demasiados intentos');
  });

  it('logout avisa al servidor sin bloquear aunque falle', async () => {
    const f = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', f);
    const auth = useAuthStore();
    auth.setSession(jwt());
    auth.logout();
    expect(auth.token).toBeNull();
    expect(localStorage.getItem('token')).toBeNull();
    expect(f.mock.calls[0][0]).toMatch(/\/api\/auth\/logout$/);
    expect(f.mock.calls[0][1].headers.Authorization).toMatch(/^Bearer /);
    await Promise.resolve();
  });

  it('logout sin avisar (401) no llama al servidor', () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    const auth = useAuthStore();
    auth.setSession(jwt());
    auth.logout({ avisarServidor: false });
    expect(f).not.toHaveBeenCalled();
  });

  it('cerrarSesionEnTodos: llama a logoutAll y cierra la sesión local; si falla la red, no cierra', async () => {
    const auth = useAuthStore();
    auth.setSession(jwt());
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(auth.cerrarSesionEnTodos()).rejects.toThrow();
    expect(auth.token).not.toBeNull();

    const f = vi.fn().mockResolvedValue(json(200, { message: 'logout all' }));
    vi.stubGlobal('fetch', f);
    await auth.cerrarSesionEnTodos();
    expect(f.mock.calls[0][0]).toMatch(/\/api\/auth\/logoutAll$/);
    expect(auth.token).toBeNull();
    expect(f).toHaveBeenCalledTimes(1);
  });
});
