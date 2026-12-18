import { describe, it, expect, vi, afterEach } from 'vitest';
import { asegurarOffline, _reiniciarOffline } from '../composables/useOffline';
import { haptico } from '../native/haptico';
import type { EstadoCola } from '../offline/tipos';

const base = (p: Partial<EstadoCola> = {}): EstadoCola => ({ status: 'idle', pendingCount: 0, conflicts: [], lastSync: null, modo: 'offline', pausaMotivo: null, descartadas: 0, avisoDb: null, ...p });

/** Cola falsa: `iniciar` publica primero lo ya guardado y deja controlar lo posterior */
const colaFalsa = (alIniciar: EstadoCola) => {
  let estado = base();
  let cb: ((e: EstadoCola) => void) | null = null;
  const publicar = (e: EstadoCola) => { estado = e; cb?.(e); };
  const cola: any = {
    modo: 'offline',
    getEstado: () => estado,
    subscribe: (f: (e: EstadoCola) => void) => { cb = f; return () => { cb = null; }; },
    alResolverIds: () => () => {},
    destruir: () => {},
    iniciar: async () => { publicar(alIniciar); },
  };
  return { cola, publicar };
};

describe('háptica de error en la cola offline', () => {
  afterEach(() => { _reiniciarOffline(); vi.restoreAllMocks(); });

  it('lo ya guardado al arrancar (descartes y conflictos viejos) no vibra', async () => {
    const espia = vi.spyOn(haptico, 'error');
    const f = colaFalsa(base({ descartadas: 3, conflicts: [{ id: 'a' } as any] }));
    await asegurarOffline('u-haptico-1', { crear: async () => f.cola, persistencia: async () => {}, disparadores: [] });
    await new Promise((r) => setTimeout(r, 0));
    expect(espia).not.toHaveBeenCalled();
  });

  it('un conflicto nuevo después del arranque sí vibra', async () => {
    const espia = vi.spyOn(haptico, 'error');
    const f = colaFalsa(base({ descartadas: 3 }));
    await asegurarOffline('u-haptico-2', { crear: async () => f.cola, persistencia: async () => {}, disparadores: [] });
    await new Promise((r) => setTimeout(r, 0));
    f.publicar(base({ descartadas: 3, conflicts: [{ id: 'n' } as any] }));
    expect(espia).toHaveBeenCalledTimes(1);
    f.publicar(base({ descartadas: 3, conflicts: [{ id: 'n' } as any] })); // sin cambios
    expect(espia).toHaveBeenCalledTimes(1);
  });
});
