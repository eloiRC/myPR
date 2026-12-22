// Botón «Hecha» de la notificación del descanso (APK): ejecuta las órdenes que guarda el lado nativo por el MISMO camino que
// el botón de la tarjeta (cola offline, háptica, siguiente descanso, aviso de récord) y las confirma para que la notificación
// pase a la serie siguiente. La lógica de decisión es pura (procesarOrden / crearControladorHecha) y se prueba con fakes.
import { watch } from 'vue';
import { avisoDescanso, type AvisoDescanso, type OrdenHechaNativa } from '../native/descanso';
import { haptico } from '../native/haptico';
import { useOffline } from './useOffline';
import { useRestTimer, empujarProxima } from './useRestTimer';
import { detalleEntreno } from '../offline/leer';
import { canonDe } from '../offline/outbox';
import type { ColaOffline } from '../offline/sync';
import { registrarMarca } from '../utils/tiempoSesion';
import { infoTrasHecha, proximaSerie, type ProximaSerie } from '../utils/entreno';

/** Una orden más vieja que esto ya no se ejecuta (otro entreno, otro día): se descarta sin marcar nada. */
export const MAX_EDAD_ORDEN_MS = 12 * 3_600_000;

export type ResultadoOrden = 'hecha' | 'ya-hecha' | 'inexistente' | 'caducada' | 'aplazada';

/** Lo que hace falta para ejecutar órdenes sobre un entreno concreto. */
export interface EjecutorHecha {
  /** false mientras no tenga datos fiables (pantalla cargando): una serie «inexistente» no es concluyente y la orden se aplaza */
  listo?(): boolean;
  /** null si la serie no existe (borrada o de otro entreno) */
  estaHecha(serieId: number): Promise<boolean | null>;
  /** El camino completo de «Hecha» de la tarjeta. Con la última serie no arranca descanso (la notificación va a decir «Entreno completado»). */
  marcar(serieId: number, tsMs?: number): Promise<void>;
  /** La serie próxima en este momento (null = no queda ninguna) */
  proxima(): Promise<ProximaSerie | null>;
}

export interface ConfirmacionHecha {
  serieId: number;
  /** undefined = no tocar la serie próxima vigente (la orden caducó: no dice nada del estado actual) */
  proxima?: ProximaSerie | null;
  completado: boolean;
}

export interface DepsHecha {
  ahora(): number;
  /** Ids locales (negativos) ya resueltos a reales; sin esto se usan tal cual */
  canonizar?(o: OrdenHechaNativa): Promise<OrdenHechaNativa>;
  /** null = todavía no se puede (no hay sesión o cola): la orden se queda pendiente en el nativo */
  ejecutorPara(entrenoId: number): Promise<EjecutorHecha | null>;
  confirmar(c: ConfirmacionHecha): Promise<void>;
}

/**
 * Decide qué hacer con una orden. Idempotente: si la serie ya está hecha no se marca otra vez; si no existe o caducó se
 * descarta. Solo `aplazada` deja la orden en el nativo (no se confirma): se reintentará al abrir/reanudar la app.
 */
export async function procesarOrden(o: OrdenHechaNativa, deps: DepsHecha): Promise<ResultadoOrden> {
  if (o.ts > 0 && deps.ahora() - o.ts > MAX_EDAD_ORDEN_MS) {
    await deps.confirmar({ serieId: o.serieId, completado: false });
    return 'caducada';
  }
  // Se confirma siempre con el id ORIGINAL (es la clave de la orden en el nativo); se ejecuta con los ids ya resueltos
  const c = deps.canonizar ? await deps.canonizar(o) : o;
  const ej = await deps.ejecutorPara(c.entrenoId);
  if (!ej || ej.listo?.() === false) return 'aplazada';
  const hecha = await ej.estaHecha(c.serieId);
  let resultado: ResultadoOrden;
  if (hecha === null) {
    if (ej.listo?.() === false) return 'aplazada';
    resultado = 'inexistente';
  } else if (hecha) resultado = 'ya-hecha';
  else {
    await ej.marcar(c.serieId, o.ts > 0 ? o.ts : undefined); // si falla lanza: la orden no se confirma y se reintentará
    resultado = 'hecha';
  }
  const proxima = await ej.proxima();
  // Solo se anuncia «Entreno completado» si de verdad se ha completado con esta orden (o ya lo estaba) y no por una serie inexistente
  await deps.confirmar({ serieId: o.serieId, proxima, completado: resultado !== 'inexistente' && proxima === null });
  return resultado;
}

/** Procesa órdenes de una en una y nunca dos veces a la vez la misma serie (el evento y el vaciado al reanudar pueden coincidir). */
export function crearControladorHecha(deps: DepsHecha & { ordenes(): Promise<OrdenHechaNativa[]> }) {
  const enCurso = new Map<number, Promise<ResultadoOrden>>();
  let cadena: Promise<unknown> = Promise.resolve();

  const procesar = (o: OrdenHechaNativa): Promise<ResultadoOrden> => {
    const previa = enCurso.get(o.serieId);
    if (previa) return previa;
    // En serie: dos órdenes seguidas (dos series) no marcan a la vez sobre la misma cola
    const p = cadena.then(() => procesarOrden(o, deps)).finally(() => { enCurso.delete(o.serieId); });
    cadena = p.catch(() => {});
    enCurso.set(o.serieId, p);
    return p;
  };

  const vaciar = async (): Promise<ResultadoOrden[]> => {
    const lista = await deps.ordenes();
    const r: ResultadoOrden[] = [];
    for (const o of lista) {
      try { r.push(await procesar(o)); } catch (e) { console.warn('Orden «Hecha» fallida', o.serieId, e); }
    }
    return r;
  };

  return { procesar, vaciar };
}

// ---------- Ejecutores reales ----------

interface EjecutorVista { coincide(entrenoId: number): boolean; ejecutor: EjecutorHecha }
let ejecutorVista: EjecutorVista | null = null;

/** La pantalla del entreno se registra mientras está abierta: la orden pasa por SU función de marcar (misma UI, mismo toast de récord). */
export function registrarEjecutorVista(e: EjecutorVista): () => void {
  ejecutorVista = e;
  return () => { if (ejecutorVista === e) ejecutorVista = null; };
}

/** Sin la pantalla abierta: marca directamente sobre la cola offline (sin aviso de récord: se ve al abrir el entreno). */
export function crearEjecutorCola(cola: ColaOffline, entrenoId: number): EjecutorHecha {
  const restTimer = useRestTimer();
  // Misma regla de «serie próxima» que la pantalla: la primera pendiente tras la recién marcada (y si no hay, la primera pendiente)
  let tras: number | null = null;
  const leer = async () => {
    const [{ vista, mapa }, snap] = await Promise.all([cola.vista(), cola.db.leerSnapshot()]);
    const det = detalleEntreno(vista, entrenoId, mapa);
    const c = canonDe(mapa);
    const ejercicioDe = (id: number) => snap.ejercicios.find(e => e.ExerciciId === id);
    const esHecha = (id: number) => det?.series.find(s => s.SerieId === id)?.Completada === 1;
    const serie = (id: number) => det?.series.find(s => s.SerieId === c.serie(id) || s.SerieId === id);
    return { det, ejercicioDe, esHecha, serie };
  };
  return {
    async estaHecha(serieId) {
      const { serie } = await leer();
      const s = serie(serieId);
      return s ? s.Completada === 1 : null;
    },
    async marcar(serieId, tsMs) {
      const { det, ejercicioDe, esHecha, serie } = await leer();
      const s = serie(serieId);
      if (!det || !s) return;
      haptico.hecha();
      tras = s.SerieId;
      // Hora real de la marca (la de la orden nativa si la hay) para el tiempo total del entreno
      const instanteMs = tsMs ?? Date.now();
      registrarMarca(det.entreno.EntrenoId, Math.floor(instanteMs / 1000));
      const info = infoTrasHecha(det.series, s.SerieId, (id) => id === s.SerieId || esHecha(id), entrenoId, ejercicioDe);
      // Sin descanso tras la última serie: la notificación avisa «Entreno completado»
      if (info.proxima) restTimer.iniciarAuto(s, ejercicioDe(s.ExerciciId), info);
      await cola.encolar({ kind: 'marcarSerieCompletada', serieId: s.SerieId, entrenoId: det.entreno.EntrenoId, completada: true, previa: false, fetaEl: instanteMs });
    },
    async proxima() {
      const { det, ejercicioDe, esHecha } = await leer();
      return det ? proximaSerie(det.series, esHecha, entrenoId, ejercicioDe, tras) : null;
    },
  };
}

/** Dependencias reales: la pantalla del entreno si es la de la orden; si no, la cola offline (si ya hay sesión). */
const depsReales = (aviso: AvisoDescanso, cola: () => ColaOffline | null): DepsHecha & { ordenes(): Promise<OrdenHechaNativa[]> } => ({
  ahora: () => Date.now(),
  ordenes: () => aviso.ordenesHecha(),
  canonizar: async (o) => {
    const c = cola();
    if (!c) return o;
    const k = canonDe(await c.db.leerMapa());
    return { ...o, serieId: k.serie(o.serieId), entrenoId: k.entreno(o.entrenoId) };
  },
  ejecutorPara: async (entrenoId) => {
    if (ejecutorVista?.coincide(entrenoId)) return ejecutorVista.ejecutor;
    const c = cola();
    return c ? crearEjecutorCola(c, entrenoId) : null;
  },
  confirmar: async (c) => {
    // Lo próximo también se recuerda en JS (descansos manuales posteriores) y se confirma al nativo en la misma llamada
    if (c.proxima !== undefined) empujarProxima(c.proxima);
    await aviso.confirmarHecha(c);
  },
});

let quitar: Array<() => void> = [];
let detenerCola: (() => void) | null = null;

/** Conecta (o desconecta con null) las órdenes «Hecha»; los tests inyectan un aviso falso. */
export async function activarHechaNativa(aviso: AvisoDescanso | null, cola: () => ColaOffline | null = () => useOffline().cola.value): Promise<ReturnType<typeof crearControladorHecha> | null> {
  quitar.forEach(q => q());
  quitar = [];
  detenerCola?.();
  detenerCola = null;
  if (!aviso || !aviso.nativo) return null;
  const ctrl = crearControladorHecha(depsReales(aviso, cola));
  const vaciar = () => { void ctrl.vaciar().catch(e => console.warn('Vaciado de órdenes «Hecha»', e)); };
  try {
    quitar.push(await aviso.alHecha((o) => { void ctrl.procesar(o).catch(e => console.warn('Orden «Hecha»', e)); }));
    quitar.push(await aviso.alReanudar(vaciar));
  } catch (e) {
    console.warn('Órdenes «Hecha»: no se pudo suscribir', e);
  }
  // Al haber sesión y cola (arranque en frío con órdenes guardadas, o tras iniciar sesión) se vacía lo pendiente
  detenerCola = watch(() => useOffline().cola.value, (c) => { if (c) vaciar(); }, { immediate: true });
  return ctrl;
}

/** Llamar una vez al montar la app (App.vue). En la web no hace nada. */
export function iniciarHechaNativa(): void {
  if (avisoDescanso.nativo) void activarHechaNativa(avisoDescanso);
}
