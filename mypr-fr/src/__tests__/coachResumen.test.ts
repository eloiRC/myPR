import { describe, it, expect, vi, beforeEach } from 'vitest';

const apiFetch = vi.fn();
vi.mock('../services/api', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import {
  pedirResumenEntreno, pedirRevisionSemanal, fechaCorta, rangoSemana, textoProgresion, textoVolumen, textoPr, lineasTexto, tituloSemana, textoDias,
  MENSAJE_ERROR_CARGA, MENSAJE_ERROR_GENERAR, type RespuestaResumen,
} from '../utils/coachResumen';
import { useResumenCoach } from '../composables/useResumenCoach';

const resp = (texto: string | null, extra: Partial<RespuestaResumen<{ x: number }>> = {}): RespuestaResumen<{ x: number }> =>
  ({ tipo: 'entreno', referencia: '1', datos: { x: 1 }, texto, fuente: texto ? 'ia' : null, modelo: null, generadoEn: null, guardado: !!texto, obsoleto: false, ...extra });

beforeEach(() => {
  apiFetch.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('peticiones', () => {
  it('resumen de entreno: ruta, cuerpo y timeout largo', async () => {
    apiFetch.mockResolvedValue({});
    await pedirResumenEntreno(7, { soloLeer: true });
    expect(apiFetch).toHaveBeenCalledWith('/api/coach/resumen-entreno', { entrenoId: 7, soloLeer: true }, { timeoutMs: 90_000 });
  });
  it('revisión semanal: envía la semana y el desplazamiento horario', async () => {
    apiFetch.mockResolvedValue({});
    await pedirRevisionSemanal('actual', { regenerar: true });
    const [ruta, cuerpo] = apiFetch.mock.calls[0];
    expect(ruta).toBe('/api/coach/revision-semanal');
    expect(cuerpo).toMatchObject({ semana: 'actual', regenerar: true });
    expect(Number.isInteger(cuerpo.tzOffsetMin)).toBe(true);
  });
});

describe('formato', () => {
  it('fechas y rangos', () => {
    expect(fechaCorta('2026-12-14')).toBe('14 dic');
    expect(rangoSemana('2026-12-14', '2026-12-20')).toBe('14 – 20 dic');
    expect(rangoSemana('2026-11-30', '2026-12-06')).toBe('30 nov – 6 dic');
    expect(tituloSemana({ lunes: '2026-12-07', domingo: '2026-12-13', enCurso: false })).toBe('Semana pasada · 7 – 13 dic');
    expect(tituloSemana({ lunes: '2026-12-14', domingo: '2026-12-20', enCurso: true })).toBe('Esta semana · 14 – 20 dic');
  });
  it('progresión, volumen y récords', () => {
    expect(textoProgresion({ ejercicioId: 1, nombre: 'Press', tendencia: 'sube', variacionPct: 4.2, semanasEstancado: 0, estancado: false, sesiones: 5 })).toBe('Press: sube +4,2 %');
    expect(textoProgresion({ ejercicioId: 1, nombre: 'Press', tendencia: 'plano', variacionPct: 0, semanasEstancado: 4, estancado: true, sesiones: 5 })).toBe('Press: plano 0 %, estancado 4 semanas');
    expect(textoProgresion({ ejercicioId: 1, nombre: 'Remo', tendencia: 'nuevo', variacionPct: null, semanasEstancado: 0, estancado: false, sesiones: 1 })).toBe('Remo: nuevo');
    const g = { grupoId: 1, nombre: 'Pecho', series: 6, cargaKg: 0, media: 3, deltaPct: 100, estado: 'sobre' as const };
    expect(textoVolumen(g)).toBe('+100 % · media 3');
    expect(textoVolumen({ ...g, media: null, deltaPct: null })).toBe('sin historial');
    expect(textoVolumen({ ...g, deltaPct: -20 })).toBe('-20 % · media 3');
    expect(textoPr({ ejercicioId: 1, ejercicio: 'Press', tipo: 'peso', valor: 62.5, anterior: 60, unidad: 'kg' })).toBe('Press · 62,5 kg (antes 60)');
    expect(textoPr({ ejercicioId: 1, ejercicio: 'Press', tipo: 'e1rm', valor: 70, anterior: 60, unidad: 'kg' })).toContain('1RM estimado');
  });
  it('líneas de texto y días', () => {
    expect(lineasTexto('a\n\n  b  \n')).toEqual(['a', 'b']);
    expect(textoDias({ dias: 1, sesiones: 1, series: 3, cargaKg: 0, objetivo: 2, cumple: false, diasSemanaAnterior: null })).toBe('1 de 2');
  });
});

describe('useResumenCoach', () => {
  it('leer pide solo lo guardado y generar redacta', async () => {
    const pedir = vi.fn()
      .mockResolvedValueOnce(resp(null))
      .mockResolvedValueOnce(resp('Hola'));
    const r = useResumenCoach(pedir);
    await r.leer();
    expect(pedir).toHaveBeenLastCalledWith({ soloLeer: true });
    expect(r.resp.value?.texto).toBeNull();
    await r.generar();
    expect(pedir).toHaveBeenLastCalledWith({});
    expect(r.resp.value?.texto).toBe('Hola');
    expect(r.generando.value).toBe(false);
  });
  it('regenerar manda regenerar', async () => {
    const pedir = vi.fn().mockResolvedValue(resp('x'));
    const r = useResumenCoach(pedir);
    await r.regenerar();
    expect(pedir).toHaveBeenCalledWith({ regenerar: true });
  });
  it('un fallo muestra un mensaje de producto (sin el texto del servidor) y conserva lo que había', async () => {
    const pedir = vi.fn().mockResolvedValueOnce(resp('Bien')).mockRejectedValueOnce(new Error('error sql query: D1_ERROR')).mockRejectedValueOnce(new Error('x'));
    const r = useResumenCoach(pedir);
    await r.leer();
    await r.regenerar();
    expect(r.error.value).toBe(MENSAJE_ERROR_GENERAR);
    expect(r.error.value).not.toMatch(/sql/i);
    expect(r.resp.value?.texto).toBe('Bien');
    await r.leer();
    expect(r.error.value).toBe(MENSAJE_ERROR_CARGA);
    expect(r.cargando.value).toBe(false);
  });
  it('estado de carga y de generación mientras se espera', async () => {
    let resolver!: (v: RespuestaResumen<{ x: number }>) => void;
    const pedir = vi.fn(() => new Promise<RespuestaResumen<{ x: number }>>((res) => { resolver = res; }));
    const r = useResumenCoach(pedir);
    const p = r.generar();
    expect(r.generando.value).toBe(true);
    resolver(resp('Listo'));
    await p;
    expect(r.generando.value).toBe(false);
    expect(r.resp.value?.texto).toBe('Listo');
  });
  it('reiniciar descarta una respuesta que llega tarde', async () => {
    let resolver!: (v: RespuestaResumen<{ x: number }>) => void;
    const pedir = vi.fn(() => new Promise<RespuestaResumen<{ x: number }>>((res) => { resolver = res; }));
    const r = useResumenCoach(pedir);
    const p = r.leer();
    r.reiniciar();
    resolver(resp('vieja'));
    await p;
    expect(r.resp.value).toBeNull();
    expect(r.cargando.value).toBe(false);
  });
  it('sin conexión: aviso neutro «Necesita conexión» (no error) y no se muestra el texto del servidor', async () => {
    const pedir = vi.fn().mockRejectedValue(Object.assign(new Error('Sin conexión con el servidor.'), { kind: 'red' }));
    const r = useResumenCoach(pedir);
    await r.leer();
    expect(r.sinRed.value).toBe(true);
    expect(r.error.value).toMatch(/^Necesita conexión/);
    pedir.mockRejectedValue(new Error('x'));
    await r.leer();
    expect(r.sinRed.value).toBe(false);
  });
  it('anti doble clic: redactar o regenerar con una petición en vuelo no hace otra llamada', async () => {
    let resolver!: (v: RespuestaResumen<{ x: number }>) => void;
    const pedir = vi.fn(() => new Promise<RespuestaResumen<{ x: number }>>((res) => { resolver = res; }));
    const r = useResumenCoach(pedir);
    const p = r.generar();
    await r.generar();
    await r.regenerar();
    expect(pedir).toHaveBeenCalledTimes(1);
    resolver(resp('ok'));
    await p;
  });
});
