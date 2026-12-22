// Cuándo se vuelve a pedir el plan desde la portada. Sin DOM: el composable se monta con un renderizador mínimo.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRenderer, defineComponent, h, nextTick, ref } from 'vue';

const oyentes = new Set<() => void>();
vi.mock('../composables/useOffline', () => ({
  useOffline: () => ({ alVaciarse: (cb: () => void) => { oyentes.add(cb); return () => { oyentes.delete(cb); }; } }),
}));
const { useRecargaPlan } = await import('../composables/useRecargaPlan');

const nada = () => {};
const nodo = () => ({});
const { createApp } = createRenderer<object, object>({
  patchProp: nada, insert: nada, remove: nada, setText: nada, setElementText: nada,
  createElement: nodo, createText: nodo, createComment: nodo, parentNode: () => null, nextSibling: () => null,
});

describe('useRecargaPlan', () => {
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  beforeEach(() => { oyentes.clear(); doc.visibilityState = 'visible'; vi.stubGlobal('document', doc); });
  afterEach(() => { vi.unstubAllGlobals(); });

  const montar = () => {
    const cargar = vi.fn(async (_nueva?: boolean) => {});
    const hoy = ref('2026-12-22');
    const app = createApp(defineComponent({ setup() { useRecargaPlan(() => hoy.value, cargar); return () => h('div'); } }));
    app.mount({});
    return { cargar, hoy, app };
  };
  const volver = () => doc.dispatchEvent(new Event('visibilitychange'));

  it('pide al montar, al vaciarse la cola, al volver visible y al cambiar de día', async () => {
    const { cargar, hoy, app } = montar();
    expect(cargar.mock.calls).toEqual([[]]);
    oyentes.forEach((cb) => cb());
    expect(cargar).toHaveBeenLastCalledWith(true);
    volver();
    expect(cargar).toHaveBeenCalledTimes(3);
    doc.visibilityState = 'hidden';
    volver();
    expect(cargar).toHaveBeenCalledTimes(3);
    hoy.value = '2026-12-23';
    await nextTick();
    expect(cargar).toHaveBeenCalledTimes(4);
    app.unmount();
  });

  it('al desmontar no deja oyentes', async () => {
    const { cargar, hoy, app } = montar();
    app.unmount();
    cargar.mockClear();
    expect(oyentes.size).toBe(0);
    volver();
    hoy.value = '2026-12-23';
    await nextTick();
    expect(cargar).not.toHaveBeenCalled();
  });
});
