import { computed, getCurrentInstance, onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue';
import { pedirEstadisticas, pedirRecords } from '../services/estadisticas';
import { desplazamientoLocalMin } from '../utils/constancia';
import { claveRango, fechaLocal, rangoDeSeleccion, type SeleccionRango } from '../utils/rango';
import {
  copiasGuardadas, normalizarEstadisticas, esRespuestaRecords, guardarCopia, leerCopia, peticionDeRango, seleccionDeClave,
  type RecordSiempre, type RespEstadisticas,
} from '../utils/estadisticas';
import { useOffline } from './useOffline';
import { esFalloDeRed } from '../offline/glue';

export const MENSAJE_ERROR_ESTADISTICAS = 'No se pudieron cargar las estadísticas. Revisa la conexión e inténtalo de nuevo.';
export const MENSAJE_NO_DISPONIBLE = 'Las estadísticas estarán disponibles en breve.';
export const MENSAJE_SIN_COPIA = 'Necesita conexión para ver estas fechas.';

export type ProblemaEstadisticas = 'error' | 'noDisponible' | 'sinCopia';

/** Usuario con sesión (logout borra `userId`): se compara al lanzar y al llegar la respuesta */
const usuarioActual = (): string | null => { try { return localStorage.getItem('userId'); } catch { return null; } };

/** Milisegundos hasta la próxima medianoche local (+1 s de margen) */
export const msHastaMedianoche = (ahora: Date = new Date()): number => {
  const m = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() + 1, 0, 0, 1);
  return Math.max(1000, m.getTime() - ahora.getTime());
};

/**
 * «Hoy» reactivo: se refresca al volver a la pestaña (visibilitychange) y al cruzar la medianoche.
 * Así un rango «Últimos 7 días» abierto toda la noche no se queda en el día anterior.
 */
export function useHoy() {
  const hoy = ref(fechaLocal());
  let timer: ReturnType<typeof setTimeout> | null = null;
  const refrescar = () => { const h = fechaLocal(); if (h !== hoy.value) hoy.value = h; };
  const armar = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { refrescar(); armar(); }, msHastaMedianoche());
  };
  const alVolver = () => { if (document.visibilityState === 'visible') { refrescar(); armar(); } };
  if (getCurrentInstance()) {
    onMounted(() => { document.addEventListener('visibilitychange', alVolver); armar(); });
    onBeforeUnmount(() => { document.removeEventListener('visibilitychange', alVolver); if (timer) clearTimeout(timer); });
  }
  return { hoy, refrescar };
}

/**
 * Estadísticas de un rango: enseña primero la copia local y refresca detrás. Las respuestas atrasadas o que llegan tras
 * cerrar sesión (o cambiar de usuario) se ignoran y no se guardan.
 */
export function useEstadisticas(seleccion: Ref<SeleccionRango>, hoy: Ref<string>) {
  const datos = ref<RespEstadisticas | null>(null) as Ref<RespEstadisticas | null>;
  /** Clave del rango al que pertenecen `datos` (si difiere de la actual, se enseñan atenuados) */
  const datosClave = ref<string | null>(null);
  const refrescando = ref(false);
  const problema = ref<ProblemaEstadisticas | null>(null);
  /** Hora de la copia que se está enseñando (null si los datos son recién llegados) */
  const copiaDe = ref<number | null>(null);
  const guardados = ref<{ clave: string; seleccion: SeleccionRango }[]>([]);
  const clave = computed(() => claveRango(seleccion.value));
  let ultima = 0;
  const offline = useOffline();

  const actualizarGuardados = (uid: string | null) => {
    if (!uid) { guardados.value = []; return; }
    guardados.value = copiasGuardadas(uid, localStorage)
      .map((c) => ({ clave: c.clave, seleccion: seleccionDeClave(c.clave) }))
      .filter((c): c is { clave: string; seleccion: SeleccionRango } => c.seleccion !== null);
  };

  const cargar = async () => {
    const id = ++ultima;
    const uid = usuarioActual();
    const k = clave.value;
    const rango = rangoDeSeleccion(seleccion.value, hoy.value);
    problema.value = null;
    // Copia local primero (también sin red)
    // Si ya hay datos frescos de este rango en memoria (y la copia no se pudo guardar), una copia vieja no los pisa
    const frescos = datosClave.value === k && copiaDe.value === null;
    const copia = uid && !frescos ? leerCopia(uid, k, localStorage) : null;
    if (copia) { datos.value = copia.datos; datosClave.value = k; copiaDe.value = copia.guardadoEn; }
    refrescando.value = true;
    try {
      const r = await pedirEstadisticas(peticionDeRango(rango, desplazamientoLocalMin()));
      if (id !== ultima || usuarioActual() !== uid) return; // atrasada, o la sesión cambió mientras volaba
      const n = normalizarEstadisticas(r);
      if (!n) throw new Error('Respuesta de estadísticas no válida');
      datos.value = n; datosClave.value = k; copiaDe.value = null;
      if (uid) guardarCopia(uid, k, n, Date.now(), localStorage);
    } catch (e) {
      if (id !== ultima || usuarioActual() !== uid) return;
      if ((e as { status?: number } | null)?.status === 404) problema.value = 'noDisponible';
      else if (esFalloDeRed(e)) {
        // Sin red: con copia no se avisa (la píldora «Sin conexión» y «Actualizado el…» ya lo dicen)
        if (!copia && datosClave.value !== k) problema.value = 'sinCopia';
      } else {
        console.error('Error al cargar las estadísticas:', e);
        problema.value = 'error';
      }
      // Sin datos del rango y sin copia: no se deja a la vista el rango anterior como si fuera este
      if (!copia && problema.value && datosClave.value !== k) { datos.value = null; datosClave.value = null; copiaDe.value = null; }
    } finally {
      if (id === ultima) { refrescando.value = false; actualizarGuardados(uid); }
    }
  };

  /** Datos que corresponden al rango actual (no los del anterior que se mantienen atenuados) */
  const actuales = computed(() => datosClave.value === clave.value);

  watch([clave, hoy], () => { void cargar(); }, { immediate: true });

  /* «Siempre»: un endpoint aparte, se pide al pulsar la pestaña y no depende del rango */
  const siempre = ref<{ estado: 'idle' | 'cargando' | 'ok' | 'error' | 'noDisponible'; records: RecordSiempre[] }>({ estado: 'idle', records: [] });
  let ultimaSiempre = 0;
  const cargarSiempre = async () => {
    const id = ++ultimaSiempre;
    const uid = usuarioActual();
    siempre.value = { estado: 'cargando', records: siempre.value.records };
    try {
      const r = await pedirRecords(desplazamientoLocalMin());
      if (id !== ultimaSiempre || usuarioActual() !== uid) return;
      if (!esRespuestaRecords(r)) throw new Error('Respuesta de récords no válida');
      siempre.value = { estado: 'ok', records: r.records };
    } catch (e) {
      if (id !== ultimaSiempre || usuarioActual() !== uid) return;
      siempre.value = { estado: (e as { status?: number } | null)?.status === 404 ? 'noDisponible' : 'error', records: siempre.value.records };
    }
  };

  // Al vaciarse la cola offline los datos pueden haber cambiado: se vuelve a pedir lo visible
  let quitar: (() => void) | null = null;
  if (getCurrentInstance()) {
    onMounted(() => {
      quitar = offline.alVaciarse(() => { void cargar(); if (siempre.value.estado === 'ok') void cargarSiempre(); });
      actualizarGuardados(usuarioActual());
    });
    onBeforeUnmount(() => { quitar?.(); ultima++; ultimaSiempre++; });
  }

  return { datos, datosClave, actuales, refrescando, problema, copiaDe, guardados, siempre, cargar, cargarSiempre };
}
