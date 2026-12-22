// El front valida y normaliza la respuesta de /api/getEstadisticas: aquí se comprueba contra la salida REAL de calcularEstadisticas
// (si el Worker cambia un nombre o un tipo, esta prueba falla en vez de enseñar «NaN» en la página).
import { describe, it, expect } from 'vitest';
import { crearD1 } from './helpers/d1Fake';
import { esquemaCon0023 } from './helpers/esquema';
import { calcularEstadisticas, calcularRecords } from '../estadisticas/calcular';
import { esRespuestaEstadisticas, esRespuestaRecords, normalizarEstadisticas, cubiertoDe, planCalendario, filasRecordsRango, filasRecordsSiempre } from '../../mypr-fr/src/utils/estadisticas';
import { respuestaEjemplo } from '../../mypr-fr/src/__tests__/fixtures/estadisticas';

const ts = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const AHORA = ts('2026-12-16T12:00:00Z');

async function base() {
  const db: any = crearD1(esquemaCon0023());
  await db.exec(`
    INSERT INTO Users (UserId, Email, Password) VALUES (1, 'a@b.com', 'x');
    INSERT INTO GrupMuscular (GrupMuscularId, Nom) VALUES (1, 'Pecho'), (2, 'Tríceps');
    INSERT INTO Exercici (ExerciciId, Nom, UserId, GrupMuscular1, GrupMuscular2, Unitat, UsaPes) VALUES (1, 'Press banca', 1, 1, 2, 'reps', 1), (2, 'Plancha', 1, 2, NULL, 's', 0);
  `);
  const sesion = async (iso: string, ej: number, kg: number, reps: number) => {
    const e = Number((await db.prepare('INSERT INTO Entreno (UserId, Data, CargaTotal, Nom) VALUES (1,?,0,?) RETURNING EntrenoId').bind(ts(iso), 'E').first()).EntrenoId);
    await db.prepare('INSERT INTO Series (UserId, EntrenoId, ExerciciId, Kg, Reps, Carga, Completada) VALUES (1,?,?,?,?,?,1)').bind(e, ej, kg, reps, kg * reps).run();
  };
  await sesion('2026-11-02T08:00:00Z', 1, 80, 5);
  await sesion('2026-12-02T08:00:00Z', 1, 82.5, 5);
  await sesion('2026-12-09T08:00:00Z', 2, 0, 60);
  return db;
}

describe('contrato del front con el Worker', () => {
  it('la salida real de calcularEstadisticas pasa la validación y la normalización del front', async () => {
    const db = await base();
    for (const desde of ['2026-11-16', '2026-12-01', null]) {
      const r = await calcularEstadisticas(db, 1, AHORA, { desde, hasta: '2026-12-16', tzOffsetMin: 0 });
      expect(esRespuestaEstadisticas(r)).toBe(true);
      const n = normalizarEstadisticas(r)!;
      expect(n).not.toBeNull();
      expect(n.totales.duracion.mediaSeg === null || typeof n.totales.duracion.mediaSeg === 'number').toBe(true);
      const cub = cubiertoDe(n);
      expect(cub.desde <= cub.hasta).toBe(true);
      planCalendario({ desde, hasta: n.rango.hasta }, n.primeraSesion);
    }
  });

  it('una cuenta vacía también es válida', async () => {
    const db: any = crearD1(esquemaCon0023());
    await db.exec(`INSERT INTO Users (UserId, Email, Password) VALUES (1, 'a@b.com', 'x');`);
    const r = await calcularEstadisticas(db, 1, AHORA, { desde: '2026-11-16', hasta: '2026-12-16', tzOffsetMin: 0 });
    expect(normalizarEstadisticas(r)?.primeraSesion).toBeNull();
  });

  it('la respuesta de ejemplo del front tiene las mismas claves que la real', async () => {
    const db = await base();
    const real = await calcularEstadisticas(db, 1, AHORA, { desde: '2026-12-01', hasta: '2026-12-16', tzOffsetMin: 0 });
    const ej = respuestaEjemplo('2026-12-01', '2026-12-16', '2026-12-16');
    const claves = (o: any) => Object.keys(o).sort();
    expect(claves(ej)).toEqual(claves(real));
    expect(claves(ej.totales)).toEqual(claves(real.totales));
    expect(claves(ej.totales.duracion)).toEqual(claves(real.totales.duracion));
    expect(claves(ej.rango)).toEqual(claves(real.rango));
    expect(claves(ej.racha)).toEqual(claves(real.racha));
    expect(claves(ej.dias[0])).toEqual(claves(real.dias[0]));
    expect(claves(ej.grupos[0])).toEqual(claves(real.grupos[0]));
    expect(claves(ej.ejercicios[0])).toEqual(claves(real.ejercicios[0]));
    expect(claves(ej.records[0])).toEqual(claves(real.records[0]));
    expect(claves(ej.primeras[0])).toEqual(claves(real.primeras[0]));
    expect(claves(ej.anterior!)).toEqual(claves(real.anterior!));
  });

  it('getRecords: la salida real pasa la validación y se convierte en filas con nombre, medida y fecha', async () => {
    const db = await base();
    const r = await calcularRecords(db, 1, AHORA, 0);
    expect(esRespuestaRecords(r)).toBe(true);
    const filas = filasRecordsSiempre(r.records as any, '2026-12-16');
    expect(filas).toHaveLength(r.records.length);
    expect(r.records.length).toBeGreaterThan(0);
    for (const x of r.records) {
      expect(typeof x.ejercicioId).toBe('number');
      expect(typeof x.nombre).toBe('string');
      expect(typeof x.archivado).toBe('boolean');
      expect(['reps', 's', 'm']).toContain(x.unitat);
      expect(typeof x.usaPes).toBe('boolean');
      expect(Number.isFinite(x.marca.kg) && Number.isFinite(x.marca.cantidad)).toBe(true);
      expect(x.fecha).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('los récords del rango y el último récord previo cruzan con `ejercicios` sin dejar ids huérfanos', async () => {
    const db = await base();
    const dentro = await calcularEstadisticas(db, 1, AHORA, { desde: '2026-12-01', hasta: '2026-12-16', tzOffsetMin: 0 });
    const ids = new Set(dentro.ejercicios.map((e: any) => e.ejercicioId));
    for (const r of [...dentro.records, ...dentro.primeras]) expect(ids.has(r.ejercicioId)).toBe(true);
    expect(filasRecordsRango(normalizarEstadisticas(dentro)!, '2026-12-16').length).toBe(dentro.records.length);
    // Un rango sin récords propios pero con historial anterior trae `ultimoRecordPrevio` con nombre
    const sin = await calcularEstadisticas(db, 1, AHORA, { desde: '2026-12-10', hasta: '2026-12-16', tzOffsetMin: 0 });
    const n = normalizarEstadisticas(sin)!;
    expect(n.records).toEqual([]);
    expect(n.ultimoRecordPrevio).toMatchObject({ ejercicioId: expect.any(Number), fecha: expect.stringMatching(/^\d{4}-/), nombre: expect.any(String) });
  });

  it('`dias` llega hasta el domingo de la semana de `hasta` como máximo y `diasDesde` es un lunes que el cliente entiende', async () => {
    const db = await base();
    const r = await calcularEstadisticas(db, 1, AHORA, { desde: '2026-12-01', hasta: '2026-12-16', tzOffsetMin: 0 });
    for (const d of r.dias) { expect(d.fecha >= r.diasDesde).toBe(true); expect(d.fecha <= '2026-12-20').toBe(true); }
    expect(new Date(r.diasDesde + 'T00:00:00Z').getUTCDay()).toBe(1);
    const cub = cubiertoDe(normalizarEstadisticas(r)!);
    expect(cub.hasta >= r.rango.hasta).toBe(true);
  });
});
