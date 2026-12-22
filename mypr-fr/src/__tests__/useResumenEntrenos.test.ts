import { describe, it, expect, vi, beforeEach } from 'vitest';

const apiFetch = vi.fn();
vi.mock('../services/api', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { useResumenEntrenos, MENSAJE_ERROR_RESUMEN } from '../composables/useResumenEntrenos';

const resumen = (hoy: string) => ({ hoy, desde: '2026-01-01', dias: [], racha: { actual: 0, mejor: 0, minDias: 2 }, prs: { total: 0, ultimos30: 0 }, entrenosMes: 0, entrenosTotal: 1, grupos: [], seriesDistintas: 0 });
// Sin montar un componente: los ganchos de ciclo de vida solo avisan y la lógica de carga no depende de ellos
const montar = () => useResumenEntrenos();

beforeEach(() => {
  apiFetch.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('useResumenEntrenos', () => {
  it('carga el resumen', async () => {
    apiFetch.mockResolvedValue(resumen('2026-12-16'));
    const r = montar();
    await r.cargar();
    expect(r.resumen.value?.hoy).toBe('2026-12-16');
    expect(r.error.value).toBe('');
  });

  it('un fallo no muestra el texto crudo del servidor', async () => {
    apiFetch.mockRejectedValue(new Error('error sql query: D1_ERROR no such column'));
    const r = montar();
    await r.cargar();
    expect(r.error.value).toBe(MENSAJE_ERROR_RESUMEN);
    expect(r.error.value).not.toMatch(/sql/i);
    expect(r.resumen.value).toBeNull();
  });

  it('un refresco fallido conserva los datos buenos', async () => {
    apiFetch.mockResolvedValueOnce(resumen('2026-12-16'));
    const r = montar();
    await r.cargar();
    apiFetch.mockRejectedValueOnce(new Error('error sql query'));
    await r.cargar();
    expect(r.resumen.value?.hoy).toBe('2026-12-16');
    expect(r.error.value).toBe(MENSAJE_ERROR_RESUMEN);
    expect(r.cargando.value).toBe(false);
  });

  it('descarta la respuesta de una petición anterior que llega la última', async () => {
    let soltarVieja!: (v: unknown) => void;
    apiFetch.mockImplementationOnce(() => new Promise((res) => { soltarVieja = res; }));
    apiFetch.mockResolvedValueOnce(resumen('2026-12-17'));
    const r = montar();
    const vieja = r.cargar();
    await r.cargar();
    soltarVieja(resumen('2026-12-16'));
    await vieja;
    expect(r.resumen.value?.hoy).toBe('2026-12-17');
  });
});

describe('Comparar en la instantánea: nada de la otra persona en el dispositivo', () => {
  const conComparar = (hoy: string) => ({ ...resumen(hoy), comparar: { activas: 1, porConfirmar: 1, apodo: 'Marta' } });

  it('resumenParaGuardar quita el apodo y conserva los contadores', async () => {
    const { resumenParaGuardar } = await import('../utils/constancia');
    const g = resumenParaGuardar(conComparar('2026-12-16') as any);
    expect(g.comparar).toEqual({ activas: 1, porConfirmar: 1 });
    expect(JSON.stringify(g)).not.toContain('Marta');
    expect(resumenParaGuardar(resumen('2026-12-16') as any).comparar).toBeUndefined();
  });

  it('en vivo se enseña el apodo, pero se guarda sin él', async () => {
    const guardados: unknown[] = [];
    const cola = { db: { leerSnapshot: async () => null } };
    vi.resetModules();
    vi.doMock('../services/api', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));
    vi.doMock('../composables/useOffline', () => ({ useOffline: () => ({ cola: { value: cola } }) }));
    vi.doMock('../offline/glue', () => ({
      esFalloDeRed: () => false,
      refrescarLectura: async (_c: unknown, fn: () => Promise<{ datos: unknown }>) => { guardados.push((await fn()).datos); },
    }));
    const { useResumenEntrenos: uso } = await import('../composables/useResumenEntrenos');
    apiFetch.mockResolvedValue(conComparar('2026-12-16'));
    const r = uso();
    await r.cargar();
    expect(r.resumen.value?.comparar?.apodo).toBe('Marta');
    expect(JSON.stringify(guardados)).not.toContain('Marta');
    expect((guardados[0] as any).comparar).toEqual({ activas: 1, porConfirmar: 1 });
  });

  it('una copia antigua con apodo se lee sin él', async () => {
    const cola = { db: { leerSnapshot: async () => ({ resumen: conComparar('2026-12-16') }) } };
    vi.resetModules();
    vi.doMock('../services/api', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));
    vi.doMock('../composables/useOffline', () => ({ useOffline: () => ({ cola: { value: cola } }) }));
    vi.doMock('../offline/glue', () => ({ esFalloDeRed: () => true, refrescarLectura: async () => { throw new Error('sin red'); } }));
    const { useResumenEntrenos: uso } = await import('../composables/useResumenEntrenos');
    const r = uso();
    await r.cargar();
    expect(r.resumen.value?.comparar).toEqual({ activas: 1, porConfirmar: 1 });
  });
});
