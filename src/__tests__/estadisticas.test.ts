import { describe, it, expect, beforeEach } from 'vitest';
import { app } from '../index';
import { crearD1 } from './helpers/d1Fake';
import { esquemaCon0021, esquemaCon0023 } from './helpers/esquema';
import { generateJWT } from '../jwt';
import { calcularEstadisticas } from '../estadisticas/calcular';
import { sqlDetalle, SQL_FECHAS_SESION, SQL_MARCA_PREVIA, duracionValida } from '../estadisticas/sesiones';
import { marcaDe } from '../estadisticas/records';

const ts = (iso: string) => Math.floor(Date.parse(iso) / 1000);
// Miércoles 2026-12-16 a mediodía UTC
const AHORA = ts('2026-12-16T12:00:00Z');

let db: any;

const EJ = { PRESS: 1, PLANCHA: 2, ACARREO: 3, SENT: 4, DOMINADAS: 5, AJENO: 6 };

async function crearBase(esquema: string[]) {
  db = crearD1(esquema);
  await db.exec(`
    INSERT INTO Users (UserId, Email, Password) VALUES (1, 'a@b.com', 'x'), (2, 'c@d.com', 'x');
    INSERT INTO GrupMuscular (GrupMuscularId, Nom) VALUES (1, 'Pecho'), (2, 'Tríceps'), (3, 'Pierna');
    INSERT INTO Exercici (ExerciciId, Nom, UserId, GrupMuscular1, GrupMuscular2, Unitat, UsaPes) VALUES
      (1, 'Press banca', 1, 1, 2, 'reps', 1), (2, 'Plancha', 1, 3, NULL, 's', 0), (3, 'Acarreo', 1, 3, NULL, 'm', 1),
      (4, 'Sentadilla', 1, 3, NULL, 'reps', 1), (5, 'Dominadas', 1, 3, NULL, 'reps', 0), (6, 'Ajeno', 2, 1, NULL, 'reps', 1);
  `);
}
beforeEach(() => crearBase(esquemaCon0023()));

const entreno = async (userId: number, iso: string) =>
  Number((await db.prepare('INSERT INTO Entreno (UserId, Data, CargaTotal, Nom) VALUES (?,?,?,?) RETURNING EntrenoId').bind(userId, ts(iso), 0, 'E').first()).EntrenoId);
/** Serie; `hecha` por defecto true. La carga es kg × cantidad (suficiente para las pruebas). */
const serie = (userId: number, entrenoId: number, ej: number, kg: number, reps: number, hecha = true, feta: number | null = null) =>
  db.prepare('INSERT INTO Series (UserId, EntrenoId, ExerciciId, Kg, Reps, Carga, Completada, FetaEl) VALUES (?,?,?,?,?,?,?,?)')
    .bind(userId, entrenoId, ej, kg, reps, kg * reps, hecha ? 1 : 0, feta).run();
/** Entreno con una serie hecha */
const hecho = async (userId: number, iso: string, ej = EJ.PRESS, kg = 50, reps = 5) => { const e = await entreno(userId, iso); await serie(userId, e, ej, kg, reps); return e; };

const calcularRecordsPublico = async () => (await import('../estadisticas/calcular')).calcularRecords(db, 1, AHORA, 0);
const est = (desde: string | null, hasta: string, tzOffsetMin = 0, userId = 1, ahora = AHORA) =>
  calcularEstadisticas(db, userId, ahora, { desde, hasta, tzOffsetMin });

describe('qué cuenta como serie y sesión', () => {
  it('una serie planificada hoy sin hacer no cuenta, y un entreno de hoy sin marcas no es sesión', async () => {
    const e = await entreno(1, '2026-12-16T08:00:00Z');
    await serie(1, e, EJ.PRESS, 50, 5, false); await serie(1, e, EJ.PRESS, 50, 5, false);
    const r = await est('2026-12-01', '2026-12-16');
    expect(r.totales).toMatchObject({ sesiones: 0, dias: 0, series: 0, volumenKg: 0 });
    expect(r.primeraSesion).toBeNull();
  });

  it('hoy solo cuentan las series marcadas', async () => {
    const e = await entreno(1, '2026-12-16T08:00:00Z');
    await serie(1, e, EJ.PRESS, 50, 5, true); await serie(1, e, EJ.PRESS, 50, 5, false); await serie(1, e, EJ.PRESS, 50, 5, false);
    const r = await est('2026-12-01', '2026-12-16');
    expect(r.totales).toMatchObject({ sesiones: 1, series: 1, volumenKg: 250 });
  });

  it('un entreno antiguo sin ninguna marca cuenta con todas sus series', async () => {
    const e = await entreno(1, '2026-12-10T08:00:00Z');
    await serie(1, e, EJ.PRESS, 50, 5, false); await serie(1, e, EJ.PRESS, 50, 5, false); await serie(1, e, EJ.SENT, 100, 5, false);
    const r = await est('2026-12-01', '2026-12-16');
    expect(r.totales).toMatchObject({ sesiones: 1, dias: 1, series: 3, volumenKg: 1000 });
  });

  it('un entreno mixto de un día pasado cuenta solo las series hechas', async () => {
    const e = await entreno(1, '2026-12-11T08:00:00Z');
    await serie(1, e, EJ.PRESS, 50, 5, true); await serie(1, e, EJ.PRESS, 50, 5, true); await serie(1, e, EJ.PRESS, 80, 5, false);
    const r = await est('2026-12-01', '2026-12-16');
    expect(r.totales).toMatchObject({ sesiones: 1, series: 2, volumenKg: 500 });
    expect(r.dias).toEqual([{ fecha: '2026-12-11', entrenos: 1, series: 2, cargaTotal: 500 }]);
  });

  it('un entreno vacío no es sesión ni cuenta para la racha', async () => {
    await hecho(1, '2026-12-07T08:00:00Z');
    await entreno(1, '2026-12-08T08:00:00Z'); // vacío
    expect((await est('2026-12-01', '2026-12-16')).racha).toMatchObject({ actual: 0, mejor: 0, minDias: 2 });
    await hecho(1, '2026-12-09T08:00:00Z');
    const r = await est('2026-12-01', '2026-12-16');
    expect(r.racha).toMatchObject({ actual: 1, mejor: 1 });
    expect(r.totales).toMatchObject({ sesiones: 2, dias: 2 });
  });

  it('dos sesiones el mismo día son un día', async () => {
    await hecho(1, '2026-12-10T08:00:00Z'); await hecho(1, '2026-12-10T18:00:00Z');
    expect((await est('2026-12-01', '2026-12-16')).totales).toMatchObject({ sesiones: 2, dias: 1 });
  });
});

describe('límites del día con la zona horaria', () => {
  it('+60: un entreno a las 23:30 UTC es del día siguiente', async () => {
    await hecho(1, '2026-12-10T23:30:00Z');
    expect((await est('2026-12-10', '2026-12-10', 60)).totales.sesiones).toBe(0);
    expect((await est('2026-12-11', '2026-12-11', 60)).totales.sesiones).toBe(1);
    expect((await est('2026-12-10', '2026-12-10', 0)).totales.sesiones).toBe(1);
    expect((await est('2026-12-11', '2026-12-11', 60)).dias.map((d) => d.fecha)).toEqual(['2026-12-11']);
  });

  it('-300: un entreno a las 03:00 UTC es del día anterior', async () => {
    await hecho(1, '2026-12-11T03:00:00Z');
    expect((await est('2026-12-10', '2026-12-10', -300)).totales.sesiones).toBe(1);
    expect((await est('2026-12-11', '2026-12-11', -300)).totales.sesiones).toBe(0);
  });

  it('el borde exacto: el primer segundo del día entra y el último del anterior no', async () => {
    await hecho(1, '2026-12-10T22:59:59Z'); // 23:59:59 en +60 → día 10
    await hecho(1, '2026-12-10T23:00:00Z'); // 00:00:00 en +60 → día 11
    expect((await est('2026-12-11', '2026-12-11', 60)).totales.sesiones).toBe(1);
    expect((await est('2026-12-10', '2026-12-10', 60)).totales.sesiones).toBe(1);
  });

  it('«hoy» depende de la zona y un hasta futuro se recorta a hoy', async () => {
    const tarde = ts('2026-12-16T23:30:00Z');
    expect((await est('2026-12-01', '2027-01-31', 60, 1, tarde)).hoy).toBe('2026-12-17');
    const r = await est('2026-12-01', '2027-01-31', 0, 1, tarde);
    expect(r.rango).toMatchObject({ desde: '2026-12-01', hasta: '2026-12-16', dias: 16 });
  });
});

describe('récords', () => {
  const recs = (r: any) => r.records.map((x: any) => [x.ejercicioId, x.fecha, x.veces, x.marca, x.previa]);

  it('primera marca, empate y más repeticiones con el mismo peso no son récord; superar el peso sí', async () => {
    await hecho(1, '2026-11-01T10:00:00Z', EJ.PRESS, 80, 5); // primera marca (antes del rango)
    await hecho(1, '2026-12-01T10:00:00Z', EJ.PRESS, 80, 8); // mismo peso, más reps: no
    await hecho(1, '2026-12-05T10:00:00Z', EJ.PRESS, 82.5, 6); // récord
    await hecho(1, '2026-12-08T10:00:00Z', EJ.PRESS, 82.5, 6); // empate: no
    const r = await est('2026-12-01', '2026-12-16');
    expect(recs(r)).toEqual([[EJ.PRESS, '2026-12-05', 1, { kg: 82.5, cantidad: 6 }, { kg: 80, cantidad: 5 }]]);
    expect(r.primeras).toEqual([]);
    expect(r.ultimoRecordPrevio).toBeNull();
  });

  it('el primer entreno de un ejercicio es primera marca, no récord', async () => {
    await hecho(1, '2026-12-05T10:00:00Z', EJ.SENT, 100, 5);
    const r = await est('2026-12-01', '2026-12-16');
    expect(r.records).toEqual([]);
    expect(r.primeras).toEqual([{ ejercicioId: EJ.SENT, fecha: '2026-12-05', marca: { kg: 100, cantidad: 5 } }]);
    expect(r.ejercicios.map((e) => e.ejercicioId)).toContain(EJ.SENT);
  });

  it('varios récords en el rango: cuenta las veces y compara con la marca con la que empezó', async () => {
    await hecho(1, '2026-11-01T10:00:00Z', EJ.PRESS, 80, 5);
    await hecho(1, '2026-12-02T10:00:00Z', EJ.PRESS, 85, 5);
    await hecho(1, '2026-12-09T10:00:00Z', EJ.PRESS, 90, 3);
    const r = await est('2026-12-01', '2026-12-16');
    expect(recs(r)).toEqual([[EJ.PRESS, '2026-12-09', 2, { kg: 90, cantidad: 3 }, { kg: 80, cantidad: 5 }]]);
  });

  it('la marca previa puede ser anterior al detalle (se lee aparte)', async () => {
    // Detalle del rango de 30 días: desde el lunes 28 sep. Julio queda fuera.
    await hecho(1, '2026-07-01T10:00:00Z', EJ.SENT, 90, 5);
    await hecho(1, '2026-07-02T10:00:00Z', EJ.PRESS, 100, 5);
    await hecho(1, '2026-12-05T10:00:00Z', EJ.SENT, 95, 5); // supera 90: récord
    await hecho(1, '2026-12-06T10:00:00Z', EJ.PRESS, 90, 5); // por debajo de 100: ni récord ni primera marca
    const r = await est('2026-11-17', '2026-12-16');
    expect(recs(r)).toEqual([[EJ.SENT, '2026-12-05', 1, { kg: 95, cantidad: 5 }, { kg: 90, cantidad: 5 }]]);
    expect(r.primeras).toEqual([]);
  });

  it('en el entreno previo sin marcas cuentan todas las series; con marcas, solo ellas', async () => {
    const sin = await entreno(1, '2026-07-01T10:00:00Z'); await serie(1, sin, EJ.PRESS, 120, 3, false); // antiguo sin marcas: 120 vale
    const con = await entreno(1, '2026-07-02T10:00:00Z'); await serie(1, con, EJ.SENT, 100, 3, true); await serie(1, con, EJ.SENT, 200, 3, false); // 200 no vale
    await hecho(1, '2026-12-05T10:00:00Z', EJ.PRESS, 110, 5); // por debajo de 120
    await hecho(1, '2026-12-06T10:00:00Z', EJ.SENT, 110, 5); // supera 100 (no 200)
    const r = await est('2026-11-17', '2026-12-16');
    expect(r.records.map((x) => x.ejercicioId)).toEqual([EJ.SENT]);
  });

  it('ejercicios en segundos, sin peso, con metros y con peso', async () => {
    await hecho(1, '2026-11-20T10:00:00Z', EJ.PLANCHA, 0, 60); // 60 s
    await hecho(1, '2026-12-02T10:00:00Z', EJ.PLANCHA, 0, 75);
    await hecho(1, '2026-11-20T11:00:00Z', EJ.DOMINADAS, 0, 8);
    await hecho(1, '2026-12-02T11:00:00Z', EJ.DOMINADAS, 0, 8); // empate
    await hecho(1, '2026-12-03T11:00:00Z', EJ.DOMINADAS, 0, 10);
    await hecho(1, '2026-11-20T12:00:00Z', EJ.ACARREO, 40, 30); // 40 kg × 30 m
    await hecho(1, '2026-12-02T12:00:00Z', EJ.ACARREO, 40, 40); // mismo peso, más metros: no
    await hecho(1, '2026-12-04T12:00:00Z', EJ.ACARREO, 45, 20); // más peso: sí
    const r = await est('2026-12-01', '2026-12-16');
    const porId = Object.fromEntries(r.records.map((x) => [x.ejercicioId, x]));
    expect(porId[EJ.PLANCHA]).toMatchObject({ marca: { kg: 0, cantidad: 75 }, previa: { kg: 0, cantidad: 60 } });
    expect(porId[EJ.DOMINADAS]).toMatchObject({ marca: { kg: 0, cantidad: 10 }, previa: { kg: 0, cantidad: 8 }, veces: 1 });
    expect(porId[EJ.ACARREO]).toMatchObject({ marca: { kg: 45, cantidad: 20 }, previa: { kg: 40, cantidad: 30 } });
    expect(r.records).toHaveLength(3);
    expect(r.ejercicios.find((e) => e.ejercicioId === EJ.PLANCHA)).toMatchObject({ unitat: 's', usaPes: false });
  });

  it('dos sesiones el mismo día con récord en la segunda', async () => {
    await hecho(1, '2026-11-01T10:00:00Z', EJ.PRESS, 80, 5);
    await hecho(1, '2026-12-05T08:00:00Z', EJ.PRESS, 82.5, 5);
    await hecho(1, '2026-12-05T18:00:00Z', EJ.PRESS, 85, 5);
    expect(recs(await est('2026-12-01', '2026-12-16'))).toEqual([[EJ.PRESS, '2026-12-05', 2, { kg: 85, cantidad: 5 }, { kg: 80, cantidad: 5 }]]);
  });

  it('sin récords en el rango devuelve el último anterior', async () => {
    await hecho(1, '2026-11-01T10:00:00Z', EJ.PRESS, 80, 5);
    await hecho(1, '2026-11-05T10:00:00Z', EJ.PRESS, 82.5, 5);
    const r = await est('2026-12-01', '2026-12-16');
    expect(r.records).toEqual([]);
    expect(r.ultimoRecordPrevio).toEqual({ ejercicioId: EJ.PRESS, fecha: '2026-11-05', nombre: 'Press banca' });
  });

  it('marcaDe decodifica 82,5 kg sin errores de coma flotante', () => {
    expect(marcaDe(8250 * 1000000 + 6, null, { unitat: 'reps', usaPes: true })).toEqual({ kg: 82.5, cantidad: 6 });
    expect(marcaDe(0, null, { unitat: 'reps', usaPes: true })).toBeNull();
    expect(marcaDe(null, 12, { unitat: 'reps', usaPes: false })).toEqual({ kg: 0, cantidad: 12 });
  });
});

describe('períodos, «Todo», cuenta vacía y calendario', () => {
  it('período anterior de igual longitud, y null si empezaría antes de la primera sesión', async () => {
    await hecho(1, '2026-10-01T10:00:00Z');
    await hecho(1, '2026-11-20T10:00:00Z'); await hecho(1, '2026-11-21T10:00:00Z');
    await hecho(1, '2026-12-05T10:00:00Z');
    // 2026-12-01 a 12-16 son 16 días: el anterior es 11-15 a 11-30
    const r = await est('2026-12-01', '2026-12-16');
    expect(r.rango.dias).toBe(16);
    expect(r.totales.sesiones).toBe(1);
    expect(r.anterior).toEqual({ sesiones: 2, dias: 2, series: 2, volumenKg: 500 });
    // 90 días: el anterior (hasta hace 180 días) empieza antes de la primera sesión
    expect((await est('2026-09-17', '2026-12-16')).anterior).toBeNull();
    // exactamente en la primera sesión sí hay anterior
    expect((await est('2026-10-02', '2026-10-02')).anterior).toMatchObject({ sesiones: 1 });
  });

  it('«Todo» empieza en la primera sesión y no tiene período anterior', async () => {
    await hecho(1, '2026-03-04T10:00:00Z', EJ.PRESS, 60, 5);
    await hecho(1, '2026-12-10T10:00:00Z', EJ.PRESS, 70, 5);
    const r = await est(null, '2026-12-16');
    expect(r.primeraSesion).toBe('2026-03-04');
    expect(r.rango).toEqual({ desde: '2026-03-04', hasta: '2026-12-16', dias: 288 });
    expect(r.anterior).toBeNull();
    expect(r.totales.sesiones).toBe(2);
    expect(r.primeras).toEqual([{ ejercicioId: EJ.PRESS, fecha: '2026-03-04', marca: { kg: 60, cantidad: 5 } }]);
    expect(r.records.map((x) => [x.fecha, x.marca.kg, x.previa.kg])).toEqual([['2026-12-10', 70, 60]]);
    expect(r.diasDesde).toBe('2026-03-02');
    expect(r.dias.map((d) => d.fecha)).toEqual(['2026-03-04', '2026-12-10']);
  });

  it('cuenta vacía: ceros, listas vacías y sin primera sesión', async () => {
    for (const desde of ['2026-11-17', null]) {
      const r = await est(desde, '2026-12-16');
      expect(r).toMatchObject({
        v: 1, hoy: '2026-12-16', primeraSesion: null, anterior: null, dias: [], grupos: [], ejercicios: [], records: [], primeras: [], ultimoRecordPrevio: null,
        totales: { sesiones: 0, dias: 0, series: 0, volumenKg: 0, duracion: { mediaSeg: null, totalSeg: 0, medidas: 0 } },
        racha: { actual: 0, mejor: 0, minDias: 2 },
      });
    }
    expect((await est(null, '2026-12-16')).rango.dias).toBe(1);
  });

  it('el calendario cubre al menos 12 semanas que terminan en la de hasta, y todas las del rango', async () => {
    await hecho(1, '2026-09-29T10:00:00Z'); await hecho(1, '2026-12-14T10:00:00Z');
    const corto = await est('2026-12-10', '2026-12-16');
    expect(corto.diasDesde).toBe('2026-09-28'); // lunes de hace 11 semanas
    expect(corto.dias.map((d) => d.fecha)).toEqual(['2026-09-29', '2026-12-14']);
    expect(corto.totales.sesiones).toBe(1); // los totales son solo del rango
    const largo = await est('2026-06-01', '2026-12-16');
    expect(largo.diasDesde).toBe('2026-06-01');
  });

  it('grupos y ejercicios: una serie cuenta en cada grupo de su ejercicio', async () => {
    const e = await entreno(1, '2026-12-10T10:00:00Z');
    await serie(1, e, EJ.PRESS, 50, 5); await serie(1, e, EJ.PRESS, 50, 5); await serie(1, e, EJ.SENT, 100, 5);
    await hecho(1, '2026-12-11T10:00:00Z', EJ.SENT, 100, 5);
    const r = await est('2026-12-01', '2026-12-16');
    expect(r.grupos).toEqual([
      { grupoId: 1, nombre: 'Pecho', series: 2, volumenKg: 500 },
      { grupoId: 3, nombre: 'Pierna', series: 2, volumenKg: 1000 },
      { grupoId: 2, nombre: 'Tríceps', series: 2, volumenKg: 500 },
    ]);
    expect(r.ejercicios).toEqual([
      { ejercicioId: EJ.PRESS, nombre: 'Press banca', archivado: false, unitat: 'reps', usaPes: true, grupos: [1, 2], sesiones: 1, series: 2, volumenKg: 500 },
      { ejercicioId: EJ.SENT, nombre: 'Sentadilla', archivado: false, unitat: 'reps', usaPes: true, grupos: [3], sesiones: 2, series: 2, volumenKg: 1000 },
    ]);
  });

  it('un ejercicio borrado se muestra como «Ejercicio eliminado»', async () => {
    await hecho(1, '2026-12-10T10:00:00Z', 99, 50, 5);
    expect((await est('2026-12-01', '2026-12-16')).ejercicios[0]).toMatchObject({ ejercicioId: 99, nombre: 'Ejercicio eliminado' });
  });
});

describe('revisión A1: casos límite', () => {
  it('un entreno con Data anterior a 2000 no cuenta: «Todo» empieza en la primera sesión real', async () => {
    await db.exec(`INSERT INTO Entreno (EntrenoId, UserId, Data, CargaTotal) VALUES (900, 1, 0, 0);
      INSERT INTO Series (UserId, EntrenoId, ExerciciId, Kg, Reps, Carga, Completada) VALUES (1, 900, 1, 50, 5, 250, 1);`);
    await hecho(1, '2026-12-10T10:00:00Z');
    const r = await est(null, '2026-12-16');
    expect(r.primeraSesion).toBe('2026-12-10');
    expect(r.rango).toMatchObject({ desde: '2026-12-10', dias: 7 });
    expect(r.totales.sesiones).toBe(1);
    expect((await calcularRecordsPublico()).records.every((x: any) => x.fecha >= '2000-01-01')).toBe(true);
  });

  it('una serie pesada sin hacer en un entreno mixto no es récord (con y sin peso)', async () => {
    await hecho(1, '2026-12-01T10:00:00Z', EJ.PRESS, 80, 5);
    await hecho(1, '2026-12-01T11:00:00Z', EJ.DOMINADAS, 0, 8);
    const e = await entreno(1, '2026-12-05T10:00:00Z');
    await serie(1, e, EJ.PRESS, 80, 5, true); await serie(1, e, EJ.PRESS, 120, 5, false);
    await serie(1, e, EJ.DOMINADAS, 0, 8, true); await serie(1, e, EJ.DOMINADAS, 0, 20, false);
    const r = await est('2026-12-02', '2026-12-16');
    expect(r.records).toEqual([]);
  });

  it('un entreno antiguo creado después (id mayor, fecha anterior) se ordena por fecha', async () => {
    await hecho(1, '2026-12-05T10:00:00Z', EJ.PRESS, 90, 5); // id 1
    await hecho(1, '2026-12-01T10:00:00Z', EJ.PRESS, 80, 5); // id 2, más antiguo: es la primera marca
    const r = await est('2026-11-01', '2026-12-16');
    expect(r.primeras.map((p) => p.fecha)).toEqual(['2026-12-01']);
    expect(r.records.map((x) => [x.fecha, x.previa.kg, x.marca.kg])).toEqual([['2026-12-05', 80, 90]]);
  });

  it('un entreno futuro no cambia la racha ni la primera sesión', async () => {
    await hecho(1, '2026-12-20T10:00:00Z'); await hecho(1, '2026-12-21T10:00:00Z');
    const r = await est(null, '2026-12-16');
    expect(r.primeraSesion).toBeNull();
    expect(r.racha).toMatchObject({ actual: 0, mejor: 0 });
    expect(r.totales.sesiones).toBe(0);
  });

  it('90 días con período anterior: totales del rango, anterior y calendario', async () => {
    await hecho(1, '2026-03-01T10:00:00Z');
    await hecho(1, '2026-07-01T10:00:00Z'); // período anterior (hace ~167-90 días)
    await hecho(1, '2026-11-01T10:00:00Z');
    const r = await est('2026-09-18', '2026-12-16'); // 90 días; el anterior es 2026-06-20 a 2026-09-17
    expect(r.rango.dias).toBe(90);
    expect(r.totales.sesiones).toBe(1);
    expect(r.anterior).toMatchObject({ sesiones: 1 });
    expect(r.dias.map((d) => d.fecha)).toEqual(['2026-11-01']);
  });

  it('ultimoRecordPrevio es null si hay récords dentro del rango', async () => {
    await hecho(1, '2026-10-01T10:00:00Z', EJ.PRESS, 70, 5);
    await hecho(1, '2026-10-05T10:00:00Z', EJ.PRESS, 75, 5);
    await hecho(1, '2026-12-05T10:00:00Z', EJ.PRESS, 80, 5);
    const r = await est('2026-12-01', '2026-12-16');
    expect(r.records).toHaveLength(1);
    expect(r.ultimoRecordPrevio).toBeNull();
  });

  it('desde y hasta futuros se recortan a hoy', async () => {
    await hecho(1, '2026-12-10T10:00:00Z');
    const r = await est('2027-01-10', '2027-02-10');
    expect(r.rango).toEqual({ desde: '2026-12-16', hasta: '2026-12-16', dias: 1 });
    expect(r.totales.sesiones).toBe(0);
  });

  it('un grupo repetido en un ejercicio cuenta una vez', async () => {
    await db.exec('UPDATE Exercici SET GrupMuscular2 = 3 WHERE ExerciciId = 4');
    await hecho(1, '2026-12-10T10:00:00Z', EJ.SENT, 100, 5);
    const r = await est('2026-12-01', '2026-12-16');
    expect(r.grupos).toEqual([{ grupoId: 3, nombre: 'Pierna', series: 1, volumenKg: 500 }]);
    expect(r.ejercicios[0].grupos).toEqual([3]);
  });

  it('dias trae también los días de la semana de hasta posteriores a hasta', async () => {
    await hecho(1, '2026-12-10T10:00:00Z'); // jueves
    await hecho(1, '2026-12-11T10:00:00Z'); // viernes
    const r = await est('2026-12-07', '2026-12-10'); // lunes a jueves
    expect(r.totales.sesiones).toBe(1);
    expect(r.dias.map((d) => d.fecha)).toEqual(['2026-12-10', '2026-12-11']);
  });

  it('«Todo» con hasta anterior a la primera sesión no da un rango invertido', async () => {
    await hecho(1, '2026-12-10T10:00:00Z');
    const r = await est(null, '2026-12-08');
    expect(r.rango.dias).toBeGreaterThanOrEqual(1);
    expect(r.rango.desde <= r.rango.hasta).toBe(true);
  });

  it('un ejercicio borrado no sale en records ni primeras pero sí en ejercicios', async () => {
    await hecho(1, '2026-12-10T10:00:00Z', 99, 50, 5);
    const r = await est('2026-12-01', '2026-12-16');
    expect(r.primeras).toEqual([]);
    expect(r.ejercicios.map((e) => e.ejercicioId)).toEqual([99]);
  });

  it('EXPLAIN usa idx_entreno_user_data en el detalle', () => {
    const p = (db._db.prepare('EXPLAIN QUERY PLAN ' + sqlDetalle(true)).all(1, 0, 9e9) as any[]).map((f) => String(f.detail)).join('\n');
    expect(p).toMatch(/idx_entreno_user_data \(UserId=\? AND Data>\? AND Data<\?\)/);
  });
});

describe('duración', () => {
  const sesionConHoras = async (iso: string, minutos: number, n = 4) => {
    const e = await entreno(1, iso);
    const t0 = ts(iso);
    for (let i = 0; i < n; i++) await serie(1, e, EJ.PRESS, 50, 5, true, t0 + Math.round((minutos * 60 * i) / (n - 1)));
  };

  it('media y total con 3 o más sesiones medidas; sin ellas, media null', async () => {
    await sesionConHoras('2026-12-08T10:00:00Z', 60); await sesionConHoras('2026-12-09T10:00:00Z', 30);
    let r = await est('2026-12-01', '2026-12-16');
    expect(r.totales.duracion).toEqual({ mediaSeg: null, totalSeg: 5400, medidas: 2 });
    await sesionConHoras('2026-12-10T10:00:00Z', 90);
    r = await est('2026-12-01', '2026-12-16');
    expect(r.totales.duracion).toEqual({ mediaSeg: 3600, totalSeg: 10800, medidas: 3 });
  });

  it('una sesión demasiado corta o sin horas no se mide', async () => {
    await sesionConHoras('2026-12-08T10:00:00Z', 5); // 5 min: no vale
    await hecho(1, '2026-12-09T10:00:00Z'); // sin hora
    expect((await est('2026-12-01', '2026-12-16')).totales.duracion.medidas).toBe(0);
  });

  it('duracionValida respeta los umbrales', () => {
    expect(duracionValida(4, 4, 0, 3600)).toBe(3600);
    expect(duracionValida(4, 2, 0, 3600)).toBeNull(); // menos de 3 horas
    expect(duracionValida(10, 7, 0, 3600)).toBeNull(); // menos del 80 %
    expect(duracionValida(4, 4, 0, 599)).toBeNull();
    expect(duracionValida(4, 4, 0, 4 * 3600 + 1)).toBeNull();
    expect(duracionValida(4, 4, 0, 4 * 3600)).toBe(4 * 3600);
  });

  it('funciona sin la columna FetaEl (0023 sin aplicar)', async () => {
    await crearBase(esquemaCon0021());
    await db.exec(`INSERT INTO Entreno (EntrenoId, UserId, Data, CargaTotal) VALUES (1, 1, ${ts('2026-12-10T10:00:00Z')}, 0);
      INSERT INTO Series (UserId, EntrenoId, ExerciciId, Kg, Reps, Carga, Completada) VALUES (1, 1, 1, 50, 5, 250, 1), (1, 1, 1, 60, 5, 300, 1);`);
    const r = await est('2026-12-01', '2026-12-16');
    expect(r.totales).toMatchObject({ sesiones: 1, series: 2, volumenKg: 550, duracion: { mediaSeg: null, totalSeg: 0, medidas: 0 } });
  });
});

describe('aislamiento entre usuarios', () => {
  it('los datos de otra cuenta no alteran ningún valor', async () => {
    await hecho(1, '2026-11-01T10:00:00Z', EJ.PRESS, 80, 5);
    await hecho(1, '2026-12-05T10:00:00Z', EJ.PRESS, 85, 5); await hecho(1, '2026-12-06T10:00:00Z', EJ.PLANCHA, 0, 60);
    const antes = await est('2026-12-01', '2026-12-16');
    const antesTodo = await est(null, '2026-12-16');
    // El otro usuario entrena más, con récords y con series sobre ids de ejercicio del primero
    for (const d of ['2026-10-01', '2026-11-02', '2026-12-02', '2026-12-05', '2026-12-08', '2026-12-09']) {
      await hecho(2, `${d}T10:00:00Z`, EJ.AJENO, 200, 10);
      await hecho(2, `${d}T11:00:00Z`, EJ.PRESS, 300, 10);
    }
    expect(await est('2026-12-01', '2026-12-16')).toEqual(antes);
    expect(await est(null, '2026-12-16')).toEqual(antesTodo);
    // Y a la inversa: el otro solo ve lo suyo
    const otro = await est('2026-12-01', '2026-12-16', 0, 2);
    expect(otro.totales.sesiones).toBe(8);
    expect(otro.ejercicios.map((e) => e.nombre)).toEqual(['Ejercicio eliminado', 'Ajeno']); // el id 1 es del otro usuario: sin fila en SU Exercici
  });
});

describe('plan de consultas', () => {
  const plan = (sql: string, ...args: unknown[]) =>
    (db._db.prepare('EXPLAIN QUERY PLAN ' + sql).all(...args) as any[]).map((f) => String(f.detail));

  it('ninguna consulta recorre Series ni Entreno enteras', () => {
    const planes = [
      plan(sqlDetalle(true), 1, 0, 9e9), plan(sqlDetalle(false), 1, 0, 9e9),
      plan(SQL_FECHAS_SESION, 1, 9e9, 5e9), plan(SQL_MARCA_PREVIA, 1, 9e9),
    ];
    for (const p of planes) {
      expect(p.length).toBeGreaterThan(0);
      for (const linea of p) expect(linea, linea).not.toMatch(/^SCAN (S|E|Series|Entreno)\b/);
    }
  });
});

describe('rutas', () => {
  const llamar = async (ruta: string, userId: number | null, body: unknown) => {
    const token = userId ? await generateJWT({ email: 'x@y.com', UserId: userId }, 'secreto-de-pruebas') : '';
    const res = await app.fetch(new Request('https://mypr.test' + ruta, {
      method: 'POST', body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    }), { DB: db, jwt_secret: 'secreto-de-pruebas' } as any);
    return { status: res.status, cache: res.headers.get('Cache-Control'), body: await res.json().catch(() => null) as any };
  };
  const hace = (dias: number) => new Date(Date.now() - dias * 86400_000).toISOString();
  const dia = (dias: number) => hace(dias).slice(0, 10);

  it('exigen sesión', async () => {
    expect((await llamar('/api/getEstadisticas', null, { desde: null, hasta: '2026-12-16', tzOffsetMin: 0 })).status).toBe(401);
    expect((await llamar('/api/getRecords', null, { tzOffsetMin: 0 })).status).toBe(401);
  });

  it('getEstadisticas devuelve el contrato del usuario del token', async () => {
    await hecho(1, hace(3), EJ.PRESS, 80, 5); await hecho(2, hace(3), EJ.AJENO, 50, 5);
    const r = await llamar('/api/getEstadisticas', 1, { desde: dia(10), hasta: dia(0), tzOffsetMin: 0, userId: 2 });
    expect(r.status).toBe(200);
    expect(r.cache).toBe('no-store');
    expect(r.body.v).toBe(1);
    expect(r.body.totales.sesiones).toBe(1);
    expect(r.body.ejercicios.map((e: any) => e.nombre)).toEqual(['Press banca']);
    expect(Object.keys(r.body).sort()).toEqual(['anterior', 'dias', 'diasDesde', 'ejercicios', 'grupos', 'hoy', 'primeraSesion', 'primeras', 'racha', 'rango', 'records', 'totales', 'ultimoRecordPrevio', 'v']);
  });

  it('valida el cuerpo: fechas imposibles, anteriores a 2000, invertidas y desfase', async () => {
    for (const malo of [
      { desde: '2026-02-30', hasta: '2026-12-16', tzOffsetMin: 0 },
      { desde: '1999-12-31', hasta: '2026-12-16', tzOffsetMin: 0 },
      { desde: '2026-12-16', hasta: '2026-12-01', tzOffsetMin: 0 },
      { desde: null, hasta: '2026-12-16', tzOffsetMin: 900 },
      { hasta: '2026-12-16', tzOffsetMin: 0 },
      {},
    ]) expect((await llamar('/api/getEstadisticas', 1, malo)).status, JSON.stringify(malo)).toBe(400);
  });

  it('getRecords devuelve la marca vigente y la fecha en que se alcanzó, incluidos los archivados', async () => {
    await hecho(1, '2026-11-01T10:00:00Z', EJ.PRESS, 80, 5);
    await hecho(1, '2026-11-10T10:00:00Z', EJ.PRESS, 85, 5);
    await hecho(1, '2026-11-20T10:00:00Z', EJ.PRESS, 85, 8); // misma marca: la fecha sigue siendo la primera
    await hecho(1, '2026-11-12T10:00:00Z', EJ.PLANCHA, 0, 90);
    await hecho(1, '2026-10-12T10:00:00Z', EJ.DOMINADAS, 0, 9);
    await db.exec('UPDATE Exercici SET Archivat = 1 WHERE ExerciciId = 5');
    await hecho(2, '2026-12-01T10:00:00Z', EJ.AJENO, 500, 1);
    const r = await llamar('/api/getRecords', 1, { tzOffsetMin: 0 });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ v: 1, records: [
      { ejercicioId: EJ.PLANCHA, nombre: 'Plancha', archivado: false, unitat: 's', usaPes: false, marca: { kg: 0, cantidad: 90 }, fecha: '2026-11-12' },
      { ejercicioId: EJ.PRESS, nombre: 'Press banca', archivado: false, unitat: 'reps', usaPes: true, marca: { kg: 85, cantidad: 5 }, fecha: '2026-11-10' },
      { ejercicioId: EJ.DOMINADAS, nombre: 'Dominadas', archivado: true, unitat: 'reps', usaPes: false, marca: { kg: 0, cantidad: 9 }, fecha: '2026-10-12' },
    ] });
  });
});
