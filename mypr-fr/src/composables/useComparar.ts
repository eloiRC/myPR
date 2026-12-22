// Estado de la página Comparar. Todo vive SOLO en memoria (docs/DISENO-estadisticas-comparar.md §4.10): nada de la otra persona
// va a localStorage, IndexedDB ni a la cola offline, porque seguiría en el móvil tras revocar. Se vacía al cambiar de usuario
// (cierre de sesión incluido), al salir de la página (`limpiar` desde la vista) y al llamar a `limpiarComparar`.
import { computed, effectScope, ref, watch, type ComputedRef, type EffectScope, type Ref } from 'vue';
import { ApiError } from '../services/api';
import { useAuthStore } from '../stores/auth';
import * as api from '../services/comparar';
import type { PeticionDatos } from '../services/comparar';
import type { Comparacion, EstadoComparar, Relacion } from '../utils/comparar';
import { esFalloDeRed } from '../offline/glue';

/** Motivo por el que no hay datos que enseñar: sin red, Worker/migración sin desplegar, la relación ya no existe o demasiadas consultas */
export type FalloComparar = 'red' | 'pronto' | 'desaparecida' | 'uso' | 'error';
export type TipoErrorAccion = 'codigo' | 'propio' | 'pareja' | 'limite' | 'estado' | 'red' | 'otro';
export type ErrorAccion = { tipo: TipoErrorAccion; mensaje: string };
/** `codigo`: crear, probar o aceptar un código. `relacion`: confirmar, ajustar o terminar una conexión existente. */
export type ContextoAccion = 'codigo' | 'relacion';

// Estado compartido por módulo: una sola comparación en pantalla a la vez
const estado = ref<EstadoComparar | null>(null);
const cargandoEstado = ref(false);
const falloEstado = ref<FalloComparar | null>(null);
const datosCrudos = ref<Comparacion | null>(null);
/** Relación a la que pertenecen `datosCrudos`: solo se enseñan si coincide con la relación en pantalla */
const datosDe = ref<string | null>(null);
const cargandoDatos = ref(false);
const falloDatos = ref<FalloComparar | null>(null);
const esperaDatosSeg = ref<number | null>(null);
/** Relación abierta (en memoria; no va en la URL) */
const seleccion = ref<string | null>(null);
/** La relación desapareció mientras se miraba: la vista enseña «Esta comparación ya no está disponible.» una vez */
const avisoDesaparecida = ref(false);

let ultimaEstado = 0;
let ultimaDatos = 0;
/** Sube al vaciar: una acción que salió antes no vuelve a llenar el estado con su respuesta */
let generacion = 0;

/** Vacía todo lo que se sepa de la otra persona. Las respuestas que vuelan se descartan al subir los contadores. */
export function limpiarComparar(): void {
  generacion++;
  ultimaEstado++;
  ultimaDatos++;
  estado.value = null;
  cargandoEstado.value = false;
  falloEstado.value = null;
  datosCrudos.value = null;
  datosDe.value = null;
  cargandoDatos.value = false;
  falloDatos.value = null;
  esperaDatosSeg.value = null;
  seleccion.value = null;
  avisoDesaparecida.value = false;
}

/** Traduce un error de red o del Worker a un motivo de producto (nunca se enseña el texto del servidor) */
export function motivoFallo(e: unknown): FalloComparar {
  if (e instanceof ApiError) {
    if (e.kind === 'red' || e.kind === 'timeout') return 'red';
    if (e.status === 404) return 'desaparecida';
    if (e.status === 429) return 'uso';
    if (e.status === 503 || e.status === 501) return 'pronto';
    return 'error';
  }
  return esFalloDeRed(e) ? 'red' : 'error';
}

const MENSAJE_CODIGO = 'Ese código no vale o ha caducado. Pide uno nuevo.';

const textoEspera = (seg: number | null): string => {
  if (seg === null) return 'un rato';
  const min = Math.max(1, Math.ceil(seg / 60));
  return min >= 90 ? `${Math.ceil(min / 60)} h` : `${min} min`;
};
export const esperaTexto = textoEspera;

/** Errores de una acción → texto de producto. Decide por `status` y `motivo` estable del Worker, nunca por el mensaje. */
export function errorDeAccion(e: unknown, contexto: ContextoAccion = 'codigo'): ErrorAccion {
  if (!(e instanceof ApiError)) return { tipo: 'otro', mensaje: 'No se pudo completar. Inténtalo de nuevo.' };
  if (e.kind === 'red' || e.kind === 'timeout') return { tipo: 'red', mensaje: 'Comparar necesita conexión. Inténtalo de nuevo cuando la tengas.' };
  const s = e.status;
  if (s === 409) {
    switch (e.motivo) {
      case 'propio': return { tipo: 'propio', mensaje: 'Ese código es tuyo: envíaselo a la otra persona.' };
      case 'pareja': return { tipo: 'pareja', mensaje: 'Ya os estáis comparando o falta confirmarlo.' };
      case 'limite_abiertos': return { tipo: 'limite', mensaje: 'Ya tienes 3 códigos abiertos. Anula alguno para crear otro.' };
      case 'limite_diario': return { tipo: 'limite', mensaje: 'Has creado 10 códigos hoy. Prueba mañana.' };
      case 'limite_relaciones': return { tipo: 'limite', mensaje: 'No se pueden añadir más personas: el máximo es 10.' };
      case 'marcas_espera': return { tipo: 'limite', mensaje: `Podrás volver a activarlas en ${textoEspera(e.reintentarEnSeg)}. Apagarlas es inmediato; volver a encenderlas exige esperar 24 h.` };
      case 'estado': return { tipo: 'estado', mensaje: '' }; // nada que decir: se refresca el estado
      default: return { tipo: 'limite', mensaje: 'No se puede hacer ahora mismo. Inténtalo de nuevo más tarde.' };
    }
  }
  if (s === 403 && contexto === 'relacion') return { tipo: 'otro', mensaje: 'Solo puede confirmar quien envió el código.' };
  if (s === 429) return { tipo: 'limite', mensaje: `Demasiados intentos. Prueba dentro de ${textoEspera(e.reintentarEnSeg)}.` };
  // 400 = petición rechazada por validación: en Comparar solo puede ser el apodo (el código se valida antes de enviarlo)
  if (s === 400) return { tipo: 'otro', mensaje: 'El servidor no acepta ese apodo. Usa de 2 a 20 letras o números, sin símbolos invisibles ni mezclar alfabetos.' };
  if (s === 404 || s === 410) {
    return contexto === 'relacion'
      ? { tipo: 'estado', mensaje: 'Esta conexión ya no está disponible.' }
      : { tipo: 'codigo', mensaje: MENSAJE_CODIGO };
  }
  if (s === 503) return { tipo: 'otro', mensaje: 'Comparar estará disponible en breve.' };
  return { tipo: 'otro', mensaje: 'No se pudo completar. Inténtalo de nuevo.' };
}

/** El vigilante vive en un ámbito propio, sin depender de ningún componente: sobrevive a las visitas a la página */
let vigilante: EffectScope | null = null;

export interface UseComparar {
  estado: Ref<EstadoComparar | null>;
  cargandoEstado: Ref<boolean>;
  falloEstado: Ref<FalloComparar | null>;
  datos: ComputedRef<Comparacion | null>;
  cargandoDatos: Ref<boolean>;
  falloDatos: Ref<FalloComparar | null>;
  esperaDatosSeg: Ref<number | null>;
  seleccion: Ref<string | null>;
  avisoDesaparecida: Ref<boolean>;
  activas: ComputedRef<Relacion[]>;
  pendientes: ComputedRef<Relacion[]>;
  relacionActual: ComputedRef<Relacion | null>;
  cargarEstado: () => Promise<void>;
  cargarDatos: (p: PeticionDatos) => Promise<void>;
  seleccionar: (id: string | null) => void;
  invitar: (apodo: string, marcas: boolean) => Promise<{ id: string; codigo: string; caducaEn: number | null }>;
  probarCodigo: typeof api.probarCodigo;
  aceptar: (codigo: string, apodo: string, marcas: boolean) => Promise<void>;
  confirmar: (id: string) => Promise<void>;
  cambiarMarcas: (id: string, marcas: boolean) => Promise<void>;
  terminar: (id: string) => Promise<void>;
  guardarApodo: (apodo: string) => Promise<void>;
  limpiar: () => void;
}

/** Un 404 o un 409 «estado» significa que lo que se ve está desfasado */
const desfasado = (e: unknown): boolean => e instanceof ApiError && (e.status === 404 || (e.status === 409 && e.motivo === 'estado'));

export function useComparar(): UseComparar {
  // Al cambiar de usuario (también al cerrar sesión) se vacía todo. Renovar el token NO cambia de usuario.
  if (!vigilante) {
    try {
      const auth = useAuthStore();
      const ambito = effectScope(true);
      ambito.run(() => { watch(() => auth.userId, () => limpiarComparar(), { flush: 'sync' }); });
      vigilante = ambito;
    } catch { vigilante = null; /* sin pinia (pruebas): la vista llama a limpiar al salir */ }
  }

  const activas = computed(() => (estado.value?.relaciones ?? []).filter((r) => r.estado === 'activa'));
  const pendientes = computed(() => (estado.value?.relaciones ?? []).filter((r) => r.estado !== 'activa'));
  const relacionActual = computed(() => activas.value.find((r) => r.id === seleccion.value) ?? activas.value[0] ?? null);
  // Los datos de una persona nunca se enseñan con el nombre de otra
  const datos = computed(() => (datosDe.value !== null && datosDe.value === relacionActual.value?.id ? datosCrudos.value : null));

  const olvidarDatos = () => { ultimaDatos++; datosCrudos.value = null; datosDe.value = null; cargandoDatos.value = false; };
  const quitarRelacion = (id: string) => {
    if (estado.value) estado.value = { ...estado.value, relaciones: estado.value.relaciones.filter((r) => r.id !== id) };
    if (seleccion.value === id) seleccion.value = null;
    if (datosDe.value === id) olvidarDatos();
  };

  const cargarEstado = async () => {
    const id = ++ultimaEstado;
    cargandoEstado.value = estado.value === null;
    try {
      const e = await api.pedirEstado();
      if (id !== ultimaEstado) return;
      estado.value = e;
      falloEstado.value = null;
      // La selección sigue siendo válida solo si la relación existe y está activa
      if (seleccion.value && !e.relaciones.some((r) => r.id === seleccion.value && r.estado === 'activa')) seleccion.value = null;
      // Los datos de una relación que ya no está activa no se conservan
      if (datosDe.value && !e.relaciones.some((r) => r.id === datosDe.value && r.estado === 'activa')) olvidarDatos();
    } catch (err) {
      if (id !== ultimaEstado) return;
      const motivo = motivoFallo(err);
      // Un 404 del estado equivale a un Worker antiguo (la ruta no existe)
      falloEstado.value = motivo === 'desaparecida' ? 'pronto' : motivo === 'uso' ? 'error' : motivo;
    } finally {
      if (id === ultimaEstado) cargandoEstado.value = false;
    }
  };

  const cargarDatos = async (p: PeticionDatos) => {
    const rel = relacionActual.value;
    if (!rel) return;
    const id = ++ultimaDatos;
    cargandoDatos.value = true;
    falloDatos.value = null;
    esperaDatosSeg.value = null;
    try {
      const c = await api.pedirDatos(rel.id, p);
      if (id !== ultimaDatos) return;
      datosCrudos.value = c;
      datosDe.value = rel.id;
    } catch (err) {
      if (id !== ultimaDatos) return;
      const motivo = motivoFallo(err);
      datosCrudos.value = null;
      datosDe.value = null;
      if (motivo === 'desaparecida') {
        // La relación terminó: se vuelve al inicio sin decir quién la terminó
        quitarRelacion(rel.id);
        avisoDesaparecida.value = true;
        await cargarEstado();
      } else {
        falloDatos.value = motivo;
        if (motivo === 'uso' && err instanceof ApiError) esperaDatosSeg.value = err.reintentarEnSeg;
      }
    } finally {
      if (id === ultimaDatos) cargandoDatos.value = false;
    }
  };

  const seleccionar = (id: string | null) => { if (seleccion.value !== id) { seleccion.value = id; falloDatos.value = null; } };

  /** Ejecuta la acción y refresca el estado, salvo que mientras tanto se haya salido o cambiado de usuario */
  const conRefresco = async <T>(f: () => Promise<T>): Promise<T> => {
    const g = generacion;
    let r: T;
    try { r = await f(); } catch (e) {
      if (desfasado(e) && g === generacion) await cargarEstado();
      throw e;
    }
    if (g === generacion) await cargarEstado();
    return r;
  };

  return {
    estado, cargandoEstado, falloEstado, datos, cargandoDatos, falloDatos, esperaDatosSeg, seleccion, avisoDesaparecida,
    activas, pendientes, relacionActual,
    cargarEstado, cargarDatos, seleccionar,
    invitar: (apodo, marcas) => conRefresco(() => api.crearInvitacion(apodo, marcas)),
    probarCodigo: api.probarCodigo,
    aceptar: (codigo, apodo, marcas) => conRefresco(() => api.aceptarCodigo(codigo, apodo, marcas)),
    confirmar: (id) => conRefresco(() => api.confirmarRelacion(id)),
    cambiarMarcas: (id, marcas) => conRefresco(() => api.cambiarMarcas(id, marcas)),
    terminar: async (id) => {
      const g = generacion;
      try { await api.terminarRelacion(id); } catch (e) {
        // 404: ya estaba terminada (la otra persona cortó antes o se repitió la petición): es un éxito
        if (!(e instanceof ApiError && e.status === 404)) throw e;
      }
      if (g !== generacion) return;
      quitarRelacion(id);
      await cargarEstado();
    },
    guardarApodo: (apodo) => conRefresco(() => api.guardarApodo(apodo)),
    limpiar: limpiarComparar,
  };
}
