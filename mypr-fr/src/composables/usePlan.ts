import { ref, computed } from 'vue';
import {
  MENSAJE_BORRADO, borrarCachePlan, cargarPlan, confirmarPropuesta, descartarPropuesta, borrarPlan, guardarCachePlan, leerCachePlan, normalizarEstadoPlan,
  type EstadoPlan, type Propuesta, type ResultadoAccion,
} from '../utils/bloque';

// Estado compartido del plan (portada, pantalla Plan y chat): una sola lectura en vuelo y una sola copia.
// Un fallo nunca borra lo ya mostrado: sin red se sigue enseñando la última respuesta guardada, con su fecha.
const estado = ref<EstadoPlan | null>(null);
const cargando = ref(false);
const cargado = ref(false);
const error = ref('');
const sinRed = ref(false);
const sinAcceso = ref(false);
const guardadoEn = ref<number | null>(null);
const desdeCache = ref(false);
const resolviendo = ref(false);
let enVuelo: Promise<void> | null = null;

const MENSAJE_ERROR = 'No se pudo cargar el plan. Inténtalo de nuevo.';

function pintarCache(): void {
  if (estado.value) return;
  const c = leerCachePlan();
  if (!c) return;
  const e = normalizarEstadoPlan(c.raw);
  if (!e.disponible) return;
  estado.value = e;
  guardadoEn.value = c.guardadoEn;
  desdeCache.value = true;
}

/** `nueva`: si ya hay una lectura en vuelo (posiblemente anterior a un cambio), se espera y se hace otra */
async function cargar(nueva = false): Promise<void> {
  if (enVuelo) {
    if (!nueva) return enVuelo;
    await enVuelo.catch(() => undefined);
    if (enVuelo) return enVuelo;
  }
  cargando.value = true;
  enVuelo = (async () => {
    try {
      const r = await cargarPlan();
      error.value = '';
      sinRed.value = false;
      sinAcceso.value = false;
      switch (r.tipo) {
        case 'ok':
          estado.value = r.estado;
          desdeCache.value = false;
          guardadoEn.value = Date.now();
          guardarCachePlan(r.raw);
          break;
        case 'no_disponible':
          // El servidor aún no tiene la función: «sin plan», sin avisos ni caché vieja
          estado.value = { disponible: false, bloque: null, propuesta: null };
          desdeCache.value = false;
          break;
        case 'sin_acceso':
          sinAcceso.value = true;
          break;
        case 'sin_red':
          sinRed.value = true;
          if (!estado.value) pintarCache();
          break;
        default:
          if (!estado.value) pintarCache();
          error.value = MENSAJE_ERROR;
      }
    } finally {
      cargando.value = false;
      cargado.value = true;
      enVuelo = null;
    }
  })();
  return enVuelo;
}

async function resolver(p: Propuesta, accion: 'confirmar' | 'descartar'): Promise<ResultadoAccion> {
  if (resolviendo.value) return { ok: false, mensaje: 'Espera un momento: ya se está aplicando otra acción.' };
  resolviendo.value = true;
  try {
    const r = await (accion === 'confirmar' ? confirmarPropuesta(p) : descartarPropuesta(p));
    // Éxito o no, se relee: el servidor es idempotente y la verdad está allí (una propuesta caducada o ya aplicada desaparece)
    if (r.ok) await cargar();
    return r;
  } finally {
    resolviendo.value = false;
  }
}

/** Borra el plan que se está viendo. Se relee siempre: si algo falló, puede que el plan ya fuera otro */
async function borrar(): Promise<ResultadoAccion> {
  if (resolviendo.value) return { ok: false, mensaje: 'Espera un momento: ya se está aplicando otra acción.' };
  const id = estado.value?.bloque?.id;
  if (!id) return { ok: false, mensaje: 'Actualiza el plan y vuelve a intentarlo.' };
  resolviendo.value = true;
  try {
    const r = await borrarPlan(id);
    // Borrado: fuera el plan y su copia guardada, antes y después de releer (sin red, o con una lectura anterior en vuelo, volvería a salir)
    const quitar = () => {
      if (!r.ok || estado.value?.bloque?.id !== id) return;
      estado.value = { ...estado.value, bloque: null };
      borrarCachePlan();
    };
    quitar();
    await cargar(true);
    quitar();
    // Se perdió la respuesta pero el servidor sí lo borró
    if (!r.ok && estado.value?.disponible && !estado.value.bloque) return { ok: true, mensaje: MENSAJE_BORRADO };
    return r;
  } finally {
    resolviendo.value = false;
  }
}

/** Solo para pruebas */
export function reiniciarPlan(): void {
  estado.value = null; cargando.value = false; cargado.value = false; error.value = ''; sinRed.value = false;
  sinAcceso.value = false; guardadoEn.value = null; desdeCache.value = false; resolviendo.value = false; enVuelo = null;
}

export function usePlan() {
  pintarCache();
  return {
    estado, cargando, cargado, error, sinRed, sinAcceso, guardadoEn, desdeCache, resolviendo,
    bloque: computed(() => estado.value?.bloque ?? null),
    propuesta: computed(() => estado.value?.propuesta ?? null),
    cargar,
    confirmar: (p: Propuesta) => resolver(p, 'confirmar'),
    descartar: (p: Propuesta) => resolver(p, 'descartar'),
    borrar,
  };
}
