import { describe, it, expect, vi } from 'vitest';
import { proximaSerie, infoTrasHecha } from '../utils/entreno';
import { canonDe } from '../offline/outbox';
import { procesarOrden, crearControladorHecha, MAX_EDAD_ORDEN_MS, type EjecutorHecha, type DepsHecha } from '../composables/useHechaNativa';
import { normalizarOrden } from '../native/descanso';
import { crearEjecutorCola } from '../composables/useHechaNativa';
import { entorno, EJERCICIOS } from './offlineHelpers';

const ejercicios: Record<number, { Nom: string; Unitat?: string; UsaPes?: number }> = {
  1: { Nom: 'Press banca' },
  2: { Nom: 'Paseo del granjero', Unitat: 'm' },
  3: { Nom: 'Plancha', Unitat: 's', UsaPes: 0 },
};
const ejDe = (id: number) => ejercicios[id];
const serie = (SerieId: number, ExerciciId: number, Kg: number, Reps: number) => ({ SerieId, ExerciciId, Kg, Reps });

describe('proximaSerie', () => {
  const series = [serie(1, 1, 82.5, 8), serie(2, 2, 64, 58), serie(3, 3, 0, 90), serie(4, 1, 80, 8)];

  it('primera pendiente, con el formato de la tarjeta y el contador', () => {
    const hechas = new Set([1]);
    const p = proximaSerie(series, (id) => hechas.has(id), 77, ejDe);
    expect(p).toEqual({ serieId: 2, entrenoId: 77, ejercicio: 'Paseo del granjero', texto: '64 kg × 58 m', contador: '2/4' });
  });

  it('coma decimal, reps y solo tiempo sin peso', () => {
    expect(proximaSerie(series, () => false, 1, ejDe)?.texto).toBe('82,5 kg × 8 reps');
    expect(proximaSerie(series, (id) => id !== 3, 1, ejDe)?.texto).toBe('1:30 min');
  });

  it('redondea restos de coma flotante del peso', () => {
    expect(proximaSerie([serie(1, 1, 0.1 + 0.2, 5)], () => false, 1, ejDe)?.texto).toBe('0,3 kg × 5 reps');
  });

  it('con `tras` toma la pendiente posterior; sin pendientes, null', () => {
    const hechas = new Set([2]);
    expect(proximaSerie(series, (id) => hechas.has(id), 1, ejDe, 2)?.serieId).toBe(3); // detrás de la 2 queda la 3
    expect(proximaSerie(series, (id) => id >= 3, 1, ejDe, 3)?.serieId).toBe(1); // nada detrás: la primera pendiente
  });

  it('todo hecho o sin series: null; ejercicio desconocido: nombre genérico', () => {
    expect(proximaSerie(series, () => true, 1, ejDe)).toBeNull();
    expect(proximaSerie([], () => false, 1, ejDe)).toBeNull();
    expect(proximaSerie([serie(9, 99, 10, 5)], () => false, 1, ejDe)?.ejercicio).toBe('Ejercicio');
  });
});

describe('infoTrasHecha', () => {
  const series = [serie(1, 1, 80, 8), serie(2, 2, 64, 58)];
  it('serie siguiente y próxima tras marcar la primera', () => {
    const info = infoTrasHecha(series, 1, (id) => id === 1, 5, ejDe);
    expect(info.ejercicio).toBe('Paseo del granjero');
    expect(info.siguiente).toBe('Serie 1 · 64 kg × 58 m');
    expect(info.proxima?.serieId).toBe(2);
  });
  it('la última: sin próxima y el ejercicio recién hecho', () => {
    const info = infoTrasHecha(series, 2, () => true, 5, ejDe);
    expect(info.proxima).toBeNull();
    expect(info.siguiente).toBeUndefined();
    expect(info.ejercicio).toBe('Paseo del granjero');
  });
});

describe('procesarOrden', () => {
  const T = 1_000_000_000;
  const crear = (opts: { hecha?: boolean | null; proxima?: any; ej?: boolean } = {}) => {
    const proxima = 'proxima' in opts ? opts.proxima : { serieId: 2, entrenoId: 5, ejercicio: 'X', texto: 't', contador: '2/3' };
    const ej: EjecutorHecha = {
      estaHecha: vi.fn(async () => (opts.hecha === undefined ? false : opts.hecha)),
      marcar: vi.fn(async () => {}),
      proxima: vi.fn(async () => proxima),
    };
    const deps: DepsHecha = {
      ahora: () => T,
      ejecutorPara: vi.fn(async () => (opts.ej === false ? null : ej)),
      confirmar: vi.fn(async () => {}),
    };
    return { ej, deps, proxima };
  };
  const orden = { serieId: 1, entrenoId: 5, ts: T - 1000 };

  it('marca una serie pendiente y confirma con la siguiente', async () => {
    const { ej, deps, proxima } = crear();
    expect(await procesarOrden(orden, deps)).toBe('hecha');
    expect(ej.marcar).toHaveBeenCalledWith(1, expect.anything());
    expect(deps.confirmar).toHaveBeenCalledWith({ serieId: 1, proxima, completado: false });
  });

  it('serie ya hecha: no se marca otra vez, pero se confirma', async () => {
    const { ej, deps } = crear({ hecha: true });
    expect(await procesarOrden(orden, deps)).toBe('ya-hecha');
    expect(ej.marcar).not.toHaveBeenCalled();
    expect(deps.confirmar).toHaveBeenCalledTimes(1);
  });

  it('última serie: confirma como completado', async () => {
    const { deps } = crear({ proxima: null });
    expect(await procesarOrden(orden, deps)).toBe('hecha');
    expect(deps.confirmar).toHaveBeenCalledWith({ serieId: 1, proxima: null, completado: true });
  });

  it('serie inexistente: no marca ni anuncia «completado»', async () => {
    const { ej, deps } = crear({ hecha: null, proxima: null });
    expect(await procesarOrden(orden, deps)).toBe('inexistente');
    expect(ej.marcar).not.toHaveBeenCalled();
    expect(deps.confirmar).toHaveBeenCalledWith({ serieId: 1, proxima: null, completado: false });
  });

  it('sin cola/sesión: aplazada, no se confirma (la orden sigue en el nativo)', async () => {
    const { deps } = crear({ ej: false });
    expect(await procesarOrden(orden, deps)).toBe('aplazada');
    expect(deps.confirmar).not.toHaveBeenCalled();
  });

  it('orden muy vieja: se descarta sin marcar', async () => {
    const { ej, deps } = crear();
    expect(await procesarOrden({ ...orden, ts: T - MAX_EDAD_ORDEN_MS - 1 }, deps)).toBe('caducada');
    expect(ej.marcar).not.toHaveBeenCalled();
    expect(deps.confirmar).toHaveBeenCalledTimes(1);
    // Una orden caducada no dice nada del estado actual: no toca la serie próxima ni anuncia «completado»
    expect(deps.confirmar).toHaveBeenCalledWith({ serieId: 1, completado: false });
  });
});

describe('una sola regla de serie próxima', () => {
  it('series saltadas: tras marcar la 5 con la 2 pendiente, tanto infoTrasHecha como la vista dan la 6', () => {
    const series = [1, 2, 3, 4, 5, 6].map(i => serie(i, 1, 60, 8));
    const hechas = new Set([1, 3, 4, 5]);
    const esHecha = (id: number) => hechas.has(id);
    expect(infoTrasHecha(series, 5, esHecha, 1, ejDe).proxima?.serieId).toBe(6);
    expect(proximaSerie(series, esHecha, 1, ejDe, 5)?.serieId).toBe(6);
    // sin nada detrás, se ofrece la saltada
    hechas.add(6);
    expect(proximaSerie(series, esHecha, 1, ejDe, 6)?.serieId).toBe(2);
  });
});

describe('procesarOrden: carga y ids locales', () => {
  const T = 1_000_000_000;
  it('un ejecutor sin datos fiables (listo=false) aplaza la orden y no la confirma', async () => {
    const confirmar = vi.fn(async () => {});
    const ej: EjecutorHecha = { listo: () => false, estaHecha: async () => null, marcar: vi.fn(async () => {}), proxima: async () => null };
    const r = await procesarOrden({ serieId: 1, entrenoId: 5, ts: T }, { ahora: () => T, ejecutorPara: async () => ej, confirmar });
    expect(r).toBe('aplazada');
    expect(confirmar).not.toHaveBeenCalled();
    expect(ej.marcar).not.toHaveBeenCalled();
  });

  it('ids locales ya resueltos: se ejecuta con los reales y se confirma con el id original', async () => {
    const k = canonDe({ entrenos: { '-2': 20 }, series: { '-5': 50 } });
    const vistos: number[] = [];
    const ej: EjecutorHecha = {
      estaHecha: async (id) => (id === 50 ? false : null),
      marcar: async (id) => { vistos.push(id); },
      proxima: async () => ({ serieId: 51, entrenoId: 20, ejercicio: 'X', texto: 't', contador: '2/2' }),
    };
    const ejecutorPara = vi.fn(async (e: number) => (e === 20 ? ej : null));
    const confirmar = vi.fn(async () => {});
    const r = await procesarOrden({ serieId: -5, entrenoId: -2, ts: T }, {
      ahora: () => T, ejecutorPara, confirmar,
      canonizar: async (o) => ({ ...o, serieId: k.serie(o.serieId), entrenoId: k.entreno(o.entrenoId) }),
    });
    expect(r).toBe('hecha');
    expect(vistos).toEqual([50]);
    expect(confirmar).toHaveBeenCalledWith(expect.objectContaining({ serieId: -5, completado: false }));
  });

  it('si marcar falla no se confirma: la orden se conserva', async () => {
    const confirmar = vi.fn(async () => {});
    const ej: EjecutorHecha = { estaHecha: async () => false, marcar: async () => { throw new Error('boom'); }, proxima: async () => null };
    await expect(procesarOrden({ serieId: 1, entrenoId: 5, ts: T }, { ahora: () => T, ejecutorPara: async () => ej, confirmar })).rejects.toThrow('boom');
    expect(confirmar).not.toHaveBeenCalled();
  });
});

describe('crearControladorHecha', () => {
  it('una orden duplicada (evento + vaciado) se ejecuta una sola vez', async () => {
    let hecha = false;
    let liberar: () => void = () => {};
    const puerta = new Promise<void>((r) => { liberar = r; });
    const marcar = vi.fn(async () => { await puerta; hecha = true; });
    const ej: EjecutorHecha = { estaHecha: async () => hecha, marcar, proxima: async () => null };
    const confirmar = vi.fn(async () => {});
    const o = { serieId: 7, entrenoId: 1, ts: Date.now() };
    const ctrl = crearControladorHecha({ ahora: () => Date.now(), ejecutorPara: async () => ej, confirmar, ordenes: async () => [o, { ...o }] });
    const a = ctrl.procesar(o);
    const vaciado = ctrl.vaciar();
    liberar();
    await Promise.all([a, vaciado]);
    expect(marcar).toHaveBeenCalledTimes(1);
    // y una repetición posterior ya ve la serie hecha
    expect(await ctrl.procesar(o)).toBe('ya-hecha');
    expect(marcar).toHaveBeenCalledTimes(1);
  });

  it('un fallo en una orden no impide las demás', async () => {
    const ej: EjecutorHecha = {
      estaHecha: async () => false,
      marcar: vi.fn(async (id: number) => { if (id === 1) throw new Error('boom'); }),
      proxima: async () => null,
    };
    const ctrl = crearControladorHecha({
      ahora: () => 1, ejecutorPara: async () => ej, confirmar: async () => {},
      ordenes: async () => [{ serieId: 1, entrenoId: 1, ts: 0 }, { serieId: 2, entrenoId: 1, ts: 0 }],
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await ctrl.vaciar()).toEqual(['hecha']);
    warn.mockRestore();
  });
});

describe('normalizarOrden', () => {
  it('acepta números y rechaza lo incompleto', () => {
    expect(normalizarOrden({ serieId: -5, entrenoId: 2, ts: 10 })).toEqual({ serieId: -5, entrenoId: 2, ts: 10 });
    expect(normalizarOrden({ serieId: 1 })).toBeNull();
    expect(normalizarOrden(null)).toBeNull();
  });
});

describe('crearEjecutorCola: hora real de la marca (fetaEl)', () => {
  const sembrar = () => entorno({ snapshot: {
    ejercicios: EJERCICIOS,
    entrenos: [{ EntrenoId: 7, UserId: 1, Data: 1, CargaTotal: 600, Nom: 'x', Descripcio: null, Puntuacio: null }],
    series: [{ SerieId: 50, UserId: 1, EntrenoId: 7, ExerciciId: 1, Kg: 60, Reps: 10, Carga: 600, PR: false, Completada: 0, Data: 1 }],
  } as any });
  it('la operación lleva el instante de la orden (tsMs)', async () => {
    const { cola } = await sembrar();
    await crearEjecutorCola(cola, 7).marcar(50, 1_760_000_000_123);
    const ops = await cola.operaciones();
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({ kind: 'marcarSerieCompletada', completada: true, fetaEl: 1_760_000_000_123 });
  });
  it('sin tsMs usa Date.now()', async () => {
    const { cola } = await sembrar();
    const antes = Date.now();
    await crearEjecutorCola(cola, 7).marcar(50);
    const f = ((await cola.operaciones())[0] as any).fetaEl as number;
    expect(f).toBeGreaterThanOrEqual(antes);
    expect(f).toBeLessThanOrEqual(Date.now());
  });
});
