import { beforeEach, describe, expect, it } from 'vitest';
import './offlineHelpers';
import { aplicarCola, aplicarOpConfirmada } from '../offline/leer';
import { aplicarPlan, crearOperacion, planificarEncolado } from '../offline/outbox';
import type { MapaIds, NuevaOperacion, Operacion, SerieRow, Snapshot } from '../offline/tipos';
import { entorno, EJERCICIOS, ServidorFalso } from './offlineHelpers';
import { CLAVE_PREGUNTAR_RIR, textoRir, usePreguntarRir } from '../composables/useRir';

// RIR por serie en la cola offline: viaja con «marcarSerieCompletada»; una cola o un cliente sin RIR sigue igual que antes.

const MAPA: MapaIds = { entrenos: {}, series: {} };
const T0 = 1_000_000;
function cola(...nuevas: NuevaOperacion[]): Operacion[] {
  let ops: Operacion[] = [];
  let seq = 1;
  for (const n of nuevas) {
    const op = crearOperacion(n, T0);
    const plan = planificarEncolado(ops, op, MAPA, T0);
    if (plan.anadir) plan.anadir.seq = seq++;
    ops = aplicarPlan(ops, plan);
  }
  return ops;
}
const marcar = (extra: Partial<NuevaOperacion> = {}): NuevaOperacion => ({ kind: 'marcarSerieCompletada', serieId: 5, entrenoId: 7, completada: true, previa: false, ...extra } as NuevaOperacion);
const serieRow = (extra: Partial<SerieRow> = {}): SerieRow => ({ SerieId: 5, UserId: 1, EntrenoId: 7, ExerciciId: 1, Kg: 60, Reps: 10, Carga: 600, PR: false, Completada: 0, Data: 1, ...extra });
const snap = (series: SerieRow[]): Snapshot => ({ ejercicios: EJERCICIOS, grupos: [], entrenos: [{ EntrenoId: 7, UserId: 1, Data: 1, CargaTotal: 600, Nom: 'x', Descripcio: null, Puntuacio: null }], series, ajustes: null, resumen: null, actualizado: {} });

describe('RIR en el compactado de la cola', () => {
  it('marcar y luego elegir RIR antes de enviar: una sola operación con el RIR', () => {
    const ops = cola(marcar(), marcar({ previa: true, rir: 2 } as any));
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({ completada: true, rir: 2 });
  });
  it('cambiar de idea: el último RIR gana', () => {
    const ops = cola(marcar(), marcar({ previa: true, rir: 2 } as any), marcar({ previa: true, rir: 0 } as any));
    expect(ops[0]).toMatchObject({ rir: 0 });
  });
  it('marcar sin RIR no pisa un RIR ya puesto en la operación pendiente', () => {
    const ops = cola(marcar({ rir: 3 } as any), marcar({ previa: true } as any));
    expect(ops[0]).toMatchObject({ rir: 3 });
  });
  it('marcar y desmarcar sin enviar anula todo, RIR incluido', () => {
    expect(cola(marcar({ rir: 1 } as any), marcar({ completada: false, previa: false, rir: null } as any))).toHaveLength(0);
  });
  it('una operación sin RIR (cola antigua) no gana el campo', () => {
    const ops = cola(marcar());
    expect('rir' in ops[0]).toBe(false);
  });
});

describe('RIR en la vista de lectura', () => {
  it('la cola pinta el RIR pendiente sobre la serie y sin RIR no toca el dato del servidor', () => {
    const s = snap([serieRow({ Completada: 1, Rir: 3 })]);
    const sinRir = aplicarCola(s, [{ ...crearOperacion(marcar(), 1), seq: 1 } as Operacion], MAPA);
    expect(sinRir.series[0].Rir).toBe(3);
    const conRir = aplicarCola(snap([serieRow()]), [{ ...crearOperacion(marcar({ rir: 2 } as any), 1), seq: 1 } as Operacion], MAPA);
    expect(conRir.series[0]).toMatchObject({ Completada: 1, Rir: 2, Pendiente: true });
    const borrado = aplicarCola(s, [{ ...crearOperacion(marcar({ completada: false, rir: null } as any), 1), seq: 1 } as Operacion], MAPA);
    expect(borrado.series[0].Rir).toBeNull();
  });
  it('al confirmarse la operación el RIR pasa a la instantánea', () => {
    const s = snap([serieRow()]);
    const op = { ...crearOperacion(marcar({ rir: 1 } as any), 1), seq: 1 } as Operacion;
    aplicarOpConfirmada(s, MAPA, op, {});
    expect(s.series[0]).toMatchObject({ Completada: 1, Rir: 1 });
  });
});

describe('RIR de punta a punta con el servidor falso (contrato de la cola)', () => {
  const sembrar = (s: ServidorFalso) => {
    s.entrenos.set(7, { EntrenoId: 7, Data: 1 });
    s.series.set(50, { SerieId: 50, EntrenoId: 7, exerciciId: 1, kg: 60, reps: 8, completada: false, orden: 1 });
  };
  it('el RIR sale en el cuerpo; un cliente sin RIR manda exactamente el cuerpo de siempre', async () => {
    const e1 = await entorno();
    sembrar(e1.servidor);
    await e1.cola.encolar({ kind: 'marcarSerieCompletada', serieId: 50, entrenoId: 7, completada: true });
    await e1.cola.sync();
    expect(e1.servidor.llamadasDe('marcarSerieCompletada')[0].body).toEqual({ serieId: 50, completada: true });

    const e2 = await entorno();
    sembrar(e2.servidor);
    await e2.cola.encolar({ kind: 'marcarSerieCompletada', serieId: 50, entrenoId: 7, completada: true, rir: 2 });
    await e2.cola.sync();
    expect(e2.servidor.llamadasDe('marcarSerieCompletada')[0].body).toEqual({ serieId: 50, completada: true, rir: 2 });
  });
});

describe('ajuste «Preguntar RIR al marcar»', () => {
  beforeEach(() => localStorage.clear());
  it('por defecto activado y se recuerda al apagarlo', () => {
    const { preguntarRir, setPreguntarRir } = usePreguntarRir();
    expect(preguntarRir.value).toBe(true);
    setPreguntarRir(false);
    expect(localStorage.getItem(CLAVE_PREGUNTAR_RIR)).toBe('0');
    setPreguntarRir(true);
    expect(localStorage.getItem(CLAVE_PREGUNTAR_RIR)).toBe('1');
  });
  it('textoRir', () => {
    expect(textoRir(2)).toBe('RIR 2');
    expect(textoRir(0)).toBe('RIR 0');
    expect(textoRir(4)).toBe('RIR 4+');
    expect(textoRir(null)).toBe('');
    expect(textoRir(undefined)).toBe('');
  });
});
