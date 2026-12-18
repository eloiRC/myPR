import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ref, nextTick } from 'vue';
import { crearIndicadorDiferido } from '../composables/useOffline';
import type { Indicador } from '../offline/glue';

const ind = (tipo: Indicador['tipo'], extra: Partial<Indicador> = {}): Indicador =>
  ({ tipo, texto: tipo, conflictos: 0, reintentable: false, soloLinea: false, descartadas: 0, ...extra });

describe('indicador diferido', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('un envío rápido no asoma', async () => {
    const f = ref(ind('oculto'));
    const v = crearIndicadorDiferido(f, () => false, 5000);
    f.value = ind('sincronizando'); await nextTick();
    vi.advanceTimersByTime(3000);
    f.value = ind('oculto'); await nextTick();
    expect(v.value.tipo).toBe('oculto');
    vi.advanceTimersByTime(10_000);
    expect(v.value.tipo).toBe('oculto'); // ningún temporizador viejo lo resucita
  });

  it('uno lento aparece a los 5 s aunque la cola emita sin parar (la espera no se reinicia)', async () => {
    const f = ref(ind('oculto'));
    const v = crearIndicadorDiferido(f, () => false, 5000);
    f.value = ind('sincronizando'); await nextTick();
    for (let i = 0; i < 4; i++) {
      vi.advanceTimersByTime(1500);
      f.value = ind('pendiente', { texto: `${i}` }); await nextTick();
    }
    expect(v.value.tipo).toBe('pendiente');
    expect(v.value.texto).toBe('3'); // y sigue el texto más reciente
  });

  it('sin red o con conflicto durante la espera: se ve al instante', async () => {
    const f = ref(ind('oculto')); let offline = false;
    const v = crearIndicadorDiferido(f, () => offline, 5000);
    f.value = ind('sincronizando'); await nextTick();
    offline = true; f.value = ind('pendiente', { texto: 'Sin conexión · 1 cambio sin enviar' }); await nextTick();
    expect(v.value.texto).toMatch(/Sin conexión/);
    offline = false; f.value = ind('conflicto', { conflictos: 1 }); await nextTick();
    expect(v.value.tipo).toBe('conflicto');
    f.value = ind('oculto'); await nextTick();
    vi.advanceTimersByTime(10_000);
    expect(v.value.tipo).toBe('oculto');
  });

  it('los avisos secundarios no esperan', async () => {
    const f = ref(ind('oculto'));
    const v = crearIndicadorDiferido(f, () => false, 5000);
    f.value = ind('sincronizando', { descartadas: 2 }); await nextTick();
    expect(v.value.tipo).toBe('oculto');
    expect(v.value.descartadas).toBe(2);
  });
});
