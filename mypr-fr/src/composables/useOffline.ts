// Servicio de la capa offline para la interfaz: una sola cola por usuario con sesión, creada tras el login (o al restaurar
// la sesión) y destruida al cerrar sesión. Un 401 NO la destruye: la cola se pausa y se reanuda al volver a entrar como el mismo usuario.
import { computed, ref, shallowRef, watch, type Ref } from 'vue';
import { crearCola, type ColaOffline, type OpcionesCola } from '../offline/sync';
import { pedirPersistencia } from '../offline/db';
import { transporteApi } from '../offline/transporte';
import { disparadoresPorDefecto, disparadorCapacitor, type Disparador } from '../offline/triggers';
import type { EstadoCola, MapaIds } from '../offline/tipos';
import { indicadorDe, type Indicador } from '../offline/glue';
import { esNativo } from '../native';
import { haptico } from '../native/haptico';
import { limpiarUsuarioNativo } from '../native/descanso';
import { apiFetch } from '../services/api';
import { refrescarLectura } from '../offline/glue';

const cola = shallowRef<ColaOffline | null>(null);
const estado = shallowRef<EstadoCola | null>(null);
/** Sube con cada cambio de la cola (estado, ids resueltos, confirmaciones): las vistas lo observan para releer su modelo */
const version = ref(0);

let usuarioActual: string | null = null;
/** Generación: sube al destruir; una creación que termina tarde con otra generación se destruye sola */
let generacion = 0;
/** Tope para abrir IndexedDB: si se cuelga (pestaña vieja que bloquea, WebView), se sigue en modo solo en línea */
export const TOPE_ABRIR_MS = 4000;
/** Sesión sin userId legible: la cola funciona en modo solo en línea */
export const SIN_ID = 'sin-id';
let arrancando: Promise<ColaOffline | null> | null = null;
let quitarSub: (() => void) | null = null;
let quitarIds: (() => void) | null = null;
let pendientesAntes = 0;
/** Para vibrar solo cuando aparece un conflicto o un descarte nuevo, no en cada cambio de estado */
let erroresAntes = 0;
/** Hasta que `iniciar()` termina, el estado cambia por cargar lo ya guardado (conflictos y descartes viejos): no es un error nuevo */
let erroresListo = false;
const oyentesVacia = new Set<() => void>();
const oyentesIds = new Set<(m: MapaIds) => void>();

/** Disparadores propios del APK (import dinámico: en la web no se descarga nada de Capacitor) */
const disparadorCapacitorApp: Disparador = disparar => {
  let quitar: () => void = () => {};
  let cancelado = false;
  import('@capacitor/app').then(({ App }) => {
    if (cancelado) return;
    quitar = disparadorCapacitor(App as any)(disparar);
  }).catch(() => {});
  return () => { cancelado = true; quitar(); };
};

/** `navigator.onLine` no es fiable en el WebView: se escucha también el plugin de red */
const disparadorCapacitorRed: Disparador = disparar => {
  let handle: { remove: () => unknown } | null = null;
  let cancelado = false;
  import('@capacitor/network').then(async ({ Network }) => {
    const h = await Network.addListener('networkStatusChange', s => disparar(!!s.connected));
    if (cancelado) void h.remove(); else handle = h;
  }).catch(() => {});
  return () => { cancelado = true; void handle?.remove(); };
};

export const disparadoresApp = (nativo: boolean = esNativo): Disparador[] =>
  nativo ? [...disparadoresPorDefecto(), disparadorCapacitorApp, disparadorCapacitorRed] : disparadoresPorDefecto();

export interface DepsOffline {
  crear?: (o: OpcionesCola) => Promise<ColaOffline>;
  transporte?: OpcionesCola['transporte'];
  disparadores?: Disparador[];
  persistencia?: () => Promise<unknown>;
  topeMs?: number;
}

function conectar(c: ColaOffline) {
  estado.value = c.getEstado();
  pendientesAntes = c.getEstado().pendingCount;
  erroresAntes = c.getEstado().conflicts.length + c.getEstado().descartadas;
  erroresListo = false;
  quitarSub = c.subscribe(e => {
    estado.value = e;
    version.value++;
    const quedaba = pendientesAntes > 0;
    pendientesAntes = e.pendingCount;
    const errores = e.conflicts.length + e.descartadas;
    if (erroresListo && errores > erroresAntes) haptico.error(); // varios a la vez = un solo aviso (haptico.error limita la frecuencia)
    erroresAntes = errores;
    // La cola se acaba de vaciar: las vistas releen del servidor (banderas PR, orden real…)
    if (quedaba && e.pendingCount === 0 && e.status !== 'sending') for (const cb of [...oyentesVacia]) { try { cb(); } catch (err) { console.warn(err); } }
  });
  quitarIds = c.alResolverIds(m => {
    version.value++;
    for (const cb of [...oyentesIds]) { try { cb(m); } catch (err) { console.warn(err); } }
  });
}

/**
 * Crea (una vez) la cola del usuario o reutiliza la existente. Si es el mismo usuario y estaba en pausa por sesión caducada, la reanuda.
 * Si falla IndexedDB la cola arranca en modo `solo-linea` (la propia cola lo gestiona).
 */
export async function asegurarOffline(userId: string | number | null | undefined, deps: DepsOffline = {}): Promise<ColaOffline | null> {
  if (userId === null || userId === undefined || userId === '') return null;
  const uid = String(userId);
  if (arrancando && usuarioActual === uid) return arrancando;
  if (cola.value && usuarioActual === uid) {
    const e = cola.value.getEstado();
    // Sin esperar: reanudar envía toda la cola y la navegación no puede depender de la red
    if (e.status === 'paused' && e.pausaMotivo === 'auth') void cola.value.reanudar(uid).catch(() => false);
    return cola.value;
  }
  if (usuarioActual !== uid) {
    if (usuarioActual !== null) limpiarUsuarioNativo(); // cambio de usuario sin pasar por logout
    destruirOffline();
  }
  usuarioActual = uid;
  const mi = ++generacion;
  arrancando = (async () => {
    try {
      const opciones: OpcionesCola = { userId: uid, transporte: deps.transporte ?? transporteApi, disparadores: deps.disparadores ?? disparadoresApp() };
      // Nunca una app inservible: si no se puede crear la cola persistente (o tarda demasiado), se cae al modo solo en línea
      const soloLinea = () => crearCola({ ...opciones, abrir: async () => { throw new Error('IndexedDB no disponible'); } });
      let c: ColaOffline;
      if (uid === SIN_ID) c = await soloLinea();
      else {
        try {
          c = await Promise.race([
            (deps.crear ?? crearCola)(opciones),
            new Promise<never>((_, no) => setTimeout(() => no(new Error('Tiempo agotado abriendo IndexedDB')), deps.topeMs ?? TOPE_ABRIR_MS)),
          ]);
        } catch (e) {
          console.warn('[offline] cola persistente no disponible, modo solo-linea', e);
          c = await soloLinea();
        }
      }
      if (mi !== generacion) { c.destruir(); return null; } // se cerró sesión (o cambió el usuario) mientras abría
      cola.value = c;
      conectar(c);
      void (deps.persistencia ?? pedirPersistencia)().catch(() => {});
      // No se espera al primer envío: la navegación no debe depender de la red
      // Catálogos para trabajar sin red (ejercicios y grupos): se guardan en segundo plano nada más entrar
      if (!deps.crear) {
        void refrescarLectura(c, async () => ({ tipo: 'ejercicios' as const, datos: await apiFetch<any[]>('/api/getExercicis', {}) })).catch(() => {});
        void refrescarLectura(c, async () => { const g = await apiFetch<any[]>('/api/getGrupsMusculars', {}); return { tipo: 'grupos' as const, datos: Array.isArray(g) ? g : [] }; }).catch(() => {});
      }
      c.iniciar().catch(e => console.warn('[offline] iniciar', e)).finally(() => {
        // Línea base tras cargar lo guardado: desde aquí, solo lo que aparezca de más hace vibrar
        if (cola.value !== c) return;
        const s = c.getEstado();
        erroresAntes = s.conflicts.length + s.descartadas;
        erroresListo = true;
      });
      return c;
    } catch (e) {
      console.warn('[offline] no se pudo iniciar', e);
      usuarioActual = null;
      return null;
    } finally {
      arrancando = null;
    }
  })();
  return arrancando;
}

/** Cierra la cola (cierre de sesión voluntario o cambio de usuario). NO borra IndexedDB: los cambios sin enviar se conservan. */
export function destruirOffline(): void {
  generacion++;
  quitarSub?.(); quitarIds?.();
  quitarSub = quitarIds = null;
  cola.value?.destruir();
  cola.value = null;
  estado.value = null;
  usuarioActual = null;
  arrancando = null;
  pendientesAntes = 0;
  erroresAntes = 0;
  erroresListo = false;
  version.value++;
}

/** Texto del aviso al cerrar sesión con cambios sin enviar (null = nada que avisar) */
export function avisoDeSalida(e: EstadoCola | null | undefined): string | null {
  const n = (e?.pendingCount ?? 0) + (e?.conflicts.length ?? 0);
  if (n === 0) return null;
  return `Hay ${n} ${n === 1 ? 'cambio sin enviar' : 'cambios sin enviar'}. Si sales, se conservarán en este dispositivo y se enviarán cuando vuelvas a entrar con esta cuenta. ¿Salir ahora?`;
}

/**
 * Antes de cerrar sesión: intenta enviar lo pendiente y, si queda algo, pide confirmación (no se pierde nada: la base se conserva).
 * Devuelve false si el usuario prefiere quedarse.
 */
export async function confirmarSalida(preguntar: (texto: string) => boolean = t => (typeof window !== 'undefined' ? window.confirm(t) : true)): Promise<boolean> {
  const c = cola.value;
  if (!c) return true;
  // Con tope: con mala red el botón no se queda esperando; lo que no salga se conserva y se avisa
  try { await Promise.race([c.sync(true), new Promise(r => setTimeout(r, 5000))]); } catch { /* sin red: se avisa abajo */ }
  const aviso = avisoDeSalida(c.getEstado());
  return aviso ? preguntar(aviso) : true;
}

// Indicador que se muestra: un envío normal con red (marcar una serie y que se confirme en un segundo) no debe asomar ni mover
// la pantalla; solo se enseña «Sincronizando…» / «N sin enviar» si con conexión tarda más de ESPERA_INDICADOR_MS.
// Sin conexión, conflictos, pausa y avisos salen al instante.
export const ESPERA_INDICADOR_MS = 5000;
/**
 * Indicador diferido: sigue a `fuente` pero un estado transitorio (sincronizando / pendientes con red) solo se enseña si dura
 * más de `esperaMs`. La espera NO se reinicia con cada cambio de la cola mientras el estado siga siendo transitorio (si no,
 * con una cola que emite a menudo no asomaría nunca). `sinRed` dice si la cola está sin conexión (se enseña al instante).
 */
export function crearIndicadorDiferido(fuente: Ref<Indicador>, sinRed: () => boolean, esperaMs: number = ESPERA_INDICADOR_MS): Ref<Indicador> {
  const visible = ref<Indicador>(fuente.value);
  let temporizador: ReturnType<typeof setTimeout> | null = null;
  const parar = () => { if (temporizador) { clearTimeout(temporizador); temporizador = null; } };
  watch(fuente, (nuevo) => {
    const transitorio = (nuevo.tipo === 'sincronizando' || nuevo.tipo === 'pendiente') && nuevo.conflictos === 0 && !sinRed();
    if (!transitorio) { parar(); visible.value = nuevo; return; }
    // Si ya se veía un estado visible lo actualiza (el texto cambia), si no espera
    if (visible.value.tipo !== 'oculto') { parar(); visible.value = nuevo; return; }
    // Los avisos secundarios (sin guardado offline, descartes) no esperan
    if (visible.value.soloLinea !== nuevo.soloLinea || visible.value.descartadas !== nuevo.descartadas) {
      visible.value = { ...visible.value, soloLinea: nuevo.soloLinea, descartadas: nuevo.descartadas };
    }
    if (temporizador) return; // ya hay una espera en marcha: no se reinicia
    temporizador = setTimeout(() => { temporizador = null; visible.value = fuente.value; }, esperaMs);
  });
  return visible;
}

const indicadorBruto = computed(() => indicadorDe(estado.value));
const indicadorVisible = crearIndicadorDiferido(indicadorBruto, () => estado.value?.status === 'offline');

export function colaRequerida(): ColaOffline {
  if (!cola.value) throw new Error('La capa offline no está iniciada.');
  return cola.value;
}

export function useOffline() {
  return {
    cola,
    estado,
    version,
    modo: computed(() => cola.value?.modo ?? estado.value?.modo ?? 'solo-linea'),
    pendientes: computed(() => estado.value?.pendingCount ?? 0),
    conflictos: computed(() => estado.value?.conflicts ?? []),
    indicador: indicadorVisible,
    /** Se llama cuando la cola pasa a estar vacía; devuelve la función que lo quita */
    alVaciarse(cb: () => void) { oyentesVacia.add(cb); return () => { oyentesVacia.delete(cb); }; },
    alResolverIds(cb: (m: MapaIds) => void) { oyentesIds.add(cb); return () => { oyentesIds.delete(cb); }; },
  };
}

/** Pruebas: limpia el singleton */
export function _reiniciarOffline(): void {
  destruirOffline();
  oyentesVacia.clear();
  oyentesIds.clear();
}
