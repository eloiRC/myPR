import { describe, it, expect } from 'vitest';
import { aplicarCola, aplicarOpConfirmada, aplicarRespuestaServidor, detalleEntreno, listaEntrenos, marcaSerie, podarSnapshot, posibleRecord } from '../offline/leer';
import { crearOperacion, nuevaAltaEntreno, nuevaAltaSerie } from '../offline/outbox';
import type { EntrenoRow, MapaIds, NuevaOperacion, Operacion, SerieRow, Snapshot } from '../offline/tipos';
import { EJERCICIOS } from './offlineHelpers';

const AHORA = 1_800_000_000; // s
const entreno = (id: number, extra: Partial<EntrenoRow> = {}): EntrenoRow => ({ EntrenoId: id, UserId: 1, Data: AHORA - 100, CargaTotal: 0, Nom: `Entreno ${id}`, Descripcio: null, Puntuacio: null, ...extra });
const serieRow = (id: number, entrenoId: number, extra: Partial<SerieRow> = {}): SerieRow => ({ SerieId: id, UserId: 1, EntrenoId: entrenoId, ExerciciId: 1, Kg: 60, Reps: 10, Carga: 600, PR: false, Completada: 0, Data: AHORA - 90, ...extra });
const snap = (extra: Partial<Snapshot> = {}): Snapshot => ({ ejercicios: EJERCICIOS, grupos: [], entrenos: [], series: [], ajustes: null, resumen: null, actualizado: {}, ...extra });
const MAPA: MapaIds = { entrenos: {}, series: {} };
let seq = 0;
const op = (n: NuevaOperacion, extra: Partial<Operacion> = {}): Operacion => ({ ...crearOperacion(n, 1), seq: ++seq, ...extra } as Operacion);

describe('modelo de lectura: instantánea + cola', () => {
  it('sin cola devuelve la instantánea tal cual (copia)', () => {
    const s = snap({ entrenos: [entreno(1)], series: [serieRow(10, 1)] });
    const v = aplicarCola(s, [], MAPA);
    expect(v.entrenos).toEqual(s.entrenos);
    expect(v.entrenos[0]).not.toBe(s.entrenos[0]);
  });

  it('crear → editar → borrar un entreno local', () => {
    const alta = nuevaAltaEntreno({ nomLocal: 'Hoy' });
    const crear = op(alta);
    let v = aplicarCola(snap(), [crear], MAPA, 7);
    expect(v.entrenos).toHaveLength(1);
    expect(v.entrenos[0]).toMatchObject({ EntrenoId: alta.localId, Nom: 'Hoy', Pendiente: true, UserId: 7 });
    expect(alta.localId).toBeLessThan(0);

    const editar = op({ kind: 'editarEntreno', entrenoId: alta.localId, nom: 'Pierna', descripcio: 'dura', puntuacio: 4 });
    v = aplicarCola(snap(), [crear, editar], MAPA);
    expect(v.entrenos[0]).toMatchObject({ Nom: 'Pierna', Descripcio: 'dura', Puntuacio: 4 });

    const borrar = op({ kind: 'borrarEntreno', entrenoId: alta.localId });
    v = aplicarCola(snap(), [crear, editar, borrar], MAPA);
    expect(v.entrenos).toHaveLength(0);
  });

  it('series locales con id negativo: alta, edición, marcado y borrado', () => {
    const s = snap({ entrenos: [entreno(1)] });
    const alta = nuevaAltaSerie({ entrenoId: 1, exerciciId: 1, kg: 50, reps: 10 });
    const crear = op(alta);
    let v = aplicarCola(s, [crear], MAPA);
    expect(v.series).toHaveLength(1);
    expect(v.series[0]).toMatchObject({ SerieId: alta.localId, EntrenoId: 1, Carga: 500, Pendiente: true });
    expect(v.entrenos[0].CargaTotal).toBe(500);

    const edit = op({ kind: 'editarSerie', serieId: alta.localId, entrenoId: 1, exerciciId: 1, kg: 60, reps: 10 });
    const marca = op({ kind: 'marcarSerieCompletada', serieId: alta.localId, entrenoId: 1, completada: true });
    v = aplicarCola(s, [crear, edit, marca], MAPA);
    expect(v.series[0]).toMatchObject({ Kg: 60, Carga: 600, Completada: 1 });
    expect(v.entrenos[0].CargaTotal).toBe(600);

    v = aplicarCola(s, [crear, edit, marca, op({ kind: 'borrarSerie', serieId: alta.localId, entrenoId: 1 })], MAPA);
    expect(v.series).toHaveLength(0);
    expect(v.entrenos[0].CargaTotal).toBe(0);
  });

  it('borrar un entreno quita también sus series; una serie del servidor se edita y borra con su CargaTotal', () => {
    const s = snap({ entrenos: [entreno(1, { CargaTotal: 1200 }), entreno(2)], series: [serieRow(10, 1), serieRow(11, 1), serieRow(12, 2)] });
    let v = aplicarCola(s, [op({ kind: 'editarSerie', serieId: 10, entrenoId: 1, exerciciId: 1, kg: 70, reps: 10 })], MAPA);
    expect(v.entrenos.find(e => e.EntrenoId === 1)!.CargaTotal).toBe(1300);
    v = aplicarCola(s, [op({ kind: 'borrarSerie', serieId: 11, entrenoId: 1 })], MAPA);
    expect(v.entrenos.find(e => e.EntrenoId === 1)!.CargaTotal).toBe(600);
    v = aplicarCola(s, [op({ kind: 'borrarEntreno', entrenoId: 1 })], MAPA);
    expect(v.entrenos.map(e => e.EntrenoId)).toEqual([2]);
    expect(v.series.map(x => x.SerieId)).toEqual([12]);
  });

  it('las operaciones en conflicto no se aplican', () => {
    const s = snap({ entrenos: [entreno(1)] });
    const v = aplicarCola(s, [op({ kind: 'borrarEntreno', entrenoId: 1 }, { state: 'conflict' })], MAPA);
    expect(v.entrenos).toHaveLength(1);
  });

  it('fijarOrdenSeries reordena solo las series de ese entreno, con ids locales incluidos', () => {
    const s = snap({ entrenos: [entreno(1), entreno(2)], series: [serieRow(10, 1), serieRow(11, 1), serieRow(12, 2)] });
    const alta = nuevaAltaSerie({ entrenoId: 1, exerciciId: 1, kg: 1, reps: 1 });
    const v = aplicarCola(s, [op(alta), op({ kind: 'fijarOrdenSeries', entrenoId: 1, serieIds: [alta.localId, 11, 10] })], MAPA);
    const det = detalleEntreno(v, 1, MAPA)!;
    expect(det.series.map(x => x.SerieId)).toEqual([alta.localId, 11, 10]);
    expect(detalleEntreno(v, 2, MAPA)!.series.map(x => x.SerieId)).toEqual([12]);
  });

  it('detalleEntreno traduce un id local ya resuelto al real', () => {
    const s = snap({ entrenos: [entreno(100)] });
    const v = aplicarCola(s, [], { entrenos: { '-5': 100 }, series: {} });
    expect(detalleEntreno(v, -5, { entrenos: { '-5': 100 }, series: {} })!.entreno.EntrenoId).toBe(100);
    expect(detalleEntreno(v, 999, MAPA)).toBeNull();
  });

  it('un alta ya confirmada (id en el mapa) no se duplica si la operación aún está en la cola', () => {
    const alta = nuevaAltaEntreno();
    const mapa: MapaIds = { entrenos: { [alta.localId]: 100 }, series: {} };
    const v = aplicarCola(snap({ entrenos: [entreno(100)] }), [op(alta)], mapa);
    expect(v.entrenos).toHaveLength(1);
  });

  it('listaEntrenos ordena por fecha descendente y filtra por rango', () => {
    const v = { entrenos: [entreno(1, { Data: 100 }), entreno(2, { Data: 300 }), entreno(3, { Data: 200 })], series: [] };
    expect(listaEntrenos(v).map(e => e.EntrenoId)).toEqual([2, 3, 1]);
    expect(listaEntrenos(v, { desde: 150, hasta: 250 }).map(e => e.EntrenoId)).toEqual([3]);
  });
});

describe('posible récord', () => {
  const [pesas, plancha] = EJERCICIOS;
  it('usa kg si el ejercicio usa peso y la cantidad si no', () => {
    expect(marcaSerie({ Kg: 85, Reps: 3 }, pesas)).toBe(85);
    expect(marcaSerie({ Kg: 0, Reps: 75 }, plancha)).toBe(75);
  });
  it('solo cuenta si supera estrictamente el PR guardado', () => {
    expect(posibleRecord(pesas, { Kg: 80, Reps: 5 })).toBe(false);
    expect(posibleRecord(pesas, { Kg: 82.5, Reps: 5 })).toBe(true);
    expect(posibleRecord(plancha, { Kg: 0, Reps: 61 })).toBe(true);
    expect(posibleRecord(plancha, { Kg: 0, Reps: 60 })).toBe(false);
  });
  it('en la vista se marca la serie pendiente y el récord corriente evita marcar dos iguales', () => {
    const s = snap({ entrenos: [entreno(1)] });
    const a = op(nuevaAltaSerie({ entrenoId: 1, exerciciId: 1, kg: 85, reps: 3 }));
    const b = op(nuevaAltaSerie({ entrenoId: 1, exerciciId: 1, kg: 85, reps: 5 }));
    const c = op(nuevaAltaSerie({ entrenoId: 1, exerciciId: 1, kg: 70, reps: 5 }));
    const v = aplicarCola(s, [a, b, c], MAPA);
    expect(v.series.map(x => !!x.PosibleRecord)).toEqual([true, false, false]);
  });
});

describe('aplicarRespuestaServidor', () => {
  it('lista de entrenos: sustituye solo el rango y conserva lo anterior y sus series', () => {
    const s = snap({ entrenos: [entreno(1, { Data: 1000 }), entreno(2, { Data: 5000 }), entreno(3, { Data: 6000 })], series: [serieRow(10, 1), serieRow(20, 2), serieRow(30, 3)] });
    const r = aplicarRespuestaServidor(s, { tipo: 'entrenos', datos: [entreno(3, { Data: 6000, Nom: 'Nuevo nombre' }), entreno(4, { Data: 5500 })], desde: 4000, hasta: 7000 }, 6500);
    expect(r.sucias).toEqual(['entrenos']);
    expect(r.snapshot.entrenos.map(e => e.EntrenoId).sort()).toEqual([1, 3, 4]);
    expect(r.snapshot.entrenos.find(e => e.EntrenoId === 3)!.Nom).toBe('Nuevo nombre');
    // el 2 desapareció del servidor: fuera con sus series; el 3 conserva las suyas
    expect(r.snapshot.series.map(x => x.SerieId).sort()).toEqual([10, 30]);
    expect(s.entrenos).toHaveLength(3); // no muta la original
  });

  it('un entreno leído por id reemplaza sus series; la cola sigue aplicándose encima', () => {
    const s = snap({ entrenos: [entreno(1)], series: [serieRow(10, 1)] });
    const r = aplicarRespuestaServidor(s, { tipo: 'entreno', entreno: entreno(1, { Nom: 'Del servidor' }), series: [serieRow(10, 1, { Kg: 61 }), serieRow(11, 1)] });
    const pendiente = op({ kind: 'borrarSerie', serieId: 11, entrenoId: 1 });
    const alta = nuevaAltaSerie({ entrenoId: 1, exerciciId: 1, kg: 5, reps: 5 });
    const v = aplicarCola(r.snapshot, [pendiente, op(alta)], MAPA);
    expect(v.entrenos[0].Nom).toBe('Del servidor');
    expect(v.series.map(x => x.SerieId)).toEqual([10, alta.localId]);
  });

  it('el resumen guardado nunca lleva el apodo de la otra persona de Comparar', () => {
    const r = aplicarRespuestaServidor(snap(), { tipo: 'resumen', datos: { hoy: '2026-12-16', comparar: { activas: 1, porConfirmar: 1, apodo: 'Marta' } } }).snapshot.resumen as any;
    expect(r.comparar).toEqual({ activas: 1, porConfirmar: 1 });
    expect(JSON.stringify(r)).not.toContain('Marta');
    expect(aplicarRespuestaServidor(snap(), { tipo: 'resumen', datos: null }).snapshot.resumen).toBeNull();
  });

  it('catálogos, ajustes y resumen se sustituyen enteros', () => {
    const s = snap();
    expect(aplicarRespuestaServidor(s, { tipo: 'ejercicios', datos: [EJERCICIOS[0]] }).snapshot.ejercicios).toHaveLength(1);
    expect(aplicarRespuestaServidor(s, { tipo: 'ajustes', datos: { a: 1 } }).sucias).toEqual(['ajustes']);
    expect(aplicarRespuestaServidor(s, { tipo: 'resumen', datos: { r: 1 } }).snapshot.resumen).toEqual({ r: 1 });
    expect(aplicarRespuestaServidor(s, { tipo: 'grupos', datos: [{ GrupMuscularId: 1, Nom: 'Pecho' }] }).snapshot.grupos).toHaveLength(1);
  });

  it('poda lo anterior a 60 días', () => {
    const viejo = entreno(1, { Data: AHORA - 61 * 86400 });
    const reciente = entreno(2, { Data: AHORA - 5 * 86400 });
    const p = podarSnapshot(snap({ entrenos: [viejo, reciente], series: [serieRow(10, 1), serieRow(20, 2)] }), AHORA);
    expect(p.entrenos.map(e => e.EntrenoId)).toEqual([2]);
    expect(p.series.map(x => x.SerieId)).toEqual([20]);
  });
});

describe('aplicarOpConfirmada', () => {
  it('alta de entreno y de serie: anota local→real y añade a la instantánea', () => {
    const s = snap();
    const mapa: MapaIds = { entrenos: {}, series: {} };
    const e = nuevaAltaEntreno({ dataSeg: 1234 });
    aplicarOpConfirmada(s, mapa, op(e), { entrenoId: 100, dataInici: 1234 }, 7);
    expect(mapa.entrenos[e.localId]).toBe(100);
    expect(s.entrenos[0]).toMatchObject({ EntrenoId: 100, Data: 1234, UserId: 7 });
    const a = nuevaAltaSerie({ entrenoId: e.localId, exerciciId: 1, kg: 50, reps: 10 });
    aplicarOpConfirmada(s, mapa, op(a), { serieId: 200, newPr: true, cargaTotal: 500 }, 7);
    expect(mapa.series[a.localId]).toBe(200);
    expect(s.series[0]).toMatchObject({ SerieId: 200, EntrenoId: 100, PR: true, Carga: 500 });
    expect(s.entrenos[0].CargaTotal).toBe(500);
    // repetir la confirmación no duplica
    aplicarOpConfirmada(s, mapa, op(a), { serieId: 200, newPr: false, cargaTotal: 500 }, 7);
    expect(s.series).toHaveLength(1);
  });
});
