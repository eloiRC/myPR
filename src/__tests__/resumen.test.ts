import { describe, it, expect, beforeEach } from 'vitest';
import { app } from '../index';
import { crearD1 } from './helpers/d1Fake';
import { esquemaCon0015 } from './helpers/esquema';
import { generateJWT } from '../jwt';
import { calcularRacha, calcularResumen, diaLocal, indiceSemana } from '../resumen';

const ts = (iso: string) => Math.floor(Date.parse(iso) / 1000);
// Miércoles 2026-12-16 a mediodía UTC
const AHORA = ts('2026-12-16T12:00:00Z');

let db: any;

const entreno = async (userId: number, iso: string, carga = 1000, nom = 'E') =>
  Number((await db.prepare('INSERT INTO Entreno (UserId, Data, CargaTotal, Nom) VALUES (?,?,?,?) RETURNING EntrenoId').bind(userId, ts(iso), carga, nom).first()).EntrenoId);
// Entreno con una serie sin marcar: cuenta como sesión solo si es de un día anterior a hoy (entreno antiguo sin marcas)
const sesion = async (userId: number, iso: string) => { const id = await entreno(userId, iso); await serie(userId, id, 1); return id; };
const serie = (userId: number, entrenoId: number, exerciciId: number, pr = 0) =>
  db.prepare('INSERT INTO Series (UserId, EntrenoId, ExerciciId, Kg, Reps, Carga, PR) VALUES (?,?,?,?,?,?,?)').bind(userId, entrenoId, exerciciId, 50, 5, 250, pr).run();

beforeEach(async () => {
  db = crearD1(esquemaCon0015());
  await db.exec(`
    INSERT INTO Users (UserId, Email, Password) VALUES (1, 'a@b.com', 'x'), (2, 'c@d.com', 'x');
    INSERT INTO GrupMuscular (GrupMuscularId, Nom) VALUES (1, 'Pecho'), (2, 'Tríceps'), (3, 'Pierna');
    INSERT INTO Exercici (ExerciciId, Nom, UserId, GrupMuscular1, GrupMuscular2) VALUES (1, 'Press banca', 1, 1, 2), (2, 'Sentadilla', 1, 3, NULL), (3, 'Ajeno', 2, 1, NULL);
  `);
});

describe('calcularRacha', () => {
  it('sin entrenos: 0', () => {
    expect(calcularRacha([], '2026-12-16')).toEqual({ actual: 0, mejor: 0 });
  });
  it('semana en curso sin cumplir no rompe la racha', () => {
    // semanas del 23 nov y 30 nov y 7 dic con 2 días; la actual (14 dic) solo 1
    const f = ['2026-11-23', '2026-11-24', '2026-11-30', '2026-12-02', '2026-12-07', '2026-12-09', '2026-12-14'];
    expect(calcularRacha(f, '2026-12-16').actual).toBe(3);
  });
  it('la semana en curso cumplida suma una', () => {
    const f = ['2026-12-07', '2026-12-09', '2026-12-14', '2026-12-15'];
    expect(calcularRacha(f, '2026-12-16').actual).toBe(2);
  });
  it('una semana entera sin cumplir la rompe', () => {
    const f = ['2026-11-30', '2026-12-01', /* 7 dic: solo 1 */ '2026-12-08', '2026-12-14', '2026-12-15'];
    expect(calcularRacha(f, '2026-12-16')).toEqual({ actual: 1, mejor: 1 });
  });
  it('mejor racha del historial', () => {
    const f = ['2026-01-05', '2026-01-06', '2026-01-12', '2026-01-13', '2026-01-19', '2026-01-20', '2026-12-14', '2026-12-15'];
    expect(calcularRacha(f, '2026-12-16')).toEqual({ actual: 1, mejor: 3 });
  });
  it('dos entrenos el mismo día cuentan como un día', () => {
    expect(calcularRacha(['2026-12-14'], '2026-12-16').actual).toBe(0);
  });
  it('lunes y domingo son semanas distintas', () => {
    expect(indiceSemana('2026-12-13')).toBe(indiceSemana('2026-12-07'));
    expect(indiceSemana('2026-12-14')).toBe(indiceSemana('2026-12-13') + 1);
    // domingo + lunes seguidos no forman una semana
    expect(calcularRacha(['2026-12-13', '2026-12-14'], '2026-12-16').actual).toBe(0);
  });
});

describe('calcularResumen', () => {
  it('usuario vacío', async () => {
    const r = await calcularResumen(db, 1, AHORA, 0);
    expect(r).toMatchObject({ hoy: '2026-12-16', desde: '2026-09-28', dias: [], grupos: [], entrenosMes: 0, entrenosTotal: 0, prs: { total: 0, ultimos30: 0 }, seriesDistintas: 0, racha: { actual: 0, mejor: 0, minDias: 2 } });
  });

  it('agrega por día: entrenos, series y carga', async () => {
    const a = await entreno(1, '2026-12-14T08:00:00Z', 2000);
    const b = await entreno(1, '2026-12-14T18:00:00Z', 3000);
    await serie(1, a, 1); await serie(1, a, 1); await serie(1, b, 2);
    const r = await calcularResumen(db, 1, AHORA, 0);
    expect(r.dias).toEqual([{ fecha: '2026-12-14', entrenos: 2, series: 3, cargaTotal: 750 }]);
  });

  it('la ventana empieza el lunes de hace 11 semanas y excluye lo anterior y el futuro', async () => {
    await sesion(1, '2026-09-27T10:00:00Z'); // domingo antes de la ventana
    await sesion(1, '2026-09-28T10:00:00Z'); // primer lunes
    await sesion(1, '2026-12-17T10:00:00Z'); // mañana
    const r = await calcularResumen(db, 1, AHORA, 0);
    expect(r.desde).toBe('2026-09-28');
    expect(r.dias.map((d) => d.fecha)).toEqual(['2026-09-28']);
    expect(r.entrenosMes).toBe(0);
    expect(r.entrenosTotal).toBe(3);
  });

  it('entrenos del mes: límite de mes y solo hasta hoy', async () => {
    await sesion(1, '2026-11-30T23:00:00Z');
    await sesion(1, '2026-12-01T00:30:00Z');
    await sesion(1, '2026-12-15T09:00:00Z');
    expect((await calcularResumen(db, 1, AHORA, 0)).entrenosMes).toBe(2);
  });

  it('zona horaria: el desplazamiento mueve el día local y el mes', async () => {
    await sesion(1, '2026-11-30T23:30:00Z'); // 1 dic 00:30 en +60
    const utc = await calcularResumen(db, 1, AHORA, 0);
    const es = await calcularResumen(db, 1, AHORA, 60);
    expect(utc.entrenosMes).toBe(0);
    expect(es.entrenosMes).toBe(1);
    expect(es.dias[0].fecha).toBe('2026-12-01');
    expect(diaLocal(ts('2026-12-16T23:30:00Z'), 60)).toBe('2026-12-17');
    // «hoy» también se desplaza
    expect((await calcularResumen(db, 1, ts('2026-12-16T23:30:00Z'), 60)).hoy).toBe('2026-12-17');
  });

  it('PRs: un récord por ejercicio, en el primer entreno que alcanzó la marca vigente', async () => {
    const viejo = await entreno(1, '2026-10-01T10:00:00Z');
    const nuevo = await entreno(1, '2026-12-10T10:00:00Z');
    await serie(1, viejo, 1, 0); // marca superada después: ya no lleva PR
    await serie(1, nuevo, 1, 1); await serie(1, nuevo, 1, 1); // empate en el mismo entreno: una vez
    await serie(1, nuevo, 2, 1);
    await serie(1, nuevo, 2, 0);
    const r = await calcularResumen(db, 1, AHORA, 0);
    expect(r.prs).toMatchObject({ total: 2, ultimos30: 2 });
  });

  it('PRs: el empate de una marca en entrenos posteriores no cuenta como récord nuevo', async () => {
    const primero = await entreno(1, '2026-10-01T10:00:00Z'); // alcanzó la marca hace meses
    const empate1 = await entreno(1, '2026-12-01T10:00:00Z');
    const empate2 = await entreno(1, '2026-12-10T10:00:00Z');
    await serie(1, primero, 1, 1); await serie(1, empate1, 1, 1); await serie(1, empate2, 1, 1);
    const nuevo = await entreno(1, '2026-12-12T10:00:00Z');
    await serie(1, nuevo, 2, 1); // ejercicio 2: récord primera vez dentro de los 30 días
    const r = await calcularResumen(db, 1, AHORA, 0);
    expect(r.prs).toMatchObject({ total: 2, ultimos30: 1 });
  });

  it('PRs: el día 30 entra y el 31 no', async () => {
    const a = await entreno(1, '2026-11-17T10:00:00Z'); // hace 29 días: dentro
    const b = await entreno(1, '2026-11-16T10:00:00Z'); // hace 30 días: fuera
    await serie(1, a, 1, 1); await serie(1, b, 2, 1);
    expect((await calcularResumen(db, 1, AHORA, 0)).prs).toMatchObject({ total: 2, ultimos30: 1 });
  });

  it('zona horaria negativa: el desplazamiento retrasa el día y el mes', async () => {
    await sesion(1, '2026-12-01T03:00:00Z'); // 30 nov 22:00 en -300
    const utc = await calcularResumen(db, 1, AHORA, 0);
    const us = await calcularResumen(db, 1, AHORA, -300);
    expect(utc.entrenosMes).toBe(1);
    expect(us.entrenosMes).toBe(0);
    expect(us.dias[0].fecha).toBe('2026-11-30');
    // el fin de hoy también se desplaza: un entreno a las 02:00 UTC de mañana sigue siendo hoy en -300
    const hoyLocal = await sesion(1, '2026-12-17T02:00:00Z');
    await db.prepare('UPDATE Series SET Completada = 1 WHERE EntrenoId = ?').bind(hoyLocal).run(); // hoy solo cuentan las marcadas
    expect((await calcularResumen(db, 1, AHORA, -300)).dias.map((d) => d.fecha)).toEqual(['2026-11-30', '2026-12-16']);
  });

  it('series por grupo: una serie cuenta en cada grupo de su ejercicio, últimos 30 días, ordenado', async () => {
    const reciente = await entreno(1, '2026-12-10T10:00:00Z');
    const antiguo = await entreno(1, '2026-10-10T10:00:00Z');
    await serie(1, reciente, 1); await serie(1, reciente, 1); await serie(1, reciente, 2);
    await serie(1, antiguo, 2); await serie(1, antiguo, 2);
    const r = await calcularResumen(db, 1, AHORA, 0);
    expect(r.seriesDistintas).toBe(3); // el total no repite la serie de press banca en Pecho y Tríceps
    expect(r.grupos).toEqual([
      { grupoId: 1, nombre: 'Pecho', series: 2 },
      { grupoId: 2, nombre: 'Tríceps', series: 2 },
      { grupoId: 3, nombre: 'Pierna', series: 1 },
    ]);
  });

  it('los datos de otros usuarios no se mezclan', async () => {
    const mio = await entreno(1, '2026-12-14T10:00:00Z');
    const ajeno = await entreno(2, '2026-12-15T10:00:00Z');
    await serie(1, mio, 1, 1);
    await serie(2, ajeno, 3, 1); await serie(2, ajeno, 3, 1);
    const r = await calcularResumen(db, 1, AHORA, 0);
    expect(r.dias).toEqual([{ fecha: '2026-12-14', entrenos: 1, series: 1, cargaTotal: 250 }]);
    expect(r.prs).toMatchObject({ total: 1, ultimos30: 1 });
    expect(r.entrenosMes).toBe(1);
    expect(r.grupos.reduce((n, g) => n + g.series, 0)).toBe(2);
  });
});

describe('POST /api/getResumenEntrenos', () => {
  const llamar = async (userId: number | null, body: unknown = {}) => {
    const token = userId ? await generateJWT({ email: 'x@y.com', UserId: userId }, 'secreto-de-pruebas') : '';
    const res = await app.fetch(new Request('https://mypr.test/api/getResumenEntrenos', {
      method: 'POST', body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    }), { DB: db, jwt_secret: 'secreto-de-pruebas' } as any);
    return { status: res.status, body: await res.json().catch(() => null) as any };
  };

  it('exige sesión', async () => {
    expect((await llamar(null)).status).toBe(401);
  });
  it('devuelve el resumen del usuario del token', async () => {
    const e = await entreno(1, new Date(Date.now() - 3600_000).toISOString());
    await serie(1, e, 1, 1);
    await db.exec('UPDATE Series SET Completada = 1'); // hoy solo cuentan las series marcadas
    await entreno(2, new Date(Date.now() - 3600_000).toISOString());
    const r = await llamar(1, { tzOffsetMin: 0 });
    expect(r.status).toBe(200);
    expect(r.body.dias.reduce((n: number, d: any) => n + d.entrenos, 0)).toBe(1);
    expect(r.body.prs.total).toBe(1);
  });
  it('rechaza un desplazamiento absurdo', async () => {
    expect((await llamar(1, { tzOffsetMin: 99999 })).status).toBe(400);
  });
});

describe('calcularResumen: qué cuenta (docs §1.3)', () => {
  it('una serie planificada hoy sin hacer no cuenta; un entreno de hoy con marcas cuenta solo las marcadas', async () => {
    const a = await entreno(1, '2026-12-16T08:00:00Z');
    await serie(1, a, 1); await serie(1, a, 1); // sin marcar
    expect((await calcularResumen(db, 1, AHORA, 0)).dias).toEqual([]);
    await db.prepare('UPDATE Series SET Completada = 1 WHERE SerieId = (SELECT MIN(SerieId) FROM Series)').run();
    expect((await calcularResumen(db, 1, AHORA, 0)).dias).toEqual([{ fecha: '2026-12-16', entrenos: 1, series: 1, cargaTotal: 250 }]);
  });

  it('un entreno antiguo sin marcas cuenta entero; uno mixto cuenta solo lo hecho; uno vacío no cuenta', async () => {
    const antiguo = await entreno(1, '2026-12-10T10:00:00Z'); await serie(1, antiguo, 1); await serie(1, antiguo, 2);
    const mixto = await entreno(1, '2026-12-11T10:00:00Z'); await serie(1, mixto, 1); await serie(1, mixto, 1);
    await db.prepare('UPDATE Series SET Completada = 1 WHERE SerieId = (SELECT MAX(SerieId) FROM Series)').run();
    await entreno(1, '2026-12-12T10:00:00Z');
    const r = await calcularResumen(db, 1, AHORA, 0);
    expect(r.dias).toEqual([
      { fecha: '2026-12-10', entrenos: 1, series: 2, cargaTotal: 500 },
      { fecha: '2026-12-11', entrenos: 1, series: 1, cargaTotal: 250 },
    ]);
    expect(r.entrenosTotal).toBe(3); // el total del historial sigue contando entrenos
    expect(r.entrenosMes).toBe(2);
    expect(r.seriesDistintas).toBe(3);
  });

  it('el entreno vacío no cuenta para la racha', async () => {
    await sesion(1, '2026-12-07T10:00:00Z');
    await entreno(1, '2026-12-08T10:00:00Z');
    expect((await calcularResumen(db, 1, AHORA, 0)).racha).toEqual({ actual: 0, mejor: 0, minDias: 2 });
    await sesion(1, '2026-12-09T10:00:00Z');
    expect((await calcularResumen(db, 1, AHORA, 0)).racha).toEqual({ actual: 1, mejor: 1, minDias: 2 });
  });

  it('prs.ultimos7: récord reciente con sesión anterior; la primera marca no cuenta', async () => {
    const viejo = await sesion(1, '2026-10-01T10:00:00Z'); // ejercicio 1, sesión anterior
    const reciente = await entreno(1, '2026-12-14T10:00:00Z');
    await db.prepare('INSERT INTO Series (UserId, EntrenoId, ExerciciId, Kg, Reps, Carga, PR) VALUES (1,?,1,60,5,300,1)').bind(reciente).run(); // supera los 50 kg anteriores
    await serie(1, reciente, 2, 1); // ejercicio 2: primera vez, no es récord
    void viejo;
    const r = await calcularResumen(db, 1, AHORA, 0);
    expect(r.prs.ultimos7).toBe(1);
    expect(r.prs).toMatchObject({ total: 2, ultimos30: 2 });
  });

  it('conserva los campos antiguos con su nombre y tipo', async () => {
    await sesion(1, '2026-12-14T10:00:00Z');
    const r: any = await calcularResumen(db, 1, AHORA, 0);
    expect(Object.keys(r).sort()).toEqual(['dias', 'desde', 'entrenosMes', 'entrenosTotal', 'grupos', 'hoy', 'prs', 'racha', 'seriesDistintas'].sort());
    expect(typeof r.hoy).toBe('string'); expect(typeof r.desde).toBe('string');
    expect(Object.keys(r.dias[0]).sort()).toEqual(['cargaTotal', 'entrenos', 'fecha', 'series']);
    expect(Object.keys(r.racha).sort()).toEqual(['actual', 'mejor', 'minDias']);
    expect(Object.keys(r.grupos[0]).sort()).toEqual(['grupoId', 'nombre', 'series']);
    expect(typeof r.prs.total).toBe('number'); expect(typeof r.prs.ultimos30).toBe('number');
  });
});

describe('calcularResumen: prs.ultimos7 coincide con la definición de récord', () => {
  const s = (e: number, kg: number, hecha: number) =>
    db.prepare('INSERT INTO Series (UserId, EntrenoId, ExerciciId, Kg, Reps, Carga, Completada) VALUES (1,?,1,?,5,?,?)').bind(e, kg, kg * 5, hecha).run();

  it('marca real 95, 90 hace 3 días y 100 planificado hoy sin hacer: 0 (aunque Series.PR esté a 1)', async () => {
    const a = await entreno(1, '2026-11-25T10:00:00Z'); await s(a, 95, 1);
    const b = await entreno(1, '2026-12-13T10:00:00Z'); await s(b, 90, 1);
    const c = await entreno(1, '2026-12-16T08:00:00Z'); await s(c, 100, 0);
    await db.exec('UPDATE Series SET PR = 1 WHERE Kg = 100');
    expect((await calcularResumen(db, 1, AHORA, 0)).prs.ultimos7).toBe(0);
  });

  it('primera vez hace 5 días (80) y mejora hace 2 (85): 1 aunque Series.PR no esté marcado', async () => {
    const a = await entreno(1, '2026-12-11T10:00:00Z'); await s(a, 80, 1);
    const b = await entreno(1, '2026-12-14T10:00:00Z'); await s(b, 85, 1);
    expect((await calcularResumen(db, 1, AHORA, 0)).prs.ultimos7).toBe(1);
  });
});
