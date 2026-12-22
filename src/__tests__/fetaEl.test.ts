import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { app } from '../index';
import { resolverFetaEl } from '../offline';
import { crearD1 } from './helpers/d1Fake';
import { esquemaCon0014, esquemaCon0019, esquemaCon0023 } from './helpers/esquema';
import { generateJWT } from '../jwt';

// Hora real de cada serie (migración 0023): viaja en toggleSerieCompletada como `fetaEl` (ms epoch) y se guarda en segundos.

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
const fetaDe = async (serieId: number) => ((await db.prepare('SELECT FetaEl FROM Series WHERE SerieId=?').bind(serieId).first()) as any).FetaEl;
const completadaDe = async (serieId: number) => ((await db.prepare('SELECT Completada FROM Series WHERE SerieId=?').bind(serieId).first()) as any).Completada;

async function preparar(esquema: string[]) {
  db = crearD1(esquema);
  env = { DB: db, jwt_secret: SECRETO };
  await db.exec(`INSERT INTO Users (UserId, Email, Password) VALUES (1, 'a@b.com', 'x');
    INSERT INTO Exercici (ExerciciId, Nom, UserId) VALUES (1, 'Press banca', 1)`);
  token = await generateJWT({ email: 'a@b.com', UserId: 1 }, SECRETO);
}
const nuevaSerie = async () => {
  const e = (await post('/api/nouEntreno', {})).body.entrenoId;
  return (await post('/api/novaSerie', { entrenoId: e, exerciciId: 1, kg: 50, reps: 5 })).body.serieId as number;
};

afterEach(() => vi.useRealTimers());

describe('resolverFetaEl', () => {
  const t = 1_800_000_000;
  it('acepta ms y segundos válidos y descarta lo irrazonable', () => {
    expect(resolverFetaEl((t - 7200) * 1000, t)).toBe(t - 7200);
    expect(resolverFetaEl(t - 7200, t)).toBe(t - 7200);
    expect(resolverFetaEl(t + 300, t)).toBe(t + 300);
    expect(resolverFetaEl(t + 301, t)).toBeNull();
    expect(resolverFetaEl(t - 7 * 86400, t)).toBe(t - 7 * 86400);
    expect(resolverFetaEl(t - 7 * 86400 - 1, t)).toBeNull();
    expect(resolverFetaEl(946684799, t)).toBeNull();
    expect(resolverFetaEl(undefined, t)).toBeNull();
    expect(resolverFetaEl(NaN, t)).toBeNull();
    expect(resolverFetaEl('1800000000', t)).toBeNull();
    expect(resolverFetaEl(-5, t)).toBeNull();
  });
});

describe('FetaEl con la migración 0023', () => {
  beforeEach(() => preparar(esquemaCon0023()));

  it('marcar sin red a las 18:00 y sincronizar a las 20:00 guarda las 18:00', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-10T20:00:00Z'));
    const s = await nuevaSerie();
    const a18 = Date.parse('2026-06-10T18:00:00Z');
    expect((await post('/api/toggleSerieCompletada', { serieId: s, completada: true, fetaEl: a18 })).status).toBe(200);
    expect(await fetaDe(s)).toBe(a18 / 1000);
  });

  it('un reintento no cambia la hora, ni con el mismo valor ni sin valor', async () => {
    const s = await nuevaSerie();
    const antes = Date.now() - 3600_000;
    await post('/api/toggleSerieCompletada', { serieId: s, completada: true, fetaEl: antes });
    await post('/api/toggleSerieCompletada', { serieId: s, completada: true, fetaEl: antes });
    expect(await fetaDe(s)).toBe(Math.floor(antes / 1000));
    await post('/api/toggleSerieCompletada', { serieId: s, completada: true });
    expect(await fetaDe(s)).toBe(Math.floor(antes / 1000));
  });

  it('desmarcar la borra y volver a marcar con otra hora la fija', async () => {
    const s = await nuevaSerie();
    const t1 = Date.now() - 7200_000, t2 = Date.now() - 3600_000;
    await post('/api/toggleSerieCompletada', { serieId: s, completada: true, fetaEl: t1 });
    expect((await post('/api/toggleSerieCompletada', { serieId: s, completada: false })).body.completada).toBe(false);
    expect(await fetaDe(s)).toBeNull();
    await post('/api/toggleSerieCompletada', { serieId: s, completada: true, fetaEl: t2 });
    expect(await fetaDe(s)).toBe(Math.floor(t2 / 1000));
  });

  it('petición antigua sin el campo: misma respuesta y la columna queda NULL (sin hora inventada)', async () => {
    const s = await nuevaSerie();
    const r = await post('/api/toggleSerieCompletada', { serieId: s, completada: true });
    expect(r).toEqual({ status: 200, body: { message: 'Serie actualizada', completada: true } });
    expect(await fetaDe(s)).toBeNull();
  });

  it('hora fuera de margen o mal formada: la marca se guarda y la columna no se toca (ni se borra la buena)', async () => {
    const s = await nuevaSerie();
    for (const mala of [Date.now() + 86400_000, 1000, Date.now() - 30 * 86400_000, null, 0, -5]) {
      expect((await post('/api/toggleSerieCompletada', { serieId: s, completada: true, fetaEl: mala })).status).toBe(200);
      expect(await fetaDe(s)).toBeNull();
    }
    const buena = Date.now() - 3600_000;
    await post('/api/toggleSerieCompletada', { serieId: s, completada: true, fetaEl: buena });
    await post('/api/toggleSerieCompletada', { serieId: s, completada: true, fetaEl: Date.now() - 30 * 86400_000 });
    expect(await fetaDe(s)).toBe(Math.floor(buena / 1000));
  });

  it('cambiar el RIR de una serie hecha hace 30 días no toca su hora (NULL sigue NULL, una hora real se conserva)', async () => {
    const s = await nuevaSerie();
    await db.exec(`UPDATE Series SET Completada=1, FetaEl=NULL WHERE SerieId=${s}`);
    await post('/api/toggleSerieCompletada', { serieId: s, completada: true, rir: 2 });
    expect(await fetaDe(s)).toBeNull();
    const vieja = Math.floor(Date.now() / 1000) - 30 * 86400;
    await db.exec(`UPDATE Series SET FetaEl=${vieja} WHERE SerieId=${s}`);
    await post('/api/toggleSerieCompletada', { serieId: s, completada: true, rir: 0 });
    expect(await fetaDe(s)).toBe(vieja);
  });

  it('límite de 7 días: exacto se guarda y un segundo antes no', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-10T20:00:00Z'));
    const s = await nuevaSerie();
    const ahora = Math.floor(Date.now() / 1000);
    await post('/api/toggleSerieCompletada', { serieId: s, completada: true, fetaEl: (ahora - 7 * 86400 - 1) * 1000 });
    expect(await fetaDe(s)).toBeNull();
    await post('/api/toggleSerieCompletada', { serieId: s, completada: true, fetaEl: (ahora - 7 * 86400) * 1000 });
    expect(await fetaDe(s)).toBe(ahora - 7 * 86400);
  });

  it('serie ajena: 404 y su hora no cambia; PR, Carga y CargaTotal no cambian al marcar', async () => {
    const e = (await post('/api/nouEntreno', {})).body.entrenoId;
    const s = (await post('/api/novaSerie', { entrenoId: e, exerciciId: 1, kg: 50, reps: 5 })).body.serieId as number;
    const t = Date.now() - 60_000;
    await post('/api/toggleSerieCompletada', { serieId: s, completada: true, fetaEl: t });
    const antes = await db.prepare('SELECT PR, Carga FROM Series WHERE SerieId=?').bind(s).first() as any;
    const cargaAntes = ((await db.prepare('SELECT CargaTotal FROM Entreno WHERE EntrenoId=?').bind(e).first()) as any).CargaTotal;
    await db.exec("INSERT INTO Users (UserId, Email, Password) VALUES (2, 'b@b.com', 'x')");
    token = await generateJWT({ email: 'b@b.com', UserId: 2 }, SECRETO);
    expect((await post('/api/toggleSerieCompletada', { serieId: s, completada: false, fetaEl: t })).status).toBe(404);
    expect(await fetaDe(s)).toBe(Math.floor(t / 1000));
    token = await generateJWT({ email: 'a@b.com', UserId: 1 }, SECRETO);
    expect(await db.prepare('SELECT PR, Carga FROM Series WHERE SerieId=?').bind(s).first()).toEqual(antes);
    expect(((await db.prepare('SELECT CargaTotal FROM Entreno WHERE EntrenoId=?').bind(e).first()) as any).CargaTotal).toBe(cargaAntes);
  });

  it('con rir y fetaEl a la vez guarda ambos; desmarcar con rir null borra los dos', async () => {
    const s = await nuevaSerie();
    const t = Date.now() - 60_000;
    await post('/api/toggleSerieCompletada', { serieId: s, completada: true, rir: 2, fetaEl: t });
    expect(((await db.prepare('SELECT Rir, FetaEl FROM Series WHERE SerieId=?').bind(s).first()) as any)).toEqual({ Rir: 2, FetaEl: Math.floor(t / 1000) });
    await post('/api/toggleSerieCompletada', { serieId: s, completada: false, rir: null });
    expect(((await db.prepare('SELECT Rir, FetaEl FROM Series WHERE SerieId=?').bind(s).first()) as any)).toEqual({ Rir: null, FetaEl: null });
  });

  it('rechaza un fetaEl que no es número', async () => {
    const s = await nuevaSerie();
    expect((await post('/api/toggleSerieCompletada', { serieId: s, completada: true, fetaEl: 'ayer' })).status).toBe(400);
  });
});

describe('FetaEl sin la migración 0023', () => {
  it('con 0019 pero sin 0023: la marca y el RIR se guardan', async () => {
    await preparar(esquemaCon0019());
    const s = await nuevaSerie();
    const r = await post('/api/toggleSerieCompletada', { serieId: s, completada: true, rir: 3, fetaEl: Date.now() - 1000 });
    expect(r.status).toBe(200);
    expect(await completadaDe(s)).toBe(1);
    expect(((await db.prepare('SELECT Rir FROM Series WHERE SerieId=?').bind(s).first()) as any).Rir).toBe(3);
    expect((await post('/api/toggleSerieCompletada', { serieId: s, completada: false })).status).toBe(200);
    expect(await completadaDe(s)).toBe(0);
  });

  it('sin 0019 ni 0023: la marca se guarda aunque el cliente mande rir y fetaEl', async () => {
    await preparar(esquemaCon0014());
    const s = await nuevaSerie();
    expect((await post('/api/toggleSerieCompletada', { serieId: s, completada: true, rir: 3, fetaEl: Date.now() - 1000 })).status).toBe(200);
    expect(await completadaDe(s)).toBe(1);
    expect((await post('/api/toggleSerieCompletada', { serieId: s, completada: true })).status).toBe(200);
    expect((await post('/api/toggleSerieCompletada', { serieId: s, completada: false })).status).toBe(200);
    expect(await completadaDe(s)).toBe(0);
  });
});
