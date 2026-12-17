import { describe, it, expect } from 'vitest';
import { suscribirConexion } from '../composables/useOnline';

describe('suscribirConexion', () => {
  it('avisa con online/offline y deja de escuchar al cancelar', () => {
    const t = new EventTarget();
    const vistos: boolean[] = [];
    const cancelar = suscribirConexion(t, (v) => vistos.push(v));
    t.dispatchEvent(new Event('offline'));
    t.dispatchEvent(new Event('online'));
    expect(vistos).toEqual([false, true]);
    cancelar();
    t.dispatchEvent(new Event('offline'));
    expect(vistos).toEqual([false, true]);
  });
});
