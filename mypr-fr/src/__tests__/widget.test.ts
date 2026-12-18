import { describe, it, expect, vi } from 'vitest';
import { crearAjustesWidget, normalizarAjustes, CLAVE_OCULTAR_PESOS, type DepsWidget, type PluginWidget } from '../native/widget';

const montar = (o: { guardado?: string | null; nativo?: unknown; sinPlugin?: boolean } = {}) => {
  const almacen = new Map<string, string>();
  if (o.guardado != null) almacen.set(CLAVE_OCULTAR_PESOS, o.guardado);
  const plugin = {
    configurar: vi.fn().mockResolvedValue({}),
    ajustes: vi.fn().mockResolvedValue(o.nativo ?? { ocultarPesos: false }),
  } satisfies PluginWidget;
  const deps: DepsWidget = {
    plugin: o.sinPlugin ? null : plugin,
    leer: () => almacen.get(CLAVE_OCULTAR_PESOS) ?? null,
    guardar: (v) => { almacen.set(CLAVE_OCULTAR_PESOS, v); },
  };
  return { a: crearAjustesWidget(deps), plugin, almacen };
};

describe('ajustes del widget', () => {
  it('por defecto no oculta los pesos', () => {
    expect(montar().a.ocultarPesos.value).toBe(false);
  });

  it('en la web no hay plugin: nativo=false y no falla al cambiar', async () => {
    const { a } = montar({ sinPlugin: true });
    expect(a.nativo).toBe(false);
    await a.setOcultarPesos(true);
    expect(a.ocultarPesos.value).toBe(true);
  });

  it('setOcultarPesos guarda en local y lo manda al plugin', async () => {
    const { a, plugin, almacen } = montar();
    await a.setOcultarPesos(true);
    expect(a.ocultarPesos.value).toBe(true);
    expect(almacen.get(CLAVE_OCULTAR_PESOS)).toBe('1');
    expect(plugin.configurar).toHaveBeenCalledWith({ ocultarPesos: true });
    await a.setOcultarPesos(false);
    expect(almacen.get(CLAVE_OCULTAR_PESOS)).toBe('0');
  });

  it('el valor nativo manda sobre el local al sincronizar', async () => {
    const { a, almacen } = montar({ guardado: '0', nativo: { ocultarPesos: true } });
    await a.sincronizar();
    expect(a.ocultarPesos.value).toBe(true);
    expect(almacen.get(CLAVE_OCULTAR_PESOS)).toBe('1');
  });

  it('una respuesta inválida del plugin no cambia nada', async () => {
    const { a } = montar({ guardado: '1', nativo: { basura: 1 } });
    await a.sincronizar();
    expect(a.ocultarPesos.value).toBe(true);
  });

  it('si el plugin falla al configurar, el ajuste local se conserva y no lanza', async () => {
    const { a, plugin } = montar();
    plugin.configurar.mockRejectedValueOnce(new Error('x'));
    await expect(a.setOcultarPesos(true)).resolves.toBeUndefined();
    expect(a.ocultarPesos.value).toBe(true);
  });

  it('normalizarAjustes', () => {
    expect(normalizarAjustes({ ocultarPesos: true })).toBe(true);
    expect(normalizarAjustes({ ocultarPesos: 'si' })).toBeNull();
    expect(normalizarAjustes(null)).toBeNull();
  });
});
