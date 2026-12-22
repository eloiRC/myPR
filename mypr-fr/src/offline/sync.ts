// Motor de sincronización: envía UNA operación cada vez, en orden, traduciendo ids locales a los del servidor
// y aplicando el contrato de errores de docs/PLAN-p4-contrato-cola.md.
//
//   2xx        hecha: se refleja en la instantánea, se anota local→real y se quita de la cola
//   404 / 410  SOLO si la respuesta es JSON de nuestra API (`esDeApi`): se descarta (y las que dependen de ella); un
//              borrado que da 404 cuenta como hecho. Un 404 ajeno (proxy, portal, ruta renombrada) se trata como un 5xx.
//              Tras MAX_DESCARTES_SEGUIDOS descartes seguidos la cola se pausa (algo va mal) y se avisa en el estado.
//   400/409/422/403 y otros 4xx permanentes -> `conflict`: queda visible y no bloquea lo que no dependa de ella
//   401        se PAUSA toda la cola (no se borra nada); se reanuda solo con el mismo usuario
//   red / timeout / 5xx / 408 / 429 -> reintento con backoff exponencial + jitter (se para y espera)
//              un mismo 5xx diez veces seguidas pasa a conflicto para no atascar la cola
import { aplicarOpConfirmada, aplicarRespuestaServidor, aplicarCola, idServidorValido, type RespuestaServidor, type Vista } from './leer';
import { abrirDb, crearDbMemoria, type CtxTx, type OfflineDb, type OpcionesAbrirDb } from './db';
import { crearBloqueo, type BloqueoSync } from './bloqueo';
import { aplicarPlan, crearOperacion, creacionDe, creadorDe, dependientesDe, planCompactarVencidos, planificarEncolado, referenciasLocales, superadaPorPosterior } from './outbox';
import { disparadoresPorDefecto, type Disparador } from './triggers';
import type { EstadoCola, EstadoSync, MapaIds, ModoCola, NuevaOperacion, Operacion } from './tipos';
import { asegurarEntrenoDeHoy as asegurarHoy, type EntrenoDeHoy } from './hoy';

export { RETARDO_DESHACER_MS } from './outbox';

// ---------- Transporte ----------

export interface Transporte {
  crearEntreno(b: { clientId: string; data: number }): Promise<{ entrenoId: number; dataInici?: number }>;
  editarEntreno(b: { entrenoId: number; nom?: string; descripcio: string; puntuacio: number }): Promise<any>;
  borrarEntreno(b: { entrenoId: number }): Promise<any>;
  crearSerie(b: { entrenoId: number; clientId: string; exerciciId: number; kg: number; reps: number; descansoSeg?: number | null; data: number }): Promise<{ serieId: number; newPr?: boolean; cargaTotal?: number }>;
  editarSerie(b: { serieId: number; entrenoId: number; exerciciId: number; kg: number; reps: number; descansoSeg?: number | null }): Promise<any>;
  borrarSerie(b: { serieId: number }): Promise<any>;
  marcarSerieCompletada(b: { serieId: number; completada: boolean; rir?: number | null; fetaEl?: number }): Promise<any>;
  fijarOrdenSeries(b: { entrenoId: number; serieIds: number[] }): Promise<any>;
}

// ---------- Clasificación de errores ----------

export type Veredicto =
  | { tipo: 'pausa' }
  | { tipo: 'descartar' }
  | { tipo: 'conflicto'; mensaje: string }
  | { tipo: 'reintento'; mensaje: string; es5xx: boolean };

export function clasificarError(e: any): Veredicto {
  const status: number | null = typeof e?.status === 'number' ? e.status : null;
  const mensaje = String(e?.message ?? 'Error');
  if (e?.kind === 'auth' || status === 401) return { tipo: 'pausa' };
  if (e?.kind === 'red' || e?.kind === 'timeout') return { tipo: 'reintento', mensaje, es5xx: false };
  if (status === 404 || status === 410) {
    // Solo un 404 con cuerpo JSON de la API significa «ya no existe»; si no, puede ser un proxy, un portal cautivo o una ruta cambiada
    return e?.esDeApi === true ? { tipo: 'descartar' } : { tipo: 'reintento', mensaje, es5xx: true };
  }
  if (status === 408 || status === 425 || status === 429) return { tipo: 'reintento', mensaje, es5xx: false };
  if (status !== null && status >= 500) return { tipo: 'reintento', mensaje, es5xx: true };
  if (status !== null && status >= 400) return { tipo: 'conflicto', mensaje };
  // Fallo sin estado HTTP (TypeError de fetch, etc.): se trata como de red
  return { tipo: 'reintento', mensaje, es5xx: false };
}

export const MAX_FALLOS_5XX = 10;
/** Descartes seguidos (sin ningún envío correcto entre ellos) tras los que la cola se pausa */
export const MAX_DESCARTES_SEGUIDOS = 5;
/** Espera antes de volver a intentar cuando otra pestaña tenía el cerrojo y aún quedaban operaciones */
export const REINTENTO_CERROJO_MS = 1500;
export const BACKOFF_BASE_MS = 2000;
export const BACKOFF_MAX_MS = 60_000;

/** Espera antes del reintento n (1, 2, 3…): 2 s, 4 s, 8 s… tope 60 s, con ±20 % de jitter. */
export function retardoBackoff(n: number, aleatorio: () => number = Math.random, base = BACKOFF_BASE_MS, max = BACKOFF_MAX_MS): number {
  const bruto = Math.min(max, base * 2 ** Math.max(0, n - 1));
  return Math.round(bruto * (0.8 + 0.4 * aleatorio()));
}

// ---------- Elección de la siguiente operación (pura) ----------

export interface Eleccion {
  /** Operación a enviar (null: nada que hacer ahora) */
  siguiente: Operacion | null;
  /** Operaciones huérfanas (su alta ya no existe): se descartan */
  huerfanas: Operacion[];
  /** Operaciones que dependen de una en conflicto: pasan a conflicto */
  bloqueadas: { op: Operacion; por: Operacion }[];
  /** Instante (ms) en que vence la próxima operación aplazada (noAntesDe), si la hay */
  proximoVencimiento: number | null;
}

export function elegirSiguiente(ops: Operacion[], mapa: MapaIds, ahora: number): Eleccion {
  const res: Eleccion = { siguiente: null, huerfanas: [], bloqueadas: [], proximoVencimiento: null };
  for (const o of ops) {
    if (o.state !== 'pending') continue;
    if (o.noAntesDe !== undefined && o.noAntesDe > ahora) {
      res.proximoVencimiento = res.proximoVencimiento === null ? o.noAntesDe : Math.min(res.proximoVencimiento, o.noAntesDe);
      continue;
    }
    // Un alta cuyo objetivo tiene un borrado con «deshacer» aún por vencer espera: si vence sin deshacer, se cancelan los dos
    if (o.kind === 'crearSerie' || o.kind === 'crearEntreno') {
      const aplazado = ops.find(d => d.state === 'pending' && d.noAntesDe !== undefined && d.noAntesDe > ahora
        && ((o.kind === 'crearSerie' && d.kind === 'borrarSerie' && d.serieId === o.localId) || (o.kind === 'crearEntreno' && d.kind === 'borrarEntreno' && d.entrenoId === o.localId)));
      if (aplazado) {
        res.proximoVencimiento = res.proximoVencimiento === null ? aplazado.noAntesDe! : Math.min(res.proximoVencimiento, aplazado.noAntesDe!);
        continue;
      }
    }
    const refs = referenciasLocales(o);
    let espera = false;
    let descartada = false;
    const comprobar = (tipo: 'entreno' | 'serie', id: number) => {
      if ((tipo === 'entreno' ? mapa.entrenos : mapa.series)[String(id)] !== undefined) return;
      const creador = creadorDe(ops, tipo, id);
      if (!creador) { descartada = true; return; }
      if (creador.state === 'conflict') { res.bloqueadas.push({ op: o, por: creador }); descartada = true; return; }
      espera = true; // su alta aún está por delante
    };
    refs.entrenos.forEach(id => comprobar('entreno', id));
    if (!descartada) refs.series.forEach(id => comprobar('serie', id));
    if (descartada) {
      if (!res.bloqueadas.some(b => b.op === o)) res.huerfanas.push(o);
      continue;
    }
    if (espera) continue;
    if (!res.siguiente) res.siguiente = o;
  }
  return res;
}

/** Cierre transitivo de dependientes de una operación creadora */
export function cierreDependientes(ops: Operacion[], raiz: Operacion): Operacion[] {
  const vistos = new Set<string>([raiz.id]);
  const salida: Operacion[] = [];
  const cola = [raiz];
  while (cola.length) {
    const x = cola.shift()!;
    for (const d of dependientesDe(ops, x)) {
      if (vistos.has(d.id)) continue;
      vistos.add(d.id);
      salida.push(d);
      cola.push(d);
    }
  }
  return salida;
}

// ---------- La cola ----------

export interface OpcionesCola {
  userId: string | number;
  transporte: Transporte;
  /** Base ya abierta (si no, se abre `mypr-<userId>`; si IndexedDB falla, se cae al modo `solo-linea`) */
  db?: OfflineDb;
  /** Cómo abrir la base (por defecto `abrirDb`); inyectable en pruebas */
  abrir?: (userId: string, ahora: (() => number) | undefined, opciones: OpcionesAbrirDb) => Promise<OfflineDb>;
  bloqueo?: BloqueoSync;
  disparadores?: Disparador[];
  /** Si true (por defecto) cada `encolar` lanza un envío */
  autoSync?: boolean;
  ahora?: () => number;
  aleatorio?: () => number;
  enLinea?: () => boolean;
  /** Canal entre pestañas (BroadcastChannel por defecto, si existe) */
  canal?: CanalCola | null;
}

export interface CanalCola {
  emitir(msg: unknown): void;
  escuchar(cb: (msg: unknown) => void): () => void;
  cerrar(): void;
}

function canalPorDefecto(nombre: string): CanalCola | null {
  const BC = (globalThis as any).BroadcastChannel;
  if (!BC) return null;
  const bc = new BC(nombre);
  return {
    emitir: m => { try { bc.postMessage(m); } catch { /* cerrado */ } },
    escuchar: cb => { const f = (e: MessageEvent) => cb(e.data); bc.addEventListener('message', f); return () => bc.removeEventListener('message', f); },
    cerrar: () => bc.close(),
  };
}

export interface ColaOffline {
  readonly userId: string;
  readonly db: OfflineDb;
  /** `offline` (cola persistente) o `solo-linea` (IndexedDB no disponible: escrituras directas, sin guardado) */
  readonly modo: ModoCola;
  /** Carga el estado, registra disparadores y lanza el primer envío */
  iniciar(): Promise<void>;
  encolar(op: NuevaOperacion): Promise<Operacion | null>;
  /** Quita una operación aún pendiente (p. ej. «deshacer» de un borrado). false si ya salió o no existe. */
  deshacer(opId: string): Promise<boolean>;
  /** Vuelve a poner en cola una operación en conflicto (y las que dependían de ella) */
  reintentar(opId: string): Promise<void>;
  /** Descarta una operación en conflicto (y las que dependían de ella) */
  descartar(opId: string): Promise<void>;
  /** Envía hasta vaciar la cola o toparse con un obstáculo. `forzar` se salta la espera del backoff. */
  sync(forzar?: boolean): Promise<void>;
  /** Reanuda tras un 401 solo si `userId` es el mismo de la cola. Devuelve si se reanudó. */
  reanudar(userId: string | number): Promise<boolean>;
  getEstado(): EstadoCola;
  subscribe(cb: (e: EstadoCola) => void): () => void;
  operaciones(): Promise<Operacion[]>;
  /** Instantánea + cola aplicada encima (y el mapa de ids) */
  vista(): Promise<{ vista: Vista; mapa: MapaIds }>;
  /** Contador que sube cada vez que una operación se confirma; úsalo para detectar lecturas obsoletas */
  readonly epoca: number;
  /** Época leída de IndexedDB (compartida entre pestañas): léela ANTES de lanzar una petición de lectura */
  epocaActual(): Promise<number>;
  /**
   * Guarda una lectura fresca del servidor. Si mientras se leía se confirmó alguna operación (la época cambió)
   * o hay un envío en vuelo, se rechaza (false) y hay que volver a leer.
   */
  aplicarLectura(resp: RespuestaServidor, epocaAlLeer: number): Promise<boolean>;
  /** Id del entreno de hoy (local o real); lo crea en la cola una sola vez por día */
  asegurarEntrenoDeHoy(opciones?: { nomLocal?: string }): Promise<EntrenoDeHoy>;
  /** Suscripción a la resolución de ids locales → reales (para router.replace) */
  alResolverIds(cb: (mapa: MapaIds) => void): () => void;
  /** Suscripción a cada operación aceptada por el servidor (con su respuesta): p. ej. para celebrar un `newPr` real */
  alConfirmar(cb: (op: Operacion, resp: any) => void): () => void;
  destruir(): void;
}

export async function crearCola(opciones: OpcionesCola): Promise<ColaOffline> {
  const userId = String(opciones.userId);
  let estado: EstadoCola = { status: 'idle', pendingCount: 0, conflicts: [], lastSync: null, modo: 'offline', pausaMotivo: null, descartadas: 0, avisoDb: null };
  const oyentes = new Set<(e: EstadoCola) => void>();
  let avisoDb: EstadoCola['avisoDb'] = null;
  const alPerder: NonNullable<OpcionesAbrirDb['alPerder']> = m => { avisoDb = m; publicar({ avisoDb: m }); };
  let db: OfflineDb;
  let modo: ModoCola = 'offline';
  if (opciones.db) db = opciones.db;
  else {
    try {
      db = await (opciones.abrir ?? abrirDb)(userId, opciones.ahora, { alPerder });
    } catch (e) {
      // Sin IndexedDB (WebView sin almacenamiento, modo privado, cuota…): modo solo en línea, sin cola persistente
      console.warn('[offline] IndexedDB no disponible, modo solo-linea', e);
      db = crearDbMemoria(userId, opciones.ahora);
      modo = 'solo-linea';
    }
  }
  const dbPropia = !opciones.db && modo === 'offline';
  estado = { ...estado, modo };
  const transporte = opciones.transporte;
  const ahora = opciones.ahora ?? Date.now;
  const aleatorio = opciones.aleatorio ?? Math.random;
  const enLinea = opciones.enLinea ?? (() => (globalThis as any).navigator?.onLine !== false);
  const bloqueo = opciones.bloqueo ?? crearBloqueo(userId, { ahora });
  const autoSync = opciones.autoSync !== false;
  const canal = opciones.canal === undefined ? canalPorDefecto(`mypr-cola-${userId}`) : opciones.canal;
  const uidNum = Number(userId) || 0;

  const oyentesIds = new Set<(m: MapaIds) => void>();
  const oyentesConfirmada = new Set<(op: Operacion, resp: any) => void>();
  let pausada = false;
  let enVuelo = false;
  let corriendo: Promise<void> | null = null;
  let repetir = false;
  let fallosSeguidos = 0;
  let reintentoEn = 0;
  let temporizador: ReturnType<typeof setTimeout> | null = null;
  let epoca = Number(await db.leerMeta<number>('epoca')) || 0;
  let motivoPausa: 'auth' | 'descartes' | null = null;
  let descartesSeguidos = 0;
  let destruida = false;
  let quitarDisparadores: (() => void)[] = [];

  function publicar(parcial: Partial<EstadoCola>) {
    estado = { ...estado, ...parcial };
    for (const cb of oyentes) { try { cb(estado); } catch { /* un oyente roto no frena a los demás */ } }
  }

  const statusBase = (): EstadoSync => (pausada ? 'paused' : enVuelo ? 'sending' : !enLinea() || reintentoEn > ahora() ? 'offline' : 'idle');

  async function refrescar(extra: Partial<EstadoCola> = {}) {
    const ops = await db.listarOps();
    const [ep, descartadas] = [Number(await db.leerMeta<number>('epoca')) || 0, Number(await db.leerMeta<number>('descartadas')) || 0];
    if (ep > epoca) epoca = ep; // otra pestaña confirmó algo
    publicar({
      pendingCount: ops.filter(o => o.state !== 'conflict').length,
      conflicts: ops.filter(o => o.state === 'conflict'),
      status: statusBase(),
      modo,
      pausaMotivo: pausada ? motivoPausa : null,
      descartadas,
      avisoDb,
      ...extra,
    });
  }

  /** Lanza un envío sin dejar promesas rechazadas sueltas (un fallo de IndexedDB no debe tumbar la página) */
  function lanzar(forzar = false) {
    sync(forzar).catch(e => console.warn('[offline] sync', e));
  }

  function programar(ms: number) {
    if (temporizador) clearTimeout(temporizador);
    temporizador = setTimeout(() => { temporizador = null; sync(false, true).catch(e => console.warn('[offline] sync', e)); }, Math.max(0, ms));
  }

  /** Aplica un plan de encolado/compactación sobre el contexto de la transacción */
  function volcarPlan(ctx: CtxTx, plan: { borrar: number[]; poner: Operacion[]; anadir: Operacion | null }) {
    ctx.borrarOps.push(...plan.borrar);
    ctx.ponerOps.push(...plan.poner);
    if (plan.anadir) ctx.ponerOps.push(plan.anadir);
  }

  async function encolar(nueva: NuevaOperacion): Promise<Operacion | null> {
    if (modo === 'solo-linea') return encolarDirecto(nueva);
    const op = crearOperacion(nueva, ahora());
    const anadida = await db.transaccion(ctx => {
      const plan = planificarEncolado(ctx.ops, op, ctx.mapa, ahora());
      volcarPlan(ctx, plan);
      return plan.anadir;
    }, { snapshot: false });
    await refrescar();
    canal?.emitir({ tipo: 'cambio' });
    if (autoSync) lanzar(false);
    return anadida;
  }

  /** Modo solo-linea: se envía ya (sin «deshacer» aplazado) y, si no sale, no queda nada en cola y se lanza el error */
  async function encolarDirecto(nueva: NuevaOperacion): Promise<Operacion | null> {
    const op = crearOperacion({ ...nueva, noAntesDe: undefined } as NuevaOperacion, ahora());
    const anadida = await db.transaccion(ctx => {
      const plan = planificarEncolado(ctx.ops, op, ctx.mapa, ahora());
      volcarPlan(ctx, plan);
      return plan.anadir;
    }, { snapshot: false });
    await sync(true);
    const ops = await db.listarOps();
    if (ops.length) {
      const mensaje = ops.find(o => o.lastError)?.lastError ?? 'Sin conexión con el servidor.';
      await db.transaccion(ctx => { for (const o of ctx.ops) if (o.seq !== undefined) ctx.borrarOps.push(o.seq); }, { snapshot: false });
      await refrescar();
      throw new Error(mensaje);
    }
    return anadida;
  }

  // ---- el bucle de envío ----

  async function enviarUna(op: Operacion, mapa: MapaIds): Promise<{ saltar: boolean; resp?: any }> {
    const E = (id: number) => mapa.entrenos[String(id)] ?? id;
    const S = (id: number) => mapa.series[String(id)] ?? id;
    switch (op.kind) {
      case 'crearEntreno': return { saltar: false, resp: await transporte.crearEntreno({ clientId: op.clientId, data: op.data }) };
      case 'editarEntreno': return { saltar: false, resp: await transporte.editarEntreno({ entrenoId: E(op.entrenoId), nom: op.nom, descripcio: op.descripcio, puntuacio: op.puntuacio }) };
      case 'borrarEntreno': return { saltar: false, resp: await transporte.borrarEntreno({ entrenoId: E(op.entrenoId) }) };
      case 'crearSerie': return { saltar: false, resp: await transporte.crearSerie({ entrenoId: E(op.entrenoId), clientId: op.clientId, exerciciId: op.exerciciId, kg: op.kg, reps: op.reps, descansoSeg: op.descansoSeg, data: op.data }) };
      case 'editarSerie': return { saltar: false, resp: await transporte.editarSerie({ serieId: S(op.serieId), entrenoId: E(op.entrenoId), exerciciId: op.exerciciId, kg: op.kg, reps: op.reps, descansoSeg: op.descansoSeg }) };
      case 'borrarSerie': return { saltar: false, resp: await transporte.borrarSerie({ serieId: S(op.serieId) }) };
      case 'marcarSerieCompletada': return { saltar: false, resp: await transporte.marcarSerieCompletada({ serieId: S(op.serieId), completada: op.completada, ...(op.rir !== undefined ? { rir: op.rir } : {}), ...(op.completada && op.fetaEl !== undefined ? { fetaEl: op.fetaEl } : {}) }) };
      case 'fijarOrdenSeries': {
        // Las series que no existen en el servidor (en conflicto o descartadas) se omiten
        const ids = op.serieIds.map(S).filter(id => id > 0);
        if (!ids.length) return { saltar: true };
        return { saltar: false, resp: await transporte.fijarOrdenSeries({ entrenoId: E(op.entrenoId), serieIds: ids }) };
      }
    }
  }

  /** Pasa una operación (y lo que depende de ella) a conflicto dentro de una transacción */
  function conflictoEnCtx(ctx: CtxTx, op: Operacion, mensaje: string) {
    const actual = ctx.ops.find(o => o.seq === op.seq);
    if (!actual) return;
    ctx.ponerOps.push({ ...actual, state: 'conflict', lastError: mensaje });
    for (const d of cierreDependientes(ctx.ops, actual)) {
      if (d.state === 'pending') ctx.ponerOps.push({ ...d, state: 'conflict', lastError: 'Depende de una operación en conflicto.', bloqueadaPor: actual.id });
    }
  }

  /** Devuelve false si el 2xx de un alta no traía un id válido: la operación pasa a conflicto y sus dependientes quedan bloqueados */
  async function reflejarHecha(op: Operacion, resp: any, esDescarte = false): Promise<boolean> {
    const nuevaEpoca = await db.transaccion(ctx => {
      const quita = op.seq !== undefined ? [op.seq] : [];
      const sumaEpoca = () => { const e = (Number(ctx.metaActual['epoca']) || 0) + 1; ctx.meta['epoca'] = e; return e; };
      if (esDescarte) {
        // 404 de la API: un borrado cuenta como hecho; el resto se tira y, si era un alta, también lo que dependía de ella
        const esBorrado = op.kind === 'borrarEntreno' || op.kind === 'borrarSerie';
        if (esBorrado) {
          aplicarOpConfirmada(ctx.snapshot, ctx.mapa, op, {}, uidNum);
          ctx.sucias.add('entrenos');
        }
        if (creacionDe(op)) for (const d of cierreDependientes(ctx.ops, op)) if (d.seq !== undefined) quita.push(d.seq);
        const tiradas = quita.length - (esBorrado ? 1 : 0);
        if (tiradas > 0) ctx.meta['descartadas'] = (Number(ctx.metaActual['descartadas']) || 0) + tiradas;
      } else {
        const idAlta = op.kind === 'crearEntreno' ? resp?.entrenoId : op.kind === 'crearSerie' ? resp?.serieId : true;
        if (!idServidorValido(idAlta) && idAlta !== true) {
          conflictoEnCtx(ctx, op, 'El servidor respondió sin un id válido.');
          return null;
        }
        aplicarOpConfirmada(ctx.snapshot, ctx.mapa, op, resp, uidNum);
        ctx.sucias.add('entrenos');
        if (resp?.newPr === true) ctx.sucias.add('ejercicios');
        ctx.mapaSucio = true;
        ctx.meta['ultimoSync'] = ahora();
      }
      ctx.borrarOps.push(...quita);
      return sumaEpoca();
    });
    if (nuevaEpoca === null) return false;
    epoca = Math.max(epoca, nuevaEpoca);
    if (!esDescarte) for (const cb of [...oyentesConfirmada]) { try { cb(op, resp); } catch { /* ignorar */ } }
    if (!esDescarte && (op.kind === 'crearEntreno' || op.kind === 'crearSerie')) {
      const { mapa } = await vista();
      for (const cb of oyentesIds) { try { cb(mapa); } catch { /* ignorar */ } }
    }
    return true;
  }

  async function ponerEnConflicto(op: Operacion, mensaje: string) {
    await db.transaccion(ctx => conflictoEnCtx(ctx, op, mensaje), { snapshot: false });
  }

  async function bucle(): Promise<void> {
    // Un `sending` que encontramos aquí es de una ejecución anterior que se cortó: se vuelve a enviar (idempotente)
    await db.transaccion(ctx => {
      for (const o of ctx.ops) if (o.state === 'sending') ctx.ponerOps.push({ ...o, state: 'pending' });
    }, { snapshot: false });

    for (;;) {
      if (destruida) return;
      if (pausada) { await refrescar(); return; }
      if (!enLinea()) { await refrescar({ status: 'offline' }); return; }
      bloqueo.renovar();

      const eleccion = await db.transaccion(ctx => {
        const t = ahora();
        let ops = ctx.ops;
        const compactar = planCompactarVencidos(ops, ctx.mapa, t);
        if (compactar.borrar.length || compactar.poner.length) { volcarPlan(ctx, compactar); ops = aplicarPlan(ops, compactar); }
        const e = elegirSiguiente(ops, ctx.mapa, t);
        for (const b of e.bloqueadas) ctx.ponerOps.push({ ...b.op, state: 'conflict', lastError: 'Depende de una operación en conflicto.', bloqueadaPor: b.por.id });
        for (const h of e.huerfanas) if (h.seq !== undefined) ctx.borrarOps.push(h.seq);
        if (e.siguiente) {
          e.siguiente = { ...e.siguiente, state: 'sending', attempts: e.siguiente.attempts + 1 };
          ctx.ponerOps.push(e.siguiente);
        }
        return { siguiente: e.siguiente, venc: e.proximoVencimiento, mapa: ctx.mapa };
      }, { snapshot: false });

      if (!eleccion.siguiente) {
        enVuelo = false;
        await refrescar();
        if (eleccion.venc !== null) programar(eleccion.venc - ahora() + 10);
        return;
      }

      const op = eleccion.siguiente;
      enVuelo = true;
      await refrescar({ status: 'sending' });
      let envio: { saltar: boolean; resp?: any };
      try {
        envio = await enviarUna(op, eleccion.mapa);
      } catch (e: any) {
        enVuelo = false;
        const v = clasificarError(e);
        if (v.tipo === 'descartar') {
          await reflejarHecha(op, null, true);
          fallosSeguidos = 0;
          // Un borrado que da 404 es lo esperado; otro descarte seguido y sin envíos correctos en medio es sospechoso
          if (op.kind !== 'borrarEntreno' && op.kind !== 'borrarSerie') descartesSeguidos++;
          if (descartesSeguidos >= MAX_DESCARTES_SEGUIDOS) {
            pausada = true;
            motivoPausa = 'descartes';
            await refrescar({ status: 'paused' });
            return;
          }
          continue;
        }
        if (v.tipo === 'conflicto') {
          await ponerEnConflicto(op, v.mensaje);
          continue;
        }
        if (v.tipo === 'pausa') {
          await db.transaccion(ctx => { const a = ctx.ops.find(o => o.seq === op.seq); if (a) ctx.ponerOps.push({ ...a, state: 'pending', attempts: Math.max(0, a.attempts - 1) }); }, { snapshot: false });
          pausada = true;
          motivoPausa = 'auth';
          await refrescar({ status: 'paused' });
          return;
        }
        // Transitorio: red, timeout, 5xx
        fallosSeguidos++;
        let aConflicto = false;
        await db.transaccion(ctx => {
          const a = ctx.ops.find(o => o.seq === op.seq);
          if (!a) return;
          const f = (a.fallos5xx ?? 0) + (v.es5xx ? 1 : 0);
          if (f >= MAX_FALLOS_5XX) {
            aConflicto = true;
            ctx.ponerOps.push({ ...a, state: 'conflict', lastError: v.mensaje, fallos5xx: f });
          } else {
            ctx.ponerOps.push({ ...a, state: 'pending', lastError: v.mensaje, fallos5xx: f });
          }
        }, { snapshot: false });
        if (aConflicto) { fallosSeguidos = 0; continue; }
        const espera = retardoBackoff(fallosSeguidos, aleatorio);
        reintentoEn = ahora() + espera;
        await refrescar({ status: 'offline' });
        if (!destruida) programar(espera);
        return;
      }
      enVuelo = false;
      fallosSeguidos = 0;
      reintentoEn = 0;
      descartesSeguidos = 0;
      if (envio.saltar) await db.transaccion(ctx => { if (op.seq !== undefined) ctx.borrarOps.push(op.seq); }, { snapshot: false });
      else if (!(await reflejarHecha(op, envio.resp))) { await refrescar(); canal?.emitir({ tipo: 'cambio' }); continue; }
      await refrescar({ lastSync: ahora() });
      canal?.emitir({ tipo: 'cambio' });
    }
  }

  async function sync(forzar = false, desdeTemporizador = false): Promise<void> {
    if (destruida) return;
    if (forzar) { reintentoEn = 0; fallosSeguidos = 0; if (temporizador) { clearTimeout(temporizador); temporizador = null; } }
    else if (desdeTemporizador) reintentoEn = 0; // vence la espera del backoff; el contador de fallos se conserva
    else if (reintentoEn > ahora()) return;
    if (corriendo) { repetir = true; return corriendo; }
    corriendo = (async () => {
      try {
        do {
          repetir = false;
          const r = await bloqueo.ejecutar(bucle);
          if (!r.obtenido) {
            await refrescar(); // otra pestaña está enviando
            // Si esa pestaña ya terminaba, nadie más nos despertará: se reintenta enseguida mientras quede algo
            if (estado.pendingCount > 0 && !temporizador && !destruida && !pausada) programar(REINTENTO_CERROJO_MS);
          }
        } while (repetir && !pausada && !destruida && reintentoEn <= ahora());
      } finally {
        enVuelo = false;
        corriendo = null;
        if (!destruida) await refrescar().catch(() => {});
      }
    })();
    return corriendo;
  }

  async function vista() {
    const { snapshot, ops, mapa } = await db.leerTodo(); // una sola transacción: nunca se mezclan estados de antes y después de una confirmación
    return { vista: aplicarCola(snapshot, ops, mapa, uidNum), mapa };
  }

  const cola: ColaOffline = {
    userId,
    db,
    get epoca() { return epoca; },
    get modo() { return modo; },
    async epocaActual() { epoca = Math.max(epoca, Number(await db.leerMeta<number>('epoca')) || 0); return epoca; },
    async iniciar() {
      const ultimo = await db.leerMeta<number>('ultimoSync');
      await refrescar({ lastSync: ultimo ?? null });
      quitarDisparadores = (opciones.disparadores ?? disparadoresPorDefecto()).map(d => d(forzar => { lanzar(forzar !== false); }));
      if (canal) {
        quitarDisparadores.push(canal.escuchar(() => {
          refrescar().catch(() => {});
          // Si ya estamos enviando, `sync` se limitaría a refrescar: se pide otra vuelta al terminar para no perder lo que acaba de llegar
          if (corriendo) repetir = true; else lanzar(false);
        }));
      }
      await sync(true).catch(e => console.warn('[offline] sync', e));
    },
    encolar,
    async deshacer(opId) {
      const ok = await db.transaccion(ctx => {
        const o = ctx.ops.find(x => x.id === opId);
        if (!o || o.state !== 'pending' || o.seq === undefined) return false;
        ctx.borrarOps.push(o.seq);
        return true;
      }, { snapshot: false });
      if (ok) { await refrescar(); canal?.emitir({ tipo: 'cambio' }); }
      return ok;
    },
    async reintentar(opId) {
      await db.transaccion(ctx => {
        const o = ctx.ops.find(x => x.id === opId);
        if (!o || o.state !== 'conflict') return;
        // Si ya hay una operación posterior sobre lo mismo, reenviar esta pisaría un valor más reciente: se descarta
        if (superadaPorPosterior(ctx.ops, o, ctx.mapa)) { if (o.seq !== undefined) ctx.borrarOps.push(o.seq); return; }
        ctx.ponerOps.push({ ...o, state: 'pending', lastError: undefined, fallos5xx: 0, bloqueadaPor: undefined });
        for (const d of ctx.ops) if (d.state === 'conflict' && d.bloqueadaPor === o.id) ctx.ponerOps.push({ ...d, state: 'pending', lastError: undefined, bloqueadaPor: undefined });
      }, { snapshot: false });
      await refrescar();
      if (autoSync) lanzar(true);
    },
    async descartar(opId) {
      await db.transaccion(ctx => {
        const o = ctx.ops.find(x => x.id === opId);
        if (!o || o.state !== 'conflict' || o.seq === undefined) return;
        ctx.borrarOps.push(o.seq);
        for (const d of ctx.ops) if (d.bloqueadaPor === o.id && d.seq !== undefined) ctx.borrarOps.push(d.seq);
      }, { snapshot: false });
      await refrescar();
      canal?.emitir({ tipo: 'cambio' });
    },
    sync,
    async reanudar(uid) {
      if (String(uid) !== userId) return false;
      pausada = false;
      motivoPausa = null;
      descartesSeguidos = 0;
      await refrescar();
      await sync(true);
      return true;
    },
    getEstado: () => estado,
    subscribe(cb) { oyentes.add(cb); return () => { oyentes.delete(cb); }; },
    operaciones: () => db.listarOps(),
    vista,
    async aplicarLectura(resp, epocaAlLeer) {
      if (enVuelo || epoca !== epocaAlLeer) return false;
      return db.transaccion(ctx => {
        // La época de IndexedDB manda: vale también cuando otra pestaña confirmó algo mientras se leía
        if (enVuelo || (Number(ctx.metaActual['epoca']) || 0) !== epocaAlLeer) return false;
        const r = aplicarRespuestaServidor(ctx.snapshot, resp, Math.floor(ahora() / 1000));
        Object.assign(ctx.snapshot, r.snapshot);
        for (const k of r.sucias) ctx.sucias.add(k);
        return true;
      });
    },
    async asegurarEntrenoDeHoy(o = {}) {
      const r = await asegurarHoy(db, { ahoraMs: ahora(), userId: uidNum, nomLocal: o.nomLocal });
      if (r.creado) {
        await refrescar();
        canal?.emitir({ tipo: 'cambio' });
        if (modo === 'solo-linea') {
          // Sin cola persistente: el alta se manda ya y se devuelve el id real si ha salido
          await sync(true);
          const real = (await db.leerMapa()).entrenos[String(r.entrenoId)];
          if (real === undefined) {
            // Sin red no hay entreno: se quita el alta (si no, la siguiente serie se descartaría en silencio) y se avisa
            await db.transaccion(ctx => { for (const o of ctx.ops) if (o.seq !== undefined) ctx.borrarOps.push(o.seq); }, { snapshot: false });
            await refrescar();
            throw new Error('Necesita conexión para crear el entreno.');
          }
          return { ...r, entrenoId: real };
        }
        if (autoSync) lanzar(false);
      }
      return r;
    },
    alResolverIds(cb) { oyentesIds.add(cb); return () => { oyentesIds.delete(cb); }; },
    alConfirmar(cb) { oyentesConfirmada.add(cb); return () => { oyentesConfirmada.delete(cb); }; },
    destruir() {
      destruida = true;
      if (temporizador) clearTimeout(temporizador);
      if (dbPropia) { try { db.cerrar(); } catch { /* ya cerrada */ } }
      quitarDisparadores.forEach(q => { try { q(); } catch { /* ignorar */ } });
      canal?.cerrar();
      oyentes.clear();
      oyentesIds.clear();
      oyentesConfirmada.clear();
    },
  };
  return cola;
}
