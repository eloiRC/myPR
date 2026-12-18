import { afterEach, describe, expect, it, vi } from 'vitest';
import './offlineHelpers';
import { abrirDb, pedirPersistencia } from '../offline/db';
import { asegurarEntrenoDeHoy, diaLocal, entrenoDeHoyClientId } from '../offline/hoy';
import { esIdLocal } from '../offline/ids';
import { disparadorCapacitor, disparadorRed, disparadorVisibilidad } from '../offline/triggers';
import { transporteApi } from '../offline/transporte';
import { entorno, usuarioNuevo } from './offlineHelpers';

const lunes = new Date(2026, 0, 5, 10, 0).getTime();
const martes = new Date(2026, 0, 6, 10, 0).getTime();

describe('entreno de hoy (uno por día local)', () => {
  it('el clientId se conserva durante el día y cambia al día siguiente', async () => {
    const db = await abrirDb(usuarioNuevo());
    const a = await entrenoDeHoyClientId(db, lunes);
    const b = await entrenoDeHoyClientId(db, lunes + 3 * 3600_000);
    expect(b).toEqual(a);
    expect(esIdLocal(a.localId)).toBe(true);
    expect(a.dia).toBe(diaLocal(lunes));
    const c = await entrenoDeHoyClientId(db, martes);
    expect(c.clientId).not.toBe(a.clientId);
    expect(c.dia).toBe(diaLocal(martes));
  });

  it('abrir el entreno de hoy varias veces (también sin red) encola un solo alta', async () => {
    const { cola, db } = await entorno();
    const [x, y, z] = await Promise.all([cola.asegurarEntrenoDeHoy(), cola.asegurarEntrenoDeHoy(), cola.asegurarEntrenoDeHoy()]);
    expect(new Set([x.entrenoId, y.entrenoId, z.entrenoId]).size).toBe(1);
    expect([x, y, z].filter(r => r.creado)).toHaveLength(1);
    expect((await db.listarOps()).filter(o => o.kind === 'crearEntreno')).toHaveLength(1);
    expect(esIdLocal(x.entrenoId)).toBe(true);
    expect((await cola.asegurarEntrenoDeHoy()).creado).toBe(false);
    expect(cola.getEstado().pendingCount).toBe(1);
  });

  it('tras sincronizar devuelve el id real y no crea otro', async () => {
    const { cola, servidor } = await entorno();
    const a = await cola.asegurarEntrenoDeHoy();
    await cola.sync();
    const b = await cola.asegurarEntrenoDeHoy();
    expect(b.entrenoId).toBe([...servidor.entrenos.keys()][0]);
    expect(b.creado).toBe(false);
    expect(b.clientId).toBe(a.clientId);
    expect(servidor.llamadasDe('crearEntreno')).toHaveLength(1);
  });

  it('si el entreno de hoy se borra, la siguiente apertura crea uno nuevo', async () => {
    const { cola } = await entorno();
    const a = await cola.asegurarEntrenoDeHoy();
    await cola.sync();
    const real = (await cola.asegurarEntrenoDeHoy()).entrenoId;
    await cola.encolar({ kind: 'borrarEntreno', entrenoId: real });
    const b = await cola.asegurarEntrenoDeHoy();
    expect(b.creado).toBe(true);
    expect(b.clientId).not.toBe(a.clientId);
  });

  it('adopta un entreno de hoy que ya existe en la instantánea (otro dispositivo, o creado antes)', async () => {
    const hoy = Math.floor(Date.now() / 1000);
    const { cola } = await entorno({ snapshot: { entrenos: [{ EntrenoId: 42, UserId: 1, Data: hoy - 60, CargaTotal: 0, Nom: 'Entreno #3', Descripcio: null, Puntuacio: null }] } });
    const r = await cola.asegurarEntrenoDeHoy();
    expect(r).toMatchObject({ entrenoId: 42, creado: false });
    expect(await cola.operaciones()).toHaveLength(0);
  });

  it('un entreno de ayer en la instantánea no cuenta como el de hoy', async () => {
    const ayer = Math.floor(Date.now() / 1000) - 2 * 86400;
    const { cola } = await entorno({ snapshot: { entrenos: [{ EntrenoId: 42, UserId: 1, Data: ayer, CargaTotal: 0, Nom: 'x', Descripcio: null, Puntuacio: null }] } });
    const r = await cola.asegurarEntrenoDeHoy();
    expect(r.creado).toBe(true);
  });

  it('asegurarEntrenoDeHoy a nivel de base respeta el día que se le pasa', async () => {
    const db = await abrirDb(usuarioNuevo());
    const a = await asegurarEntrenoDeHoy(db, { ahoraMs: lunes });
    const b = await asegurarEntrenoDeHoy(db, { ahoraMs: lunes + 1000 });
    const c = await asegurarEntrenoDeHoy(db, { ahoraMs: martes });
    expect(b.entrenoId).toBe(a.entrenoId);
    expect(c.entrenoId).not.toBe(a.entrenoId);
    expect((await db.listarOps()).filter(o => o.kind === 'crearEntreno')).toHaveLength(2);
  });
});

describe('IndexedDB por usuario', () => {
  it('guarda y recupera la instantánea tras reabrir; cada usuario tiene la suya', async () => {
    const u = usuarioNuevo();
    const db = await abrirDb(u);
    await db.guardarSnapshot({ ejercicios: [{ ExerciciId: 1, Nom: 'A', PR: 5 }], grupos: [{ GrupMuscularId: 1, Nom: 'Pecho' }], entrenos: [], series: [], ajustes: { t: 1 }, resumen: null, actualizado: {} });
    db.cerrar();
    const otra = await abrirDb(usuarioNuevo());
    expect((await otra.leerSnapshot()).ejercicios).toEqual([]);
    const db2 = await abrirDb(u);
    const s = await db2.leerSnapshot();
    expect(s.ejercicios[0].Nom).toBe('A');
    expect(s.grupos).toHaveLength(1);
    expect(s.ajustes).toEqual({ t: 1 });
    expect(s.actualizado.ejercicios).toBeTypeOf('number');
  });

  it('una transacción que lanza no deja nada a medias', async () => {
    const db = await abrirDb(usuarioNuevo());
    await expect(db.transaccion(ctx => { ctx.meta['x'] = 1; throw new Error('boom'); })).rejects.toThrow('boom');
    expect(await db.leerMeta('x')).toBeUndefined();
  });

  it('pedirPersistencia: null si no hay API; true/false según el navegador', async () => {
    expect(await pedirPersistencia()).toBeNull();
    const persist = vi.fn(async () => true);
    vi.stubGlobal('navigator', { storage: { persist, persisted: async () => false } });
    expect(await pedirPersistencia()).toBe(true);
    expect(persist).toHaveBeenCalled();
    vi.stubGlobal('navigator', { storage: { persist: async () => { throw new Error('no'); } } });
    expect(await pedirPersistencia()).toBeNull();
    vi.unstubAllGlobals();
  });
});

describe('disparadores', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('red: online fuerza, offline no; se puede desregistrar', () => {
    const w = new EventTarget();
    vi.stubGlobal('window', w);
    const llamadas: (boolean | undefined)[] = [];
    const quitar = disparadorRed(f => llamadas.push(f));
    w.dispatchEvent(new Event('online'));
    w.dispatchEvent(new Event('offline'));
    expect(llamadas).toEqual([true, false]);
    quitar();
    w.dispatchEvent(new Event('online'));
    expect(llamadas).toHaveLength(2);
  });

  it('visibilidad: solo al volver a visible', () => {
    const d: any = new EventTarget();
    d.visibilityState = 'hidden';
    vi.stubGlobal('document', d);
    const f = vi.fn();
    disparadorVisibilidad(f);
    d.dispatchEvent(new Event('visibilitychange'));
    expect(f).not.toHaveBeenCalled();
    d.visibilityState = 'visible';
    d.dispatchEvent(new Event('visibilitychange'));
    expect(f).toHaveBeenCalledWith(true);
  });

  it('Capacitor App: appStateChange activo dispara; inactivo no; desregistra', async () => {
    let cb: (e: any) => void = () => {};
    const remove = vi.fn();
    const app = { addListener: vi.fn(async (_ev: string, c: (e: any) => void) => { cb = c; return { remove }; }) };
    const f = vi.fn();
    const quitar = disparadorCapacitor(app)(f);
    await Promise.resolve(); await Promise.resolve();
    cb({ isActive: false });
    expect(f).not.toHaveBeenCalled();
    cb({ isActive: true });
    expect(f).toHaveBeenCalledWith(true);
    expect(app.addListener).toHaveBeenCalledWith('appStateChange', expect.any(Function));
    quitar();
    expect(remove).toHaveBeenCalled();
  });

  it('la cola usa los disparadores inyectados (reanudar app → envío)', async () => {
    let disparar: (f?: boolean) => void = () => {};
    const { cola, servidor } = await entorno({ disparadores: [d => { disparar = d; return () => {}; }] });
    servidor.entrenos.set(7, { EntrenoId: 7, Data: 1 });
    await cola.iniciar();
    await cola.encolar({ kind: 'editarEntreno', entrenoId: 7, descripcio: 'x', puntuacio: 3 });
    expect(servidor.llamadas).toHaveLength(0);
    disparar(true);
    await new Promise(r => setTimeout(r, 30));
    expect(servidor.llamadas).toHaveLength(1);
  });
});

describe('transporte real', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('arma los cuerpos del contrato P4 (clientId, ids reales, setOrdenSeries)', async () => {
    const pedidas: { url: string; body: any }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
      pedidas.push({ url, body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ entrenoId: 1, serieId: 2 }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }));
    await transporteApi.crearEntreno({ clientId: 'abcdefgh', data: 1700000000 });
    await transporteApi.crearSerie({ entrenoId: 1, clientId: 'abcdefgh', exerciciId: 3, kg: 50, reps: 8, data: 1700000000 });
    await transporteApi.fijarOrdenSeries({ entrenoId: 1, serieIds: [3, 2] });
    await transporteApi.borrarEntreno({ entrenoId: 1 });
    expect(pedidas.map(p => p.url.replace(/^.*\/api/, '/api'))).toEqual(['/api/nouEntreno', '/api/novaSerie', '/api/setOrdenSeries', '/api/deleteEntreno']);
    expect(pedidas[0].body).toEqual({ clientId: 'abcdefgh', data: 1700000000 });
    expect(pedidas[1].body).toMatchObject({ entrenoId: 1, clientId: 'abcdefgh', kg: 50 });
    expect(pedidas[2].body).toEqual({ entrenoId: 1, serieIds: [3, 2] });
  });

  it('los errores HTTP llegan como ApiError con estado (lo que la cola clasifica)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: true, message: 'Serie no encontrada' }), { status: 404 })));
    await expect(transporteApi.borrarSerie({ serieId: 1 })).rejects.toMatchObject({ kind: 'http', status: 404, message: 'Serie no encontrada' });
  });
});
