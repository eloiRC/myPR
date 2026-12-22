import { describe, it, expect, beforeEach, vi } from 'vitest';
import { app } from '../index';
import { crearD1 } from './helpers/d1Fake';
import { esquemaCon0015, esquemaCon0023 } from './helpers/esquema';
import { generateJWT } from '../jwt';
import { inicioDeHoy } from '../usoEjercicios';

const SECRETO = 'secreto-de-pruebas';
const ts = (iso: string) => Math.floor(Date.parse(iso) / 1000);
let db: any;

async function crearBase(esquema: string[]) {
  db = crearD1(esquema);
  await db.exec(`
    INSERT INTO Users (UserId, Email, Password) VALUES (1, 'a@b.com', 'x'), (2, 'c@d.com', 'x');
    INSERT INTO Exercici (ExerciciId, Nom, UserId, GrupMuscular1) VALUES (1, 'Press', 1, 1), (2, 'Remo', 1, 1), (3, 'Ajeno', 2, 1);
  `);
}
const entreno = async (userId: number, iso: string, nom = 'E') =>
  Number((await db.prepare('INSERT INTO Entreno (UserId, Data, CargaTotal, Nom) VALUES (?,?,0,?) RETURNING EntrenoId').bind(userId, ts(iso), nom).first()).EntrenoId);
const serie = (userId: number, entrenoId: number, ej: number, kg: number, reps: number, hecha = true, extra: { pr?: number; orden?: number } = {}) =>
  db.prepare('INSERT INTO Series (UserId, EntrenoId, ExerciciId, Kg, Reps, Completada, PR, Orden) VALUES (?,?,?,?,?,?,?,?)')
    .bind(userId, entrenoId, ej, kg, reps, hecha ? 1 : 0, extra.pr ?? 0, extra.orden ?? null).run();

const post = async (ruta: string, body: unknown, userId: number | null = 1) => {
  const token = userId ? await generateJWT({ email: 'a@b.com', UserId: userId }, SECRETO) : '';
  const res = await app.fetch(new Request('https://mypr.test' + ruta, {
    method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  }), { DB: db, jwt_secret: SECRETO } as any);
  const t = await res.text();
  let json: any = t; try { json = JSON.parse(t); } catch { /* texto */ }
  return { status: res.status, body: json };
};
const sesiones = async (exerciciId: number, userId = 1) => (await post('/api/getUltimasSesiones', { exerciciId }, userId)).body.sesiones;
const usos = async (userId = 1) => Object.fromEntries((await post('/api/getExercicis', { tzOffsetMin: 0 }, userId)).body.map((e: any) => [e.ExerciciId, e.UltimoUso]));

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-16T12:00:00Z'));
  await crearBase(esquemaCon0023());
  return () => { vi.useRealTimers(); };
});

describe('getUltimasSesiones', () => {
  it('las 5 más recientes, en orden, con sus series, RIR y PR', async () => {
    for (let d = 1; d <= 7; d++) {
      const e = await entreno(1, `2026-12-0${d}T10:00:00Z`, `Día ${d}`);
      await serie(1, e, 1, 80 + d, 8, true, { orden: 2 });
      await serie(1, e, 1, 60, 10, true, { orden: 1, pr: d === 7 ? 1 : 0 });
    }
    await db.exec('UPDATE Series SET Rir = 2 WHERE Kg = 87');
    const r = await sesiones(1);
    expect(r.map((s: any) => s.nombre)).toEqual(['Día 7', 'Día 6', 'Día 5', 'Día 4', 'Día 3']);
    expect(r[0].series).toEqual([{ kg: 60, reps: 10, rir: null, pr: true }, { kg: 87, reps: 8, rir: 2, pr: false }]);
    expect(r[0].data).toBe(ts('2026-12-07T10:00:00Z'));
  });

  it('solo series hechas; un entreno antiguo sin marcas cuenta entero y lo planificado de hoy no', async () => {
    const viejo = await entreno(1, '2026-12-01T10:00:00Z', 'Antiguo');
    await serie(1, viejo, 1, 50, 5, false);
    const medio = await entreno(1, '2026-12-10T10:00:00Z', 'A medias');
    await serie(1, medio, 1, 70, 5, true); await serie(1, medio, 1, 99, 5, false);
    // marcado, pero de este ejercicio no se hizo nada: no es sesión
    const otro = await entreno(1, '2026-12-11T10:00:00Z', 'Otro');
    await serie(1, otro, 2, 40, 5, true); await serie(1, otro, 1, 99, 5, false);
    const hoy = await entreno(1, '2026-12-16T08:00:00Z', 'Hoy sin hacer');
    await serie(1, hoy, 1, 100, 5, false);
    const r = await sesiones(1);
    expect(r.map((s: any) => [s.nombre, s.series.map((x: any) => x.kg)])).toEqual([['A medias', [70]], ['Antiguo', [50]]]);
  });

  it('aísla a cada usuario', async () => {
    const mio = await entreno(1, '2026-12-01T10:00:00Z', 'Mío');
    await serie(1, mio, 1, 50, 5);
    const suyo = await entreno(2, '2026-12-02T10:00:00Z', 'Suyo');
    await serie(2, suyo, 3, 200, 1);
    await serie(2, suyo, 1, 200, 1); // datos cruzados: una serie ajena con mi ejercicio
    expect((await sesiones(1)).map((s: any) => s.nombre)).toEqual(['Mío']);
    expect(await sesiones(3, 1)).toEqual([]);
    expect((await sesiones(3, 2)).map((s: any) => s.nombre)).toEqual(['Suyo']);
  });

  it('exige sesión iniciada y un exerciciId válido', async () => {
    expect((await post('/api/getUltimasSesiones', { exerciciId: 1 }, null)).status).toBe(401);
    expect((await post('/api/getUltimasSesiones', { exerciciId: 'x' })).status).toBe(400);
  });

  it('sin la columna Rir (0019 sin aplicar) responde sin RIR', async () => {
    await crearBase(esquemaCon0015());
    const e = await entreno(1, '2026-12-01T10:00:00Z');
    await serie(1, e, 1, 50, 5);
    expect((await sesiones(1))[0].series).toEqual([{ kg: 50, reps: 5, rir: null, pr: false }]);
  });
});

describe('getExercicis: UltimoUso', () => {
  it('es la fecha del último entreno con serie hecha; null si no se ha usado', async () => {
    const a = await entreno(1, '2026-12-01T10:00:00Z');
    await serie(1, a, 1, 50, 5);
    const plan = await entreno(1, '2026-12-16T08:00:00Z');
    await serie(1, plan, 1, 50, 5, false); await serie(1, plan, 2, 50, 5, false);
    expect(await usos()).toEqual({ 1: ts('2026-12-01T10:00:00Z'), 2: null });
    await db.exec('UPDATE Series SET Completada = 1');
    expect(await usos()).toEqual({ 1: ts('2026-12-16T08:00:00Z'), 2: ts('2026-12-16T08:00:00Z') });
  });

  it('no mezcla usuarios y conserva el resto de campos', async () => {
    const suyo = await entreno(2, '2026-12-02T10:00:00Z');
    await serie(2, suyo, 3, 10, 1); await serie(2, suyo, 1, 10, 1);
    expect(await usos()).toEqual({ 1: null, 2: null });
    const lista = (await post('/api/getExercicis', { tzOffsetMin: 0 })).body;
    expect(lista[0]).toMatchObject({ ExerciciId: 1, Nom: 'Press', UserId: 1 });
  });

  it('sin tzOffsetMin (detalle del entreno, APK antiguos) no calcula ni envía el campo, y no recorre Series', async () => {
    const e = await entreno(1, '2026-12-01T10:00:00Z');
    await serie(1, e, 1, 50, 5);
    const prepare = vi.spyOn(db, 'prepare');
    const r = await post('/api/getExercicis', {});
    expect(r.status).toBe(200);
    expect(r.body).toHaveLength(2);
    expect(r.body[0]).not.toHaveProperty('UltimoUso');
    expect(prepare.mock.calls.map((c) => String(c[0])).filter((sql) => /\bSeries\b/.test(sql))).toEqual([]);
  });

  it('el día local decide qué entreno sin marcas es «de antes»', () => {
    // 23:30 UTC del 15 es ya el 16 en UTC+1
    expect(inicioDeHoy(ts('2026-12-15T23:30:00Z'), 60)).toBe(ts('2026-12-15T23:00:00Z'));
    expect(inicioDeHoy(ts('2026-12-15T23:30:00Z'), 0)).toBe(ts('2026-12-15T00:00:00Z'));
  });
});

describe('editExercici: solo recalcula si la medida cambia de verdad', () => {
  const editar = (extra: Record<string, unknown>) => post('/api/editExercici', { exerciciId: 1, nom: 'Press banca', grupsMusculars: [1], ...extra });
  const carga = async () => Number((await db.prepare('SELECT Carga FROM Series').first()).Carga);
  beforeEach(async () => {
    const e = await entreno(1, '2026-12-01T10:00:00Z');
    await serie(1, e, 1, 50, 8);
    await db.exec('UPDATE Series SET Carga = 1');
  });

  it('con la misma medida (como manda el front) no recalcula ni avisa', async () => {
    const r = await editar({ unitat: 'reps', usaPes: true, descansoSeg: 120 });
    expect(r.body.recalculat).toBe(false);
    expect(await carga()).toBe(1);
    expect((await editar({})).body.recalculat).toBe(false);
  });
  it('al cambiarla recalcula y lo dice', async () => {
    expect((await editar({ unitat: 's', usaPes: true })).body.recalculat).toBe(true);
    expect(await carga()).toBe(100);
  });
});
