// IndexedDB por usuario: `mypr-<userId>`.
//   snapshot  una fila por parte (ejercicios, grupos, entrenos, ajustes, resumen)
//   outbox    operaciones en orden (clave `seq` autoincremental)
//   meta      clave/valor: mapaIds, entrenoHoy, ultimoSync…
import { openDB, deleteDB, type IDBPDatabase } from 'idb';
import type { KindSnapshot, MapaIds, Operacion, Snapshot } from './tipos';

export const VERSION_DB = 1;
export const nombreDb = (userId: string | number) => `mypr-${userId}`;

export const SNAPSHOT_VACIO = (): Snapshot => ({
  ejercicios: [], grupos: [], entrenos: [], series: [], ajustes: null, resumen: null, detalle: {}, actualizado: {},
});
export const MAPA_VACIO = (): MapaIds => ({ entrenos: {}, series: {} });

/** Contexto que ve una transacción: se muta de forma síncrona y al terminar se escribe todo junto. */
export interface CtxTx {
  ops: Operacion[];
  snapshot: Snapshot;
  mapa: MapaIds;
  /** seq de operaciones a borrar */
  borrarOps: number[];
  /** operaciones nuevas (sin seq) o modificadas (con seq) */
  ponerOps: Operacion[];
  /** partes del snapshot modificadas, para escribirlas */
  sucias: Set<KindSnapshot>;
  mapaSucio: boolean;
  /** valores de meta a escribir */
  meta: Record<string, unknown>;
  /** contenido actual de `meta` (clave -> valor) */
  metaActual: Record<string, unknown>;
}

export interface OfflineDb {
  readonly userId: string;
  listarOps(): Promise<Operacion[]>;
  leerSnapshot(): Promise<Snapshot>;
  leerMapa(): Promise<MapaIds>;
  /** Cola + instantánea + mapa leídos en UNA transacción de solo lectura (vista coherente) */
  leerTodo(): Promise<{ ops: Operacion[]; snapshot: Snapshot; mapa: MapaIds }>;
  leerMeta<T = unknown>(key: string): Promise<T | undefined>;
  escribirMeta(key: string, valor: unknown): Promise<void>;
  /**
   * Una transacción de lectura+escritura sobre cola, instantánea y mapa.
   * `fn` es síncrona (la transacción de IndexedDB se cerraría si esperase otra cosa).
   */
  transaccion<R>(fn: (ctx: CtxTx) => R, opciones?: { snapshot?: boolean }): Promise<R>;
  /** Sustituye una parte del instantánea con datos del servidor (sin lógica de fusión: ver leer.ts) */
  guardarSnapshot(snapshot: Snapshot, sucias?: KindSnapshot[]): Promise<void>;
  cerrar(): void;
  borrarTodo(): Promise<void>;
}

const PARTES: KindSnapshot[] = ['ejercicios', 'grupos', 'entrenos', 'ajustes', 'resumen'];

function componerSnapshot(filas: { kind: KindSnapshot; datos: any; ts: number }[]): Snapshot {
  const s = SNAPSHOT_VACIO();
  for (const f of filas) {
    s.actualizado[f.kind] = f.ts;
    if (f.kind === 'entrenos') { s.entrenos = f.datos?.entrenos ?? []; s.series = f.datos?.series ?? []; s.detalle = f.datos?.detalle ?? {}; }
    else if (f.kind === 'ejercicios') s.ejercicios = f.datos ?? [];
    else if (f.kind === 'grupos') s.grupos = f.datos ?? [];
    else if (f.kind === 'ajustes') s.ajustes = f.datos ?? null;
    else if (f.kind === 'resumen') s.resumen = f.datos ?? null;
  }
  return s;
}

function datosDeParte(s: Snapshot, kind: KindSnapshot): unknown {
  switch (kind) {
    case 'entrenos': return { entrenos: s.entrenos, series: s.series, detalle: s.detalle ?? {} };
    case 'ejercicios': return s.ejercicios;
    case 'grupos': return s.grupos;
    case 'ajustes': return s.ajustes;
    case 'resumen': return s.resumen;
  }
}

export type MotivoPerdida = 'blocked' | 'blocking' | 'terminated';

export interface OpcionesAbrirDb {
  /** Versión del esquema (por defecto VERSION_DB; las pruebas la suben para ejercitar la actualización) */
  version?: number;
  /**
   * La conexión ya no es utilizable o molesta a otra: `blocked` = otra pestaña con una versión vieja impide actualizar;
   * `blocking` = esta conexión impide que otra pestaña actualice (se cierra aquí); `terminated` = el navegador la cerró.
   */
  alPerder?: (motivo: MotivoPerdida) => void;
}

/** Crea los almacenes según la versión de la que se parte (una rama `oldVersion < N` por versión del esquema). */
function actualizarEsquema(d: IDBPDatabase<any>, oldVersion: number) {
  if (oldVersion < 1) {
    d.createObjectStore('snapshot', { keyPath: 'kind' });
    d.createObjectStore('outbox', { keyPath: 'seq', autoIncrement: true });
    d.createObjectStore('meta', { keyPath: 'key' });
  }
  // if (oldVersion < 2) { ... migración de la versión 2 ... }
}

export async function abrirDb(userId: string | number, ahora: () => number = Date.now, opciones: OpcionesAbrirDb = {}): Promise<OfflineDb> {
  const uid = String(userId);
  let abierta: IDBPDatabase<any> | null = null;
  const db: IDBPDatabase<any> = await openDB(nombreDb(uid), opciones.version ?? VERSION_DB, {
    upgrade(d, oldVersion) { actualizarEsquema(d, oldVersion); },
    blocked() { opciones.alPerder?.('blocked'); },
    blocking() { try { abierta?.close(); } catch { /* ya cerrada */ } opciones.alPerder?.('blocking'); },
    terminated() { opciones.alPerder?.('terminated'); },
  });
  abierta = db;

  const leerSnap = async (): Promise<Snapshot> => componerSnapshot(await db.getAll('snapshot'));

  return {
    userId: uid,
    async listarOps() {
      const ops = (await db.getAll('outbox')) as Operacion[];
      return ops.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
    },
    leerSnapshot: leerSnap,
    async leerTodo() {
      const tx = db.transaction(['outbox', 'meta', 'snapshot'], 'readonly');
      const [ops, filaMapa, filas] = await Promise.all([tx.objectStore('outbox').getAll(), tx.objectStore('meta').get('mapaIds'), tx.objectStore('snapshot').getAll()]);
      await tx.done;
      return {
        ops: (ops as Operacion[]).sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0)),
        snapshot: componerSnapshot(filas),
        mapa: (filaMapa?.valor as MapaIds | undefined) ?? MAPA_VACIO(),
      };
    },
    async leerMapa() {
      return ((await db.get('meta', 'mapaIds'))?.valor as MapaIds | undefined) ?? MAPA_VACIO();
    },
    async leerMeta<T>(key: string) {
      return (await db.get('meta', key))?.valor as T | undefined;
    },
    async escribirMeta(key, valor) {
      await db.put('meta', { key, valor });
    },
    async transaccion<R>(fn: (ctx: CtxTx) => R, opciones: { snapshot?: boolean } = {}) {
      const conSnap = opciones.snapshot !== false;
      const stores = conSnap ? ['outbox', 'meta', 'snapshot'] : ['outbox', 'meta'];
      const tx = db.transaction(stores, 'readwrite');
      const outbox = tx.objectStore('outbox');
      const meta = tx.objectStore('meta');
      const ops = ((await outbox.getAll()) as Operacion[]).sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
      const metaActual: Record<string, unknown> = {};
      for (const f of (await meta.getAll()) as { key: string; valor: unknown }[]) metaActual[f.key] = f.valor;
      const mapa = structuredClone((metaActual['mapaIds'] as MapaIds | undefined) ?? MAPA_VACIO());
      const snapshot = conSnap
        ? componerSnapshot(await tx.objectStore('snapshot').getAll())
        : SNAPSHOT_VACIO();
      const ctx: CtxTx = { ops, snapshot, mapa, borrarOps: [], ponerOps: [], sucias: new Set(), mapaSucio: false, meta: {}, metaActual };
      let resultado: R;
      try {
        resultado = fn(ctx);
      } catch (e) {
        try { tx.abort(); } catch { /* ya cerrada */ }
        await tx.done.catch(() => {});
        throw e;
      }
      for (const seq of ctx.borrarOps) await outbox.delete(seq);
      for (const op of ctx.ponerOps) {
        const k = await outbox.put(op);
        if (op.seq === undefined) op.seq = k as number;
      }
      if (ctx.mapaSucio) await meta.put({ key: 'mapaIds', valor: ctx.mapa });
      for (const [key, valor] of Object.entries(ctx.meta)) await meta.put({ key, valor });
      if (conSnap) {
        const store = tx.objectStore('snapshot');
        const ts = ahora();
        for (const kind of ctx.sucias) await store.put({ kind, datos: datosDeParte(ctx.snapshot, kind), ts });
      }
      await tx.done;
      return resultado;
    },
    async guardarSnapshot(snapshot, sucias = PARTES) {
      const tx = db.transaction('snapshot', 'readwrite');
      const ts = ahora();
      for (const kind of sucias) await tx.store.put({ kind, datos: datosDeParte(snapshot, kind), ts });
      await tx.done;
    },
    cerrar() { db.close(); },
    async borrarTodo() {
      db.close();
      await deleteDB(nombreDb(uid));
    },
  };
}

/**
 * Base en memoria con la misma interfaz: se usa cuando IndexedDB no está disponible (modo `solo-linea`).
 * Nada sobrevive a una recarga; sirve para que la cola y las vistas funcionen igual mientras la página está abierta.
 */
export function crearDbMemoria(userId: string | number, ahora: () => number = Date.now): OfflineDb {
  const uid = String(userId);
  let ops = new Map<number, Operacion>();
  let siguiente = 0;
  const meta = new Map<string, unknown>();
  const partes = new Map<KindSnapshot, { datos: unknown; ts: number }>();
  const ordenadas = () => [...ops.values()].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0)).map(o => structuredClone(o));
  const snap = () => componerSnapshot([...partes].map(([kind, v]) => ({ kind, datos: structuredClone(v.datos), ts: v.ts })));
  const mapaActual = () => structuredClone((meta.get('mapaIds') as MapaIds | undefined) ?? MAPA_VACIO());
  return {
    userId: uid,
    async listarOps() { return ordenadas(); },
    async leerSnapshot() { return snap(); },
    async leerTodo() { return { ops: ordenadas(), snapshot: snap(), mapa: mapaActual() }; },
    async leerMapa() { return mapaActual(); },
    async leerMeta<T>(key: string) { return structuredClone(meta.get(key)) as T | undefined; },
    async escribirMeta(key, valor) { meta.set(key, structuredClone(valor)); },
    async transaccion<R>(fn: (ctx: CtxTx) => R, opciones: { snapshot?: boolean } = {}) {
      const conSnap = opciones.snapshot !== false;
      const metaActual: Record<string, unknown> = {};
      for (const [k, v] of meta) metaActual[k] = structuredClone(v);
      const ctx: CtxTx = { ops: ordenadas(), snapshot: conSnap ? snap() : SNAPSHOT_VACIO(), mapa: mapaActual(), borrarOps: [], ponerOps: [], sucias: new Set(), mapaSucio: false, meta: {}, metaActual };
      const resultado = fn(ctx); // si lanza, no se escribe nada
      for (const seq of ctx.borrarOps) ops.delete(seq);
      for (const op of ctx.ponerOps) {
        if (op.seq === undefined) op.seq = ++siguiente;
        ops.set(op.seq, structuredClone(op));
      }
      if (ctx.mapaSucio) meta.set('mapaIds', structuredClone(ctx.mapa));
      for (const [k, v] of Object.entries(ctx.meta)) meta.set(k, structuredClone(v));
      if (conSnap) for (const kind of ctx.sucias) partes.set(kind, { datos: structuredClone(datosDeParte(ctx.snapshot, kind)), ts: ahora() });
      return resultado;
    },
    async guardarSnapshot(snapshot, sucias = PARTES) {
      for (const kind of sucias) partes.set(kind, { datos: structuredClone(datosDeParte(snapshot, kind)), ts: ahora() });
    },
    cerrar() { /* nada que cerrar */ },
    async borrarTodo() { ops = new Map(); meta.clear(); partes.clear(); },
  };
}

/** Pide al navegador que no borre el almacenamiento bajo presión. null = no disponible. */
export async function pedirPersistencia(): Promise<boolean | null> {
  try {
    const st = (globalThis as any).navigator?.storage;
    if (!st?.persist) return null;
    if (st.persisted && (await st.persisted())) return true;
    return await st.persist();
  } catch {
    return null;
  }
}
