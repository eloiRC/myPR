import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { crearCola } from '../offline/sync';
import { nuevaAltaSerie } from '../offline/outbox';
import { abrirDb } from '../offline/db';
import { crearBloqueo } from '../offline/bloqueo';
import { indicadorDe, textoOperacion, motivoConflicto, refrescarLectura, coachDisponible, normalizarEdicionEntreno, esFalloDeRed } from '../offline/glue';
import { asegurarOffline, SIN_ID, destruirOffline, confirmarSalida, avisoDeSalida, useOffline, colaRequerida, _reiniciarOffline } from '../composables/useOffline';
import type { EstadoCola, Operacion } from '../offline/tipos';
import { entorno, ServidorFalso, sinRed, sinAutorizar, http, usuarioNuevo, turno, hasta, vigilarAvisosOffline } from './offlineHelpers';

const estadoBase = (p: Partial<EstadoCola> = {}): EstadoCola => ({ status: 'idle', pendingCount: 0, conflicts: [], lastSync: null, modo: 'offline', pausaMotivo: null, descartadas: 0, avisoDb: null, ...p });
const opConflicto = (p: Partial<Operacion> = {}) => ({ id: 'x', kind: 'borrarSerie', serieId: 1, entrenoId: 1, createdAt: 1, attempts: 1, state: 'conflict', ...p }) as Operacion;

describe('indicadorDe', () => {
  it('oculto sin nada pendiente', () => {
    expect(indicadorDe(estadoBase()).tipo).toBe('oculto');
    expect(indicadorDe(null).tipo).toBe('oculto');
  });
  it('cuenta los cambios sin enviar en singular y plural', () => {
    expect(indicadorDe(estadoBase({ pendingCount: 1 }))).toMatchObject({ tipo: 'pendiente', texto: '1 cambio sin enviar' });
    expect(indicadorDe(estadoBase({ pendingCount: 3 })).texto).toBe('3 cambios sin enviar');
  });
  it('sincronizando mientras envía', () => {
    expect(indicadorDe(estadoBase({ status: 'sending', pendingCount: 2 })).texto).toBe('Sincronizando…');
  });
  it('en pausa por sesión caducada manda sobre todo lo demás', () => {
    const i = indicadorDe(estadoBase({ status: 'paused', pausaMotivo: 'auth', pendingCount: 2, conflicts: [opConflicto()] }));
    expect(i.tipo).toBe('pausa');
    expect(i.texto).toBe('Sesión caducada: inicia sesión para enviar');
  });
  it('los conflictos se señalan y se pueden abrir', () => {
    const i = indicadorDe(estadoBase({ conflicts: [opConflicto(), opConflicto({ id: 'y' })], pendingCount: 1 }));
    expect(i.tipo).toBe('conflicto');
    expect(i.conflictos).toBe(2);
    expect(i.texto).toContain('2 cambios con problemas');
    expect(i.texto).toContain('1 cambio sin enviar');
  });
});

describe('indicador: otros estados', () => {
  it('sin conexión con pendientes lo dice', () => {
    expect(indicadorDe(estadoBase({ status: 'offline', pendingCount: 2 })).texto).toBe('Sin conexión · 2 cambios sin enviar');
  });
  it('aviso de base de datos y modo solo en línea', () => {
    expect(indicadorDe(estadoBase({ avisoDb: 'blocking' })).tipo).toBe('aviso-db');
    expect(indicadorDe(estadoBase({ modo: 'solo-linea' })).soloLinea).toBe(true);
    expect(indicadorDe(estadoBase({ descartadas: 3 })).descartadas).toBe(3);
  });
  it('la pausa por descartes se puede reintentar; la de sesión no', () => {
    expect(indicadorDe(estadoBase({ status: 'paused', pausaMotivo: 'descartes' })).reintentable).toBe(true);
    expect(indicadorDe(estadoBase({ status: 'paused', pausaMotivo: 'auth' })).reintentable).toBe(false);
  });
});

describe('alConfirmar: el récord sale de la respuesta del servidor', () => {
  it('entrega la operación y su newPr al confirmarse', async () => {
    const { cola, servidor } = await entorno();
    servidor.entrenos.set(7, { EntrenoId: 7, Data: 1 });
    const vistos: any[] = [];
    cola.alConfirmar((op, resp) => vistos.push({ kind: op.kind, newPr: resp?.newPr }));
    await cola.encolar(nuevaAltaSerie({ entrenoId: 7, exerciciId: 1, kg: 50, reps: 5 }));
    await cola.sync(true);
    expect(vistos).toEqual([{ kind: 'crearSerie', newPr: expect.anything() }]);
  });
});

describe('detalle del entreno en la instantánea', () => {
  it('una lectura de lista no marca el detalle; la del entreno sí', async () => {
    const { cola } = await entorno();
    const fila = { EntrenoId: 5, UserId: 1, Data: Math.floor(Date.now() / 1000) - 3600, CargaTotal: 0, Nom: 'X', Descripcio: null, Puntuacio: null };
    await refrescarLectura(cola, async () => ({ tipo: 'entrenos', datos: [fila], desde: 0, hasta: 2e9 }));
    expect((await cola.db.leerSnapshot()).detalle?.['5']).toBeUndefined();
    await refrescarLectura(cola, async () => ({ tipo: 'entreno', entreno: fila, series: [] }));
    expect((await cola.db.leerSnapshot()).detalle?.['5']).toBeGreaterThan(0);
  });
});

describe('textos de operaciones', () => {
  it('describe cada operación en lenguaje humano', () => {
    const nombre = (id: number) => (id === 1 ? 'Press banca' : '?');
    expect(textoOperacion({ ...opConflicto(), kind: 'crearSerie', exerciciId: 1, kg: 82.5, reps: 5 } as any, nombre)).toBe('Añadir serie de Press banca (82,5 kg × 5)');
    expect(textoOperacion(opConflicto({ kind: 'marcarSerieCompletada', completada: false } as any))).toBe('Desmarcar una serie hecha');
    expect(textoOperacion(opConflicto({ kind: 'editarEntreno', nom: 'Pierna' } as any))).toContain('«Pierna»');
  });
  it('motivo del conflicto: el del servidor, el de dependencia o uno genérico', () => {
    expect(motivoConflicto(opConflicto({ lastError: 'Serie no válida' }))).toBe('Serie no válida');
    expect(motivoConflicto(opConflicto({ bloqueadaPor: 'a' }))).toMatch(/Depende/);
    expect(motivoConflicto(opConflicto())).toMatch(/no aceptó/);
  });
});

describe('validación previa', () => {
  it('la puntuación fuera de 1-5 pasa a 3 y el nombre vacío se omite', () => {
    expect(normalizarEdicionEntreno({ nom: '  ', descripcio: null, puntuacio: 0 })).toEqual({ descripcio: '', puntuacio: 3 });
    expect(normalizarEdicionEntreno({ nom: ' Pierna ', descripcio: 'ok', puntuacio: 4 })).toEqual({ nom: 'Pierna', descripcio: 'ok', puntuacio: 4 });
  });
  it('distingue fallos de red de errores del servidor', () => {
    expect(esFalloDeRed(sinRed())).toBe(true);
    expect(esFalloDeRed(http(400))).toBe(false);
  });
});

describe('lectura con instantánea (refrescarLectura + vista)', () => {
  it('guarda la lectura fresca y la vista la conserva con lo pendiente encima', async () => {
    const { cola, servidor, enLinea } = await entorno();
    enLinea.valor = false;
    const alta = await cola.asegurarEntrenoDeHoy();
    expect(alta.entrenoId).toBeLessThan(0);
    const ok = await refrescarLectura(cola, async () => ({ tipo: 'entrenos', datos: [{ EntrenoId: 5, UserId: 1, Data: Math.floor(Date.now() / 1000) - 86400, CargaTotal: 0, Nom: 'Ayer', Descripcio: null, Puntuacio: null }], desde: 0, hasta: 2e9 }));
    expect(ok).toBe(true);
    const { vista } = await cola.vista();
    expect(vista.entrenos.map(e => e.EntrenoId).sort((a, b) => a - b)).toEqual([alta.entrenoId, 5]);
    expect(vista.entrenos.find(e => e.EntrenoId === alta.entrenoId)?.Pendiente).toBe(true);
    expect(servidor.llamadas).toHaveLength(0);
  });

  it('rechaza la lectura si mientras tanto se confirmó una operación', async () => {
    const { cola, enLinea } = await entorno();
    enLinea.valor = true;
    await cola.asegurarEntrenoDeHoy();
    const ok = await refrescarLectura(cola, async () => {
      await cola.sync(true); // se confirma el alta durante la lectura
      return { tipo: 'entrenos', datos: [], desde: 0, hasta: 2e9 };
    });
    expect(ok).toBe(false);
  });

  it('si la petición falla, el error se propaga y no se toca la instantánea', async () => {
    const { cola } = await entorno();
    await expect(refrescarLectura(cola, async () => { throw sinRed(); })).rejects.toMatchObject({ kind: 'red' });
  });
});

describe('coach: solo con el entreno en el servidor y la cola vacía', () => {
  it('bloquea con id local', async () => {
    const { cola } = await entorno();
    expect((await coachDisponible(cola, -5)).ok).toBe(false);
  });
  it('bloquea si tras sync(true) quedan cambios de ESTE entreno (sin red)', async () => {
    const { cola, enLinea } = await entorno();
    enLinea.valor = false;
    await cola.encolar(nuevaAltaSerie({ entrenoId: 7, exerciciId: 1, kg: 50, reps: 5 }));
    const r = await coachDisponible(cola, 7);
    expect(r).toEqual({ ok: false, motivo: 'Sincroniza primero: sin conexión' });
  });
  it('lo pendiente de otro entreno no bloquea el coach', async () => {
    const { cola, enLinea } = await entorno();
    enLinea.valor = false;
    await cola.encolar(nuevaAltaSerie({ entrenoId: 9, exerciciId: 1, kg: 50, reps: 5 }));
    expect((await coachDisponible(cola, 7)).ok).toBe(true);
  });
  it('un conflicto de este entreno da un motivo propio, no «sin conexión»', async () => {
    const { cola, servidor } = await entorno();
    servidor.entrenos.set(7, { EntrenoId: 7, Data: 1 });
    servidor.fallo = () => http(422, 'Peso no válido');
    await cola.encolar(nuevaAltaSerie({ entrenoId: 7, exerciciId: 1, kg: 13, reps: 5 }));
    await cola.sync(true);
    const r = await coachDisponible(cola, 7);
    expect(r.ok).toBe(false);
    expect(r.motivo).toMatch(/problemas en este entreno/);
  });
  it('deja pasar con la cola vacía tras enviar', async () => {
    const { cola, enLinea } = await entorno();
    enLinea.valor = true;
    await cola.asegurarEntrenoDeHoy();
    await cola.sync(true);
    expect((await coachDisponible(cola, 7)).ok).toBe(true);
  });
});

describe('servicio useOffline', () => {
  const depsConServidor = (servidor: ServidorFalso, enLinea = { valor: true }) => ({
    crear: async (o: any) => {
      const db = await abrirDb(o.userId);
      return crearBloqueo(o.userId, { locks: null, almacen: null }) && crearCola({ ...o, db, transporte: servidor, bloqueo: crearBloqueo(o.userId, { locks: null, almacen: null }), disparadores: [], canal: null, enLinea: () => enLinea.valor, aleatorio: () => 0.5 });
    },
    persistencia: async () => true,
  });

  let revisarAvisos: () => void;
  beforeEach(() => { revisarAvisos = vigilarAvisosOffline(); return _reiniciarOffline(); });
  afterEach(async () => { await _reiniciarOffline(); revisarAvisos(); });

  it('crea una sola cola por usuario y la reutiliza', async () => {
    const s = new ServidorFalso();
    const uid = usuarioNuevo();
    const a = await asegurarOffline(uid, depsConServidor(s));
    const b = await asegurarOffline(uid, depsConServidor(s));
    expect(a).not.toBeNull();
    expect(b).toBe(a);
    expect(useOffline().cola.value).toBe(a);
  });

  it('sin usuario no crea nada', async () => {
    expect(await asegurarOffline(null)).toBeNull();
    expect(useOffline().cola.value).toBeNull();
  });

  it('cambiar de usuario destruye la cola anterior', async () => {
    const s = new ServidorFalso();
    const a = await asegurarOffline(usuarioNuevo(), depsConServidor(s));
    const b = await asegurarOffline(usuarioNuevo(), depsConServidor(s));
    expect(b).not.toBe(a);
    expect(useOffline().cola.value).toBe(b);
  });

  it('un 401 pausa la cola sin borrar nada y volver a entrar la reanuda', async () => {
    const s = new ServidorFalso();
    const uid = usuarioNuevo();
    const d = depsConServidor(s);
    const c = (await asegurarOffline(uid, d))!;
    await c.asegurarEntrenoDeHoy();
    await hasta(() => c.getEstado().status === 'idle' && c.getEstado().pendingCount === 0);
    s.fallo = () => sinAutorizar();
    await c.encolar(nuevaAltaSerie({ entrenoId: [...s.entrenos.keys()][0], exerciciId: 1, kg: 50, reps: 5 }));
    await hasta(() => c.getEstado().status === 'paused');
    expect(useOffline().indicador.value.tipo).toBe('pausa');
    expect(c.getEstado().pendingCount).toBe(1);
    // «vuelve a entrar»: mismo usuario, misma cola, reanudada
    s.fallo = null;
    const otra = await asegurarOffline(uid, d);
    expect(otra).toBe(c);
    await hasta(() => c.getEstado().pendingCount === 0);
    expect(s.series.size).toBe(1);
  });

  it('destruir no borra la base: al volver a crear la cola, lo pendiente sigue ahí', async () => {
    const s = new ServidorFalso();
    const uid = usuarioNuevo();
    const enLinea = { valor: false };
    const d = depsConServidor(s, enLinea);
    const c1 = (await asegurarOffline(uid, d))!;
    await c1.asegurarEntrenoDeHoy();
    expect(c1.getEstado().pendingCount).toBe(1);
    destruirOffline();
    expect(useOffline().cola.value).toBeNull();
    const c2 = (await asegurarOffline(uid, d))!;
    await hasta(async () => (await c2.operaciones()).length === 1);
    enLinea.valor = true;
    await c2.sync(true);
    expect(s.entrenos.size).toBe(1);
  });

  it('avisa al salir con cambios sin enviar y deja decidir', async () => {
    const s = new ServidorFalso();
    const enLinea = { valor: false };
    const c = (await asegurarOffline(usuarioNuevo(), depsConServidor(s, enLinea)))!;
    await c.asegurarEntrenoDeHoy();
    let texto = '';
    expect(await confirmarSalida(t => { texto = t; return false; })).toBe(false);
    expect(texto).toMatch(/1 cambio sin enviar.*se conservarán/);
    expect(await confirmarSalida(() => true)).toBe(true);
  });

  it('no pregunta si todo se envía al intentar salir', async () => {
    const s = new ServidorFalso();
    const enLinea = { valor: false };
    const c = (await asegurarOffline(usuarioNuevo(), depsConServidor(s, enLinea)))!;
    await c.asegurarEntrenoDeHoy();
    enLinea.valor = true;
    let preguntado = false;
    expect(await confirmarSalida(() => { preguntado = true; return false; })).toBe(true);
    expect(preguntado).toBe(false);
  });

  it('avisa a las vistas cuando la cola se vacía y cuando se resuelven los ids', async () => {
    const s = new ServidorFalso();
    const enLinea = { valor: false };
    const c = (await asegurarOffline(usuarioNuevo(), depsConServidor(s, enLinea)))!;
    let vaciada = 0;
    const mapas: any[] = [];
    const o = useOffline();
    const q1 = o.alVaciarse(() => { vaciada++; });
    const q2 = o.alResolverIds(m => mapas.push(m));
    const hoy = await c.asegurarEntrenoDeHoy();
    await turno();
    expect(vaciada).toBe(0);
    enLinea.valor = true;
    await c.sync(true);
    expect(vaciada).toBeGreaterThan(0);
    expect(mapas[mapas.length - 1].entrenos[String(hoy.entrenoId)]).toBeGreaterThan(0);
    q1(); q2();
  });

  it('si crear la cola falla, la app sigue en modo solo en línea (nunca queda inservible)', async () => {
    const uid = usuarioNuevo();
    const c = await asegurarOffline(uid, { crear: async () => { throw new Error('boom'); }, persistencia: async () => true, disparadores: [], transporte: new ServidorFalso() });
    expect(c).not.toBeNull();
    expect(c!.modo).toBe('solo-linea');
    expect(colaRequerida()).toBe(c);
  });

  it('si abrir se cuelga, tras el tope sigue en solo en línea', async () => {
    const c = await asegurarOffline(usuarioNuevo(), { crear: () => new Promise(() => {}), topeMs: 30, persistencia: async () => true, disparadores: [], transporte: new ServidorFalso() });
    expect(c!.modo).toBe('solo-linea');
  });

  it('sesión sin userId legible: solo en línea', async () => {
    const c = await asegurarOffline(SIN_ID, { persistencia: async () => true, disparadores: [], transporte: new ServidorFalso() });
    expect(c!.modo).toBe('solo-linea');
  });

  it('reanudar tras el 401 no bloquea la llamada', async () => {
    const s = new ServidorFalso();
    const uid = usuarioNuevo();
    const d = depsConServidor(s);
    const c = (await asegurarOffline(uid, d))!;
    await c.asegurarEntrenoDeHoy();
    await hasta(() => c.getEstado().pendingCount === 0);
    s.fallo = () => sinAutorizar();
    await c.encolar(nuevaAltaSerie({ entrenoId: [...s.entrenos.keys()][0], exerciciId: 1, kg: 50, reps: 5 }));
    await hasta(() => c.getEstado().status === 'paused');
    s.fallo = null;
    let liberar!: () => void;
    s.retardo = () => new Promise<void>(r => { liberar = r; });
    const t0 = await Promise.race([asegurarOffline(uid, d).then(() => 'volvio'), new Promise(r => setTimeout(() => r('colgado'), 300))]);
    expect(t0).toBe('volvio');
    s.retardo = null; liberar?.();
  });

  it('colaRequerida lanza sin sesión', () => {
    expect(() => colaRequerida()).toThrow();
  });

  it('avisoDeSalida cuenta pendientes y conflictos', () => {
    expect(avisoDeSalida(estadoBase())).toBeNull();
    expect(avisoDeSalida(estadoBase({ pendingCount: 2, conflicts: [opConflicto()] }))).toMatch(/3 cambios sin enviar/);
  });
});

describe('modo solo-linea (sin IndexedDB)', () => {
  let revisarAvisos: () => void;
  beforeEach(() => { revisarAvisos = vigilarAvisosOffline(); });
  afterEach(() => revisarAvisos());

  it('sin red no queda un alta huérfana: el entreno de hoy falla con aviso y la cola queda vacía', async () => {
    const s = new ServidorFalso();
    s.fallo = () => sinRed();
    const cola = await crearCola({
      userId: usuarioNuevo(), transporte: s, disparadores: [], canal: null, bloqueo: crearBloqueo('y', { locks: null, almacen: null }),
      abrir: async () => { throw new Error('IndexedDB no disponible'); },
    });
    await expect(cola.asegurarEntrenoDeHoy()).rejects.toThrow(/conexión/);
    expect(cola.getEstado().pendingCount).toBe(0);
    s.fallo = null;
    const hoy = await cola.asegurarEntrenoDeHoy();
    expect(hoy.entrenoId).toBeGreaterThan(0);
  });

  it('la cola cae a solo en línea y las escrituras se mandan directas', async () => {
    const s = new ServidorFalso();
    const cola = await crearCola({
      userId: usuarioNuevo(), transporte: s, disparadores: [], canal: null, bloqueo: crearBloqueo('x', { locks: null, almacen: null }),
      abrir: async () => { throw new Error('IndexedDB no disponible'); },
    });
    expect(cola.modo).toBe('solo-linea');
    const hoy = await cola.asegurarEntrenoDeHoy();
    expect(hoy.entrenoId).toBeGreaterThan(0); // ya con id real
    await cola.encolar(nuevaAltaSerie({ entrenoId: hoy.entrenoId, exerciciId: 1, kg: 40, reps: 8 }));
    expect(s.series.size).toBe(1);
    // si el servidor no responde, el error llega a la pantalla y no queda nada en cola
    s.fallo = () => sinRed();
    await expect(cola.encolar(nuevaAltaSerie({ entrenoId: hoy.entrenoId, exerciciId: 1, kg: 40, reps: 8 }))).rejects.toThrow();
    expect(cola.getEstado().pendingCount).toBe(0);
  });
});
