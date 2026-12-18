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
