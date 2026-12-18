import { describe, it, expect } from 'vitest';
import { aplicarPlan, crearOperacion, nuevaAltaEntreno, nuevaAltaSerie, planCompactarVencidos, planificarEncolado, RETARDO_DESHACER_MS } from '../offline/outbox';
import { elegirSiguiente, cierreDependientes, retardoBackoff, clasificarError } from '../offline/sync';
import { esIdLocal, nuevoIdLocal, esClientIdValido, nuevoClientId } from '../offline/ids';
import type { MapaIds, NuevaOperacion, Operacion } from '../offline/tipos';
import { http, sinRed, sinAutorizar } from './offlineHelpers';

const MAPA: MapaIds = { entrenos: {}, series: {} };
const T0 = 1_000_000;

/** Simula la cola: encola una a una asignando seq como haría IndexedDB */
function cola(...nuevas: NuevaOperacion[]): Operacion[] {
  let ops: Operacion[] = [];
  let seq = 1;
  for (const n of nuevas) ops = encolar(ops, n, () => seq++);
  return ops;
}
function encolar(ops: Operacion[], n: NuevaOperacion, nextSeq: () => number, mapa = MAPA, ahora = T0): Operacion[] {
  const op = crearOperacion(n, ahora);
  const plan = planificarEncolado(ops, op, mapa, ahora);
  if (plan.anadir) plan.anadir.seq = nextSeq();
  return aplicarPlan(ops, plan);
}
const kinds = (ops: Operacion[]) => ops.map(o => o.kind);

const serie = (extra: Partial<Extract<NuevaOperacion, { kind: 'editarSerie' }>> = {}): NuevaOperacion => ({ kind: 'editarSerie', serieId: 50, entrenoId: 7, exerciciId: 1, kg: 60, reps: 8, ...extra });

describe('ids', () => {
  it('los ids locales son negativos, únicos y crecientes en magnitud', () => {
    const a = nuevoIdLocal(1000), b = nuevoIdLocal(1000), c = nuevoIdLocal(500);
    expect([a, b, c].every(esIdLocal)).toBe(true);
    expect(new Set([a, b, c]).size).toBe(3);
    expect(b).toBeLessThan(a);
    expect(c).toBeLessThan(b);
    expect(esIdLocal(5)).toBe(false);
    expect(esIdLocal(0)).toBe(false);
  });
  it('el clientId cumple el formato del servidor', () => {
    expect(esClientIdValido(nuevoClientId())).toBe(true);
    expect(esClientIdValido('corto')).toBe(false);
    expect(esClientIdValido('con espacios aquí!')).toBe(false);
  });
});

describe('coalescing al encolar', () => {
  it('editar + editar la misma serie deja una sola con los últimos valores', () => {
    const ops = cola(serie(), serie({ kg: 70, reps: 6 }), serie({ kg: 72.5, reps: 5 }));
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({ kind: 'editarSerie', kg: 72.5, reps: 5 });
  });

  it('series distintas no se fusionan y se conserva el orden', () => {
    const ops = cola(serie({ serieId: 1 }), serie({ serieId: 2 }), serie({ serieId: 1, kg: 99 }));
    expect(ops.map(o => (o as any).serieId)).toEqual([1, 2]);
    expect((ops[0] as any).kg).toBe(99);
  });

  it('editar una serie con alta pendiente se funde en el alta', () => {
    const alta = nuevaAltaSerie({ entrenoId: 7, exerciciId: 1, kg: 50, reps: 10 });
    const ops = cola(alta, serie({ serieId: alta.localId, kg: 55, reps: 9 }));
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({ kind: 'crearSerie', kg: 55, reps: 9, clientId: alta.clientId });
  });

  it('marcar dos veces con el valor previo anula la operación', () => {
    const marcar = (completada: boolean): NuevaOperacion => ({ kind: 'marcarSerieCompletada', serieId: 5, entrenoId: 7, completada, previa: false });
    expect(cola(marcar(true), marcar(false))).toHaveLength(0);
    const tres = cola(marcar(true), marcar(false), marcar(true));
    expect(tres).toHaveLength(1);
    expect(tres[0]).toMatchObject({ completada: true });
  });

  it('marcar sin previa conocida: gana el último valor', () => {
    const m = (completada: boolean): NuevaOperacion => ({ kind: 'marcarSerieCompletada', serieId: 5, entrenoId: 7, completada });
    const ops = cola(m(true), m(false));
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({ completada: false });
  });

  it('marcar una serie recién creada y volver a desmarcar la anula (previa = false)', () => {
    const alta = nuevaAltaSerie({ entrenoId: 7, exerciciId: 1, kg: 50, reps: 10 });
    const m = (completada: boolean): NuevaOperacion => ({ kind: 'marcarSerieCompletada', serieId: alta.localId, entrenoId: 7, completada });
    const ops = cola(alta, m(true), m(false));
    expect(kinds(ops)).toEqual(['crearSerie']);
  });

  it('crear + borrar serie no envía nada y limpia sus ediciones y su sitio en el orden', () => {
    const alta = nuevaAltaSerie({ entrenoId: 7, exerciciId: 1, kg: 50, reps: 10 });
    const otra = nuevaAltaSerie({ entrenoId: 7, exerciciId: 1, kg: 40, reps: 10 });
    const ops = cola(
      alta, otra,
      { kind: 'marcarSerieCompletada', serieId: alta.localId, entrenoId: 7, completada: true },
      { kind: 'fijarOrdenSeries', entrenoId: 7, serieIds: [otra.localId, alta.localId] },
      { kind: 'borrarSerie', serieId: alta.localId, entrenoId: 7 },
    );
    expect(kinds(ops)).toEqual(['crearSerie', 'fijarOrdenSeries']);
    expect((ops[1] as any).serieIds).toEqual([otra.localId]);
  });

  it('crear + borrar entreno no envía nada, ni sus series', () => {
    const e = nuevaAltaEntreno();
    const s = nuevaAltaSerie({ entrenoId: e.localId, exerciciId: 1, kg: 50, reps: 10 });
    const ops = cola(e, s, { kind: 'editarEntreno', entrenoId: e.localId, descripcio: 'x', puntuacio: 3 }, { kind: 'borrarEntreno', entrenoId: e.localId });
    expect(ops).toHaveLength(0);
  });

  it('borrar una serie del servidor quita sus ediciones y deja el borrado', () => {
    const ops = cola(serie(), { kind: 'marcarSerieCompletada', serieId: 50, entrenoId: 7, completada: true }, { kind: 'borrarSerie', serieId: 50, entrenoId: 7 });
    expect(kinds(ops)).toEqual(['borrarSerie']);
  });

  it('borrar un entreno del servidor quita todo lo pendiente de ese entreno', () => {
    const ops = cola(
      serie(),
      nuevaAltaSerie({ entrenoId: 7, exerciciId: 1, kg: 1, reps: 1 }),
      serie({ serieId: 99, entrenoId: 8 }),
      { kind: 'borrarEntreno', entrenoId: 7 },
    );
    expect(kinds(ops)).toEqual(['editarSerie', 'borrarEntreno']);
    expect((ops[0] as any).entrenoId).toBe(8);
  });

  it('borrar dos veces lo mismo deja un solo borrado', () => {
    const ops = cola({ kind: 'borrarSerie', serieId: 50, entrenoId: 7 }, { kind: 'borrarSerie', serieId: 50, entrenoId: 7 });
    expect(ops).toHaveLength(1);
  });

  it('fijarOrdenSeries sustituye al anterior y va después de las altas', () => {
    const a = nuevaAltaSerie({ entrenoId: 7, exerciciId: 1, kg: 1, reps: 1 });
    const ops = cola({ kind: 'fijarOrdenSeries', entrenoId: 7, serieIds: [1, 2] }, a, { kind: 'fijarOrdenSeries', entrenoId: 7, serieIds: [2, 1, a.localId] });
    expect(kinds(ops)).toEqual(['crearSerie', 'fijarOrdenSeries']);
    expect((ops[1] as any).serieIds).toEqual([2, 1, a.localId]);
  });

  it('editarEntreno + editarEntreno se funden; el nombre previo se conserva si no se cambia', () => {
    const ops = cola(
      { kind: 'editarEntreno', entrenoId: 7, nom: 'Pierna', descripcio: 'a', puntuacio: 3 },
      { kind: 'editarEntreno', entrenoId: 7, descripcio: 'b', puntuacio: 5 },
    );
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({ nom: 'Pierna', descripcio: 'b', puntuacio: 5 });
  });

  it('no toca operaciones en envío ni en conflicto', () => {
    let ops = cola(serie());
    ops[0] = { ...ops[0], state: 'sending' };
    ops = encolar(ops, serie({ kg: 99 }), () => 2);
    expect(ops).toHaveLength(2);
    expect((ops[0] as any).kg).toBe(60);
  });

  it('con el alta ya en vuelo, borrar la serie encola el borrado (no puede anularse)', () => {
    const alta = nuevaAltaSerie({ entrenoId: 7, exerciciId: 1, kg: 50, reps: 10 });
    let ops = cola(alta);
    ops[0] = { ...ops[0], state: 'sending' };
    ops = encolar(ops, { kind: 'borrarSerie', serieId: alta.localId, entrenoId: 7 }, () => 2);
    expect(kinds(ops)).toEqual(['crearSerie', 'borrarSerie']);
  });

  it('reconoce el id local aunque ya se haya resuelto (mapa local→real)', () => {
    const alta = nuevaAltaSerie({ entrenoId: 7, exerciciId: 1, kg: 50, reps: 10 });
    let ops = cola(alta);
    ops[0] = { ...ops[0], state: 'sending' };
    const mapa: MapaIds = { entrenos: {}, series: { [alta.localId]: 321 } };
    ops = encolar(ops, serie({ serieId: 321 }), () => 2, mapa);
    ops = encolar(ops, serie({ serieId: alta.localId, kg: 5 }), () => 3, mapa);
    expect(ops.filter(o => o.kind === 'editarSerie')).toHaveLength(1);
  });
});

describe('borrado con retardo (deshacer)', () => {
  it('con noAntesDe en el futuro se encola tal cual, sin anular nada', () => {
    const alta = nuevaAltaSerie({ entrenoId: 7, exerciciId: 1, kg: 50, reps: 10 });
    const ops = cola(alta, { kind: 'borrarSerie', serieId: alta.localId, entrenoId: 7, noAntesDe: T0 + RETARDO_DESHACER_MS });
    expect(kinds(ops)).toEqual(['crearSerie', 'borrarSerie']);
  });

  it('al vencer, la compactación anula alta y borrado', () => {
    const alta = nuevaAltaSerie({ entrenoId: 7, exerciciId: 1, kg: 50, reps: 10 });
    const ops = cola(alta, serie({ serieId: 50 }), { kind: 'borrarSerie', serieId: alta.localId, entrenoId: 7, noAntesDe: T0 + 6000 });
    expect(planCompactarVencidos(ops, MAPA, T0 + 5999)).toEqual({ borrar: [], poner: [], anadir: null });
    const plan = planCompactarVencidos(ops, MAPA, T0 + 6000);
    const res = aplicarPlan(ops, plan);
    expect(kinds(res)).toEqual(['editarSerie']);
  });

  it('al vencer un borrado de un objetivo del servidor se conserva', () => {
    const ops = cola(serie(), { kind: 'borrarSerie', serieId: 50, entrenoId: 7, noAntesDe: T0 + 6000 });
    const res = aplicarPlan(ops, planCompactarVencidos(ops, MAPA, T0 + 7000));
    expect(kinds(res)).toEqual(['borrarSerie']);
  });
});

describe('dependencias y elección', () => {
  it('una serie de un entreno local espera a su alta, y manda la primera enviable', () => {
    const e = nuevaAltaEntreno();
    const s = nuevaAltaSerie({ entrenoId: e.localId, exerciciId: 1, kg: 1, reps: 1 });
    const ops = cola(e, s);
    expect(elegirSiguiente(ops, MAPA, T0).siguiente?.kind).toBe('crearEntreno');
    ops[0] = { ...ops[0], state: 'sending' };
    // con la alta en vuelo, la serie no se adelanta
    expect(elegirSiguiente(ops, MAPA, T0).siguiente).toBeNull();
    const conMapa: MapaIds = { entrenos: { [e.localId]: 100 }, series: {} };
    expect(elegirSiguiente(ops.slice(1), conMapa, T0).siguiente?.kind).toBe('crearSerie');
  });

  it('si el alta está en conflicto, los dependientes pasan a bloqueados y lo demás sigue', () => {
    const e = nuevaAltaEntreno();
    const s = nuevaAltaSerie({ entrenoId: e.localId, exerciciId: 1, kg: 1, reps: 1 });
    const ops = cola(e, s, serie({ serieId: 9 }));
    ops[0] = { ...ops[0], state: 'conflict' };
    const el = elegirSiguiente(ops, MAPA, T0);
    expect(el.bloqueadas).toHaveLength(1);
    expect(el.siguiente?.kind).toBe('editarSerie');
  });

  it('una operación huérfana (su alta no existe) se marca para descartar', () => {
    const ops = cola(serie({ entrenoId: -5 }));
    expect(elegirSiguiente(ops, MAPA, T0).huerfanas).toHaveLength(1);
  });

  it('una operación aplazada no se elige y se informa de su vencimiento', () => {
    const ops = cola({ kind: 'borrarSerie', serieId: 5, entrenoId: 7, noAntesDe: T0 + 6000 }, serie({ serieId: 9 }));
    const el = elegirSiguiente(ops, MAPA, T0);
    expect(el.siguiente?.kind).toBe('editarSerie');
    expect(el.proximoVencimiento).toBe(T0 + 6000);
  });

  it('el cierre de dependientes es transitivo (entreno → serie → edición)', () => {
    const e = nuevaAltaEntreno();
    const s = nuevaAltaSerie({ entrenoId: e.localId, exerciciId: 1, kg: 1, reps: 1 });
    const ops = cola(e, s, { kind: 'marcarSerieCompletada', serieId: s.localId, entrenoId: e.localId, completada: true });
    expect(cierreDependientes(ops, ops[0])).toHaveLength(2);
  });
});

describe('contrato de errores y backoff', () => {
  it('clasifica según el contrato P4', () => {
    expect(clasificarError(http(404)).tipo).toBe('descartar');
    expect(clasificarError(http(410)).tipo).toBe('descartar');
    for (const s of [400, 409, 422, 403]) expect(clasificarError(http(s)).tipo).toBe('conflicto');
    expect(clasificarError(sinAutorizar()).tipo).toBe('pausa');
    expect(clasificarError(sinRed()).tipo).toBe('reintento');
    expect(clasificarError(http(503))).toMatchObject({ tipo: 'reintento', es5xx: true });
    expect(clasificarError(http(429))).toMatchObject({ tipo: 'reintento', es5xx: false });
    expect(clasificarError(new TypeError('x')).tipo).toBe('reintento');
  });

  it('backoff exponencial con tope de 60 s y jitter ±20 %', () => {
    const medio = () => 0.5;
    expect([1, 2, 3, 4, 5, 6, 7, 10].map(n => retardoBackoff(n, medio))).toEqual([2000, 4000, 8000, 16000, 32000, 60000, 60000, 60000]);
    expect(retardoBackoff(3, () => 0)).toBe(6400);
    expect(retardoBackoff(3, () => 1)).toBe(9600);
  });
});
