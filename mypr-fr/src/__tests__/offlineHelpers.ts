// Utilidades de las pruebas de la capa offline: servidor falso, bases aisladas y cola preparada.
import 'fake-indexeddb/auto';
import { expect, vi } from 'vitest';
import { ApiError } from '../services/api';
import { abrirDb, type OfflineDb } from '../offline/db';
import { crearBloqueo, type BloqueoSync } from '../offline/bloqueo';
import { crearCola, type ColaOffline, type OpcionesCola, type Transporte } from '../offline/sync';
import type { EjercicioRow, Snapshot } from '../offline/tipos';

let contador = 0;
export const usuarioNuevo = () => `u${++contador}-${Math.random().toString(36).slice(2, 7)}`;

/** Error HTTP con cuerpo JSON de nuestra API (esDeApi) */
export const http = (status: number, message = `Error ${status}`) => new ApiError('http', message, status, true);
/** Error HTTP que NO viene de nuestra API (proxy, portal cautivo, 404 por defecto): sin cuerpo JSON */
export const httpAjeno = (status: number, message = `${status} Not Found`) => new ApiError('http', message, status, false);
export const sinRed = () => new ApiError('red', 'Sin conexión con el servidor.');
export const sinAutorizar = () => new ApiError('auth', 'invalid token', 401);

export type Llamada = { op: string; body: any };

/** Servidor en memoria que cumple el contrato P4 (idempotencia por clientId, 404 tipados) */
export class ServidorFalso implements Transporte {
  entrenos = new Map<number, { EntrenoId: number; clientId?: string; Data: number; nom?: string }>();
  series = new Map<number, { SerieId: number; EntrenoId: number; clientId?: string; exerciciId: number; kg: number; reps: number; completada: boolean; orden: number }>();
  llamadas: Llamada[] = [];
  siguienteId = 100;
  activas = 0;
  maxActivas = 0;
  /** Fallos programados: se consulta antes de ejecutar; devolver un Error lo lanza */
  fallo: ((op: string, body: any) => Error | null) | null = null;
  /** Si devuelve true, la operación se aplica pero la respuesta «se pierde» (error de red) */
  perderRespuesta: ((op: string, body: any) => boolean) | null = null;
  retardo: (() => Promise<void>) | null = null;

  private async ejecutar<T>(op: string, body: any, fn: () => T): Promise<T> {
    this.activas++;
    this.maxActivas = Math.max(this.maxActivas, this.activas);
    try {
      this.llamadas.push({ op, body });
      if (this.retardo) await this.retardo();
      else await Promise.resolve();
      const e = this.fallo?.(op, body);
      if (e) throw e;
      const r = fn();
      if (this.perderRespuesta?.(op, body)) throw sinRed();
      return r;
    } finally {
      this.activas--;
    }
  }

  llamadasDe = (op: string) => this.llamadas.filter(l => l.op === op);

  crearEntreno(b: { clientId: string; data: number }) {
    return this.ejecutar('crearEntreno', b, () => {
      const previo = [...this.entrenos.values()].find(e => e.clientId === b.clientId);
      if (previo) return { entrenoId: previo.EntrenoId, dataInici: previo.Data };
      const id = this.siguienteId++;
      this.entrenos.set(id, { EntrenoId: id, clientId: b.clientId, Data: b.data });
      return { entrenoId: id, dataInici: b.data };
    });
  }
  editarEntreno(b: any) {
    return this.ejecutar('editarEntreno', b, () => {
      if (!this.entrenos.has(b.entrenoId)) throw http(404, 'Entreno no encontrado');
      return { message: 'ok' };
    });
  }
  borrarEntreno(b: { entrenoId: number }) {
    return this.ejecutar('borrarEntreno', b, () => {
      if (!this.entrenos.delete(b.entrenoId)) throw http(404, 'Entreno NO Borrado');
      for (const [id, s] of this.series) if (s.EntrenoId === b.entrenoId) this.series.delete(id);
      return { message: 'Entreno Borrado' };
    });
  }
  crearSerie(b: any) {
    return this.ejecutar('crearSerie', b, () => {
      if (!this.entrenos.has(b.entrenoId)) throw http(404, 'Entreno no encontrado');
      const previa = [...this.series.values()].find(s => s.clientId === b.clientId);
      if (previa) return { serieId: previa.SerieId, newPr: false, cargaTotal: 0 };
      const id = this.siguienteId++;
      const orden = [...this.series.values()].filter(s => s.EntrenoId === b.entrenoId).length + 1;
      this.series.set(id, { SerieId: id, EntrenoId: b.entrenoId, clientId: b.clientId, exerciciId: b.exerciciId, kg: b.kg, reps: b.reps, completada: false, orden });
      return { serieId: id, newPr: true, cargaTotal: b.kg * b.reps };
    });
  }
  editarSerie(b: any) {
    return this.ejecutar('editarSerie', b, () => {
      const s = this.series.get(b.serieId);
      if (!s || s.EntrenoId !== b.entrenoId) throw http(404, 'Serie no encontrada');
      Object.assign(s, { kg: b.kg, reps: b.reps, exerciciId: b.exerciciId });
      return { message: 'ok', newPr: false, cargaTotal: b.kg * b.reps };
    });
  }
  borrarSerie(b: { serieId: number }) {
    return this.ejecutar('borrarSerie', b, () => {
      const existia = this.series.delete(b.serieId);
      return existia ? { message: 'Serie Borrada', deleted: true, cargaTotal: 0 } : { message: 'Serie NO Borrada', deleted: false };
    });
  }
  marcarSerieCompletada(b: { serieId: number; completada: boolean; rir?: number | null; fetaEl?: number }) {
    return this.ejecutar('marcarSerieCompletada', b, () => {
      const s = this.series.get(b.serieId);
      if (!s) throw http(404, 'Serie no encontrada');
      s.completada = b.completada;
      return { message: 'ok', completada: b.completada };
    });
  }
  fijarOrdenSeries(b: { entrenoId: number; serieIds: number[] }) {
    return this.ejecutar('fijarOrdenSeries', b, () => {
      if (!this.entrenos.has(b.entrenoId)) throw http(404, 'Entreno no encontrado');
      const orden = b.serieIds.filter(id => this.series.get(id)?.EntrenoId === b.entrenoId).map((serieId, i) => ({ serieId, orden: i + 1 }));
      return { message: 'ordenado', orden, ignorados: [] };
    });
  }
}

export const EJERCICIOS: EjercicioRow[] = [
  { ExerciciId: 1, Nom: 'Press banca', PR: 80, Unitat: 'reps', UsaPes: 1 },
  { ExerciciId: 2, Nom: 'Plancha', PR: 60, Unitat: 's', UsaPes: 0 },
];

export interface Entorno {
  userId: string;
  db: OfflineDb;
  servidor: ServidorFalso;
  cola: ColaOffline;
  enLinea: { valor: boolean };
  bloqueo: BloqueoSync;
}

/** Cola con servidor falso, sin disparadores ni envío automático (los tests llaman a `sync`) */
export async function entorno(extra: Partial<OpcionesCola> & { userId?: string; servidor?: ServidorFalso; snapshot?: Partial<Snapshot> } = {}): Promise<Entorno> {
  const userId = extra.userId ?? usuarioNuevo();
  const db = extra.db ?? (await abrirDb(userId));
  const servidor = extra.servidor ?? new ServidorFalso();
  const enLinea = { valor: true };
  const bloqueo = extra.bloqueo ?? crearBloqueo(userId, { locks: null, almacen: null });
  if (!('ejercicios' in (extra.snapshot ?? {})) || extra.snapshot?.ejercicios) {
    await db.guardarSnapshot({ ejercicios: EJERCICIOS, grupos: [], entrenos: [], series: [], ajustes: null, resumen: null, actualizado: {}, ...extra.snapshot } as Snapshot, ['ejercicios', 'grupos', 'entrenos']);
  }
  const cola = await crearCola({
    userId, db, transporte: servidor, bloqueo, disparadores: [], autoSync: false, canal: null,
    enLinea: () => enLinea.valor, aleatorio: () => 0.5, ...extra,
  });
  return { userId, db, servidor, cola, enLinea, bloqueo };
}

/** Deja pasar las tareas pendientes de IndexedDB (setImmediate real, aunque haya temporizadores falsos) */
export const turno = () => new Promise<void>(r => setImmediate(r));
export async function hasta(cond: () => boolean | Promise<boolean>, max = 500) {
  for (let i = 0; i < max; i++) { if (await cond()) return; await turno(); }
  throw new Error('hasta(): la condición no se cumplió');
}

/** Silencia los avisos «[offline] …» esperados del modo sin IndexedDB y falla al terminar si apareció cualquier otro aviso */
export const vigilarAvisosOffline = () => {
  const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {});
  return () => {
    const ajenos = aviso.mock.calls.filter(([m]) => !String(m).startsWith('[offline]'));
    aviso.mockRestore();
    expect(ajenos).toEqual([]);
  };
};
