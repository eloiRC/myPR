import { ref, computed, watch } from 'vue';
import { apiFetch } from '../services/api';
import { guardarAjustesTemporizador } from '../services/datos';
import {
  avisoDescanso, alLimpiarUsuario, sonidoDesdeAlmacen, esSonidoDescanso, SONIDO_POR_DEFECTO, type SonidoDescanso, type AvisoDescanso, type EstadoNativo, type PermisosDescanso,
} from '../native/descanso';
import type { ProximaSerie } from '../utils/entreno';

// ---------- Lógica pura (testeable, sin dependencias de Vue ni del DOM) ----------

export const PASO_AJUSTE_SEG = 15;
export const DURACIONES_PRESET = [60, 90, 120, 180];
export const DURACION_MIN_SEG = 15; // mismo rango que el servidor (15-900 s)
export const DURACION_MAX_SEG = 900;
export const DURACION_DEFECTO_SEG = 90;

export interface EstadoTemporizador {
  /** Duración total (ms), para calcular el progreso */
  totalMs: number;
  /** Marca de tiempo objetivo (Date.now) mientras corre; null si está en pausa */
  finMs: number | null;
  /** Tiempo restante congelado mientras está en pausa; null si corre */
  pausadoMs: number | null;
}

export const clampDuracionSeg = (seg: number): number => {
  if (!Number.isFinite(seg)) return DURACION_DEFECTO_SEG;
  return Math.min(DURACION_MAX_SEG, Math.max(DURACION_MIN_SEG, Math.round(seg)));
};

export const iniciarEstado = (segundos: number, now: number): EstadoTemporizador => {
  const totalMs = clampDuracionSeg(segundos) * 1000;
  return { totalMs, finMs: now + totalMs, pausadoMs: null };
};

/** Milisegundos restantes a partir del timestamp objetivo; nunca negativo */
export const restanteMs = (e: EstadoTemporizador, now: number): number => {
  if (e.pausadoMs !== null) return Math.max(0, e.pausadoMs);
  if (e.finMs === null) return 0;
  return Math.max(0, e.finMs - now);
};

export const estaPausado = (e: EstadoTemporizador): boolean => e.pausadoMs !== null;

export const pausarEstado = (e: EstadoTemporizador, now: number): EstadoTemporizador => {
  if (estaPausado(e)) return e;
  return { ...e, finMs: null, pausadoMs: restanteMs(e, now) };
};

export const reanudarEstado = (e: EstadoTemporizador, now: number): EstadoTemporizador => {
  if (!estaPausado(e)) return e;
  return { ...e, finMs: now + (e.pausadoMs as number), pausadoMs: null };
};

/** Suma (o resta) milisegundos al tiempo restante; se recorta en 0 */
export const ajustarEstado = (e: EstadoTemporizador, deltaMs: number, now: number): EstadoTemporizador => {
  const nuevo = Math.max(0, restanteMs(e, now) + deltaMs);
  const totalMs = Math.max(e.totalMs, nuevo);
  return estaPausado(e)
    ? { totalMs, finMs: null, pausadoMs: nuevo }
    : { totalMs, finMs: now + nuevo, pausadoMs: null };
};

/** Progreso 0..1 (0 = recién iniciado, 1 = terminado) */
export const progresoEstado = (e: EstadoTemporizador, now: number): number => {
  if (e.totalMs <= 0) return 1;
  return Math.min(1, Math.max(0, 1 - restanteMs(e, now) / e.totalMs));
};

export const formatearMmSs = (ms: number): string => {
  const total = Math.ceil(Math.max(0, ms) / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

// ---------- Resolución del descanso (jerarquía de 3 niveles) ----------

/** Un descanso válido en la BD/API: entero finito dentro del rango; cualquier otra cosa se ignora */
const descansoValido = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= DURACION_MIN_SEG && v <= DURACION_MAX_SEG;

/** Valor aceptable para el descanso de una serie o ejercicio: null (heredar), 0 (sin descanso) o 15-900 s */
export const descansoAceptable = (v: number | null): boolean => v === null || v === 0 || descansoValido(v);

/** Texto corto para mostrar un descanso fijado: 0 = sin descanso */
export const textoDescanso = (seg: number): string => (seg === 0 ? 'sin descanso' : formatearMmSs(seg * 1000));

/**
 * Descanso (s) a usar al marcar una serie como hecha:
 * 1) el propio de la serie, 2) el por defecto del ejercicio, 3) el global del usuario.
 * En serie y ejercicio: null/ausente = heredar del siguiente nivel; 0 = sin descanso.
 * Devuelve null cuando no hay que arrancar el temporizador.
 */
export const resolverDescanso = (
  serie: { DescansoSeg?: number | null } | null | undefined,
  ejercicio: { DescansoSeg?: number | null } | null | undefined,
  ajustes: { duracionSeg: number },
): number | null => {
  for (const nivel of [serie?.DescansoSeg, ejercicio?.DescansoSeg]) {
    if (nivel === 0) return null;
    if (descansoValido(nivel)) return nivel;
  }
  return clampDuracionSeg(ajustes.duracionSeg);
};

// ---------- Ajustes: servidor (fuente de verdad) + caché local ----------

export interface AjustesTemporizador {
  habilitado: boolean;
  duracionSeg: number;
  autoIniciar: boolean;
}

export const AJUSTES_DEFECTO: AjustesTemporizador = {
  habilitado: false,
  duracionSeg: DURACION_DEFECTO_SEG,
  autoIniciar: true,
};

/** Forma de /api/getUser y /api/updateRestTimer */
export interface AjustesServidor {
  RestTimerEnabled?: number | boolean | null;
  RestTimerDefaultSec?: number | null;
  RestTimerAutoStart?: number | boolean | null;
}

/** Cuerpo parcial de /api/updateRestTimer */
export interface CambioServidor {
  enabled?: boolean;
  defaultSec?: number;
  autoStart?: boolean;
}

export const desdeServidor = (u: AjustesServidor | null | undefined): AjustesTemporizador => ({
  habilitado: Boolean(u?.RestTimerEnabled),
  duracionSeg: clampDuracionSeg(Number(u?.RestTimerDefaultSec ?? DURACION_DEFECTO_SEG)),
  autoIniciar: u?.RestTimerAutoStart === undefined || u?.RestTimerAutoStart === null ? true : Boolean(u.RestTimerAutoStart),
});

export const haciaServidor = (a: AjustesTemporizador): Required<CambioServidor> => ({
  enabled: a.habilitado,
  defaultSec: clampDuracionSeg(a.duracionSeg),
  autoStart: a.autoIniciar,
});

export const sonDefecto = (a: AjustesTemporizador): boolean =>
  a.habilitado === AJUSTES_DEFECTO.habilitado
  && a.duracionSeg === AJUSTES_DEFECTO.duracionSeg
  && a.autoIniciar === AJUSTES_DEFECTO.autoIniciar;

/**
 * Migración única: si el servidor aún tiene los valores por defecto y este dispositivo
 * guardaba ajustes propios (distintos del defecto), se suben una sola vez.
 */
export const debeMigrarLocales = (
  servidor: AjustesTemporizador,
  local: AjustesTemporizador | null,
  yaMigrado: boolean,
): boolean => !yaMigrado && local !== null && sonDefecto(servidor) && !sonDefecto(local);

const CLAVE_AJUSTES = 'mypr_rest_timer_settings';
const CLAVE_MIGRADO = 'mypr_rest_timer_migrated';
const CLAVE_PENDIENTE = 'mypr_rest_timer_pending';

/** Lee la caché local; null si no hay nada guardado */
export const leerCache = (): AjustesTemporizador | null => {
  try {
    const raw = localStorage.getItem(CLAVE_AJUSTES);
    if (!raw) return null;
    const p = JSON.parse(raw);
    return {
      habilitado: p?.habilitado === true,
      duracionSeg: clampDuracionSeg(Number(p?.duracionSeg ?? DURACION_DEFECTO_SEG)),
      autoIniciar: p?.autoIniciar !== false,
    };
  } catch {
    return null;
  }
};

export const leerAjustes = (): AjustesTemporizador => leerCache() ?? { ...AJUSTES_DEFECTO };

const guardarCache = (a: AjustesTemporizador) => {
  try { localStorage.setItem(CLAVE_AJUSTES, JSON.stringify(a)); } catch { /* sin almacenamiento: solo vale en esta sesión */ }
};

const leerPendiente = (): CambioServidor | null => {
  try {
    const raw = localStorage.getItem(CLAVE_PENDIENTE);
    return raw ? (JSON.parse(raw) as CambioServidor) : null;
  } catch {
    return null;
  }
};
const guardarPendiente = (c: CambioServidor | null) => {
  try {
    if (c && Object.keys(c).length) localStorage.setItem(CLAVE_PENDIENTE, JSON.stringify(c));
    else localStorage.removeItem(CLAVE_PENDIENTE);
  } catch { /* ignorado */ }
};
const marcarMigrado = () => { try { localStorage.setItem(CLAVE_MIGRADO, '1'); } catch { /* ignorado */ } };
const yaMigrado = () => { try { return localStorage.getItem(CLAVE_MIGRADO) === '1'; } catch { return false; } };

/** Dependencias de red inyectables (los tests usan versiones falsas) */
export interface DepsSync {
  leerUsuario: () => Promise<AjustesServidor>;
  guardar: (cambio: CambioServidor) => Promise<AjustesServidor>;
}

/**
 * Sincroniza al arrancar: empuja cambios pendientes (hechos sin conexión), migra los ajustes
 * locales antiguos una sola vez y, si no, adopta lo que diga el servidor.
 * Devuelve los ajustes que deben quedar activos.
 */
export const sincronizarAjustes = async (deps: DepsSync): Promise<AjustesTemporizador> => {
  const pendiente = leerPendiente();
  if (pendiente) {
    const r = await deps.guardar(pendiente);
    guardarPendiente(null);
    marcarMigrado();
    return desdeServidor(r);
  }
  const servidor = desdeServidor(await deps.leerUsuario());
  const local = leerCache();
  if (debeMigrarLocales(servidor, local, yaMigrado())) {
    const r = await deps.guardar(haciaServidor(local as AjustesTemporizador));
    marcarMigrado();
    return desdeServidor(r);
  }
  marcarMigrado();
  return servidor;
};

// ---------- Temporizador en marcha: persistencia ----------

const CLAVE_ESTADO = 'mypr_rest_timer_estado';
/** Un descanso terminado hace más de esto ya no tiene sentido restaurarlo */
export const GRACIA_RESTAURAR_MS = 10_000;

/** Estado válido a partir de lo guardado; null si es inválido o ya terminó hace tiempo */
export const estadoVigente = (raw: unknown, now: number): EstadoTemporizador | null => {
  const e = raw as Partial<EstadoTemporizador> | null;
  if (!e || typeof e !== 'object') return null;
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  if (!num(e.totalMs) || e.totalMs <= 0) return null;
  if (num(e.pausadoMs) && e.finMs === null) return { totalMs: e.totalMs, finMs: null, pausadoMs: Math.max(0, e.pausadoMs) };
  if (num(e.finMs) && e.pausadoMs === null && now - e.finMs <= GRACIA_RESTAURAR_MS) {
    return { totalMs: e.totalMs, finMs: e.finMs, pausadoMs: null };
  }
  return null;
};

function leerEstadoGuardado(now: number): EstadoTemporizador | null {
  try {
    const raw = localStorage.getItem(CLAVE_ESTADO);
    return raw ? estadoVigente(JSON.parse(raw), now) : null;
  } catch {
    return null;
  }
}
function guardarEstado(e: EstadoTemporizador | null) {
  try {
    if (e) localStorage.setItem(CLAVE_ESTADO, JSON.stringify(e));
    else localStorage.removeItem(CLAVE_ESTADO);
  } catch { /* sin almacenamiento: solo vale en esta sesión */ }
}

// ---------- Temporizador nativo (APK): comandos y sincronización ----------

export type ComandoNativo =
  | { tipo: 'iniciar'; finMs: number; totalMs: number }
  | { tipo: 'pausar'; restanteMs: number }
  | { tipo: 'reanudar'; finMs: number }
  | { tipo: 'ajustar'; deltaMs: number }
  | { tipo: 'cerrar' };

/**
 * Qué hay que decirle al lado nativo para pasar de `prev` (lo último que sabe) a `next`.
 * `reinicio`: el usuario arrancó un descanso nuevo (aunque hubiera otro en marcha).
 */
export const comandosNativos = (
  prev: EstadoTemporizador | null,
  next: EstadoTemporizador | null,
  reinicio: boolean,
  now: number,
): ComandoNativo[] => {
  if (!next) return prev ? [{ tipo: 'cerrar' }] : [];
  if (!prev || reinicio) {
    if (estaPausado(next)) {
      const resto = restanteMs(next, now);
      return [
        { tipo: 'iniciar', finMs: now + resto, totalMs: next.totalMs },
        { tipo: 'pausar', restanteMs: resto },
      ];
    }
    return [{ tipo: 'iniciar', finMs: next.finMs as number, totalMs: next.totalMs }];
  }
  if (estaPausado(prev) !== estaPausado(next)) {
    return estaPausado(next)
      ? [{ tipo: 'pausar', restanteMs: next.pausadoMs as number }]
      : [{ tipo: 'reanudar', finMs: next.finMs as number }];
  }
  const delta = estaPausado(next)
    ? (next.pausadoMs as number) - (prev.pausadoMs as number)
    : (next.finMs as number) - (prev.finMs as number);
  return delta !== 0 ? [{ tipo: 'ajustar', deltaMs: delta }] : [];
};

/** Estado del temporizador a partir del nativo; null si no hay ninguno activo */
export const estadoDesdeNativo = (n: EstadoNativo): EstadoTemporizador | null => {
  if (!n.activo || !(n.totalMs > 0)) return null;
  if (typeof n.pausadoMs === 'number') return { totalMs: n.totalMs, finMs: null, pausadoMs: n.pausadoMs };
  if (typeof n.finMs === 'number') return { totalMs: n.totalMs, finMs: n.finMs, pausadoMs: null };
  return null;
};

const igualEstado = (a: EstadoTemporizador | null, b: EstadoTemporizador | null): boolean =>
  a === b || (!!a && !!b && a.totalMs === b.totalMs && a.finMs === b.finMs && a.pausadoMs === b.pausadoMs);

// ---------- Estado compartido ----------

const inicial = leerAjustes(); // arranque instantáneo / sin conexión
const habilitado = ref(inicial.habilitado);
const duracionSeg = ref(inicial.duracionSeg);
const autoIniciar = ref(inicial.autoIniciar);
/** Último error al hablar con el servidor (se muestra en Ajustes); '' = ninguno */
const errorGuardado = ref('');
const sincronizando = ref(false);

const aplicar = (a: AjustesTemporizador) => {
  habilitado.value = a.habilitado;
  duracionSeg.value = a.duracionSeg;
  autoIniciar.value = a.autoIniciar;
  if (!a.habilitado) estado.value = null;
  guardarCache(a);
};
const actuales = (): AjustesTemporizador => ({
  habilitado: habilitado.value, duracionSeg: duracionSeg.value, autoIniciar: autoIniciar.value,
});

// ---------- Estado compartido del temporizador en marcha ----------

/** null = no hay temporizador visible. Se guarda en el dispositivo: recargar la página no lo reinicia. */
const estado = ref<EstadoTemporizador | null>(leerEstadoGuardado(Date.now()));
watch(estado, (e) => guardarEstado(e), { deep: true });
/** Se incrementa en cada inicio/reinicio (distingue de los ajustes ±15 s) */
const ciclo = ref(0);

// Aviso del fin en nativo: «aviso del descanso» (notificación y alarma) vive en el plugin Kotlin.
// Solo local (no va al servidor). `mypr_rest_timer_alarma` es la clave antigua (boolean '1'/'0'): se migra al leer.
const CLAVE_SONIDO = 'mypr_rest_timer_sonido';
const CLAVE_ALARMA_LEGADO = 'mypr_rest_timer_alarma';
const leerSonido = (): SonidoDescanso => {
  try { return sonidoDesdeAlmacen(localStorage.getItem(CLAVE_SONIDO), localStorage.getItem(CLAVE_ALARMA_LEGADO)); } catch { return SONIDO_POR_DEFECTO; }
};
/** Sonido del aviso de fin (alarma, notificación o tap). Por defecto alarma. */
const sonido = ref<SonidoDescanso>(leerSonido());

let aviso: AvisoDescanso | null = null;
/** Lo último que sabe el lado nativo (se actualiza al enviar y al recibir): evita ecos */
let ultimoNativo: EstadoTemporizador | null = null;
let cicloNativo = ciclo.value;
/** false si el plugin falló al iniciar: entonces no se cierra el temporizador web por «no hay nada nativo» */
let nativoVivo = true;
/** `proxima`: undefined = usar la última conocida; null = ya no queda ninguna serie */
export interface InfoInicio { ejercicio?: string; siguiente?: string; proxima?: ProximaSerie | null }
let infoInicio: InfoInicio = {};

// Serie que toca a continuación (la del botón «Hecha» de la notificación): la empuja la pantalla del entreno cada vez que cambia
/** Una serie próxima conocida hace más que esto ya no es fiable (otro entreno, otro día): no se usa al arrancar un descanso manual */
export const PROXIMA_VIGENTE_MS = 3 * 3600_000;
let ultimaProxima: { p: ProximaSerie | null; ts: number } | null = null;
/** Lo último enviado al nativo (JSON): evita repetir la misma serie */
let proximaEnviada: string | null = null;
/** Entreno al que pertenece la serie próxima del descanso en marcha: solo él puede cambiarla (abrir otro entreno no la pisa) */
let entrenoDuenio: number | null = null;
/** Último entreno que empujó una serie próxima (vale PROXIMA_VIGENTE_MS): sin descanso, solo él y el de hoy pueden cambiarla */
let ultimoDuenio: { id: number; ts: number } | null = null;

// Cierre de sesión o cambio de usuario: nada de lo recordado vale para el siguiente
alLimpiarUsuario(() => { ultimaProxima = null; proximaEnviada = null; entrenoDuenio = null; ultimoDuenio = null; });

const proximaParaInicio = (ahora = Date.now()): ProximaSerie | null => {
  if (infoInicio.proxima !== undefined) return infoInicio.proxima;
  return ultimaProxima && ahora - ultimaProxima.ts <= PROXIMA_VIGENTE_MS ? ultimaProxima.p : null;
};
/** El fin nativo puede adelantarse un poco al reloj de la UI */
const TOLERANCIA_FIN_MS = 2500;
let quitarOyentes: Array<() => void> = [];

/** false si el usuario denegó las notificaciones o silenció el canal del aviso de fin (se muestra un aviso en Perfil) */
const notificacionesOk = ref(true);
const aplicarPermisos = (p: PermisosDescanso | null) => {
  if (p) notificacionesOk.value = p.notificacionesActivas && p.finCanalActivo;
};
const refrescarPermisos = async (a: AvisoDescanso) => {
  try { aplicarPermisos(await a.permisos()); } catch (e) { avisarFallo('permisos', e); }
};

/**
 * true solo si el lado nativo avisará de verdad del fin (plugin vivo y notificaciones permitidas):
 * entonces la capa web no pita ni vibra. Si no, la web mantiene su propio pitido y vibración.
 */
export const avisoNativoActivo = (): boolean => aviso !== null && nativoVivo && notificacionesOk.value;

/** Cuánto se deja el aviso de fin en la bandeja cuando la app está a la vista (el banner se ve y el tono suena) */
export const QUITAR_FIN_VISIBLE_MS = 15_000;
let tQuitarFin: ReturnType<typeof setTimeout> | null = null;
const cancelarQuitarFin = () => { if (tQuitarFin) { clearTimeout(tQuitarFin); tQuitarFin = null; } };

/** El usuario cierra la UI tras el fin sin tocar nada (autocierre): no cancela la alarma ni el aviso nativo. */
const ocultarTrasFin = () => {
  ultimoNativo = null; // el observador no enviará `cerrar`
  estado.value = null;
  // Con la app a la vista el aviso de fin (banner + sonido) se deja unos segundos y se retira solo, para que no quede colgado
  // hablando de una serie ya hecha. Un nuevo descanso o cerrar lo cancelan/retiran antes. Con la app oculta se queda (5 min).
  cancelarQuitarFin();
  const visible = typeof document === 'undefined' || document.visibilityState !== 'hidden';
  if (aviso && visible) {
    tQuitarFin = setTimeout(() => {
      tQuitarFin = null;
      aviso?.quitarAvisoFin().catch((e) => avisarFallo('quitarAvisoFin', e));
    }, QUITAR_FIN_VISIBLE_MS);
  }
};

/** Pide el permiso de notificaciones (o abre los ajustes si ya no se puede preguntar) y refresca el estado */
export const solicitarPermisosNativos = async (): Promise<void> => {
  const a = aviso;
  if (!a) return;
  try { aplicarPermisos(await a.solicitarPermisos()); } catch (e) { avisarFallo('solicitarPermisos', e); }
};

const avisarFallo = (accion: string, e: unknown) => {
  console.warn(`Descanso nativo: falló ${accion}`, e);
};

const ejecutarComando = async (a: AvisoDescanso, c: ComandoNativo) => {
  switch (c.tipo) {
    case 'iniciar': {
      const proxima = proximaParaInicio();
      proximaEnviada = JSON.stringify(proxima);
      entrenoDuenio = proxima ? proxima.entrenoId : null;
      return a.iniciar({
        finMs: c.finMs,
        totalMs: c.totalMs,
        ejercicio: proxima?.ejercicio ?? infoInicio.ejercicio,
        siguiente: infoInicio.siguiente,
        proxima,
        sonido: sonido.value,
      }).then(aplicarPermisos);
    }
    case 'pausar': return a.pausar({ restanteMs: c.restanteMs });
    case 'reanudar': return a.reanudar({ finMs: c.finMs });
    case 'ajustar': return a.ajustar({ deltaMs: c.deltaMs });
    case 'cerrar': proximaEnviada = null; entrenoDuenio = null; return a.cerrar();
  }
};

/**
 * Empuja al nativo la serie que toca a continuación (null = no queda ninguna). Llamar cada vez que cambie: serie marcada,
 * desmarcada o editada, otro entreno. Se recuerda para los descansos que se arranquen a mano y no se repite si no cambió.
 */
export const empujarProxima = (
  p: ProximaSerie | null,
  entrenoId: number | undefined = p?.entrenoId,
  /** false = entreno de otro día abierto (para consultar o corregir): solo cuenta si es el dueño actual */
  esHoy = true,
  /** true = JS sabe que se acaba de completar el entreno (el widget dice «Entreno completado») */
  completado = false,
): void => {
  // Con un descanso en marcha solo empuja el entreno dueño de su serie próxima (otro abierto para consultar no la pisa ni la borra)
  if (entrenoId !== undefined && entrenoDuenio !== null && estado.value !== null && entrenoId !== entrenoDuenio) return;
  // Sin descanso (el widget vive entre series): un entreno antiguo tampoco pisa ni borra la serie próxima de hoy
  if (!esHoy && entrenoId !== undefined) {
    const dueno = entrenoDuenio ?? (ultimoDuenio && Date.now() - ultimoDuenio.ts <= PROXIMA_VIGENTE_MS ? ultimoDuenio.id : null);
    if (dueno === null || entrenoId !== dueno) return;
  }
  if (p) ultimoDuenio = { id: p.entrenoId, ts: Date.now() };
  ultimaProxima = { p, ts: Date.now() };
  const a = aviso;
  if (!a || !nativoVivo) return;
  const clave = JSON.stringify(p) + (completado ? '#completado' : '');
  if (clave === proximaEnviada) return;
  proximaEnviada = clave;
  a.actualizarProxima(p, completado).catch((e) => avisarFallo('actualizarProxima', e));
};

/** Refleja en la UI un estado nativo (lectura o evento `cambio`); la parte nativa manda mientras corre */
const aplicarNativo = (n: EstadoNativo) => {
  const nuevo = estadoDesdeNativo(n);
  const local = estado.value;
  if (nuevo) {
    nativoVivo = true;
    ultimoNativo = nuevo;
    if (!igualEstado(local, nuevo)) estado.value = nuevo;
    return;
  }
  // Nada activo en nativo: se cerró desde la notificación, o ya sonó el fin
  if (!local || !nativoVivo) return;
  // Ya terminó (nativo ya sonó el fin y limpió su estado): la UI lo remata sola. Nativo ya no tiene nada,
  // así que el cierre posterior de la UI no debe enviarle `cerrar` (retiraría el aviso de fin).
  if (local.finMs !== null && local.finMs <= Date.now() + TOLERANCIA_FIN_MS) {
    ultimoNativo = null;
    return;
  }
  ultimoNativo = null;
  estado.value = null;
};

export const sincronizarDesdeNativo = async (): Promise<void> => {
  const a = aviso;
  if (!a) return;
  try { aplicarNativo(await a.estado()); } catch (e) { avisarFallo('estado', e); }
  await refrescarPermisos(a); // p. ej. el usuario volvió de los ajustes tras activar las notificaciones
};

/** Conecta (o desconecta con null) el aviso nativo; los tests inyectan uno falso */
export const activarAvisoNativo = async (a: AvisoDescanso | null): Promise<void> => {
  quitarOyentes.forEach((q) => q());
  quitarOyentes = [];
  aviso = a && a.nativo ? a : null;
  ultimoNativo = null;
  proximaEnviada = null;
  entrenoDuenio = null;
  ultimoDuenio = null;
  nativoVivo = true;
  notificacionesOk.value = true;
  cicloNativo = ciclo.value;
  if (!aviso) return;
  const activo = aviso;
  try {
    quitarOyentes.push(await activo.alCambiar(aplicarNativo));
    quitarOyentes.push(await activo.alReanudar(() => { void sincronizarDesdeNativo(); }));
  } catch (e) {
    avisarFallo('suscripción', e);
  }
  await sincronizarDesdeNativo();
};

// UN solo observador del estado hacia el lado nativo (la UI y los ajustes ±15 s solo tocan `estado`)
watch([estado, ciclo], ([e, c]) => {
  const a = aviso;
  if (!a) return;
  const reinicio = c !== cicloNativo;
  cicloNativo = c;
  const cmds = comandosNativos(ultimoNativo, e, reinicio, Date.now());
  ultimoNativo = e ? { ...e } : null;
  for (const cmd of cmds) {
    ejecutarComando(a, cmd).catch((err) => {
      if (cmd.tipo === 'iniciar') nativoVivo = false;
      avisarFallo(cmd.tipo, err);
    });
  }
}, { deep: true });

const depsReales: DepsSync = {
  leerUsuario: () => apiFetch<AjustesServidor>('/api/getUser', {}),
  guardar: (cambio) => guardarAjustesTemporizador<AjustesServidor>(cambio),
};

export function useRestTimer() {
  /** Guarda un cambio parcial: aplica ya (caché local) y lo envía al servidor */
  const guardarCambio = async (local: Partial<AjustesTemporizador>, cambio: CambioServidor) => {
    aplicar({ ...actuales(), ...local });
    errorGuardado.value = '';
    try {
      await depsReales.guardar(cambio);
      guardarPendiente(null);
      marcarMigrado();
    } catch (e: any) {
      // Sin conexión o error: el valor sigue activo en este dispositivo y se reintenta al sincronizar
      guardarPendiente({ ...(leerPendiente() ?? {}), ...cambio });
      errorGuardado.value = e?.message ? `No se pudo guardar en el servidor: ${e.message}` : 'No se pudo guardar en el servidor.';
    }
  };

  const setHabilitado = (v: boolean) => guardarCambio({ habilitado: v }, { enabled: v });
  const setDuracion = (seg: number) => {
    const s = clampDuracionSeg(seg);
    return guardarCambio({ duracionSeg: s }, { defaultSec: s });
  };
  const setAutoIniciar = (v: boolean) => guardarCambio({ autoIniciar: v }, { autoStart: v });

  /** Carga los ajustes del servidor (llamar tras iniciar sesión / al abrir la app) */
  const cargarDesdeServidor = async () => {
    if (sincronizando.value) return;
    sincronizando.value = true;
    try {
      aplicar(await sincronizarAjustes(depsReales));
      errorGuardado.value = '';
    } catch {
      // Sin conexión: nos quedamos con la caché local
    } finally {
      sincronizando.value = false;
    }
  };

  /** Inicia o reinicia con la duración por defecto (o la indicada) */
  const iniciar = (seg?: number, info?: InfoInicio) => {
    if (!habilitado.value) return;
    infoInicio = info ?? {};
    cancelarQuitarFin();
    estado.value = iniciarEstado(seg ?? duracionSeg.value, Date.now());
    ciclo.value++;
  };
  /**
   * Llamar al marcar una serie como hecha: respeta el ajuste de auto-inicio y resuelve
   * la duración (serie > ejercicio > global).
   */
  const iniciarAuto = (
    serie?: { DescansoSeg?: number | null } | null,
    ejercicio?: { DescansoSeg?: number | null } | null,
    info?: InfoInicio,
  ) => {
    if (!habilitado.value || !autoIniciar.value) return;
    const seg = resolverDescanso(serie, ejercicio, { duracionSeg: duracionSeg.value });
    if (seg !== null) iniciar(seg, info); // 0 = serie o ejercicio sin descanso: no se arranca
  };
  /** El usuario cierra el descanso (botón o celda): en nativo quita todo, incluido el aviso de fin */
  const cerrar = () => {
    // Si nativo aún tiene el descanso, el observador le enviará `cerrar` (que ya quita el aviso de fin)
    cancelarQuitarFin();
    const nativoYaSinEstado = ultimoNativo === null;
    estado.value = null;
    if (aviso && nativoYaSinEstado) aviso.quitarAvisoFin().catch((e) => avisarFallo('quitarAvisoFin', e));
  };
  const setSonido = (v: SonidoDescanso) => {
    if (!esSonidoDescanso(v)) return;
    sonido.value = v;
    try {
      localStorage.setItem(CLAVE_SONIDO, v);
      localStorage.removeItem(CLAVE_ALARMA_LEGADO);
    } catch { /* solo vale en esta sesión */ }
    // El nativo guarda el sonido al momento (un descanso en curso avisa con el nuevo) y devuelve el estado del canal elegido
    const a = aviso;
    if (a) a.guardarSonido(v).then(aplicarPermisos).catch((e) => avisarFallo('guardarSonido', e));
  };

  return {
    habilitado: computed(() => habilitado.value),
    duracionSeg: computed(() => duracionSeg.value),
    autoIniciar: computed(() => autoIniciar.value),
    sonido: computed(() => sonido.value),
    errorGuardado: computed(() => errorGuardado.value),
    notificacionesOk: computed(() => notificacionesOk.value),
    solicitarPermisosNativos,
    estado,
    ciclo,
    setHabilitado,
    setDuracion,
    setAutoIniciar,
    setSonido,
    cargarDesdeServidor,
    iniciar,
    iniciarAuto,
    cerrar,
    ocultarTrasFin,
  };
}

// En el APK el plugin nativo se conecta al cargar el módulo; en la web `avisoDescanso` es un no-op
if (avisoDescanso.nativo) void activarAvisoNativo(avisoDescanso);
