import { describe, it, expect, beforeEach } from 'vitest';
import { app } from '../index';
import { crearD1 } from './helpers/d1Fake';
import { esquemaCon0014, esquemaAntes0014, ESQUEMA_BASE_SQL } from './helpers/esquema';
import { generateJWT } from '../jwt';
import { resolverDataCliente } from '../offline';

// Integración contra SQLite real (D1 de pruebas) y la app Hono: escrituras aptas para la cola offline (P4).

const SECRETO = 'secreto-de-pruebas';
const AHORA = () => Math.floor(Date.now() / 1000);

let db: any;
let env: any;
let tokens: Record<number, string>;

const post = async (ruta: string, body: unknown = {}, userId = 1) => {
  const res = await app.fetch(
    new Request('https://mypr.test' + ruta, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens[userId]}` },
    }),
    env,
  );
  let json: any = null;
  const texto = await res.text();
  try { json = JSON.parse(texto); } catch { json = texto; }
  return { status: res.status, body: json };
};

const uno = async (sql: string, ...args: unknown[]) => (await db.prepare(sql).bind(...args).first()) as any;
const todas = async (sql: string, ...args: unknown[]) => ((await db.prepare(sql).bind(...args).all()).results ?? []) as any[];
const nSeries = async (entrenoId: number) => (await uno('SELECT COUNT(*) AS n FROM Series WHERE EntrenoId=?', entrenoId)).n as number;
const cargaTotal = async (entrenoId: number) => (await uno('SELECT CargaTotal FROM Entreno WHERE EntrenoId=?', entrenoId)).CargaTotal as number;
const sumaCarga = async (entrenoId: number) => (await uno('SELECT COALESCE(SUM(Carga),0) AS s FROM Series WHERE EntrenoId=?', entrenoId)).s as number;
const ordenes = async (entrenoId: number) => (await todas('SELECT SerieId, Orden FROM Series WHERE EntrenoId=? ORDER BY Orden, SerieId', entrenoId));

const nuevoEntreno = async (userId = 1, cuerpo: any = {}) => (await post('/api/nouEntreno', cuerpo, userId)).body.entrenoId as number;
const nuevaSerie = (entrenoId: number, kg: number, reps: number, extra: any = {}, userId = 1, exerciciId = 1) =>
  post('/api/novaSerie', { entrenoId, exerciciId, kg, reps, ...extra }, userId);

beforeEach(async () => {
  db = crearD1(esquemaCon0014());
  env = { DB: db, jwt_secret: SECRETO };
  await db.exec(`
    INSERT INTO Users (UserId, Email, Password) VALUES (1, 'a@b.com', 'x'), (2, 'c@d.com', 'x');
    INSERT INTO Exercici (ExerciciId, Nom, UserId) VALUES (1, 'Press banca', 1), (2, 'Sentadilla', 1), (3, 'Ajeno', 2);
  `);
  // Token antiguo (sin sid): vale hasta que caduca
  tokens = {
    1: await generateJWT({ email: 'a@b.com', UserId: 1 }, SECRETO),
    2: await generateJWT({ email: 'c@d.com', UserId: 2 }, SECRETO),
  };
});

describe('migración 0014', () => {
  it('añade ClientId nullable; las filas existentes quedan en NULL y varias NULL conviven', async () => {
    const antes = crearD1(esquemaAntes0014());
    await antes.exec(`INSERT INTO Entreno (UserId, Data, CargaTotal, Nom) VALUES (1, 1, 0, 'a'), (1, 2, 0, 'b');
      INSERT INTO Series (UserId, EntrenoId, ExerciciId, Kg, Reps, Carga, Orden) VALUES (1, 1, 1, 10, 5, 50, 1), (1, 1, 1, 10, 5, 50, 2)`);
    const { readFileSync } = await import('node:fs');
    await antes.exec(readFileSync(new URL('../../migrations/0014_offline_clientid.sql', import.meta.url), 'utf8'));
    const filas = (await antes.prepare('SELECT ClientId FROM Series').all()).results;
    expect(filas).toEqual([{ ClientId: null }, { ClientId: null }]);
    // El índice único parcial rechaza un duplicado real (UserId, ClientId) pero no los NULL
    await antes.exec(`INSERT INTO Series (UserId, EntrenoId, ClientId) VALUES (1, 1, 'abcdefgh')`);
    await expect(antes.exec(`INSERT INTO Series (UserId, EntrenoId, ClientId) VALUES (1, 1, 'abcdefgh')`)).rejects.toThrow();
    await antes.exec(`INSERT INTO Series (UserId, EntrenoId, ClientId) VALUES (2, 1, 'abcdefgh')`); // otro usuario: permitido
  });

  it('aplicarla dos veces falla en el ALTER (se aplica una sola vez)', async () => {
    const { readFileSync } = await import('node:fs');
    await expect(db.exec(readFileSync(new URL('../../migrations/0014_offline_clientid.sql', import.meta.url), 'utf8'))).rejects.toThrow(/duplicate column/i);
  });
});

describe('resolverDataCliente', () => {
  const t = 1_800_000_000;
  it('acepta la fecha dentro de [ahora-7d, ahora+5min] y recorta fuera', () => {
    expect(resolverDataCliente(t - 3600, t)).toBe(t - 3600);
    expect(resolverDataCliente(t - 7 * 86400, t)).toBe(t - 7 * 86400);
    expect(resolverDataCliente(t - 7 * 86400 - 1, t)).toBe(t);
    expect(resolverDataCliente(t + 300, t)).toBe(t + 300);
    expect(resolverDataCliente(t + 301, t)).toBe(t);
  });
  it('acepta ISO y milisegundos; lo ilegible vale el servidor', () => {
    expect(resolverDataCliente(new Date((t - 60) * 1000).toISOString(), t)).toBe(t - 60);
    expect(resolverDataCliente((t - 60) * 1000, t)).toBe(t - 60);
    expect(resolverDataCliente('no es una fecha', t)).toBe(t);
    expect(resolverDataCliente(undefined, t)).toBe(t);
    expect(resolverDataCliente(NaN, t)).toBe(t);
  });
});

describe('nouEntreno', () => {
  it('sin cuerpo útil ({}), como el cliente antiguo: crea Entreno #N con la misma forma de respuesta', async () => {
    const a = await post('/api/nouEntreno', {});
    expect(a.status).toBe(200);
    expect(a.body).toMatchObject({ message: 'Nou Entreno Creat' });
    expect(typeof a.body.entrenoId).toBe('number');
    expect(Math.abs(a.body.dataInici - AHORA())).toBeLessThan(5);
    const b = await post('/api/nouEntreno', {});
    expect(b.body.entrenoId).not.toBe(a.body.entrenoId);
    expect((await todas('SELECT Nom FROM Entreno ORDER BY EntrenoId')).map(e => e.Nom)).toEqual(['Entreno #1', 'Entreno #2']);
    expect(await uno('SELECT ClientId FROM Entreno WHERE EntrenoId=?', a.body.entrenoId)).toEqual({ ClientId: null });
  });

  it('reintento con el mismo clientId: un solo entreno y la misma respuesta', async () => {
    const a = await post('/api/nouEntreno', { clientId: 'cli-entreno-1' });
    const b = await post('/api/nouEntreno', { clientId: 'cli-entreno-1' });
    expect(b.status).toBe(200);
    expect(b.body).toEqual(a.body);
    expect((await uno('SELECT COUNT(*) AS n FROM Entreno')).n).toBe(1);
  });

  it('dos reintentos simultáneos con el mismo clientId dejan un solo entreno', async () => {
    const [a, b] = await Promise.all([post('/api/nouEntreno', { clientId: 'cli-entreno-2' }), post('/api/nouEntreno', { clientId: 'cli-entreno-2' })]);
    expect(a.body.entrenoId).toBe(b.body.entrenoId);
    expect((await uno('SELECT COUNT(*) AS n FROM Entreno')).n).toBe(1);
  });

  it('el mismo clientId en otro usuario es otro entreno', async () => {
    const a = await post('/api/nouEntreno', { clientId: 'cli-entreno-3' }, 1);
    const b = await post('/api/nouEntreno', { clientId: 'cli-entreno-3' }, 2);
    expect(a.body.entrenoId).not.toBe(b.body.entrenoId);
  });

  it('data del cliente: se acepta dentro del margen y se ignora fuera', async () => {
    const hace2h = AHORA() - 7200;
    expect((await post('/api/nouEntreno', { data: hace2h })).body.dataInici).toBe(hace2h);
    const iso = new Date((AHORA() - 600) * 1000).toISOString();
    expect((await post('/api/nouEntreno', { data: iso })).body.dataInici).toBe(Math.floor(Date.parse(iso) / 1000));
    for (const mala of [AHORA() - 8 * 86400, AHORA() + 600, 'basura']) {
      const r = await post('/api/nouEntreno', { data: mala });
      expect(Math.abs(r.body.dataInici - AHORA())).toBeLessThan(5);
    }
  });

  it('clientId mal formado: 400', async () => {
    expect((await post('/api/nouEntreno', { clientId: 'a b' })).status).toBe(400);
  });
});

describe('novaSerie', () => {
  it('petición antigua (sin clientId): misma forma de respuesta, Orden 1..n, PR y CargaTotal', async () => {
    const e = await nuevoEntreno();
    const a = await nuevaSerie(e, 100, 5);
    expect(a.status).toBe(200);
    expect(a.body).toEqual({ message: 'Serie Guardada', serieId: expect.any(Number), newPr: true, cargaTotal: expect.any(Number) });
    const b = await nuevaSerie(e, 100, 5); // empate: marcada pero sin aviso
    expect(b.body.newPr).toBe(false);
    const c = await nuevaSerie(e, 60, 5);
    expect(c.body.newPr).toBe(false);
    const filas = await todas('SELECT SerieId, Orden, PR, ClientId, Data FROM Series ORDER BY SerieId');
    expect(filas.map(f => f.Orden)).toEqual([1, 2, 3]);
    expect(filas.map(f => f.PR)).toEqual([1, 1, 0]);
    expect(filas.every(f => f.ClientId === null)).toBe(true);
    expect(await cargaTotal(e)).toBe(await sumaCarga(e));
    expect(c.body.cargaTotal).toBe(await sumaCarga(e));
    expect((await uno('SELECT PR FROM Exercici WHERE ExerciciId=1')).PR).toBe(100);
  });

  it('un récord nuevo estricto quita las marcas anteriores', async () => {
    const e = await nuevoEntreno();
    await nuevaSerie(e, 80, 5);
    const r = await nuevaSerie(e, 90, 5);
    expect(r.body.newPr).toBe(true);
    expect((await todas('SELECT PR FROM Series ORDER BY SerieId')).map(f => f.PR)).toEqual([0, 1]);
  });

  it('reintento con el mismo clientId: una fila, misma serie, CargaTotal intacta y newPr false', async () => {
    const e = await nuevoEntreno();
    const a = await nuevaSerie(e, 100, 5, { clientId: 'cli-serie-1' });
    expect(a.body.newPr).toBe(true);
    const cargaTras1 = await cargaTotal(e);
    const b = await nuevaSerie(e, 100, 5, { clientId: 'cli-serie-1' });
    const c = await nuevaSerie(e, 100, 5, { clientId: 'cli-serie-1' });
    for (const r of [b, c]) {
      expect(r.status).toBe(200);
      expect(r.body).toEqual({ message: 'Serie Guardada', serieId: a.body.serieId, newPr: false, cargaTotal: cargaTras1 });
    }
    expect(await nSeries(e)).toBe(1);
    expect(await cargaTotal(e)).toBe(cargaTras1);
    expect(await cargaTotal(e)).toBe(await sumaCarga(e));
  });

  it('el reintento no toca el récord aunque la serie se haya editado a la baja entre medias', async () => {
    const e = await nuevoEntreno();
    const a = await nuevaSerie(e, 100, 5, { clientId: 'cli-serie-2' });
    await post('/api/editSerie', { serieId: a.body.serieId, entrenoId: e, exerciciId: 1, kg: 40, reps: 5 });
    const prAntes = (await uno('SELECT PR FROM Exercici WHERE ExerciciId=1')).PR;
    const r = await nuevaSerie(e, 100, 5, { clientId: 'cli-serie-2' });
    expect(r.body.newPr).toBe(false);
    expect((await uno('SELECT PR FROM Exercici WHERE ExerciciId=1')).PR).toBe(prAntes);
    expect(await nSeries(e)).toBe(1);
  });

  it('dos reintentos simultáneos con el mismo clientId: una fila', async () => {
    const e = await nuevoEntreno();
    const [a, b] = await Promise.all([nuevaSerie(e, 70, 8, { clientId: 'cli-serie-3' }), nuevaSerie(e, 70, 8, { clientId: 'cli-serie-3' })]);
    expect(a.body.serieId).toBe(b.body.serieId);
    expect(await nSeries(e)).toBe(1);
    expect(await cargaTotal(e)).toBe(await sumaCarga(e));
  });

  it('altas simultáneas: Orden distintos, un solo newPr y CargaTotal = SUM', async () => {
    const e = await nuevoEntreno();
    const rs = await Promise.all([0, 1, 2, 3, 4].map(i => nuevaSerie(e, 100, 5, { clientId: `cli-conc-${i}` })));
    expect(rs.every(r => r.status === 200)).toBe(true);
    expect(new Set(rs.map(r => r.body.serieId)).size).toBe(5);
    expect(rs.filter(r => r.body.newPr).length).toBe(1);
    expect((await ordenes(e)).map(o => o.Orden)).toEqual([1, 2, 3, 4, 5]);
    expect(await cargaTotal(e)).toBe(await sumaCarga(e));
    expect((await uno('SELECT COUNT(*) AS n FROM Series WHERE PR=1')).n).toBe(5); // empates: todas marcadas, como en secuencial
  });

  it('altas simultáneas con marcas distintas: al final solo la máxima lleva PR', async () => {
    const e = await nuevoEntreno();
    await Promise.all([50, 90, 70, 60].map((kg, i) => nuevaSerie(e, kg, 5, { clientId: `cli-marca-${i}` })));
    const pr = await todas('SELECT Kg FROM Series WHERE PR=1');
    expect(pr).toEqual([{ Kg: 90 }]);
    expect((await uno('SELECT PR FROM Exercici WHERE ExerciciId=1')).PR).toBe(90);
    expect((await ordenes(e)).map(o => o.Orden)).toEqual([1, 2, 3, 4]);
  });

  it('altas simultáneas sin clientId (cliente antiguo): Orden distintos', async () => {
    const e = await nuevoEntreno();
    await Promise.all([1, 2, 3].map(() => nuevaSerie(e, 40, 10)));
    expect((await ordenes(e)).map(o => o.Orden)).toEqual([1, 2, 3]);
  });

  it('entrenoClientId: se resuelve en el servidor', async () => {
    const e = await nuevoEntreno(1, { clientId: 'cli-entreno-A' });
    const r = await post('/api/novaSerie', { entrenoClientId: 'cli-entreno-A', exerciciId: 1, kg: 50, reps: 5, clientId: 'cli-serie-A' });
    expect(r.status).toBe(200);
    expect((await uno('SELECT EntrenoId FROM Series WHERE SerieId=?', r.body.serieId)).EntrenoId).toBe(e);
    // reintento por entrenoClientId
    const otra = await post('/api/novaSerie', { entrenoClientId: 'cli-entreno-A', exerciciId: 1, kg: 50, reps: 5, clientId: 'cli-serie-A' });
    expect(otra.body.serieId).toBe(r.body.serieId);
    expect(await nSeries(e)).toBe(1);
  });

  it('entrenoClientId desconocido o de otro usuario: 404', async () => {
    await nuevoEntreno(2, { clientId: 'cli-entreno-B' });
    const r1 = await post('/api/novaSerie', { entrenoClientId: 'cli-entreno-B', exerciciId: 1, kg: 50, reps: 5 }, 1);
    const r2 = await post('/api/novaSerie', { entrenoClientId: 'no-existe-1', exerciciId: 1, kg: 50, reps: 5 }, 1);
    expect(r1.status).toBe(404);
    expect(r2.status).toBe(404);
    expect((await uno('SELECT COUNT(*) AS n FROM Series')).n).toBe(0);
  });

  it('sin entrenoId ni entrenoClientId: 400', async () => {
    const r = await post('/api/novaSerie', { exerciciId: 1, kg: 50, reps: 5 });
    expect(r.status).toBe(400);
  });

  it('entreno ajeno o inexistente: 404 y no se inserta nada', async () => {
    const ajeno = await nuevoEntreno(2);
    const r1 = await nuevaSerie(ajeno, 50, 5, {}, 1);
    const r2 = await nuevaSerie(9999, 50, 5);
    expect(r1.status).toBe(404);
    expect(r2.status).toBe(404);
    expect((await uno('SELECT COUNT(*) AS n FROM Series')).n).toBe(0);
    expect(await cargaTotal(ajeno)).toBe(0);
  });

  it('ejercicio ajeno: 404', async () => {
    const e = await nuevoEntreno();
    expect((await nuevaSerie(e, 50, 5, {}, 1, 3)).status).toBe(404);
  });

  it('el mismo clientId en otro usuario no choca', async () => {
    const e1 = await nuevoEntreno(1);
    const e2 = await nuevoEntreno(2);
    const a = await nuevaSerie(e1, 50, 5, { clientId: 'cli-compartido' }, 1);
    const b = await nuevaSerie(e2, 50, 5, { clientId: 'cli-compartido' }, 2, 3);
    expect(a.body.serieId).not.toBe(b.body.serieId);
  });

  it('data del cliente acotada', async () => {
    const e = await nuevoEntreno();
    const hace1h = AHORA() - 3600;
    const a = await nuevaSerie(e, 50, 5, { data: hace1h });
    const b = await nuevaSerie(e, 50, 5, { data: AHORA() - 30 * 86400 });
    expect((await uno('SELECT Data FROM Series WHERE SerieId=?', a.body.serieId)).Data).toBe(hace1h);
    expect(Math.abs((await uno('SELECT Data FROM Series WHERE SerieId=?', b.body.serieId)).Data - AHORA())).toBeLessThan(5);
  });

  it('validación de la medida sigue funcionando (reps 0, kg fuera de rango)', async () => {
    const e = await nuevoEntreno();
    expect((await nuevaSerie(e, 50, 0)).status).toBe(400);
    expect((await nuevaSerie(e, 5000, 5)).status).toBe(400);
    expect(await nSeries(e)).toBe(0);
  });
});

describe('editSerie y toggleSerieCompletada', () => {
  it('editSerie sobre una serie borrada: 404, no 500', async () => {
    const e = await nuevoEntreno();
    const s = (await nuevaSerie(e, 50, 5)).body.serieId;
    await post('/api/deleteSerie', { serieId: s });
    const r = await post('/api/editSerie', { serieId: s, entrenoId: e, exerciciId: 1, kg: 60, reps: 5 });
    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({ error: true, message: 'Serie no encontrada' });
  });

  it('editSerie con entreno que no es el de la serie, o serie ajena: 404 y sin cambios', async () => {
    const e1 = await nuevoEntreno();
    const e2 = await nuevoEntreno();
    const s = (await nuevaSerie(e1, 50, 5)).body.serieId;
    expect((await post('/api/editSerie', { serieId: s, entrenoId: e2, exerciciId: 1, kg: 99, reps: 5 })).status).toBe(404);
    expect((await post('/api/editSerie', { serieId: s, entrenoId: e1, exerciciId: 3, kg: 99, reps: 5 }, 2)).status).toBe(404);
    expect((await uno('SELECT Kg FROM Series WHERE SerieId=?', s)).Kg).toBe(50);
  });

  it('editSerie correcta: misma forma de respuesta, PR y carga recalculados', async () => {
    const e = await nuevoEntreno();
    const s = (await nuevaSerie(e, 50, 5)).body.serieId;
    const r = await post('/api/editSerie', { serieId: s, entrenoId: e, exerciciId: 1, kg: 80, reps: 5 });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ message: 'Serie Actualitzada', serieId: s, newPr: true, cargaTotal: await sumaCarga(e) });
    expect(await cargaTotal(e)).toBe(await sumaCarga(e));
  });

  it('updateCargaTotal filtra por usuario: las series ajenas con el mismo EntrenoId no cuentan', async () => {
    const e = await nuevoEntreno();
    const s = (await nuevaSerie(e, 50, 5)).body.serieId;
    // Fila del usuario 2 apuntando al entreno 1 (la fuga que permitía el novaSerie antiguo)
    await db.exec(`INSERT INTO Series (UserId, EntrenoId, ExerciciId, Kg, Reps, Carga, Orden) VALUES (2, ${e}, 3, 500, 10, 9999, 1)`);
    const r = await post('/api/editSerie', { serieId: s, entrenoId: e, exerciciId: 1, kg: 60, reps: 5 });
    expect(r.body.cargaTotal).toBe((await uno('SELECT Carga FROM Series WHERE SerieId=?', s)).Carga);
  });

  it('toggleSerieCompletada: serie borrada o ajena = 404 JSON; existente funciona', async () => {
    const e = await nuevoEntreno();
    const s = (await nuevaSerie(e, 50, 5)).body.serieId;
    const ok = await post('/api/toggleSerieCompletada', { serieId: s, completada: true });
    expect(ok).toEqual({ status: 200, body: { message: 'Serie actualizada', completada: true } });
    expect((await post('/api/toggleSerieCompletada', { serieId: s, completada: true }, 2)).status).toBe(404);
    await post('/api/deleteSerie', { serieId: s });
    const r = await post('/api/toggleSerieCompletada', { serieId: s, completada: false });
    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({ error: true, message: 'Serie no encontrada' });
  });
});

describe('deleteSerie', () => {
  it('serie inexistente o ajena: 200 compatible con deleted:false y no toca nada', async () => {
    const e = await nuevoEntreno();
    const s = (await nuevaSerie(e, 50, 5)).body.serieId;
    const ajena = await post('/api/deleteSerie', { serieId: s }, 2);
    expect(ajena).toEqual({ status: 200, body: { message: 'Serie NO Borrada', deleted: false } });
    expect(await nSeries(e)).toBe(1);
    expect((await post('/api/deleteSerie', { serieId: 99999 })).body).toEqual({ message: 'Serie NO Borrada', deleted: false });
  });

  it('borra, recalcula CargaTotal y el récord', async () => {
    const e = await nuevoEntreno();
    await nuevaSerie(e, 60, 5);
    const rec = (await nuevaSerie(e, 100, 5)).body.serieId;
    const r = await post('/api/deleteSerie', { serieId: rec });
    expect(r.body).toEqual({ message: 'Serie Borrada', deleted: true, cargaTotal: await sumaCarga(e) });
    expect(await cargaTotal(e)).toBe(await sumaCarga(e));
    expect((await uno('SELECT PR FROM Exercici WHERE ExerciciId=1')).PR).toBe(60);
    expect((await todas('SELECT PR FROM Series')).map(f => f.PR)).toEqual([1]);
    // repetir: ya no existe
    expect((await post('/api/deleteSerie', { serieId: rec })).body.deleted).toBe(false);
  });
});

describe('deleteEntreno', () => {
  it('404 si no existe o es ajeno, y no borra nada del ajeno', async () => {
    const ajeno = await nuevoEntreno(2);
    await nuevaSerie(ajeno, 50, 5, {}, 2, 3);
    expect((await post('/api/deleteEntreno', { entrenoId: ajeno })).status).toBe(404);
    expect((await post('/api/deleteEntreno', { entrenoId: 9999 })).status).toBe(404);
    expect(await nSeries(ajeno)).toBe(1);
  });

  it('borra series y entreno, recalcula los récords en una sola transacción (un batch)', async () => {
    const hoy = await nuevoEntreno();
    const antes = await nuevoEntreno();
    await nuevaSerie(antes, 70, 5);
    await nuevaSerie(hoy, 100, 5);
    await nuevaSerie(hoy, 90, 5, {}, 1, 2);
    expect((await uno('SELECT PR FROM Exercici WHERE ExerciciId=1')).PR).toBe(100);

    const batchOriginal = db.batch;
    const lotes: string[][] = [];
    db.batch = (ss: any[]) => { lotes.push(ss.map(s => s.sql)); return batchOriginal(ss); };
    const r = await post('/api/deleteEntreno', { entrenoId: hoy });
    db.batch = batchOriginal;

    expect(r).toEqual({ status: 200, body: { message: 'Entreno Borrado', entrenoId: hoy } });
    expect(lotes.length).toBe(1);
    expect(lotes[0].some(s => /DELETE FROM Series/.test(s))).toBe(true);
    expect(lotes[0].some(s => /DELETE FROM Entreno/.test(s))).toBe(true);
    expect(await nSeries(hoy)).toBe(0);
    expect(await uno('SELECT 1 AS x FROM Entreno WHERE EntrenoId=?', hoy)).toBeNull();
    expect((await uno('SELECT PR FROM Exercici WHERE ExerciciId=1')).PR).toBe(70);
    expect((await uno('SELECT PR FROM Exercici WHERE ExerciciId=2')).PR).toBe(0);
    expect((await todas('SELECT PR FROM Series')).map(f => f.PR)).toEqual([1]);
  });

  it('atómico: si falla el borrado del entreno no se pierden las series ni el récord', async () => {
    const e = await nuevoEntreno();
    await nuevaSerie(e, 100, 5);
    await db.exec(`CREATE TRIGGER impide BEFORE DELETE ON Entreno BEGIN SELECT RAISE(ABORT, 'boom'); END`);
    const r = await post('/api/deleteEntreno', { entrenoId: e });
    expect(r.status).toBe(500);
    expect(await nSeries(e)).toBe(1);
    expect((await uno('SELECT PR FROM Exercici WHERE ExerciciId=1')).PR).toBe(100);
  });
});

describe('editEntreno', () => {
  it('404 si no existe o es ajeno; edita el propio', async () => {
    const e = await nuevoEntreno();
    const ajeno = await nuevoEntreno(2);
    const mal = await post('/api/editEntreno', { entrenoId: ajeno, nom: 'x', descripcio: 'd', puntuacio: 4 });
    expect(mal.status).toBe(404);
    expect((await post('/api/editEntreno', { entrenoId: 9999, descripcio: 'd', puntuacio: 4 })).status).toBe(404);
    const ok = await post('/api/editEntreno', { entrenoId: e, nom: 'Pierna', descripcio: 'd', puntuacio: 4 });
    expect(ok.status).toBe(200);
    expect(ok.body.entreno).toMatchObject({ EntrenoId: e, Nom: 'Pierna', Puntuacio: 4 });
  });
});

describe('setOrdenSeries', () => {
  const crear3 = async () => {
    const e = await nuevoEntreno();
    const ids = [] as number[];
    for (const kg of [10, 20, 30]) ids.push((await nuevaSerie(e, kg, 5)).body.serieId);
    return { e, ids };
  };
  const orden = async (e: number) => (await ordenes(e)).map(o => o.SerieId);

  it('renumera 1..n según el orden dado', async () => {
    const { e, ids } = await crear3();
    const r = await post('/api/setOrdenSeries', { entrenoId: e, serieIds: [ids[2], ids[0], ids[1]] });
    expect(r.status).toBe(200);
    expect(r.body.orden).toEqual([{ serieId: ids[2], orden: 1 }, { serieId: ids[0], orden: 2 }, { serieId: ids[1], orden: 3 }]);
    expect(await orden(e)).toEqual([ids[2], ids[0], ids[1]]);
    expect((await ordenes(e)).map(o => o.Orden)).toEqual([1, 2, 3]);
  });

  it('idempotente: repetirlo deja lo mismo y no escribe', async () => {
    const { e, ids } = await crear3();
    const cuerpo = { entrenoId: e, serieIds: [ids[1], ids[2], ids[0]] };
    const a = await post('/api/setOrdenSeries', cuerpo);
    const batchOriginal = db.batch;
    let lotes = 0;
    db.batch = (ss: any[]) => { lotes++; return batchOriginal(ss); };
    const b = await post('/api/setOrdenSeries', cuerpo);
    db.batch = batchOriginal;
    expect(b.body).toEqual(a.body);
    expect(lotes).toBe(0);
    expect(await orden(e)).toEqual([ids[1], ids[2], ids[0]]);
  });

  it('ignora ids inexistentes, de otro entreno o ajenos, y duplicados; añade al final las no listadas', async () => {
    const { e, ids } = await crear3();
    const otroEntreno = await nuevoEntreno();
    const deOtro = (await nuevaSerie(otroEntreno, 10, 5)).body.serieId;
    const eAjeno = await nuevoEntreno(2);
    const ajena = (await nuevaSerie(eAjeno, 10, 5, {}, 2, 3)).body.serieId;
    const r = await post('/api/setOrdenSeries', { entrenoId: e, serieIds: [ids[2], 99999, deOtro, ajena, ids[2], ids[1]] });
    expect(r.status).toBe(200);
    expect(r.body.ignorados.sort()).toEqual([99999, deOtro, ajena].sort());
    expect(await orden(e)).toEqual([ids[2], ids[1], ids[0]]);
    // las series de otros entrenos no se han tocado
    expect((await uno('SELECT Orden FROM Series WHERE SerieId=?', deOtro)).Orden).toBe(1);
    expect((await uno('SELECT Orden FROM Series WHERE SerieId=?', ajena)).Orden).toBe(1);
  });

  it('lista vacía: no cambia nada; entreno ajeno o inexistente: 404', async () => {
    const { e, ids } = await crear3();
    expect((await post('/api/setOrdenSeries', { entrenoId: e, serieIds: [] })).status).toBe(200);
    expect(await orden(e)).toEqual(ids);
    expect((await post('/api/setOrdenSeries', { entrenoId: e, serieIds: ids }, 2)).status).toBe(404);
    expect((await post('/api/setOrdenSeries', { entrenoId: 9999, serieIds: [] })).status).toBe(404);
  });

  it('reorderSerie (antiguo) sigue funcionando y deja los Orden contiguos', async () => {
    const { e, ids } = await crear3();
    const r = await post('/api/reorderSerie', { entrenoId: e, serieId: ids[0], newIndex: 2 });
    expect(r.status).toBe(200);
    expect(await orden(e)).toEqual([ids[1], ids[2], ids[0]]);
    expect((await post('/api/reorderSerie', { entrenoId: e, serieId: 99999, newIndex: 0 })).status).toBe(404);
  });

  it('getEntreno devuelve las series en el orden fijado', async () => {
    const { e, ids } = await crear3();
    await post('/api/setOrdenSeries', { entrenoId: e, serieIds: [ids[2], ids[1], ids[0]] });
    const g = await post('/api/getEntreno', { entrenoId: e });
    expect(g.body.series.map((s: any) => s.SerieId)).toEqual([ids[2], ids[1], ids[0]]);
  });
});

describe('secuencias completas', () => {
  it('CargaTotal == SUM(Series.Carga) tras altas, ediciones, borrados y reintentos', async () => {
    const e = await nuevoEntreno(1, { clientId: 'cli-entreno-seq' });
    const ids: number[] = [];
    for (let i = 0; i < 6; i++) {
      const r = await post('/api/novaSerie', { entrenoClientId: 'cli-entreno-seq', exerciciId: 1 + (i % 2), kg: 40 + i * 5, reps: 5 + i, clientId: `cli-seq-${i}` });
      ids.push(r.body.serieId);
      await post('/api/novaSerie', { entrenoClientId: 'cli-entreno-seq', exerciciId: 1 + (i % 2), kg: 40 + i * 5, reps: 5 + i, clientId: `cli-seq-${i}` }); // reintento
      expect(await cargaTotal(e)).toBe(await sumaCarga(e));
    }
    await post('/api/editSerie', { serieId: ids[1], entrenoId: e, exerciciId: 2, kg: 120, reps: 3 });
    expect(await cargaTotal(e)).toBe(await sumaCarga(e));
    await post('/api/deleteSerie', { serieId: ids[3] });
    await post('/api/deleteSerie', { serieId: ids[3] });
    expect(await cargaTotal(e)).toBe(await sumaCarga(e));
    await post('/api/setOrdenSeries', { entrenoId: e, serieIds: ids.slice().reverse() });
    expect(await nSeries(e)).toBe(5);
    expect(await cargaTotal(e)).toBe(await sumaCarga(e));
    // Solo una serie por ejercicio lleva el récord máximo
    for (const ex of [1, 2]) {
      const max = (await uno('SELECT MAX(Kg) AS m FROM Series WHERE ExerciciId=?', ex)).m;
      expect((await uno('SELECT PR FROM Exercici WHERE ExerciciId=?', ex)).PR).toBe(max);
    }
  });

  it('cliente antiguo de punta a punta, sin ningún campo nuevo', async () => {
    const e = (await post('/api/nouEntreno', {})).body.entrenoId;
    const s1 = (await post('/api/novaSerie', { entrenoId: e, exerciciId: 1, kg: 50, reps: 8 })).body.serieId;
    const s2 = (await post('/api/novaSerie', { entrenoId: e, exerciciId: 1, kg: 55, reps: 8, descansoSeg: 90 })).body.serieId;
    expect((await post('/api/editSerie', { serieId: s1, entrenoId: e, exerciciId: 1, kg: 52, reps: 8 })).status).toBe(200);
    expect((await post('/api/toggleSerieCompletada', { serieId: s2, completada: true })).status).toBe(200);
    expect((await post('/api/reorderSerie', { entrenoId: e, serieId: s2, newIndex: 0 })).status).toBe(200);
    expect((await post('/api/deleteSerie', { serieId: s1 })).body.message).toBe('Serie Borrada');
    expect((await post('/api/deleteEntreno', { entrenoId: e })).body.message).toBe('Entreno Borrado');
  });
});
