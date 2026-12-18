import { describe, it, expect, vi, beforeEach } from 'vitest';
import { setActivePinia, createPinia } from 'pinia';
import { avisoDescansoWeb, alLimpiarUsuario, limpiarUsuarioNativo } from '../native/descanso';
import { useAuthStore } from '../stores/auth';

describe('limpieza del lado nativo al cerrar sesión', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('logout (manual, caducidad por 401 o «cerrar en todos») limpia widget y notificación', () => {
    const espia = vi.spyOn(avisoDescansoWeb, 'limpiarUsuario');
    const auth = useAuthStore();
    auth.logout({ avisarServidor: false });
    expect(espia).toHaveBeenCalledTimes(1);
  });

  it('avisa a quien guarda estado en memoria y un fallo suyo no impide el cierre', () => {
    const f = vi.fn();
    const quitar = alLimpiarUsuario(() => { throw new Error('x'); });
    const quitar2 = alLimpiarUsuario(f);
    const espia = vi.spyOn(avisoDescansoWeb, 'limpiarUsuario');
    expect(() => limpiarUsuarioNativo()).not.toThrow();
    expect(f).toHaveBeenCalledTimes(1);
    expect(espia).toHaveBeenCalledTimes(1);
    quitar(); quitar2();
  });

  it('si el plugin falla, el cierre de sesión sigue', () => {
    vi.spyOn(avisoDescansoWeb, 'limpiarUsuario').mockRejectedValue(new Error('x'));
    const auth = useAuthStore();
    expect(() => auth.logout({ avisarServidor: false })).not.toThrow();
    expect(auth.token).toBeNull();
  });
});
