import { describe, it, expect, beforeEach } from 'vitest';
import { app } from '../index';
import { crearD1 } from './helpers/d1Fake';
import { esquemaCon0014, esquemaCon0019 } from './helpers/esquema';
import { generateJWT } from '../jwt';
import { executeTool, type ToolContext } from '../coachTools';

// RIR por serie (migración 0019): opcional, viaja por novaSerie, editSerie y toggleSerieCompletada; clientes antiguos intactos.

const SECRETO = 'secreto-de-pruebas';
let db: any;
let env: any;
let token: string;

const post = async (ruta: string, body: unknown = {}) => {
  const res = await app.fetch(new Request('https://mypr.test' + ruta, {
    method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
  }), env);
  const t = await res.text();
  let json: any = t; try { json = JSON.parse(t); } catch { /* texto */ }
  return { status: res.status, body: json };
};
const rirDe = async (serieId: number) => ((await db.prepare('SELECT Rir FROM Series WHERE SerieId=?').bind(serieId).first()) as any).Rir;

async function preparar(esquema: string[]) {
  db = crearD1(esquema);
  env = { DB: db, jwt_secret: SECRETO };
  await db.exec(`INSERT INTO Users (UserId, Email, Password) VALUES (1, 'a@b.com', 'x');
    INSERT INTO Exercici (ExerciciId, Nom, UserId) VALUES (1, 'Press banca', 1)`);
  token = await generateJWT({ email: 'a@b.com', UserId: 1 }, SECRETO);
}

describe('RIR con la migración 0019', () => {
  beforeEach(() => preparar(esquemaCon0019()));

  it('novaSerie sin rir deja NULL y con rir lo guarda; un clientId repetido no lo cambia', async () => {
    const e = (await post('/api/nouEntreno', {})).body.entrenoId;
    const a = (await post('/api/novaSerie', { entrenoId: e, exerciciId: 1, kg: 50, reps: 5 })).body.serieId;
    const b = await post('/api/novaSerie', { entrenoId: e, exerciciId: 1, kg: 50, reps: 5, rir: 2, clientId: 'cli-serie-rir' });
    expect(await rirDe(a)).toBeNull();
    expect(await rirDe(b.body.serieId)).toBe(2);
    const rep = await post('/api/novaSerie', { entrenoId: e, exerciciId: 1, kg: 50, reps: 5, rir: 4, clientId: 'cli-serie-rir' });
    expect(rep.body.serieId).toBe(b.body.serieId);
    expect(await rirDe(b.body.serieId)).toBe(2);
  });

  it('toggleSerieCompletada: sin rir no lo toca, con rir lo fija y null lo borra', async () => {
    const e = (await post('/api/nouEntreno', {})).body.entrenoId;
    const s = (await post('/api/novaSerie', { entrenoId: e, exerciciId: 1, kg: 50, reps: 5 })).body.serieId;
    expect((await post('/api/toggleSerieCompletada', { serieId: s, completada: true, rir: 1 })).body).toEqual({ message: 'Serie actualizada', completada: true });
    expect(await rirDe(s)).toBe(1);
    await post('/api/toggleSerieCompletada', { serieId: s, completada: true });
    expect(await rirDe(s)).toBe(1);
    await post('/api/toggleSerieCompletada', { serieId: s, completada: false, rir: null });
    expect(await rirDe(s)).toBeNull();
  });

  it('editSerie: ausente no toca, número fija, null borra', async () => {
    const e = (await post('/api/nouEntreno', {})).body.entrenoId;
    const s = (await post('/api/novaSerie', { entrenoId: e, exerciciId: 1, kg: 50, reps: 5, rir: 3 })).body.serieId;
    const base = { serieId: s, entrenoId: e, exerciciId: 1, kg: 55, reps: 5 };
    await post('/api/editSerie', base);
    expect(await rirDe(s)).toBe(3);
    await post('/api/editSerie', { ...base, rir: 0 });
    expect(await rirDe(s)).toBe(0);
    await post('/api/editSerie', { ...base, rir: null });
    expect(await rirDe(s)).toBeNull();
  });

  it('valida el rango 0-10 y que sea entero', async () => {
    const e = (await post('/api/nouEntreno', {})).body.entrenoId;
    const s = (await post('/api/novaSerie', { entrenoId: e, exerciciId: 1, kg: 50, reps: 5 })).body.serieId;
    expect((await post('/api/novaSerie', { entrenoId: e, exerciciId: 1, kg: 50, reps: 5, rir: 11 })).status).toBe(400);
    expect((await post('/api/toggleSerieCompletada', { serieId: s, completada: true, rir: -1 })).status).toBe(400);
    expect((await post('/api/toggleSerieCompletada', { serieId: s, completada: true, rir: 1.5 })).status).toBe(400);
    expect(await rirDe(s)).toBeNull();
  });

  it('getEntreno devuelve Rir en cada serie', async () => {
    const e = (await post('/api/nouEntreno', {})).body.entrenoId;
    await post('/api/novaSerie', { entrenoId: e, exerciciId: 1, kg: 50, reps: 5, rir: 2 });
    const r = await post('/api/getEntreno', { entrenoId: e });
    expect(JSON.stringify(r.body)).toContain('"Rir":2');
  });

  it('herramientas del coach: add_sets y edit_set aceptan rir', async () => {
    const e = (await post('/api/nouEntreno', {})).body.entrenoId;
    const deps: any = {
      addSerie: async (ex: number, kg: number, reps: number, _r: any, rir: any) => {
        const x = await db.prepare('INSERT INTO Series (UserId,EntrenoId,ExerciciId,Kg,Reps,Carga,Rir) VALUES (1,?,?,?,?,0,?) RETURNING SerieId').bind(e, ex, kg, reps, rir ?? null).first();
        return { serieId: x.SerieId, newPr: false, cargaTotal: 0 };
      },
      checkPr: async () => ({}), updateCargaTotal: async () => ({ results: [{ CargaTotal: 0 }] }),
    };
    const ctx = { db, userId: 1, entrenoId: e, validExerciseIds: new Set([1]), deps, state: {} } as unknown as ToolContext;
    const r: any = await executeTool(ctx, 'add_sets', { sets: [{ exerciseId: 1, kg: 50, reps: 5, rir: 2 }] });
    const id = JSON.parse(typeof r.content === 'string' ? r.content : JSON.stringify(r)).added?.[0]?.serieId ?? JSON.stringify(r).match(/"serieId\\?":(\d+)/)?.[1];
    expect(await rirDe(Number(id))).toBe(2);
    const ed: any = await executeTool(ctx, 'edit_set', { serieId: Number(id), rir: null });
    expect(ed.isError, JSON.stringify(ed)).toBe(false);
    expect(await rirDe(Number(id))).toBeNull();
    await executeTool(ctx, 'edit_set', { serieId: Number(id), rir: 1 });
    expect(await rirDe(Number(id))).toBe(1);
    const mal: any = await executeTool(ctx, 'add_sets', { sets: [{ exerciseId: 1, kg: 50, reps: 5, rir: 99 }] });
    expect(JSON.stringify(mal)).toMatch(/error|ok":false|false/i);
  });

  it('la migración incluye CHECK 0-10', async () => {
    await expect(db.exec(`INSERT INTO Series (UserId, EntrenoId, Rir) VALUES (1, 1, 11)`)).rejects.toThrow();
  });
});

describe('cliente antiguo con esquema sin 0019', () => {
  beforeEach(() => preparar(esquemaCon0014()));
  it('Worker nuevo con la columna sin crear: novaSerie, editSerie y toggle con rir se degradan sin perder la marca', async () => {
    const e = (await post('/api/nouEntreno', {})).body.entrenoId;
    const n = await post('/api/novaSerie', { entrenoId: e, exerciciId: 1, kg: 50, reps: 5, rir: 2, clientId: 'cli-sin-col' });
    expect(n.status).toBe(200);
    const s = n.body.serieId;
    expect((await post('/api/editSerie', { serieId: s, entrenoId: e, exerciciId: 1, kg: 55, reps: 5, rir: 1 })).status).toBe(200);
    const t = await post('/api/toggleSerieCompletada', { serieId: s, completada: true, rir: 3 });
    expect(t).toEqual({ status: 200, body: { message: 'Serie actualizada', completada: true } });
    const fila = await db.prepare('SELECT Completada, Kg FROM Series WHERE SerieId=?').bind(s).first();
    expect(fila).toMatchObject({ Completada: 1, Kg: 55 });
  });
  it('novaSerie, editSerie y toggle sin rir siguen funcionando (Worker nuevo, columna aún sin aplicar)', async () => {
    const e = (await post('/api/nouEntreno', {})).body.entrenoId;
    const s = (await post('/api/novaSerie', { entrenoId: e, exerciciId: 1, kg: 50, reps: 5 })).body.serieId;
    expect((await post('/api/editSerie', { serieId: s, entrenoId: e, exerciciId: 1, kg: 55, reps: 5 })).status).toBe(200);
    expect((await post('/api/toggleSerieCompletada', { serieId: s, completada: true })).status).toBe(200);
  });
});
