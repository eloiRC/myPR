import { describe, expect, it } from 'vitest';
import './offlineHelpers';
import { aplicarPlan, crearOperacion, planificarEncolado } from '../offline/outbox';
import type { MapaIds, NuevaOperacion, Operacion } from '../offline/tipos';
import { entorno } from './offlineHelpers';

// Hora real de la marca (fetaEl, ms epoch) en la cola offline: sobrevive al compactado y viaja tal cual al sincronizar.

const MAPA: MapaIds = { entrenos: {}, series: {} };
const T0 = 1_000_000;
function cola(...nuevas: NuevaOperacion[]): Operacion[] {
  let ops: Operacion[] = [];
  let seq = 1;
  for (const n of nuevas) {
    const plan = planificarEncolado(ops, crearOperacion(n, T0), MAPA, T0);
    if (plan.anadir) plan.anadir.seq = seq++;
    ops = aplicarPlan(ops, plan);
  }
  return ops;
}
const marcar = (extra: Record<string, unknown> = {}): NuevaOperacion => ({ kind: 'marcarSerieCompletada', serieId: 5, entrenoId: 7, completada: true, previa: false, ...extra } as NuevaOperacion);
const H18 = Date.parse('2026-06-10T18:00:00Z');

describe('fetaEl en el compactado', () => {
  it('la operaciÃ³n conserva la hora; sin ella (cola antigua) no gana el campo', () => {
    expect(cola(marcar({ fetaEl: H18 }))[0]).toMatchObject({ fetaEl: H18 });
    expect('fetaEl' in cola(marcar())[0]).toBe(false);
  });
  it('marcar y luego elegir RIR (sin hora) conserva la hora de la marca', () => {
    const ops = cola(marcar({ fetaEl: H18 }), marcar({ previa: true, rir: 2 }));
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({ fetaEl: H18, rir: 2 });
  });
  it('marcar, desmarcar y marcar antes de enviar deja la hora del Ãºltimo marcar', () => {
    const ops = cola(
      marcar({ previa: false, fetaEl: H18 }),
      marcar({ completada: false, previa: true }),
      marcar({ previa: false, fetaEl: H18 + 600_000 }),
    );
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({ completada: true, fetaEl: H18 + 600_000 });
  });
  it('desmarcar una marca ya intentada deja una operaciÃ³n sin hora', () => {
    let ops = cola(marcar({ previa: false, fetaEl: H18 }));
    ops = ops.map(o => ({ ...o, attempts: 1 }) as Operacion);
    const plan = planificarEncolado(ops, crearOperacion(marcar({ completada: false, previa: false }), T0), MAPA, T0);
    const fin = aplicarPlan(ops, plan);
    expect(fin[0]).toMatchObject({ completada: false });
    expect('fetaEl' in fin[0]).toBe(false);
  });
});

describe('compactado de marcas sobre una serie que ya estaba hecha (M3)', () => {
  it('dos RIR seguidos sin enviar: no se anulan y gana el Ãºltimo', () => {
    const ops = cola(marcar({ previa: true, rir: 2 }), marcar({ previa: true, rir: 0 }));
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({ completada: true, rir: 0 });
  });
  it('desmarcar y volver a marcar sin conexiÃ³n: queda marcada con la hora de la Ãºltima marca', () => {
    const ops = cola(marcar({ completada: false, previa: true }), marcar({ previa: false, fetaEl: H18 }));
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({ completada: true, fetaEl: H18 });
  });
  it('marcar y desmarcar una serie pendiente sin enviar sigue anulÃ¡ndose', () => {
    expect(cola(marcar({ previa: false, fetaEl: H18 }), marcar({ completada: false, previa: true }))).toHaveLength(0);
  });
});

describe('fetaEl hacia el servidor', () => {
  const sembrar = (s: any) => {
    s.entrenos.set(7, { EntrenoId: 7, Data: 1 });
    s.series.set(50, { SerieId: 50, EntrenoId: 7, exerciciId: 1, kg: 60, reps: 8, completada: false, orden: 1 });
  };
  it('marcar a las 18:00 y sincronizar despuÃ©s manda las 18:00; sin hora, el cuerpo de siempre', async () => {
    const e1 = await entorno();
    sembrar(e1.servidor);
    await e1.cola.encolar({ kind: 'marcarSerieCompletada', serieId: 50, entrenoId: 7, completada: true, fetaEl: H18 });
    await e1.cola.sync();
    expect(e1.servidor.llamadasDe('marcarSerieCompletada')[0].body).toEqual({ serieId: 50, completada: true, fetaEl: H18 });

    const e2 = await entorno();
    sembrar(e2.servidor);
    await e2.cola.encolar({ kind: 'marcarSerieCompletada', serieId: 50, entrenoId: 7, completada: true });
    await e2.cola.sync();
    expect(e2.servidor.llamadasDe('marcarSerieCompletada')[0].body).toEqual({ serieId: 50, completada: true });
  });
  it('un reintento tras perder la respuesta manda la misma hora', async () => {
    const e = await entorno();
    sembrar(e.servidor);
    let primera = true;
    e.servidor.perderRespuesta = op => (op === 'marcarSerieCompletada' && primera ? !(primera = false) : false);
    await e.cola.encolar({ kind: 'marcarSerieCompletada', serieId: 50, entrenoId: 7, completada: true, previa: false, fetaEl: H18 });
    await e.cola.sync();
    await e.cola.sync(true);
    const cuerpos = e.servidor.llamadasDe('marcarSerieCompletada').map(l => (l.body as any).fetaEl);
    expect(cuerpos).toEqual([H18, H18]);
  });
});
