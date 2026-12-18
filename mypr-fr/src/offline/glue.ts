// Pegamento puro entre la cola offline y la interfaz: textos, estado del indicador y lectura «instantánea primero».
// Sin Vue ni DOM: se prueba con un transporte falso.
import type { ColaOffline } from './sync';
import type { EstadoCola, Operacion } from './tipos';
import type { RespuestaServidor } from './leer';

// ---------- Indicador global ----------

export type TipoIndicador = 'oculto' | 'pendiente' | 'sincronizando' | 'pausa' | 'conflicto' | 'aviso-db';

export interface Indicador {
  tipo: TipoIndicador;
  texto: string;
  /** Hay conflictos que el usuario puede abrir */
  conflictos: number;
  /** Pausada por rechazos seguidos del servidor (no por sesión): la interfaz ofrece «Reintentar» */
  reintentable: boolean;
  /** Avisos secundarios (se pueden cerrar): sin guardado offline y cambios descartados por el servidor */
  soloLinea: boolean;
  descartadas: number;
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** Qué enseña el indicador de pendientes según el estado de la cola (prioridad: pausa > conflictos > envío > pendientes). */
export function indicadorDe(e: EstadoCola | null | undefined): Indicador {
  if (!e) return { tipo: 'oculto', texto: '', conflictos: 0, reintentable: false, soloLinea: false, descartadas: 0 };
  const conflictos = e.conflicts.length;
  const extra = { conflictos, reintentable: false, soloLinea: e.modo === 'solo-linea', descartadas: e.descartadas };
  if (e.avisoDb) return { tipo: 'aviso-db', texto: 'Recarga la app para seguir guardando sin conexión', ...extra };
  if (e.status === 'paused') {
    const texto = e.pausaMotivo === 'descartes'
      ? 'Envío en pausa: el servidor rechaza varios cambios'
      : 'Sesión caducada: inicia sesión para enviar';
    return { tipo: 'pausa', texto, ...extra, reintentable: e.pausaMotivo === 'descartes' };
  }
  if (conflictos > 0) {
    const resto = e.pendingCount > 0 ? ` · ${plural(e.pendingCount, 'cambio sin enviar', 'cambios sin enviar')}` : '';
    return { tipo: 'conflicto', texto: `${plural(conflictos, 'cambio con problemas', 'cambios con problemas')}${resto}`, ...extra };
  }
  if (e.status === 'sending' && e.pendingCount > 0) return { tipo: 'sincronizando', texto: 'Sincronizando…', ...extra };
  if (e.pendingCount > 0) {
    const n = plural(e.pendingCount, 'cambio sin enviar', 'cambios sin enviar');
    return { tipo: 'pendiente', texto: e.status === 'offline' ? `Sin conexión · ${n}` : n, ...extra };
  }
  return { tipo: 'oculto', texto: '', ...extra };
}

// ---------- Texto humano de una operación (pantalla de conflictos) ----------

export function textoOperacion(op: Operacion, nombreEjercicio: (id: number) => string = id => `ejercicio ${id}`): string {
  const kgReps = (kg: number, reps: number) => `${String(kg).replace('.', ',')} kg × ${reps}`;
  switch (op.kind) {
    case 'crearEntreno': return 'Crear el entreno de hoy';
    case 'editarEntreno': return op.nom ? `Cambiar el nombre del entreno a «${op.nom}»` : 'Cambiar los datos del entreno';
    case 'borrarEntreno': return 'Eliminar un entreno';
    case 'crearSerie': return `Añadir serie de ${nombreEjercicio(op.exerciciId)} (${kgReps(op.kg, op.reps)})`;
    case 'editarSerie': return `Modificar serie de ${nombreEjercicio(op.exerciciId)} (${kgReps(op.kg, op.reps)})`;
    case 'borrarSerie': return 'Eliminar una serie';
    case 'marcarSerieCompletada': return op.completada ? 'Marcar una serie como hecha' : 'Desmarcar una serie hecha';
    case 'fijarOrdenSeries': return 'Cambiar el orden de las series';
  }
}

/** Motivo legible del fallo guardado en la operación (nunca texto técnico crudo vacío) */
export function motivoConflicto(op: Operacion): string {
  if (op.bloqueadaPor) return 'Depende de otro cambio que no se pudo enviar.';
  return op.lastError?.trim() || 'El servidor no aceptó este cambio.';
}

// ---------- Lectura: refresco desde el servidor ----------

/**
 * Lee del servidor y lo guarda en la instantánea sin pisar la cola. La época se lee ANTES de pedir:
 * si mientras tanto se confirmó algo, la lectura se rechaza (`false`) y habrá que repetirla con la cola inactiva.
 * Si `pedir` falla, el error se propaga (la vista decide si lo muestra: con caché se calla).
 */
export async function refrescarLectura(cola: Pick<ColaOffline, 'epocaActual' | 'aplicarLectura'>, pedir: () => Promise<RespuestaServidor>): Promise<boolean> {
  const epoca = await cola.epocaActual();
  const resp = await pedir();
  return cola.aplicarLectura(resp, epoca);
}

/** Fallo de red o de tiempo (no una respuesta del servidor): las pantallas solo en línea enseñan «Necesita conexión» */
export function esFalloDeRed(e: unknown): boolean {
  const k = (e as { kind?: string } | null)?.kind;
  return k === 'red' || k === 'timeout';
}

export const TEXTO_NECESITA_CONEXION = 'Necesita conexión';

// ---------- Validación previa a encolar (un 400 en la cola acabaría en conflicto) ----------

export function normalizarEdicionEntreno(v: { nom?: string; descripcio?: string | null; puntuacio?: number | null }): { nom?: string; descripcio: string; puntuacio: number } {
  const nom = v.nom?.trim();
  const p = Math.round(Number(v.puntuacio));
  return {
    ...(nom ? { nom } : {}),
    descripcio: v.descripcio ?? '',
    puntuacio: Number.isFinite(p) && p >= 1 && p <= 5 ? p : 3,
  };
}

/** Decide si «Coach» puede abrirse: no con id local, y solo con la cola vacía tras forzar un envío */
export async function coachDisponible(cola: Pick<ColaOffline, 'sync' | 'getEstado' | 'operaciones'> | null, entrenoId: number): Promise<{ ok: boolean; motivo?: string }> {
  if (entrenoId <= 0) return { ok: false, motivo: 'Sincroniza primero: sin conexión' };
  if (!cola) return { ok: true };
  try { await cola.sync(true); } catch { /* el estado dirá si queda algo */ }
  // Solo cuentan las operaciones de ESTE entreno: un conflicto antiguo de otro no debe bloquear el coach
  const ops = (await cola.operaciones()).filter(o => 'entrenoId' in o && o.entrenoId === entrenoId);
  if (ops.some(o => o.state === 'conflict')) return { ok: false, motivo: 'Hay cambios con problemas en este entreno: resuélvelos antes de usar el coach.' };
  if (ops.length > 0) {
    const sinRed = cola.getEstado().status === 'offline' || (typeof navigator !== 'undefined' && navigator.onLine === false);
    return { ok: false, motivo: sinRed ? 'Sincroniza primero: sin conexión' : 'Aún se están enviando cambios; inténtalo en unos segundos.' };
  }
  return { ok: true };
}
