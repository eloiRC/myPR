import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import './offlineHelpers';
import { abrirDb } from '../offline/db';
import { crearBloqueo } from '../offline/bloqueo';
import { nuevaAltaEntreno, nuevaAltaSerie, RETARDO_DESHACER_MS } from '../offline/outbox';
import { crearCola } from '../offline/sync';
import { detalleEntreno } from '../offline/leer';
import type { Disparador } from '../offline/triggers';
import type { EstadoCola } from '../offline/tipos';
import { entorno, http, hasta, ServidorFalso, sinAutorizar, sinRed, turno, usuarioNuevo } from './offlineHelpers';

const sembrar = (srv: ServidorFalso) => {
  srv.entrenos.set(7, { EntrenoId: 7, Data: 1 });
  srv.series.set(50, { SerieId: 50, EntrenoId: 7, exerciciId: 1, kg: 60, reps: 8, completada: false, orden: 1 });
};
const kindsLlamadas = (s: ServidorFalso) => s.llamadas.map(l => l.op);

describe('envío en serie y traducción de ids', () => {
  it('manda las operaciones en orden y de una en una (nunca en paralelo)', async () => {
    const { cola, servidor } = await entorno();
    servidor.retardo = turno; // da pie a que se solapen si el motor fuese paralelo
    sembrar(servidor);
    await cola.encolar({ kind: 'editarSerie', serieId: 50, entrenoId: 7, exerciciId: 1, kg: 61, reps: 8 });
    await cola.encolar({ kind: 'marcarSerieCompletada', serieId: 50, entrenoId: 7, completada: true });
    await cola.encolar({ kind: 'editarEntreno', entrenoId: 7, descripcio: 'x', puntuacio: 3 });
    await cola.encolar({ kind: 'fijarOrdenSeries', entrenoId: 7, serieIds: [50] });
    await Promise.all([cola.sync(), cola.sync(), cola.sync()]);
    expect(kindsLlamadas(servidor)).toEqual(['editarSerie', 'marcarSerieCompletada', 'editarEntreno', 'fijarOrdenSeries']);
    expect(servidor.maxActivas).toBe(1);
    expect(cola.getEstado()).toMatchObject({ status: 'idle', pendingCount: 0, conflicts: [] });
    expect((await cola.operaciones())).toHaveLength(0);
  });

  it('un entreno creado sin red con series: se traducen a los ids reales y se anota local→real', async () => {
    const { cola, servidor } = await entorno();
    const alta = nuevaAltaEntreno({ nomLocal: 'Hoy' });
    await cola.encolar(alta);
    const s1 = nuevaAltaSerie({ entrenoId: alta.localId, exerciciId: 1, kg: 50, reps: 10 });
    const s2 = nuevaAltaSerie({ entrenoId: alta.localId, exerciciId: 1, kg: 55, reps: 8 });
    await cola.encolar(s1);
    await cola.encolar(s2);
    await cola.encolar({ kind: 'marcarSerieCompletada', serieId: s1.localId, entrenoId: alta.localId, completada: true });
    await cola.encolar({ kind: 'fijarOrdenSeries', entrenoId: alta.localId, serieIds: [s2.localId, s1.localId] });

    const resueltos: number[] = [];
    cola.alResolverIds(m => resueltos.push(Object.keys(m.entrenos).length));
    await cola.sync();

    const idE = [...servidor.entrenos.keys()][0];
    const [id1, id2] = [...servidor.series.keys()];
    expect(servidor.llamadasDe('crearSerie').map(l => l.body.entrenoId)).toEqual([idE, idE]);
    expect(servidor.llamadasDe('crearSerie')[0].body.clientId).toBe(s1.clientId);
    expect(servidor.llamadasDe('marcarSerieCompletada')[0].body).toEqual({ serieId: id1, completada: true });
    expect(servidor.llamadasDe('fijarOrdenSeries')[0].body).toEqual({ entrenoId: idE, serieIds: [id2, id1] });
    expect(resueltos.length).toBeGreaterThan(0);

    const { vista, mapa } = await cola.vista();
    expect(mapa.entrenos[alta.localId]).toBe(idE);
    expect(mapa.series[s1.localId]).toBe(id1);
    // se puede pedir el detalle por el id local ya resuelto
    const det = detalleEntreno(vista, alta.localId, mapa)!;
    expect(det.entreno.EntrenoId).toBe(idE);
    expect(det.series.map(x => x.SerieId)).toEqual([id2, id1]);
    expect(det.series.find(x => x.SerieId === id1)!.Completada).toBe(1);
    expect(det.series.every(x => !x.Pendiente)).toBe(true);
  });

  it('una edición con el id local de una serie ya creada se manda con el id real', async () => {
    const { cola, servidor } = await entorno();
    sembrar(servidor);
    const s = nuevaAltaSerie({ entrenoId: 7, exerciciId: 1, kg: 50, reps: 10 });
    await cola.encolar(s);
    await cola.sync();
    const real = [...servidor.series.keys()].find(k => k !== 50)!;
    await cola.encolar({ kind: 'editarSerie', serieId: s.localId, entrenoId: 7, exerciciId: 1, kg: 99, reps: 3 });
    await cola.sync();
    expect(servidor.llamadasDe('editarSerie')[0].body).toMatchObject({ serieId: real, kg: 99 });
  });

  it('aplica a la instantánea cada operación hecha (el entreno sigue visible tras vaciar la cola)', async () => {
    const { cola } = await entorno();
    const alta = nuevaAltaEntreno({ nomLocal: 'Hoy' });
    await cola.encolar(alta);
    await cola.encolar(nuevaAltaSerie({ entrenoId: alta.localId, exerciciId: 1, kg: 50, reps: 10 }));
    await cola.sync();
    const snap = await cola.db.leerSnapshot();
    expect(snap.entrenos).toHaveLength(1);
    expect(snap.series).toHaveLength(1);
    expect(snap.series[0]).toMatchObject({ Kg: 50, Reps: 10, PR: true });
    expect(snap.entrenos[0].CargaTotal).toBe(500);
  });

  it('sin conexión no envía nada y queda en «offline»; al volver, envía', async () => {
    const { cola, servidor, enLinea } = await entorno();
    sembrar(servidor);
    enLinea.valor = false;
    await cola.encolar({ kind: 'marcarSerieCompletada', serieId: 50, entrenoId: 7, completada: true });
    await cola.sync();
    expect(servidor.llamadas).toHaveLength(0);
    expect(cola.getEstado()).toMatchObject({ status: 'offline', pendingCount: 1 });
    enLinea.valor = true;
    await cola.sync();
    expect(servidor.llamadas).toHaveLength(1);
    expect(cola.getEstado()).toMatchObject({ status: 'idle', pendingCount: 0 });
  });

  it('fijarOrdenSeries omite las series que no existen en el servidor (en conflicto)', async () => {
    const { cola, servidor } = await entorno();
    sembrar(servidor);
    const s = nuevaAltaSerie({ entrenoId: 7, exerciciId: 1, kg: 1, reps: 1 });
    servidor.fallo = op => (op === 'crearSerie' ? http(422, 'reps no válido') : null);
    await cola.encolar(s);
    await cola.encolar({ kind: 'fijarOrdenSeries', entrenoId: 7, serieIds: [s.localId, 50] });
    await cola.sync();
    expect(servidor.llamadasDe('fijarOrdenSeries')[0].body.serieIds).toEqual([50]);
  });
});

describe('contrato de errores', () => {
  it('404 descarta la operación y todo lo que dependía de ella', async () => {
    const { cola, servidor } = await entorno();
    servidor.fallo = op => (op === 'crearEntreno' ? http(404) : null);
    const alta = nuevaAltaEntreno();
    await cola.encolar(alta);
    const s = nuevaAltaSerie({ entrenoId: alta.localId, exerciciId: 1, kg: 1, reps: 1 });
    await cola.encolar(s);
    await cola.encolar({ kind: 'marcarSerieCompletada', serieId: s.localId, entrenoId: alta.localId, completada: true });
    await cola.sync();
    expect(kindsLlamadas(servidor)).toEqual(['crearEntreno']);
    expect(await cola.operaciones()).toHaveLength(0);
    expect(cola.getEstado().conflicts).toHaveLength(0);
  });

  it('un borrado que da 404 cuenta como hecho y se refleja en la instantánea', async () => {
    const db = await abrirDb(usuarioNuevo());
    await db.guardarSnapshot({ ejercicios: [], grupos: [], entrenos: [{ EntrenoId: 5, UserId: 1, Data: 1, CargaTotal: 0, Nom: 'x', Descripcio: null, Puntuacio: null }], series: [{ SerieId: 9, UserId: 1, EntrenoId: 5, ExerciciId: 1, Kg: 1, Reps: 1, Carga: 1, PR: false, Data: 1 }], ajustes: null, resumen: null, actualizado: {} });
    const { cola } = await entorno({ db });
    await cola.encolar({ kind: 'borrarEntreno', entrenoId: 5 });
    await cola.sync();
    const snap = await cola.db.leerSnapshot();
    expect(snap.entrenos).toHaveLength(0);
    expect(snap.series).toHaveLength(0);
    expect(await cola.operaciones()).toHaveLength(0);
  });

  it('409/422/400 pasan a conflicto, son visibles y no bloquean lo que no depende de ellas', async () => {
    const { cola, servidor } = await entorno();
    sembrar(servidor);
    const a = nuevaAltaSerie({ entrenoId: 7, exerciciId: 1, kg: 5, reps: 5 });
    servidor.fallo = (op, b) => (op === 'crearSerie' && b.clientId === a.clientId ? http(409, 'Conflicto de datos') : null);
    await cola.encolar(a);
    await cola.encolar({ kind: 'marcarSerieCompletada', serieId: a.localId, entrenoId: 7, completada: true });
    await cola.encolar({ kind: 'editarSerie', serieId: 50, entrenoId: 7, exerciciId: 1, kg: 62, reps: 8 });
    await cola.sync();
    expect(kindsLlamadas(servidor)).toEqual(['crearSerie', 'editarSerie']);
    const e = cola.getEstado();
    expect(e.pendingCount).toBe(0);
    expect(e.conflicts.map(c => c.kind)).toEqual(['crearSerie', 'marcarSerieCompletada']);
    expect(e.conflicts[0].lastError).toBe('Conflicto de datos');
    expect(e.conflicts[1].bloqueadaPor).toBe(e.conflicts[0].id);
    expect(e.status).toBe('idle');
  });

  it('reintentar un conflicto lo reenvía junto con sus dependientes; descartarlo los borra', async () => {
    const { cola, servidor } = await entorno();
    sembrar(servidor);
    const a = nuevaAltaSerie({ entrenoId: 7, exerciciId: 1, kg: 5, reps: 5 });
    servidor.fallo = op => (op === 'crearSerie' ? http(400, 'mal') : null);
    await cola.encolar(a);
    await cola.encolar({ kind: 'marcarSerieCompletada', serieId: a.localId, entrenoId: 7, completada: true });
    await cola.sync();
    expect(cola.getEstado().conflicts).toHaveLength(2);
    servidor.fallo = null;
    await cola.reintentar(cola.getEstado().conflicts[0].id);
    await cola.sync();
    expect(cola.getEstado()).toMatchObject({ pendingCount: 0, conflicts: [] });
    expect(kindsLlamadas(servidor)).toEqual(['crearSerie', 'crearSerie', 'marcarSerieCompletada']);

    // descartar
    servidor.fallo = op => (op === 'crearSerie' ? http(400, 'mal') : null);
    const b = nuevaAltaSerie({ entrenoId: 7, exerciciId: 1, kg: 5, reps: 5 });
    await cola.encolar(b);
    await cola.encolar({ kind: 'marcarSerieCompletada', serieId: b.localId, entrenoId: 7, completada: true });
    await cola.sync();
    await cola.descartar(cola.getEstado().conflicts[0].id);
    expect(await cola.operaciones()).toHaveLength(0);
  });

  it('401 pausa toda la cola sin borrar nada; solo se reanuda con el mismo usuario', async () => {
    const { cola, servidor, userId } = await entorno();
    sembrar(servidor);
    servidor.fallo = () => sinAutorizar();
    await cola.encolar({ kind: 'marcarSerieCompletada', serieId: 50, entrenoId: 7, completada: true });
    await cola.encolar({ kind: 'editarEntreno', entrenoId: 7, descripcio: 'x', puntuacio: 2 });
    await cola.sync();
    expect(cola.getEstado()).toMatchObject({ status: 'paused', pendingCount: 2 });
    expect(servidor.llamadas).toHaveLength(1);
    // otro usuario inicia sesión: no se reanuda ni se toca la cola
    servidor.fallo = null;
    expect(await cola.reanudar('otro-usuario')).toBe(false);
    expect(cola.getEstado().status).toBe('paused');
    await cola.sync();
    expect(servidor.llamadas).toHaveLength(1);
    // el mismo usuario vuelve a entrar
    expect(await cola.reanudar(userId)).toBe(true);
    expect(cola.getEstado()).toMatchObject({ status: 'idle', pendingCount: 0 });
    expect(kindsLlamadas(servidor)).toEqual(['marcarSerieCompletada', 'marcarSerieCompletada', 'editarEntreno']);
  });

  it('cada usuario tiene su propia base: la cola de uno no aparece en la del otro', async () => {
    const a = await entorno();
    const b = await entorno();
    await a.cola.encolar({ kind: 'borrarEntreno', entrenoId: 1 });
    expect(await a.cola.operaciones()).toHaveLength(1);
    expect(await b.cola.operaciones()).toHaveLength(0);
  });
});

describe('reintentos con backoff', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] }); });
  afterEach(() => { vi.useRealTimers(); });

  it('red caída: reintenta a los 2 s, 4 s, 8 s… y se detiene hasta que toca', async () => {
    const { cola, servidor } = await entorno();
    sembrar(servidor);
    let fallar = true;
    servidor.fallo = () => (fallar ? sinRed() : null);
    await cola.encolar({ kind: 'marcarSerieCompletada', serieId: 50, entrenoId: 7, completada: true });
    await cola.sync();
    expect(servidor.llamadas).toHaveLength(1);
    expect(cola.getEstado().status).toBe('offline');

    await cola.sync(); // un disparo normal no se salta la espera
    expect(servidor.llamadas).toHaveLength(1);

    vi.advanceTimersByTime(1999);
    expect(servidor.llamadas).toHaveLength(1);
    vi.advanceTimersByTime(1);
    await cola.sync();
    expect(servidor.llamadas).toHaveLength(2);

    vi.advanceTimersByTime(3999);
    await turno();
    expect(servidor.llamadas).toHaveLength(2);
    vi.advanceTimersByTime(1);
    await cola.sync();
    expect(servidor.llamadas).toHaveLength(3);

    fallar = false;
    vi.advanceTimersByTime(8000);
    await cola.sync();
    expect(servidor.llamadas).toHaveLength(4);
    expect(cola.getEstado()).toMatchObject({ status: 'idle', pendingCount: 0 });
    expect((await cola.db.leerMeta<number>('ultimoSync'))).toBeTypeOf('number');
  });

  it('el backoff nunca pasa de 60 s', async () => {
    const { cola, servidor } = await entorno();
    sembrar(servidor);
    servidor.fallo = () => sinRed();
    await cola.encolar({ kind: 'marcarSerieCompletada', serieId: 50, entrenoId: 7, completada: true });
    await cola.sync();
    for (const espera of [2000, 4000, 8000, 16000, 32000, 60000, 60000]) {
      const antes = servidor.llamadas.length;
      vi.advanceTimersByTime(espera - 1);
      await turno();
      expect(servidor.llamadas.length).toBe(antes);
      vi.advanceTimersByTime(1);
      await cola.sync();
      expect(servidor.llamadas.length).toBe(antes + 1);
    }
  });

  it('el evento «online» fuerza el reintento sin esperar al backoff', async () => {
    let disparar: (f?: boolean) => void = () => {};
    const trigger: Disparador = d => { disparar = d; return () => {}; };
    const { cola, servidor } = await entorno({ disparadores: [trigger] });
    sembrar(servidor);
    let fallar = true;
    servidor.fallo = () => (fallar ? sinRed() : null);
    await cola.encolar({ kind: 'marcarSerieCompletada', serieId: 50, entrenoId: 7, completada: true });
    await cola.iniciar();
    expect(servidor.llamadas).toHaveLength(1);
    fallar = false;
    disparar(true);
    await hasta(() => servidor.llamadas.length === 2 && cola.getEstado().pendingCount === 0);
    expect(cola.getEstado().status).toBe('idle');
  });

  it('5xx repetido diez veces seguidas pasa a conflicto para no atascar la cola', async () => {
    const { cola, servidor } = await entorno();
    sembrar(servidor);
    servidor.fallo = op => (op === 'marcarSerieCompletada' ? http(500, 'error sql query') : null);
    await cola.encolar({ kind: 'marcarSerieCompletada', serieId: 50, entrenoId: 7, completada: true });
    await cola.encolar({ kind: 'editarEntreno', entrenoId: 7, descripcio: 'x', puntuacio: 1 });
    for (let i = 1; i <= 9; i++) {
      await cola.sync(true);
      expect(cola.getEstado().conflicts).toHaveLength(0);
      expect(servidor.llamadasDe('editarEntreno')).toHaveLength(0); // el 5xx detiene la cola (orden)
    }
    await cola.sync(true);
    expect(servidor.llamadasDe('marcarSerieCompletada')).toHaveLength(10);
    expect(cola.getEstado().conflicts.map(c => c.kind)).toEqual(['marcarSerieCompletada']);
    expect(servidor.llamadasDe('editarEntreno')).toHaveLength(1); // desatascada
  });

  it('un reintento tras perder la respuesta no duplica el alta (idempotente por clientId)', async () => {
    const { cola, servidor } = await entorno();
    let primera = true;
    servidor.perderRespuesta = op => { if (op === 'crearEntreno' && primera) { primera = false; return true; } return false; };
    const alta = nuevaAltaEntreno();
    await cola.encolar(alta);
    await cola.encolar(nuevaAltaSerie({ entrenoId: alta.localId, exerciciId: 1, kg: 5, reps: 5 }));
    await cola.sync();
    expect(servidor.entrenos.size).toBe(1); // creado, pero el cliente no lo sabe
    vi.advanceTimersByTime(2000);
    await cola.sync();
    expect(servidor.llamadasDe('crearEntreno')).toHaveLength(2);
    expect(servidor.entrenos.size).toBe(1);
    expect(servidor.series.size).toBe(1);
    expect((await cola.vista()).mapa.entrenos[alta.localId]).toBe([...servidor.entrenos.keys()][0]);
  });
});

describe('deshacer con retardo', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] }); });
  afterEach(() => { vi.useRealTimers(); });

  it('el borrado se encola ya pero no sale hasta noAntesDe; deshacer lo quita', async () => {
    const { cola, servidor } = await entorno();
    sembrar(servidor);
    const op = await cola.encolar({ kind: 'borrarSerie', serieId: 50, entrenoId: 7, noAntesDe: Date.now() + RETARDO_DESHACER_MS });
    await cola.sync();
    expect(servidor.llamadas).toHaveLength(0);
    expect(cola.getEstado().pendingCount).toBe(1);
    vi.advanceTimersByTime(3000);
    expect(await cola.deshacer(op!.id)).toBe(true);
    vi.advanceTimersByTime(10_000);
    await cola.sync();
    expect(servidor.llamadas).toHaveLength(0);
    expect(servidor.series.has(50)).toBe(true);
    expect(cola.getEstado().pendingCount).toBe(0);
  });

  it('sin deshacer, sale solo al vencer (temporizador) y ya no se puede deshacer', async () => {
    const { cola, servidor } = await entorno();
    sembrar(servidor);
    const op = await cola.encolar({ kind: 'borrarSerie', serieId: 50, entrenoId: 7, noAntesDe: Date.now() + RETARDO_DESHACER_MS });
    await cola.sync();
    vi.advanceTimersByTime(RETARDO_DESHACER_MS + 20);
    await cola.sync();
    expect(servidor.llamadasDe('borrarSerie')).toHaveLength(1);
    expect(servidor.series.has(50)).toBe(false);
    expect(await cola.deshacer(op!.id)).toBe(false);
  });

  it('el borrado de una serie creada sin red no envía nada al vencer', async () => {
    const { cola, servidor } = await entorno();
    sembrar(servidor);
    const s = nuevaAltaSerie({ entrenoId: 7, exerciciId: 1, kg: 5, reps: 5 });
    await cola.encolar(s);
    await cola.encolar({ kind: 'borrarSerie', serieId: s.localId, entrenoId: 7, noAntesDe: Date.now() + RETARDO_DESHACER_MS });
    expect(cola.getEstado().pendingCount).toBe(2);
    vi.advanceTimersByTime(RETARDO_DESHACER_MS + 1);
    await cola.sync(true);
    expect(servidor.llamadas).toHaveLength(0);
    expect(await cola.operaciones()).toHaveLength(0);
  });
});

describe('persistencia y recargas', () => {
  it('las operaciones sobreviven a cerrar y reabrir la base; las que quedaron «sending» se reenvían', async () => {
    const userId = usuarioNuevo();
    const a = await entorno({ userId });
    sembrar(a.servidor);
    await a.cola.encolar({ kind: 'marcarSerieCompletada', serieId: 50, entrenoId: 7, completada: true });
    await a.cola.encolar({ kind: 'editarEntreno', entrenoId: 7, descripcio: 'x', puntuacio: 3 });
    // simula un cierre brusco en mitad del envío de la primera
    await a.db.transaccion(ctx => { ctx.ponerOps.push({ ...ctx.ops[0], state: 'sending', attempts: 1 }); }, { snapshot: false });
    a.cola.destruir();
    a.db.cerrar();

    const db2 = await abrirDb(userId);
    expect((await db2.listarOps()).map(o => o.state)).toEqual(['sending', 'pending']);
    const srv = new ServidorFalso();
    sembrar(srv);
    const cola2 = await crearCola({ userId, db: db2, transporte: srv, disparadores: [], autoSync: false, canal: null, bloqueo: crearBloqueo(userId, { locks: null, almacen: null }) });
    await cola2.iniciar();
    expect(kindsLlamadas(srv)).toEqual(['marcarSerieCompletada', 'editarEntreno']);
    expect(cola2.getEstado().pendingCount).toBe(0);
  });

  it('iniciar() reanuda el envío de lo que había pendiente al arrancar la app', async () => {
    const userId = usuarioNuevo();
    const a = await entorno({ userId });
    await a.cola.encolar({ kind: 'editarEntreno', entrenoId: 7, descripcio: 'x', puntuacio: 3 });
    a.cola.destruir();
    a.db.cerrar();
    const srv = new ServidorFalso();
    sembrar(srv);
    const cola = await crearCola({ userId, transporte: srv, disparadores: [], autoSync: true, canal: null, bloqueo: crearBloqueo(userId, { locks: null, almacen: null }) });
    await cola.iniciar();
    expect(srv.llamadasDe('editarEntreno')).toHaveLength(1);
  });

  it('con autoSync, cada encolado lanza un envío', async () => {
    const { cola, servidor } = await entorno({ autoSync: true });
    sembrar(servidor);
    await cola.encolar({ kind: 'editarEntreno', entrenoId: 7, descripcio: 'x', puntuacio: 3 });
    await hasta(() => servidor.llamadas.length === 1 && cola.getEstado().pendingCount === 0);
  });
});

describe('varias pestañas: envío único', () => {
  const memoria = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
  };

  it('reserva en almacenamiento: la segunda pestaña no entra mientras la primera trabaja', async () => {
    const almacen = memoria();
    const a = crearBloqueo('u', { locks: null, almacen, propietario: 'a' });
    const b = crearBloqueo('u', { locks: null, almacen, propietario: 'b' });
    let soltar!: () => void;
    const puerta = new Promise<void>(r => (soltar = r));
    const pa = a.ejecutar(() => puerta.then(() => 'A'));
    await turno();
    expect(await b.ejecutar(async () => 'B')).toEqual({ obtenido: false });
    expect(await a.ejecutar(async () => 'A2')).toEqual({ obtenido: false }); // tampoco reentra
    soltar();
    expect(await pa).toEqual({ obtenido: true, valor: 'A' });
    expect(await b.ejecutar(async () => 'B')).toEqual({ obtenido: true, valor: 'B' });
  });

  it('una reserva caducada (pestaña muerta) se puede tomar', async () => {
    const almacen = memoria();
    let t = 1000;
    almacen.setItem('mypr-sync-u-reserva', JSON.stringify({ owner: 'muerta', hasta: 1500 }));
    const b = crearBloqueo('u', { locks: null, almacen, propietario: 'b', ahora: () => t });
    expect(await b.ejecutar(async () => 1)).toEqual({ obtenido: false });
    t = 1600;
    expect(await b.ejecutar(async () => 1)).toEqual({ obtenido: true, valor: 1 });
    expect(almacen.m.size).toBe(0); // la libera al acabar
  });

  it('con navigator.locks usa ifAvailable', async () => {
    let tomado = false;
    const locks = { request: vi.fn(async (_n: string, _o: unknown, cb: (l: unknown) => Promise<unknown>) => { if (tomado) return cb(null); tomado = true; try { return await cb({}); } finally { tomado = false; } }) };
    const a = crearBloqueo('u', { locks });
    const b = crearBloqueo('u', { locks });
    let soltar!: () => void;
    const pa = a.ejecutar(() => new Promise<string>(r => (soltar = () => r('ok'))));
    await turno();
    expect(await b.ejecutar(async () => 'x')).toEqual({ obtenido: false });
    soltar();
    expect(await pa).toEqual({ obtenido: true, valor: 'ok' });
    expect(locks.request).toHaveBeenCalledWith('mypr-sync-u', { ifAvailable: true }, expect.any(Function));
  });

  it('dos pestañas con la misma base: cada operación se envía una sola vez', async () => {
    const userId = usuarioNuevo();
    const almacen = memoria();
    const srv = new ServidorFalso();
    sembrar(srv);
    srv.retardo = turno;
    const t1 = await entorno({ userId, servidor: srv, bloqueo: crearBloqueo(userId, { locks: null, almacen, propietario: 'a' }) });
    const db2 = await abrirDb(userId);
    const t2 = await entorno({ userId, db: db2, servidor: srv, snapshot: { ejercicios: undefined }, bloqueo: crearBloqueo(userId, { locks: null, almacen, propietario: 'b' }) });
    for (let i = 0; i < 4; i++) await t1.cola.encolar({ kind: 'editarSerie', serieId: 50 + i, entrenoId: 7, exerciciId: 1, kg: 60 + i, reps: 8 });
    await Promise.all([t1.cola.sync(), t2.cola.sync()]);
    await t1.cola.sync();
    // los 404 de las series 51..53 las descartan; lo que importa: ni duplicados ni solapes
    expect(srv.llamadasDe('editarSerie').map(l => l.body.serieId).sort()).toEqual([50, 51, 52, 53]);
    expect(srv.maxActivas).toBe(1);
  });
});

describe('estado observable y lecturas', () => {
  it('subscribe recibe los cambios de estado, el contador y los conflictos', async () => {
    const { cola, servidor } = await entorno();
    sembrar(servidor);
    const vistos: EstadoCola[] = [];
    const quitar = cola.subscribe(e => vistos.push(e));
    servidor.fallo = op => (op === 'editarEntreno' ? http(422, 'puntuación fuera de rango') : null);
    await cola.encolar({ kind: 'marcarSerieCompletada', serieId: 50, entrenoId: 7, completada: true });
    await cola.encolar({ kind: 'editarEntreno', entrenoId: 7, descripcio: 'x', puntuacio: 99 });
    expect(vistos[vistos.length - 1].pendingCount).toBe(2);
    await cola.sync();
    expect(vistos.some(e => e.status === 'sending')).toBe(true);
    const ultimo = vistos[vistos.length - 1];
    expect(ultimo).toMatchObject({ status: 'idle', pendingCount: 0 });
    expect(ultimo.conflicts.map((c: { lastError?: string }) => c.lastError)).toEqual(['puntuación fuera de rango']);
    expect(ultimo.lastSync).toBeTypeOf('number');
    quitar();
    const n = vistos.length;
    await cola.encolar({ kind: 'editarEntreno', entrenoId: 7, descripcio: 'y', puntuacio: 1 });
    expect(vistos.length).toBe(n);
  });

  it('una lectura del servidor que empezó antes de confirmarse una operación se rechaza (época)', async () => {
    const { cola, servidor } = await entorno();
    sembrar(servidor);
    const epoca = cola.epoca;
    await cola.encolar({ kind: 'editarEntreno', entrenoId: 7, descripcio: 'x', puntuacio: 3 });
    await cola.sync();
    const entreno = { EntrenoId: 7, UserId: 1, Data: 1, CargaTotal: 0, Nom: 'Viejo', Descripcio: null, Puntuacio: null };
    expect(await cola.aplicarLectura({ tipo: 'entreno', entreno, series: [] }, epoca)).toBe(false);
    expect((await cola.db.leerSnapshot()).entrenos).toHaveLength(0);
    expect(await cola.aplicarLectura({ tipo: 'entreno', entreno, series: [] }, cola.epoca)).toBe(true);
    expect((await cola.db.leerSnapshot()).entrenos[0].Nom).toBe('Viejo');
  });

  it('una lectura aceptada no borra lo pendiente: se sigue aplicando encima', async () => {
    const { cola } = await entorno();
    const entreno = { EntrenoId: 7, UserId: 1, Data: 1, CargaTotal: 0, Nom: 'Pierna', Descripcio: null, Puntuacio: null };
    await cola.aplicarLectura({ tipo: 'entreno', entreno, series: [] }, cola.epoca);
    await cola.encolar(nuevaAltaSerie({ entrenoId: 7, exerciciId: 1, kg: 5, reps: 5 }));
    await cola.aplicarLectura({ tipo: 'entreno', entreno, series: [] }, cola.epoca);
    const { vista, mapa } = await cola.vista();
    expect(detalleEntreno(vista, 7, mapa)!.series).toHaveLength(1);
  });
});
