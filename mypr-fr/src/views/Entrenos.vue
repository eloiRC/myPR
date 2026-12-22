<script setup lang="ts">
import { ref, onMounted, onUnmounted, computed, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from '../stores/auth';
import { apiFetch } from '../services/api';
import { eliminarConDeshacer, ofrecerDeshacerCola } from '../composables/useDeshacer';
import { haptico } from '../native/haptico';
import { useOffline, colaRequerida } from '../composables/useOffline';
import { listaEntrenos } from '../offline/leer';
import { nuevaAltaEntreno } from '../offline/outbox';
import { refrescarLectura, esFalloDeRed, TEXTO_NECESITA_CONEXION } from '../offline/glue';
import { RETARDO_DESHACER_MS } from '../offline/sync';
import { DIAS_SNAPSHOT } from '../offline/leer';
import { useResumenEntrenos } from '../composables/useResumenEntrenos';
import { useCoachAcceso } from '../composables/useCoachAcceso';

import { ChevronLeft, ChevronRight, Plus, ExternalLink, Trash2 } from 'lucide-vue-next';
import SegDisplay from '../components/SegDisplay.vue';
import BottomSheet from '../components/BottomSheet.vue';
import FilaEntreno from '../components/listas/FilaEntreno.vue';
import UltimosSieteDias from '../components/principal/UltimosSieteDias.vue';
import TarjetaCompararPortada from '../components/principal/TarjetaCompararPortada.vue';
import TarjetaPlanPortada from '../components/plan/TarjetaPlanPortada.vue';
import { fechaLocal } from '../utils/rango';
import { diaLargo, fechaFilaEntreno } from '../utils/constancia';

const authStore = useAuthStore();
// El Plan del entrenador IA: solo con acceso al coach
const { coachHabilitado } = useCoachAcceso();

// Resumen de la portada («Últimos 7 días» y estado de Comparar); la lista de abajo sigue por período
const { resumen, cargando: cargandoResumen, error: errorResumen, cargar: cargarResumen } = useResumenEntrenos();
// Día local del dispositivo (la ventana de 7 días termina siempre en hoy, aunque la instantánea sea de otro día)
const hoyLocal = ref(fechaLocal());
// Con la lista ya en pantalla (p. ej. un primer entreno creado sin red) no se muestra el vacío aunque el resumen guardado diga 0
const hayEntrenos = computed(() => !resumen.value || resumen.value.entrenosTotal > 0 || entrenos.value.length > 0);
const primerEntreno = computed(() => !!resumen.value && resumen.value.entrenosTotal === 0 && entrenos.value.length === 0);

// Definir la interfaz para un entreno
interface Entreno {
  EntrenoId: number;
  UserId: number;
  Data: number; // Timestamp en segundos
  CargaTotal: number;
  Nom: string;
  /** Solo cliente: creado o modificado sin confirmar por el servidor */
  Pendiente?: boolean;
}

const router = useRouter();
const entrenos = ref<Entreno[]>([]);
const isLoading = ref(true);
const error = ref('');

// Estado para el rango de fechas
const fechaInicio = ref(0);
const fechaFin = ref(0);
const rangoSeleccionado = ref<'7d' | '30d' | '90d'>('30d');
const diasDesplazamiento = ref<number>(0);

// Ordenar entrenos por fecha (más recientes primero)
const entrenosOrdenados = computed(() => {
  return [...entrenos.value].sort((a, b) => b.Data - a.Data);
});

// Formatear la fecha para mostrarla en formato legible
const formatDate = (timestamp: number): string => {
  if (!timestamp) return '-';
  
  const date = new Date(timestamp * 1000);
  if (isNaN(date.getTime())) return '-';
  
  return date.toLocaleDateString('es-ES', {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  });
};

// «Martes 22 de diciembre», bajo el título
const fechaHoy = computed(() => {
  const t = diaLargo(hoyLocal.value);
  return t.charAt(0).toUpperCase() + t.slice(1);
});

// Función para actualizar el rango de fechas según el preset seleccionado
const actualizarRangoFechas = (preset: '7d' | '30d' | '90d', desplazamiento: number = 0) => {
  const ahora = Math.floor(Date.now() / 1000);
  // Período actual: hasta el final del día, para que un entreno creado después (aquí o en otra pestaña) entre en la lista
  const finDia = new Date(); finDia.setHours(23, 59, 59, 0);
  const now = desplazamiento === 0 ? Math.max(ahora, Math.floor(finDia.getTime() / 1000)) : ahora;
  let dias = 30; // Por defecto 30 días
  
  switch (preset) {
    case '7d':
      dias = 7;
      break;
    case '90d':
      dias = 90;
      break;
  }
  
  const desplazamientoSegundos = desplazamiento * dias * 24 * 60 * 60;

  fechaFin.value = now + desplazamientoSegundos;
  fechaInicio.value = fechaFin.value - (dias * 24 * 60 * 60);

  rangoSeleccionado.value = preset;
  diasDesplazamiento.value = desplazamiento;
  loadEntrenos();
};

const navegarTiempo = (direccion: 'anterior' | 'siguiente') => {
  const desplazamiento = direccion === 'anterior' ? -1 : 1;
  actualizarRangoFechas(rangoSeleccionado.value, diasDesplazamiento.value + desplazamiento);
};

const offline = useOffline();
// Avisos pasajeros (no sustituyen a la lista como hace `error`)
const aviso = ref('');
let avisoTimer: ReturnType<typeof setTimeout> | null = null;
const avisar = (msg: string) => {
  haptico.error();
  aviso.value = msg;
  if (avisoTimer) clearTimeout(avisoTimer);
  avisoTimer = setTimeout(() => { aviso.value = ''; }, 5000);
};
const aTonelada = (e: any): Entreno => ({ ...e, CargaTotal: parseFloat((Number(e.CargaTotal) / 1000).toFixed(2)) });
let cargaSeq = 0;
/** Entrenos del servidor fuera de la ventana guardada (más de 60 días): se enseñan pero no se guardan */
let antiguos: any[] = [];

/** Lista del rango pedido desde instantánea + cola (al instante y sin red) */
const pintarDesdeVista = async (): Promise<boolean> => {
  const c = offline.cola.value;
  if (!c) return false;
  const { vista } = await c.vista();
  const desde = fechaInicio.value, hasta = fechaFin.value;
  const limite = Math.floor(Date.now() / 1000) - DIAS_SNAPSHOT * 86400;
  const locales = listaEntrenos(vista, { desde, hasta });
  const extra = antiguos.filter(e => e.Data >= desde && e.Data <= hasta && e.Data < limite && !locales.some(l => l.EntrenoId === e.EntrenoId));
  entrenos.value = [...locales, ...extra].map(aTonelada);
  return locales.length > 0 || extra.length > 0;
};

const loadEntrenos = async () => {
  if (!authStore.isAuthenticated) {
    router.push('/login');
    return;
  }
  const seq = ++cargaSeq;
  const desde = fechaInicio.value, hasta = fechaFin.value;
  error.value = '';
  antiguos = [];
  // 1) Al instante, desde lo guardado; el esqueleto solo si no hay nada que enseñar
  const hayCache = await pintarDesdeVista().catch(() => false);
  if (seq !== cargaSeq) return;
  isLoading.value = !hayCache;
  // 2) En segundo plano, del servidor (si no hay red y hay datos guardados, no se molesta al usuario)
  try {
    const limite = Math.floor(Date.now() / 1000) - DIAS_SNAPSHOT * 86400;
    let frescos: any[] = [];
    const c = colaRequerida();
    await refrescarLectura(c, async () => {
      const data = await apiFetch<any[]>('/api/getEntrenos', { dataInici: desde, dataFi: hasta });
      frescos = Array.isArray(data) ? data : [];
      // Solo la parte dentro de la ventana de 60 días se guarda; lo anterior se enseña sin guardarse
      const dentro = frescos.filter(e => e.Data >= limite);
      return { tipo: 'entrenos' as const, datos: dentro, desde: Math.max(desde, limite), hasta };
    });
    if (seq !== cargaSeq) return;
    antiguos = frescos.filter(e => e.Data < limite);
    const hay = await pintarDesdeVista();
    // Si la lectura se rechazó (había envíos en curso) y la vista sigue vacía, se enseña lo recibido tal cual
    if (!hay && frescos.length) entrenos.value = frescos.map(aTonelada);
  } catch (err: any) {
    if (seq === cargaSeq && !hayCache) {
      error.value = esFalloDeRed(err) ? `${TEXTO_NECESITA_CONEXION} para ver este período.` : (err.message || 'Error al cargar los entrenos');
    }
    console.error('Error al cargar entrenos:', err);
  } finally {
    if (seq === cargaSeq) isLoading.value = false;
  }
};

// Cada cambio de la cola repinta la lista (entrenos «Pendiente», ids resueltos, borrados confirmados)
watch(offline.version, () => { void pintarDesdeVista().catch(() => {}); });

// Ir al detalle de un entreno
const verDetalleEntreno = (entrenoId: number) => {
  router.push(`/entreno/${entrenoId}`);
};

// «Nuevo entreno»: el entreno de hoy (uno solo; si no hay red se crea en el dispositivo y se envía al volver)
const creando = ref(false);
const crearNuevoEntreno = async () => {
  if (creando.value) return;
  try {
    creando.value = true;
    // Siempre un entreno nuevo (encolado: sin red también); «el de hoy» solo lo resuelve /entreno/actual
    const cola = colaRequerida();
    const alta = nuevaAltaEntreno({ nomLocal: 'Entreno' });
    await cola.encolar(alta);
    // En modo solo en línea el alta ya salió y tiene id real
    const real = (await cola.db.leerMapa()).entrenos[String(alta.localId)];
    router.push(`/entreno/${real ?? alta.localId}`);
  } catch (err: any) {
    avisar(err.message || 'Error al crear nuevo entreno');
    console.error('Error al crear entreno:', err);
  } finally {
    creando.value = false;
  }
};

// Eliminar un entreno completo (con opción de deshacer unos segundos)
const eliminarEntreno = async (entrenoId: number) => {
  const idx = entrenos.value.findIndex(e => e.EntrenoId === entrenoId);
  const entreno = entrenos.value[idx];
  if (!entreno) return;
  const cola = colaRequerida();
  const nuevo = { kind: 'borrarEntreno' as const, entrenoId };
  try {
    if (cola.modo === 'offline') {
      const op = await cola.encolar({ ...nuevo, noAntesDe: Date.now() + RETARDO_DESHACER_MS });
      await pintarDesdeVista();
      if (op) {
        ofrecerDeshacerCola({
          mensaje: 'Entreno eliminado',
          deshacer: () => cola.deshacer(op.id),
          yaNoSePuede: () => avisar('Ya no se puede deshacer.'),
          alDeshacer: () => { void pintarDesdeVista(); },
        });
      }
    } else {
      eliminarConDeshacer({
        mensaje: 'Entreno eliminado',
        aplicar: () => { entrenos.value = entrenos.value.filter(e => e.EntrenoId !== entrenoId); },
        revertir: () => {
          if (entrenos.value.some(e => e.EntrenoId === entrenoId)) return;
          const copia = [...entrenos.value];
          copia.splice(Math.min(idx, copia.length), 0, entreno);
          entrenos.value = copia;
        },
        confirmar: async () => {
          try {
            await cola.encolar(nuevo);
            await pintarDesdeVista();
            cargarResumen();
          } catch (err: any) {
            avisar(err.message || 'Error al eliminar entreno');
            throw err;
          }
        },
      });
    }
  } catch (err: any) {
    avisar(err.message || 'Error al eliminar entreno');
  }
};

// Menú de acciones de un entreno (hoja inferior)
const menuEntreno = ref<Entreno | null>(null);
const abrirDesdeMenu = () => {
  const e = menuEntreno.value;
  menuEntreno.value = null;
  if (e) verDetalleEntreno(e.EntrenoId);
};
const eliminarDesdeMenu = () => {
  const e = menuEntreno.value;
  menuEntreno.value = null;
  if (e) eliminarEntreno(e.EntrenoId);
};

// Inicializar el rango de fechas al montar el componente
// El «hoy» del dispositivo se renueva al volver a la app y a medianoche (también sin red)
const refrescarHoy = () => { hoyLocal.value = fechaLocal(); };
const alVolverVisible = () => { if (document.visibilityState === 'visible') refrescarHoy(); };
let timerMedianoche: ReturnType<typeof setTimeout> | null = null;
const programarMedianoche = () => {
  if (timerMedianoche) clearTimeout(timerMedianoche);
  const ahora = new Date();
  const sig = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() + 1, 0, 0, 1);
  timerMedianoche = setTimeout(() => { refrescarHoy(); cargarResumen(); programarMedianoche(); }, Math.max(1000, sig.getTime() - ahora.getTime()));
};
let quitarVacia: (() => void) | null = null;
onMounted(() => {
  refrescarHoy();
  document.addEventListener('visibilitychange', alVolverVisible);
  programarMedianoche();
  // Cola vacía: lo confirmado cambia la constancia (racha, calendario) y la lista; se vuelve a pedir al servidor
  quitarVacia = offline.alVaciarse(() => { refrescarHoy(); cargarResumen(); void loadEntrenos(); });
  cargarResumen();
  actualizarRangoFechas('30d');
});
onUnmounted(() => { document.removeEventListener('visibilitychange', alVolverVisible); if (timerMedianoche) clearTimeout(timerMedianoche); quitarVacia?.(); if (avisoTimer) clearTimeout(avisoTimer); });
</script>

<template>
  <div class="page entrenos">
    <header class="marcador">
      <h1>Mis entrenos</h1>
      <p class="fecha-hoy">{{ fechaHoy }}</p>
    </header>

    <div role="status" aria-live="polite"><p v-if="aviso" class="aviso-pasajero">{{ aviso }}</p></div>

    <!-- 1. Últimos 7 días (la tarjeta entera abre /estadisticas) -->
    <div v-if="cargandoResumen && !resumen" class="cargando" role="status" aria-live="polite">
      <div class="sk sk-ult"></div>
      <span class="sr-only">Cargando resumen...</span>
    </div>
    <div v-else-if="errorResumen && !resumen" class="state-box error" role="alert">
      <p>{{ errorResumen }}</p>
      <button type="button" @click="cargarResumen" class="btn">Reintentar</button>
    </div>
    <div v-else-if="primerEntreno" class="vacio">
      <SegDisplay value="0" tone="muted" label="Sin entrenos" class="vacio-seg" />
      <p class="vacio-texto">Aún no hay entrenos: empieza el primero.</p>
      <button type="button" @click="crearNuevoEntreno" class="btn btn-primary btn-lg" :disabled="creando">Crear tu primer entreno</button>
    </div>
    <template v-else-if="resumen">
      <p v-if="errorResumen" class="aviso-resumen" role="status">
        {{ errorResumen }}
        <button type="button" class="aviso-reintento" @click="cargarResumen">Reintentar</button>
      </p>
      <UltimosSieteDias :resumen="resumen" :hoy-local="hoyLocal" />
    </template>

    <!-- 2 y 3. Plan y Comparar: no dependen de que el resumen cargue (Comparar necesita su campo) -->
    <TarjetaPlanPortada v-if="coachHabilitado" :hoy-local="hoyLocal" />
    <TarjetaCompararPortada v-if="resumen?.comparar" :comparar="resumen.comparar" />

    <!-- Lista de entrenos por período -->
    <div v-if="hayEntrenos" class="lista-cab">
      <div class="switch" role="group" aria-label="Período">
        <button type="button" class="switch-nav" @click="navegarTiempo('anterior')" :disabled="isLoading" aria-label="Período anterior"><ChevronLeft :size="20" /></button>
        <button type="button" class="switch-btn" :class="{ active: rangoSeleccionado === '7d' }" :aria-pressed="rangoSeleccionado === '7d'" @click="actualizarRangoFechas('7d', diasDesplazamiento)">7 días</button>
        <button type="button" class="switch-btn" :class="{ active: rangoSeleccionado === '30d' }" :aria-pressed="rangoSeleccionado === '30d'" @click="actualizarRangoFechas('30d', diasDesplazamiento)">30 días</button>
        <button type="button" class="switch-btn" :class="{ active: rangoSeleccionado === '90d' }" :aria-pressed="rangoSeleccionado === '90d'" @click="actualizarRangoFechas('90d', diasDesplazamiento)">90 días</button>
        <button type="button" class="switch-nav" @click="navegarTiempo('siguiente')" :disabled="isLoading || diasDesplazamiento >= 0" aria-label="Período siguiente"><ChevronRight :size="20" /></button>
      </div>

      <p class="rango" v-if="fechaInicio > 0 && fechaFin > 0">
        {{ formatDate(fechaInicio) }} <span aria-hidden="true">—</span><span class="sr-only">hasta</span> {{ formatDate(fechaFin) }}
      </p>
    </div>

    <template v-if="hayEntrenos">
    <div v-if="isLoading" class="cargando" role="status" aria-live="polite">
      <div class="sk sk-fila" v-for="n in 3" :key="n"></div>
      <span class="sr-only">Cargando entrenos...</span>
    </div>

    <div v-else-if="error" class="state-box error" role="alert">
      <p>{{ error }}</p>
      <button @click="loadEntrenos" class="btn">Reintentar</button>
    </div>

    <div v-else-if="entrenos.length === 0" class="vacio">
      <SegDisplay value="0.0" tone="muted" label="Sin carga en el período" class="vacio-seg" />
      <p class="vacio-texto">Sin entrenos en este período.</p>
      <button type="button" @click="crearNuevoEntreno" class="btn btn-primary btn-lg" :disabled="creando">Nuevo entreno</button>
    </div>

    <div v-else>
      <h2 class="section-title">{{ entrenosOrdenados.length }} {{ entrenosOrdenados.length === 1 ? 'entreno' : 'entrenos' }}</h2>
      <div class="entrenos-list">
        <FilaEntreno
          v-for="entreno in entrenosOrdenados"
          :key="entreno.EntrenoId"
          :nombre="entreno.Nom"
          :fecha="fechaFilaEntreno(entreno.Data, hoyLocal)"
          :carga-t="entreno.CargaTotal"
          :pendiente="entreno.Pendiente"
          @abrir="verDetalleEntreno(entreno.EntrenoId)"
          @menu="menuEntreno = entreno"
        />
      </div>
    </div>
    </template>

    <!-- Botón flotante extendido (con el vacío ya hay un botón propio) -->
    <button v-if="hayEntrenos" type="button" class="btn btn-primary fab" @click="crearNuevoEntreno" :disabled="creando">
      <Plus :size="20" aria-hidden="true" /> Nuevo entreno
    </button>

    <BottomSheet :open="menuEntreno !== null" :title="menuEntreno?.Nom" @close="menuEntreno = null">
      <div class="acciones" v-if="menuEntreno">
        <button type="button" class="accion" @click="abrirDesdeMenu">
          <ExternalLink :size="20" aria-hidden="true" /> Abrir entreno
        </button>
        <button type="button" class="accion accion-peligro" @click="eliminarDesdeMenu">
          <Trash2 :size="20" aria-hidden="true" /> Eliminar entreno
        </button>
      </div>
    </BottomSheet>
  </div>
</template>

<style scoped>
.entrenos { padding-bottom: calc(var(--bottom-nav-h) + env(safe-area-inset-bottom) + 5.5rem); }

/* Botón flotante: el botón primario de la app, extendido, sobre la barra inferior */
.fab {
  position: fixed; z-index: 800;
  right: max(1rem, calc(50% - var(--max-content) / 2 + 1rem));
  bottom: calc(var(--bottom-nav-h) + env(safe-area-inset-bottom) + 1rem);
  max-width: calc(100vw - 2rem);
  min-height: var(--touch-min);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.5);
}

.aviso-pasajero { margin: 0 0 0.75rem; padding: 0.5rem 0.75rem; background: var(--n2); border: 1px solid var(--n5); border-radius: var(--radius-md); color: var(--n8); }
.marcador { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 0.25rem 0.75rem; margin-bottom: 0.9rem; }
.fecha-hoy { margin: 0; font-size: 0.9rem; color: var(--n7); }
.lista-cab {
  margin: 0.5rem 0 1rem;
  padding-top: 1rem;
  border-top: 1px solid var(--n3);
}
.marcador h1 {
  margin: 0;
  font-family: var(--font-display);
  font-size: clamp(1.6rem, 7vw, 2.2rem);
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  line-height: 1;
}

/* Interruptor de hardware: carriles ranurados, la posición activa se enciende */
.switch {
  display: flex;
  align-items: stretch;
  flex-wrap: wrap;
  gap: 2px;
  padding: 3px;
  background: var(--well-bg);
  border: 1px solid var(--border-control);
  border-radius: var(--radius-md);
  box-shadow: var(--well-shadow);
}
.switch-btn, .switch-nav {
  min-height: var(--touch-min);
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--n6);
  font-family: var(--font-display);
  font-size: 1rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  cursor: pointer;
}
.switch-btn { flex: 1 1 auto; min-width: 0; padding: 0 0.25rem; white-space: nowrap; }
.switch-nav { width: var(--touch-min); display: grid; place-items: center; flex-shrink: 0; }
.switch-btn:hover:not(.active), .switch-nav:hover:not(:disabled) { color: var(--n8); background: var(--n3); }
.switch-btn.active {
  background: var(--n3);
  border-color: var(--led-amber);
  color: var(--led-amber);
  box-shadow: var(--bevel);
}
.switch-nav:disabled { opacity: 0.3; cursor: not-allowed; }
.switch-btn:focus-visible, .switch-nav:focus-visible { outline: 2px solid var(--judge-white); outline-offset: 1px; }

.rango {
  margin: 0.6rem 0 0;
  text-align: center;
  font-family: var(--font-display);
  font-size: 0.85rem;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--n6);
  font-variant-numeric: tabular-nums;
}
.sr-only {
  position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0;
}

/* Carga: esqueletos con la forma de lo que viene */
.sk {
  background: var(--n1);
  border: 1px solid var(--n3);
  border-radius: var(--radius-lg);
  animation: pulso 1.4s ease-in-out infinite;
}
.sk-ult { height: 20rem; margin-bottom: 0.75rem; }
.sk-fila { height: 4rem; margin-bottom: 0.5rem; }
@keyframes pulso { 50% { opacity: 0.5; } }
@media (prefers-reduced-motion: reduce) { .sk { animation: none; } }

.aviso-resumen { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; margin: 0 0 0.75rem; padding: 0.5rem 0.75rem; background: var(--n1); border: 1px solid var(--n3); border-radius: var(--radius-md); font-size: 0.85rem; color: var(--n7); }
.aviso-reintento { min-height: var(--touch-min); padding: 0 0.75rem; background: var(--n2); border: 1px solid var(--border-control); border-radius: var(--radius-md); color: var(--n8); font-family: var(--font-display); font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; cursor: pointer; }
.aviso-reintento:focus-visible { outline: 2px solid var(--judge-white); outline-offset: 1px; }

.vacio {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1rem;
  padding: 2.5rem 1rem;
  background: var(--n1);
  border: 1px solid var(--n3);
  border-radius: var(--radius-lg);
  margin-bottom: 0.75rem;
  text-align: center;
}
.vacio-seg { font-size: 3.5rem; }
.vacio-texto { margin: 0; color: var(--n7); }

.acciones { display: flex; flex-direction: column; gap: 0.5rem; }
.accion {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  min-height: 52px;
  padding: 0 1rem;
  background: var(--n2);
  border: 1px solid var(--n3);
  border-radius: var(--radius-md);
  color: var(--n8);
  font-family: var(--font-display);
  font-size: 1.1rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  cursor: pointer;
}
.accion:hover { background: var(--n3); }
.accion-peligro { color: var(--led-red); }
.accion:focus-visible { outline: 2px solid var(--judge-white); outline-offset: 2px; }
</style>
