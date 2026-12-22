import { describe, it, expect, vi, beforeEach } from 'vitest';
import { effectScope, nextTick, ref } from 'vue';
import type { SeleccionRango } from '../utils/rango';
import { respuestaEjemplo } from './fixtures/estadisticas';
import { claveCache, guardarCopia } from '../utils/estadisticas';

const pedir = vi.fn();
const pedirRec = vi.fn();
vi.mock('../services/estadisticas', () => ({ pedirEstadisticas: (p: unknown) => pedir(p), pedirRecords: (t: number) => pedirRec(t) }));
vi.mock('../composables/useOffline', () => ({ useOffline: () => ({ alVaciarse: () => () => {} }) }));

import { useEstadisticas, useHoy, msHastaMedianoche } from '../composables/useEstadisticas';

const HOY = '2026-12-21';
const resp30 = respuestaEjemplo('2026-11-22', HOY);
const resp90 = respuestaEjemplo('2026-09-23', HOY);
const diferido = <T>() => { let ok!: (v: T) => void; let ko!: (e: unknown) => void; const p = new Promise<T>((a, b) => { ok = a; ko = b; }); return { p, ok, ko }; };
const errorRed = Object.assign(new Error('red'), { kind: 'red', status: null });
const asentar = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); await nextTick(); };

function montar(inicial: SeleccionRango = { preset: '30d' }) {
  const seleccion = ref<SeleccionRango>(inicial);
  const hoy = ref(HOY);
  const scope = effectScope();
  const e = scope.run(() => useEstadisticas(seleccion, hoy))!;
  return { seleccion, hoy, e, scope };
}

beforeEach(() => {
  pedir.mockReset(); pedirRec.mockReset();
  localStorage.clear();
  localStorage.setItem('userId', '7');
});

describe('useEstadisticas', () => {
  it('pide el rango, lo enseña y guarda la copia', async () => {
    pedir.mockResolvedValue(resp30);
    const { e } = montar();
    expect(e.refrescando.value).toBe(true);
    await asentar();
    expect(pedir).toHaveBeenCalledWith({ desde: '2026-11-22', hasta: HOY, tzOffsetMin: expect.any(Number) });
    expect(e.datos.value?.totales.sesiones).toBe(resp30.totales.sesiones);
    expect(e.actuales.value).toBe(true);
    expect(e.refrescando.value).toBe(false);
    expect(localStorage.getItem(claveCache('7', '30d'))).toBeTruthy();
  });

  it('«todo» envía desde nulo', async () => {
    pedir.mockResolvedValue(resp30);
    montar({ preset: 'todo' });
    await asentar();
    expect(pedir).toHaveBeenCalledWith(expect.objectContaining({ desde: null, hasta: HOY }));
  });

  it('enseña la copia al instante y la sustituye al llegar la respuesta', async () => {
    guardarCopia('7', '30d', resp30, 5000, localStorage);
    const d = diferido<unknown>();
    pedir.mockReturnValue(d.p);
    const { e } = montar();
    expect(e.datos.value).not.toBeNull();
    expect(e.copiaDe.value).toBe(5000);
    d.ok(resp90);
    await asentar();
    expect(e.copiaDe.value).toBeNull();
    expect(e.datos.value?.rango.desde).toBe('2026-09-23');
  });

  it('ignora las respuestas atrasadas', async () => {
    const lenta = diferido<unknown>();
    const rapida = diferido<unknown>();
    pedir.mockReturnValueOnce(lenta.p).mockReturnValueOnce(rapida.p);
    const { e, seleccion } = montar();
    seleccion.value = { preset: '90d' };
    await nextTick();
    rapida.ok(resp90);
    await asentar();
    lenta.ok(resp30);
    await asentar();
    expect(e.datos.value?.rango.desde).toBe('2026-09-23');
    expect(e.datosClave.value).toBe('90d');
    expect(localStorage.getItem(claveCache('7', '30d'))).toBeNull();
  });

  it('mantiene lo anterior (no «actuales») mientras llega el rango nuevo', async () => {
    pedir.mockResolvedValueOnce(resp30);
    const { e, seleccion } = montar();
    await asentar();
    const d = diferido<unknown>();
    pedir.mockReturnValueOnce(d.p);
    seleccion.value = { preset: '90d' };
    await nextTick();
    expect(e.datos.value).not.toBeNull();
    expect(e.actuales.value).toBe(false);
    expect(e.refrescando.value).toBe(true);
    d.ok(resp90);
    await asentar();
    expect(e.actuales.value).toBe(true);
  });

  it('no guarda ni enseña una respuesta que llega tras cerrar sesión', async () => {
    const d = diferido<unknown>();
    pedir.mockReturnValue(d.p);
    const { e } = montar();
    localStorage.removeItem('userId'); // logout
    d.ok(resp30);
    await asentar();
    expect(e.datos.value).toBeNull();
    expect(localStorage.length).toBe(0);
  });

  it('no guarda si cambia el usuario mientras vuela', async () => {
    const d = diferido<unknown>();
    pedir.mockReturnValue(d.p);
    const { e } = montar();
    localStorage.setItem('userId', '8');
    d.ok(resp30);
    await asentar();
    expect(e.datos.value).toBeNull();
    expect(localStorage.getItem(claveCache('7', '30d'))).toBeNull();
    expect(localStorage.getItem(claveCache('8', '30d'))).toBeNull();
  });

  it('sin red y con copia: conserva los datos y no marca error', async () => {
    guardarCopia('7', '30d', resp30, 5000, localStorage);
    pedir.mockRejectedValue(errorRed);
    const { e } = montar();
    await asentar();
    expect(e.datos.value).not.toBeNull();
    expect(e.problema.value).toBeNull();
    expect(e.copiaDe.value).toBe(5000);
  });

  it('sin red y sin copia: «sinCopia» y ofrece los rangos guardados', async () => {
    guardarCopia('7', '90d', resp90, 5000, localStorage);
    pedir.mockRejectedValue(errorRed);
    const { e } = montar();
    await asentar();
    expect(e.datos.value).toBeNull();
    expect(e.problema.value).toBe('sinCopia');
    expect(e.guardados.value.map((g) => g.clave)).toEqual(['90d']);
  });

  it('404 del Worker: «noDisponible», no error', async () => {
    pedir.mockRejectedValue(Object.assign(new Error('404 Not Found'), { kind: 'http', status: 404 }));
    const { e } = montar();
    await asentar();
    expect(e.problema.value).toBe('noDisponible');
    expect(e.datos.value).toBeNull();
  });

  it('error del servidor o respuesta inválida: «error»', async () => {
    pedir.mockRejectedValueOnce(Object.assign(new Error('boom'), { kind: 'http', status: 500 }));
    const { e } = montar();
    await asentar();
    expect(e.problema.value).toBe('error');
    pedir.mockResolvedValueOnce({ v: 1 });
    await e.cargar();
    expect(e.problema.value).toBe('error');
    expect(localStorage.length).toBe(1); // solo userId
  });

  it('cambiar `hoy` vuelve a pedir el rango', async () => {
    pedir.mockResolvedValue(resp30);
    const { hoy } = montar();
    await asentar();
    hoy.value = '2026-12-22';
    await asentar();
    expect(pedir).toHaveBeenCalledTimes(2);
    expect(pedir).toHaveBeenLastCalledWith(expect.objectContaining({ hasta: '2026-12-22', desde: '2026-11-23' }));
  });

  it('«Siempre»: pide una vez, y las respuestas atrasadas o tras logout se ignoran', async () => {
    pedir.mockResolvedValue(resp30);
    const { e } = montar();
    const d = diferido<unknown>();
    pedirRec.mockReturnValueOnce(d.p);
    const p = e.cargarSiempre();
    expect(e.siempre.value.estado).toBe('cargando');
    localStorage.removeItem('userId');
    d.ok({ v: 1, records: [{ ejercicioId: 1 }] });
    await p;
    expect(e.siempre.value.records).toEqual([]);
    localStorage.setItem('userId', '7');
    pedirRec.mockResolvedValueOnce({ v: 1, records: [{ ejercicioId: 2 }] });
    await e.cargarSiempre();
    expect(e.siempre.value).toMatchObject({ estado: 'ok', records: [{ ejercicioId: 2 }] });
    pedirRec.mockRejectedValueOnce(Object.assign(new Error('x'), { status: 404 }));
    await e.cargarSiempre();
    expect(e.siempre.value.estado).toBe('noDisponible');
  });
});

describe('hoy', () => {
  it('milisegundos hasta la medianoche local', () => {
    expect(msHastaMedianoche(new Date(2026, 11, 21, 23, 59, 0))).toBe(61_000);
    expect(msHastaMedianoche(new Date(2026, 11, 21, 0, 0, 0))).toBe(86_401_000);
  });
  it('useHoy arranca con el día local', () => {
    const { hoy } = useHoy();
    expect(hoy.value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('copia vieja', () => {
  it('con datos frescos del rango en memoria, una copia antigua no los pisa al recargar', async () => {
    pedir.mockResolvedValueOnce(resp30);
    const { e } = montar();
    await asentar();
    // La copia no se pudo actualizar: queda una antigua en el almacenamiento
    guardarCopia('7', '30d', resp90, 1, localStorage);
    pedir.mockRejectedValueOnce(errorRed);
    await e.cargar();
    expect(e.datos.value?.rango.desde).toBe('2026-11-22');
    expect(e.copiaDe.value).toBeNull();
  });
});
