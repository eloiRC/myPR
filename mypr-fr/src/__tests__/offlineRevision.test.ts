// Pruebas de la revisión de P5a (docs/research/revision-P5a.md): fallos «tras un fallo» y varias pestañas.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import './offlineHelpers';
import { abrirDb, SNAPSHOT_VACIO } from '../offline/db';
import { crearBloqueo, TTL_RESERVA_MS, type BloqueoSync } from '../offline/bloqueo';
import { aplicarPlan, crearOperacion, nuevaAltaEntreno, nuevaAltaSerie, planCompactarVencidos, planificarEncolado, RETARDO_DESHACER_MS, superadaPorPosterior } from '../offline/outbox';
import { aplicarCola, aplicarOpConfirmada, idServidorValido } from '../offline/leer';
import { clasificarError, crearCola, elegirSiguiente, MAX_DESCARTES_SEGUIDOS, REINTENTO_CERROJO_MS } from '../offline/sync';
import { transporteApi } from '../offline/transporte';
import type { EntrenoRow, MapaIds, NuevaOperacion, Operacion, SerieRow } from '../offline/tipos';
import { EJERCICIOS, entorno, http, httpAjeno, hasta, ServidorFalso, sinRed, turno, usuarioNuevo, vigilarAvisosOffline } from './offlineHelpers';

const MAPA: MapaIds = { entrenos: {}, series: {} };
const T0 = 1_000_000;

function cola(...nuevas: NuevaOperacion[]): Operacion[] {
  let ops: Operacion[] = [];
  let seq = 1;
  for (const n of nuevas) ops = encolar(ops, n, () => seq++);
  return ops;
}
function encolar(ops: Operacion[], n: NuevaOperacion, nextSeq: () => number, ahora = T0): Operacion[] {
  const op = crearOperacion(n, ahora);
  const plan = planificarEncolado(ops, op, MAPA, ahora);
  if (plan.anadir) plan.anadir.seq = nextSeq();
  return aplicarPlan(ops, plan);
}
const enviadas = (ops: Operacion[]) => ops.map(o => ({ ...o, attempts: 1 }));
const kinds = (ops: Operacion[]) => ops.map(o => o.kind);
const ed = (extra: Record<string, unknown> = {}): NuevaOperacion => ({ kind: 'editarSerie', serieId: 50, entrenoId: 7, exerciciId: 1, kg: 60, reps: 8, ...extra }) as NuevaOperacion;

const sembrar = (srv: ServidorFalso) => {
  srv.entrenos.set(7, { EntrenoId: 7, Data: 1 });
  srv.series.set(50, { SerieId: 50, EntrenoId: 7, exerciciId: 1, kg: 60, reps: 8, completada: false, orden: 1 });
};
const filaEntreno = (id = 7): EntrenoRow => ({ EntrenoId: id, UserId: 1, Data: 1, CargaTotal: 0, Nom: 'x', Descripcio: null, Puntuacio: null });
const serieDe = (srv: ServidorFalso, clientId: string) => [...srv.series.values()].find(s => s.clientId === clientId);

// ---------------------------------------------------------------- B1
describe('B1: no fundir ni anular sobre una operación que ya salió', () => {
  it('editar una serie cuya alta ya salió una vez: se encola aparte (no se funde en el alta)', () => {
    const alta = nuevaAltaSerie({ entrenoId: 7, exerciciId: 1, kg: 50, reps: 10 });
    let ops = enviadas(cola(alta));
    ops = encolar(ops, ed({ serieId: alta.localId, kg: 55 }), () => 2);
    expect(kinds(ops)).toEqual(['crearSerie', 'editarSerie']);
    expect(ops[0]).toMatchObject({ kg: 50 });
  });

  it('alta con intentos + borrado: se envían las dos (la serie puede existir ya en el servidor)', () => {
    const alta = nuevaAltaSerie({ entrenoId: 7, exerciciId: 1, kg: 50, reps: 10 });
    const ops = encolar(enviadas(cola(alta)), { kind: 'borrarSerie', serieId: alta.localId, entrenoId: 7 }, () => 2);
    expect(kinds(ops)).toEqual(['crearSerie', 'borrarSerie']);
  });

  it('alta de entreno con intentos + borrado: se envían las dos; las series sin enviar sí se quitan', () => {
    const e = nuevaAltaEntreno();
    const s = nuevaAltaSerie({ entrenoId: e.localId, exerciciId: 1, kg: 5, reps: 5 });
    let ops = cola(e, s);
    ops = ops.map(o => (o.kind === 'crearEntreno' ? { ...o, attempts: 1 } : o));
    ops = encolar(ops, { kind: 'borrarEntreno', entrenoId: e.localId }, () => 3);
    expect(kinds(ops)).toEqual(['crearEntreno', 'borrarEntreno']);
  });

  it('la compactación de un borrado vencido no cancela un alta que ya salió', () => {
    const alta = nuevaAltaSerie({ entrenoId: 7, exerciciId: 1, kg: 50, reps: 10 });
    const borrado: NuevaOperacion = { kind: 'borrarSerie', serieId: alta.localId, entrenoId: 7, noAntesDe: T0 + RETARDO_DESHACER_MS };
    const nueva = cola(alta, borrado);
    expect(planCompactarVencidos(nueva, MAPA, T0 + RETARDO_DESHACER_MS + 1).borrar).toHaveLength(2); // sin enviar: se cancela todo
    expect(planCompactarVencidos(enviadas(nueva), MAPA, T0 + RETARDO_DESHACER_MS + 1)).toEqual({ borrar: [], poner: [], anadir: null });
  });

  it('marcar y desmarcar: si el primero ya salió no se anula; se manda el valor final', () => {
    const marca = (completada: boolean): NuevaOperacion => ({ kind: 'marcarSerieCompletada', serieId: 50, entrenoId: 7, completada, previa: false });
    expect(cola(marca(true), marca(false))).toHaveLength(0); // sin enviar: se anula
    const ops = encolar(enviadas(cola(marca(true))), marca(false), () => 2);
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({ kind: 'marcarSerieCompletada', completada: false, attempts: 1 });
  });

  it('con una respuesta perdida, la edición llega al servidor tras el reenvío idempotente del alta', async () => {
    const { cola: c, servidor } = await entorno();
    sembrar(servidor);
    let primera = true;
    servidor.perderRespuesta = op => (op === 'crearSerie' && primera ? !(primera = false) : false);
    const alta = nuevaAltaSerie({ entrenoId: 7, exerciciId: 1, kg: 50, reps: 10 });
    await c.encolar(alta);
    await c.sync();
    expect(await c.operaciones()).toMatchObject([{ kind: 'crearSerie', attempts: 1, state: 'pending' }]);
    await c.encolar({ kind: 'editarSerie', serieId: alta.localId, entrenoId: 7, exerciciId: 1, kg: 55, reps: 10 });
    expect(kinds(await c.operaciones())).toEqual(['crearSerie', 'editarSerie']);
    await c.sync(true);
    expect(serieDe(servidor, alta.clientId)).toMatchObject({ kg: 55, reps: 10 });
    expect(servidor.series.size).toBe(2); // ni duplicada
    expect((await c.operaciones())).toHaveLength(0);
  });

  it('con una respuesta perdida, crear y borrar una serie no la deja resucitada en el servidor (inmediato y con «deshacer» vencido)', async () => {
    for (const aplazado of [false, true]) {
      let t = 1_000_000;
      const { cola: c, servidor } = await entorno({ ahora: () => t });
      sembrar(servidor);
      let primera = true;
      servidor.perderRespuesta = op => (op === 'crearSerie' && primera ? !(primera = false) : false);
      const alta = nuevaAltaSerie({ entrenoId: 7, exerciciId: 1, kg: 50, reps: 10 });
      await c.encolar(alta);
      await c.sync();
      await c.encolar({ kind: 'borrarSerie', serieId: alta.localId, entrenoId: 7, noAntesDe: aplazado ? t + RETARDO_DESHACER_MS : undefined });
      t += RETARDO_DESHACER_MS + 10;
      await c.sync(true);
      expect(serieDe(servidor, alta.clientId)).toBeUndefined();
      expect((await c.operaciones())).toHaveLength(0);
      c.destruir();
    }
  });

  it('con una respuesta perdida, crear y borrar un entreno no lo resucita', async () => {
    const { cola: c, servidor } = await entorno();
    let primera = true;
    servidor.perderRespuesta = op => (op === 'crearEntreno' && primera ? !(primera = false) : false);
    const alta = nuevaAltaEntreno();
    await c.encolar(alta);
    await c.sync();
    await c.encolar({ kind: 'borrarEntreno', entrenoId: alta.localId });
    await c.sync(true);
    expect(servidor.entrenos.size).toBe(0);
    expect((await c.operaciones())).toHaveLength(0);
  });

  it('con una respuesta perdida, marcar y desmarcar deja el servidor en el valor final', async () => {
    const { cola: c, servidor } = await entorno();
    sembrar(servidor);
    let primera = true;
    servidor.perderRespuesta = op => (op === 'marcarSerieCompletada' && primera ? !(primera = false) : false);
    await c.encolar({ kind: 'marcarSerieCompletada', serieId: 50, entrenoId: 7, completada: true, previa: false });
    await c.sync();
    expect(servidor.series.get(50)!.completada).toBe(true);
    await c.encolar({ kind: 'marcarSerieCompletada', serieId: 50, entrenoId: 7, completada: false, previa: false });
    await c.sync(true);
    expect(servidor.series.get(50)!.completada).toBe(false);
  });
});

describe('B-3: un alta espera mientras su borrado con «deshacer» no ha vencido', () => {
  it('no se envía y, al vencer, se cancelan los dos', () => {
    const alta = nuevaAltaSerie({ entrenoId: 7, exerciciId: 1, kg: 50, reps: 10 });
    const ops = cola(alta, { kind: 'borrarSerie', serieId: alta.localId, entrenoId: 7, noAntesDe: T0 + RETARDO_DESHACER_MS });
    const e = elegirSiguiente(ops, MAPA, T0);
    expect(e.siguiente).toBeNull();
    expect(e.proximoVencimiento).toBe(T0 + RETARDO_DESHACER_MS);
    expect(planCompactarVencidos(ops, MAPA, T0 + RETARDO_DESHACER_MS).borrar).toHaveLength(2);
  });
});

// ---------------------------------------------------------------- A1
describe('A1: solo un 404 JSON de la API descarta', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('clasificarError: 404 de la API descarta; 404 ajeno se reintenta', () => {
    expect(clasificarError(http(404)).tipo).toBe('descartar');
    expect(clasificarError(httpAjeno(404))).toMatchObject({ tipo: 'reintento', es5xx: true });
    expect(clasificarError({ status: 404, message: 'x' }).tipo).toBe('reintento');
  });

  it('apiFetch marca esDeApi solo con JSON que trae message o error', async () => {
    const probar = async (resp: () => Response) => {
      vi.stubGlobal('fetch', vi.fn(async () => resp()));
      return transporteApi.borrarSerie({ serieId: 1 }).catch(e => e);
    };
    expect(await probar(() => new Response(JSON.stringify({ message: 'Serie no encontrada' }), { status: 404 }))).toMatchObject({ status: 404, esDeApi: true });
    expect(await probar(() => new Response('404 Not Found', { status: 404 }))).toMatchObject({ status: 404, esDeApi: false });
    expect(await probar(() => new Response(JSON.stringify({ foo: 1 }), { status: 404 }))).toMatchObject({ esDeApi: false });
  });

  it('un 404 sin JSON no descarta nada: queda pendiente y reintenta', async () => {
    const { cola: c, servidor } = await entorno();
    sembrar(servidor);
    servidor.fallo = op => (op === 'editarEntreno' ? httpAjeno(404) : null);
    await c.encolar({ kind: 'editarEntreno', entrenoId: 7, descripcio: 'x', puntuacio: 3 });
    await c.sync();
    expect(await c.operaciones()).toMatchObject([{ state: 'pending', attempts: 1, fallos5xx: 1 }]);
    expect(c.getEstado()).toMatchObject({ descartadas: 0, status: 'offline' });
    c.destruir();
  });

  it(`tras ${MAX_DESCARTES_SEGUIDOS} descartes seguidos la cola se pausa y lo dice en el estado`, async () => {
    const { cola: c, servidor, userId } = await entorno();
    sembrar(servidor);
    for (let i = 0; i < MAX_DESCARTES_SEGUIDOS + 1; i++) await c.encolar({ kind: 'editarSerie', serieId: 900 + i, entrenoId: 7, exerciciId: 1, kg: 1, reps: 1 });
    await c.sync();
    expect(servidor.llamadasDe('editarSerie')).toHaveLength(MAX_DESCARTES_SEGUIDOS);
    expect(c.getEstado()).toMatchObject({ status: 'paused', pausaMotivo: 'descartes', descartadas: MAX_DESCARTES_SEGUIDOS, pendingCount: 1 });
    await c.reanudar(userId);
    expect(c.getEstado()).toMatchObject({ status: 'idle', pausaMotivo: null, descartadas: MAX_DESCARTES_SEGUIDOS + 1, pendingCount: 0 });
  });

  it('un envío correcto reinicia la cuenta, y los borrados que dan 404 no cuentan', async () => {
    const { cola: c, servidor } = await entorno();
    for (let i = 0; i < MAX_DESCARTES_SEGUIDOS + 3; i++) await c.encolar({ kind: 'borrarEntreno', entrenoId: 500 + i });
    await c.sync();
    expect(c.getEstado()).toMatchObject({ status: 'idle', pendingCount: 0, descartadas: 0 });
    expect(servidor.llamadasDe('borrarEntreno')).toHaveLength(MAX_DESCARTES_SEGUIDOS + 3);
  });
});

// ---------------------------------------------------------------- A2
describe('A2: «reintentar» un conflicto antiguo no pisa lo más reciente', () => {
  it('una edición nueva sustituye a la del mismo objetivo que estaba en conflicto', () => {
    let ops: Operacion[] = cola(ed({ kg: 50 })).map(o => ({ ...o, state: 'conflict' }) as Operacion);
    ops = encolar(ops, ed({ kg: 60 }), () => 2);
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({ kg: 60, state: 'pending' });
  });

  it('superadaPorPosterior: solo si hay una operación posterior viva sobre lo mismo', () => {
    const [a] = cola(ed({ kg: 50 })).map(o => ({ ...o, state: 'conflict' }) as Operacion);
    const b = { ...crearOperacion(ed({ kg: 60 }), T0), seq: 2 };
    expect(superadaPorPosterior([a], a, MAPA)).toBe(false);
    expect(superadaPorPosterior([a, b], a, MAPA)).toBe(true);
    expect(superadaPorPosterior([a, { ...b, state: 'conflict' }], a, MAPA)).toBe(false);
    const borrado = { ...crearOperacion({ kind: 'borrarSerie', serieId: 50, entrenoId: 7 }, T0), seq: 3 };
    expect(superadaPorPosterior([a, borrado], a, MAPA)).toBe(true);
  });

  it('el servidor conserva la edición nueva y «Reintentar» sobre el conflicto viejo ya no hace nada', async () => {
    const { cola: c, servidor } = await entorno();
    sembrar(servidor);
    servidor.fallo = op => (op === 'editarSerie' ? http(422, 'kg inválido') : null);
    await c.encolar({ kind: 'editarSerie', serieId: 50, entrenoId: 7, exerciciId: 1, kg: 50, reps: 8 });
    await c.sync();
    const viejo = c.getEstado().conflicts[0];
    expect(viejo).toBeTruthy();
    servidor.fallo = null;
    await c.encolar({ kind: 'editarSerie', serieId: 50, entrenoId: 7, exerciciId: 1, kg: 60, reps: 8 });
    expect(c.getEstado().conflicts).toHaveLength(0); // sustituido
    await c.sync();
    await c.reintentar(viejo.id);
    await c.sync(true);
    expect(servidor.series.get(50)!.kg).toBe(60);
    expect(servidor.llamadasDe('editarSerie').map(l => l.body.kg)).toEqual([50, 60]);
  });

  it('reintentar descarta un conflicto si hay una operación posterior sobre el mismo objetivo', async () => {
    const { cola: c, servidor, db } = await entorno();
    sembrar(servidor);
    await db.transaccion(ctx => {
      ctx.ponerOps.push({ ...crearOperacion(ed({ kg: 50 }), T0), state: 'conflict' });
      ctx.ponerOps.push(crearOperacion(ed({ kg: 77 }), T0 + 1)); // posterior, pendiente (puesta a mano: sin fusión)
    }, { snapshot: false });
    const [viejo] = await c.operaciones();
    await c.reintentar(viejo.id);
    await c.sync(true);
    expect(servidor.llamadasDe('editarSerie').map(l => l.body.kg)).toEqual([77]);
    expect(await c.operaciones()).toHaveLength(0);
  });

  it('editar un alta en conflicto la corrige: vuelve a la cola con sus dependientes', async () => {
    const { cola: c, servidor } = await entorno();
    sembrar(servidor);
    servidor.fallo = op => (op === 'crearSerie' ? http(400, 'kg inválido') : null);
    const alta = nuevaAltaSerie({ entrenoId: 7, exerciciId: 1, kg: -5, reps: 10 });
    await c.encolar(alta);
    await c.encolar({ kind: 'marcarSerieCompletada', serieId: alta.localId, entrenoId: 7, completada: true });
    await c.sync();
    expect(c.getEstado().conflicts).toHaveLength(2);
    servidor.fallo = null;
    await c.encolar({ kind: 'editarSerie', serieId: alta.localId, entrenoId: 7, exerciciId: 1, kg: 50, reps: 10 });
    expect(c.getEstado().conflicts).toHaveLength(0);
    expect((await c.operaciones())).toHaveLength(2); // la edición se fundió en el alta
    await c.sync();
    const s = serieDe(servidor, alta.clientId)!;
    expect(s).toMatchObject({ kg: 50, completada: true });
  });
});

// ---------------------------------------------------------------- A3
describe('A3: un alta 2xx sin id válido no se da por hecha', () => {
  it('idServidorValido', () => {
    expect([1, '1', 0, -1, null, undefined, 1.5, NaN].map(idServidorValido)).toEqual([true, false, false, false, false, false, false, false]);
  });

  it('pasa a conflicto con sus dependientes bloqueados y no se pierde nada', async () => {
    const { cola: c, servidor } = await entorno();
    (servidor as any).crearEntreno = async () => ({ message: 'ok' });
    const alta = nuevaAltaEntreno();
    await c.encolar(alta);
    await c.encolar(nuevaAltaSerie({ entrenoId: alta.localId, exerciciId: 1, kg: 50, reps: 10 }));
    await c.sync();
    const ops = await c.operaciones();
    expect(ops).toHaveLength(2);
    expect(ops.every(o => o.state === 'conflict')).toBe(true);
    expect(ops[0].lastError).toMatch(/id/);
    expect(ops[1].bloqueadaPor).toBe(ops[0].id);
    expect((await c.db.leerMapa()).entrenos).toEqual({});
    expect(servidor.llamadasDe('novaSerie')).toHaveLength(0);
    // El servidor vuelve a responder bien: «Reintentar» lo recupera todo
    delete (servidor as any).crearEntreno;
    await c.reintentar(ops[0].id);
    await c.sync(true);
    expect(await c.operaciones()).toHaveLength(0);
    expect(servidor.series.size).toBe(1);
  });
});

// ---------------------------------------------------------------- M1
describe('M1: editarSerie sin descansoSeg no borra el descanso', () => {
  it('al fundirse en el alta o en otra edición se conserva (y null sí lo borra)', () => {
    const alta = nuevaAltaSerie({ entrenoId: 7, exerciciId: 1, kg: 50, reps: 10, descansoSeg: 90 });
    const conAlta = encolar(cola(alta), ed({ serieId: alta.localId, kg: 55 }), () => 2);
    expect(conAlta[0]).toMatchObject({ kind: 'crearSerie', kg: 55, descansoSeg: 90 });
    const dos = cola(ed({ descansoSeg: 45 }), ed({ kg: 70 }));
    expect(dos[0]).toMatchObject({ kg: 70, descansoSeg: 45 });
    expect(cola(ed({ descansoSeg: 45 }), ed({ descansoSeg: null }))[0]).toMatchObject({ descansoSeg: null });
  });

  it('el modelo de lectura no inventa «sin descanso» cuando la operación no lo trae', () => {
    const snapshot = { ...SNAPSHOT_VACIO(), ejercicios: EJERCICIOS, entrenos: [filaEntreno()], series: [serie({ DescansoSeg: 90 })] };
    const sinDescanso = crearOperacion(ed({ serieId: 1 }), T0);
    expect(aplicarCola(snapshot, [sinDescanso], MAPA).series[0].DescansoSeg).toBe(90);
    const conNull = crearOperacion(ed({ serieId: 1, descansoSeg: null }), T0);
    expect(aplicarCola(snapshot, [conNull], MAPA).series[0].DescansoSeg).toBeNull();
    const confirmada = { ...snapshot, series: [serie({ DescansoSeg: 90 })] };
    aplicarOpConfirmada(confirmada, { entrenos: {}, series: {} }, sinDescanso, {});
    expect(confirmada.series[0].DescansoSeg).toBe(90);
  });
});

function serie(extra: Partial<SerieRow> = {}): SerieRow {
  return { SerieId: 1, UserId: 1, EntrenoId: 7, ExerciciId: 1, Kg: 40, Reps: 10, Carga: 400, PR: false, Completada: 0, Data: 1, ...extra };
}

// ---------------------------------------------------------------- M2
describe('M2: la vista se lee en una sola transacción', () => {
  it('mientras se confirman operaciones, la serie nunca sale duplicada ni desaparece', async () => {
    const { cola: c, servidor } = await entorno({ snapshot: { entrenos: [filaEntreno()] } });
    sembrar(servidor);
    servidor.retardo = turno;
    for (let i = 0; i < 4; i++) await c.encolar(nuevaAltaSerie({ entrenoId: 7, exerciciId: 1, kg: 10 + i, reps: 5 }));
    let fin = false;
    const p = c.sync().then(() => { fin = true; });
    const cuentas: number[] = [];
    while (!fin) {
      const { vista } = await c.vista();
      cuentas.push(vista.series.filter(s => s.EntrenoId === 7).length);
    }
    await p;
    expect(cuentas.length).toBeGreaterThan(3);
    expect(new Set(cuentas)).toEqual(new Set([4]));
  });
});

// ---------------------------------------------------------------- M3
describe('M3: la época se comparte entre pestañas', () => {
  it('una lectura de la pestaña B es obsoleta si la A confirmó una operación entre tanto', async () => {
    const A = await entorno();
    const B = await entorno({ userId: A.userId, db: A.db, servidor: A.servidor });
    sembrar(A.servidor);
    const epocaB = await B.cola.epocaActual();
    await A.cola.encolar({ kind: 'editarEntreno', entrenoId: 7, descripcio: 'x', puntuacio: 3 });
    await A.cola.sync();
    expect(B.cola.epoca).toBe(epocaB); // la caché de B no se ha enterado
    expect(await B.cola.aplicarLectura({ tipo: 'entreno', entreno: filaEntreno(), series: [] }, epocaB)).toBe(false);
    const fresca = await B.cola.epocaActual();
    expect(fresca).toBeGreaterThan(epocaB);
    expect(await B.cola.aplicarLectura({ tipo: 'entreno', entreno: filaEntreno(), series: [] }, fresca)).toBe(true);
  });

  it('la época sobrevive a reabrir la cola', async () => {
    const A = await entorno();
    sembrar(A.servidor);
    await A.cola.encolar({ kind: 'editarEntreno', entrenoId: 7, descripcio: 'x', puntuacio: 3 });
    await A.cola.sync();
    const n = A.cola.epoca;
    expect(n).toBeGreaterThan(0);
    const otra = await crearCola({ userId: A.userId, db: A.db, transporte: A.servidor, disparadores: [], autoSync: false, canal: null });
    expect(otra.epoca).toBe(n);
  });
});

// ---------------------------------------------------------------- M4
describe('M4: entreno de hoy cuyo alta acabó en conflicto', () => {
  it('no se crea un segundo entreno: se devuelve el mismo y se avisa del conflicto', async () => {
    const { cola: c, servidor } = await entorno();
    servidor.fallo = op => (op === 'crearEntreno' ? http(400, 'rechazado') : null);
    const a = await c.asegurarEntrenoDeHoy();
    expect(a.creado).toBe(true);
    await c.sync();
    expect(c.getEstado().conflicts).toHaveLength(1);
    const b = await c.asegurarEntrenoDeHoy();
    expect(b).toMatchObject({ entrenoId: a.entrenoId, creado: false, enConflicto: true });
    expect(await c.operaciones()).toHaveLength(1);
    servidor.fallo = null;
    await c.reintentar(c.getEstado().conflicts[0].id);
    await c.sync(true);
    expect(servidor.entrenos.size).toBe(1);
    const d = await c.asegurarEntrenoDeHoy();
    expect(d.creado).toBe(false);
    expect(d.enConflicto).toBeUndefined();
    expect(d.entrenoId).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------- M5
describe('M5: versionado y conexiones de IndexedDB', () => {
  it('subir la versión conserva los datos y cierra la conexión vieja (blocking)', async () => {
    const uid = usuarioNuevo();
    const perdidas: string[] = [];
    const v1 = await abrirDb(uid, undefined, { alPerder: m => perdidas.push(m) });
    await v1.escribirMeta('clave', 'valor');
    await v1.transaccion(ctx => { ctx.ponerOps.push(crearOperacion({ kind: 'borrarEntreno', entrenoId: 1 }, T0)); }, { snapshot: false });
    const v2 = await abrirDb(uid, undefined, { version: 2 });
    expect(perdidas).toEqual(['blocking']);
    expect(await v2.leerMeta('clave')).toBe('valor');
    expect(await v2.listarOps()).toHaveLength(1);
    v2.cerrar();
  });

  it('la cola publica el aviso cuando otra pestaña actualiza la base', async () => {
    const userId = usuarioNuevo();
    const c = await crearCola({ userId, transporte: new ServidorFalso(), disparadores: [], autoSync: false, canal: null, bloqueo: crearBloqueo(userId, { locks: null, almacen: null }) });
    expect(c.getEstado().avisoDb).toBeNull();
    const nueva = await abrirDb(userId, undefined, { version: 2 });
    expect(c.getEstado().avisoDb).toBe('blocking');
    nueva.cerrar();
    c.destruir();
  });

  it('destruir cierra la base que abrió la propia cola', async () => {
    const userId = usuarioNuevo();
    const c = await crearCola({ userId, transporte: new ServidorFalso(), disparadores: [], autoSync: false, canal: null });
    c.destruir();
    await expect(c.db.listarOps()).rejects.toBeTruthy();
  });
});

// ---------------------------------------------------------------- M6
describe('M6: sin IndexedDB, modo solo-linea', () => {
  let revisarAvisos: () => void;
  beforeEach(() => { revisarAvisos = vigilarAvisosOffline(); });
  afterEach(() => { vi.unstubAllGlobals(); revisarAvisos(); });
  const opciones = (userId: string, servidor: ServidorFalso) => ({ userId, transporte: servidor, disparadores: [], canal: null, bloqueo: crearBloqueo(userId, { locks: null, almacen: null }) });

  it('si abrir la base falla, crearCola no lanza y envía directo', async () => {
    const userId = usuarioNuevo();
    const servidor = new ServidorFalso();
    sembrar(servidor);
    const c = await crearCola({ ...opciones(userId, servidor), abrir: async () => { throw new Error('IndexedDB no disponible'); } });
    expect(c.modo).toBe('solo-linea');
    expect(c.getEstado().modo).toBe('solo-linea');
    await c.iniciar();
    await c.encolar({ kind: 'editarSerie', serieId: 50, entrenoId: 7, exerciciId: 1, kg: 99, reps: 8 });
    expect(servidor.series.get(50)!.kg).toBe(99);
    expect(c.getEstado().pendingCount).toBe(0);
    expect(await c.operaciones()).toHaveLength(0);
  });

  it('sin el objeto indexedDB, también degrada; la vista sale de lo leído del servidor y de lo enviado', async () => {
    vi.stubGlobal('indexedDB', undefined);
    const userId = usuarioNuevo();
    const servidor = new ServidorFalso();
    const c = await crearCola(opciones(userId, servidor));
    expect(c.modo).toBe('solo-linea');
    expect(await c.aplicarLectura({ tipo: 'entreno', entreno: filaEntreno(), series: [] }, c.epoca)).toBe(true);
    servidor.entrenos.set(7, { EntrenoId: 7, Data: 1 });
    await c.encolar(nuevaAltaSerie({ entrenoId: 7, exerciciId: 1, kg: 50, reps: 10 }));
    const { vista } = await c.vista();
    expect(vista.series).toHaveLength(1);
    expect(vista.series[0].SerieId).toBeGreaterThan(0);
  });

  it('un envío que falla lanza el error y no deja nada en cola; el borrado con «deshacer» sale ya', async () => {
    const servidor = new ServidorFalso();
    sembrar(servidor);
    const c = await crearCola({ ...opciones(usuarioNuevo(), servidor), abrir: async () => { throw new Error('x'); } });
    servidor.fallo = () => sinRed();
    await expect(c.encolar({ kind: 'editarEntreno', entrenoId: 7, descripcio: 'x', puntuacio: 3 })).rejects.toThrow();
    expect(await c.operaciones()).toHaveLength(0);
    servidor.fallo = null;
    await c.encolar({ kind: 'borrarSerie', serieId: 50, entrenoId: 7, noAntesDe: Date.now() + 60_000 });
    expect(servidor.series.has(50)).toBe(false);
  });

  it('el entreno de hoy se crea en el servidor y se devuelve su id real', async () => {
    const servidor = new ServidorFalso();
    const c = await crearCola({ ...opciones(usuarioNuevo(), servidor), abrir: async () => { throw new Error('x'); } });
    const h = await c.asegurarEntrenoDeHoy();
    expect(h.entrenoId).toBeGreaterThan(0);
    expect(servidor.entrenos.size).toBe(1);
  });
});

// ---------------------------------------------------------------- M7
describe('M7: la reserva de localStorage no caduca durante un envío lento', () => {
  afterEach(() => vi.useRealTimers());

  it('el TTL supera el timeout de las altas (60 s)', () => {
    expect(TTL_RESERVA_MS).toBeGreaterThanOrEqual(90_000);
  });

  it('se renueva mientras dura el trabajo: la segunda pestaña no entra pasado el TTL', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    let t = 0;
    const m = new Map<string, string>();
    const almacen = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
    const a = crearBloqueo('u', { locks: null, almacen, propietario: 'a', ahora: () => t, ttlMs: 30_000 });
    const b = crearBloqueo('u', { locks: null, almacen, propietario: 'b', ahora: () => t, ttlMs: 30_000 });
    let soltar!: () => void;
    const pa = a.ejecutar(() => new Promise<void>(r => (soltar = r)));
    for (let i = 0; i < 10; i++) { t += 10_000; vi.advanceTimersByTime(10_000); } // 100 s de petición lenta
    expect(await b.ejecutar(async () => 'B')).toEqual({ obtenido: false });
    soltar();
    await pa;
    expect(await b.ejecutar(async () => 'B')).toEqual({ obtenido: true, valor: 'B' });
  });
});

// ---------------------------------------------------------------- M8
describe('M8: posible récord con la regla del servidor', () => {
  it('compara también con la mejor marca de las series ya descargadas', () => {
    const snapshot = { ...SNAPSHOT_VACIO(), ejercicios: EJERCICIOS, entrenos: [filaEntreno()], series: [serie({ Kg: 85, Reps: 5 })] }; // Exercici.PR = 80 desfasado
    const op = (kg: number) => crearOperacion(nuevaAltaSerie({ entrenoId: 7, exerciciId: 1, kg, reps: 5 }), T0);
    expect(aplicarCola(snapshot, [op(82.5)], MAPA).series.find(s => s.Pendiente)!.PosibleRecord).toBeUndefined();
    expect(aplicarCola(snapshot, [op(90)], MAPA).series.find(s => s.Pendiente)!.PosibleRecord).toBe(true);
  });

  it('tras confirmar un newPr sube el PR del ejercicio en la instantánea', async () => {
    const { cola: c, servidor, db } = await entorno({ snapshot: { entrenos: [filaEntreno()] } });
    sembrar(servidor);
    await c.encolar(nuevaAltaSerie({ entrenoId: 7, exerciciId: 1, kg: 85, reps: 5 })); // el servidor falso responde newPr
    await c.sync();
    expect((await db.leerSnapshot()).ejercicios.find(e => e.ExerciciId === 1)!.PR).toBe(85);
    await c.encolar(nuevaAltaSerie({ entrenoId: 7, exerciciId: 1, kg: 82.5, reps: 5 }));
    const { vista } = await c.vista();
    expect(vista.series.find(s => s.Pendiente)!.PosibleRecord).toBeUndefined();
  });
});

// ---------------------------------------------------------------- M9
describe('M9: despertares entre pestañas', () => {
  afterEach(() => vi.useRealTimers());

  it('un aviso de otra pestaña mientras se envía provoca otra vuelta', async () => {
    let avisar: ((m: unknown) => void) | null = null;
    const canal = { emitir: () => {}, escuchar: (cb: (m: unknown) => void) => { avisar = cb; return () => { avisar = null; }; }, cerrar: () => {} };
    let alSoltar: (() => Promise<void>) | null = null;
    const bloqueo: BloqueoSync = { renovar() {}, async ejecutar(fn) { const valor = await fn(); await alSoltar?.(); return { obtenido: true, valor }; } };
    const { cola: c, servidor, db } = await entorno({ canal, bloqueo });
    sembrar(servidor);
    await c.iniciar();
    await c.encolar({ kind: 'editarEntreno', entrenoId: 7, descripcio: 'a', puntuacio: 1 });
    // Justo antes de soltar el cerrojo, otra pestaña encola y avisa
    alSoltar = async () => {
      alSoltar = null;
      await db.transaccion(ctx => { ctx.ponerOps.push(crearOperacion({ kind: 'editarEntreno', entrenoId: 7, descripcio: 'b', puntuacio: 2 }, Date.now())); }, { snapshot: false });
      avisar!({ tipo: 'cambio' });
    };
    await c.sync();
    expect(servidor.llamadasDe('editarEntreno').map(l => l.body.descripcio)).toEqual(['a', 'b']);
  });

  it('si otra pestaña tenía el cerrojo y queda trabajo, se reintenta enseguida', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let ocupado = true;
    const bloqueo: BloqueoSync = { renovar() {}, async ejecutar(fn) { if (ocupado) return { obtenido: false }; return { obtenido: true, valor: await fn() }; } };
    const { cola: c, servidor } = await entorno({ bloqueo });
    sembrar(servidor);
    await c.encolar({ kind: 'editarEntreno', entrenoId: 7, descripcio: 'x', puntuacio: 3 });
    await c.sync();
    expect(servidor.llamadas).toHaveLength(0);
    ocupado = false;
    vi.advanceTimersByTime(REINTENTO_CERROJO_MS + 20);
    await hasta(() => servidor.llamadas.length === 1);
    c.destruir();
  });
});
