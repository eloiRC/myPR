<script setup lang="ts">
import { ref, onMounted, onUnmounted, computed, watch, nextTick } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { Plus, Flag, Sparkles } from 'lucide-vue-next';
import { usePlan } from '../composables/usePlan';
import { hayBloqueActivo } from '../utils/chatPlan';
import { useAuthStore } from '../stores/auth';
import { guardarNuevoEjercicio } from '../utils/ejercicioUtils';
import { apiFetch } from '../services/api';
import { useOffline, colaRequerida } from '../composables/useOffline';
import { nuevaAltaSerie } from '../offline/outbox';
import { RETARDO_DESHACER_MS } from '../offline/sync';
import { detalleEntreno } from '../offline/leer';
import { refrescarLectura, normalizarEdicionEntreno, coachDisponible, esFalloDeRed, TEXTO_NECESITA_CONEXION } from '../offline/glue';
import type { MapaIds, Operacion } from '../offline/tipos';
import { leerVista, guardarVista, resolverIndiceTarjeta } from '../utils/vistaEntreno';
import {
  agruparPorEjercicio, siguientePendiente, infoTrasHecha, proximaSerie, resumenSesion, formatoSesion,
} from '../utils/entreno';
import { duracionSesion, leerMarcas, registrarMarca, borrarMarcas, restaurarMarcas, trasladarMarcas, type MarcasSesion } from '../utils/tiempoSesion';
import Chatbot from '../components/Chatbot.vue';
import BottomSheet from '../components/BottomSheet.vue';
import SerieForm from '../components/SerieForm.vue';
import { ejerciciosSeleccionables } from '../utils/archivado';
import { medidaDe, type Medida, type Unitat } from '../utils/medidas';
import SerieItem from '../components/SerieItem.vue';
import RestTimer from '../components/RestTimer.vue';
import MarcadorSesion from '../components/entreno/MarcadorSesion.vue';
import ModoTarjetas from '../components/entreno/ModoTarjetas.vue';
import PrToast from '../components/entreno/PrToast.vue';
import ResumenSesion from '../components/entreno/ResumenSesion.vue';
import ResumenCoachEntreno from '../components/entreno/ResumenCoachEntreno.vue';
import DatosEntreno from '../components/entreno/DatosEntreno.vue';
import NuevoEjercicioSheet from '../components/entreno/NuevoEjercicioSheet.vue';
import RirRapido from '../components/entreno/RirRapido.vue';
import { usePreguntarRir, admiteRirUnitat } from '../composables/useRir';
import { eliminarConDeshacer, ofrecerDeshacerCola } from '../composables/useDeshacer';
import { useRestTimer, empujarProxima } from '../composables/useRestTimer';
import { registrarEjecutorVista } from '../composables/useHechaNativa';
import { haptico } from '../native/haptico';
import { useCoachAcceso } from '../composables/useCoachAcceso';
import { useRecienMarcada } from '../composables/useRecienMarcada';

const authStore = useAuthStore();

interface Entreno {
  EntrenoId: number;
  UserId: number;
  Data: number;
  CargaTotal: number;
  Nom: string;
  Descripcio: string | null;
  Puntuacio: number | null;
}

interface Serie {
  SerieId: number;
  UserId: number;
  EntrenoId: number;
  ExerciciId: number;
  Kg: number;
  Reps: number;
  Carga: number;
  PR: boolean;
  Completada?: number;
  /** Descanso propio de la serie (s); null = el del ejercicio */
  DescansoSeg?: number | null;
  Data: number;
  /** Solo cliente: operación sin confirmar */
  Pendiente?: boolean;
  PosibleRecord?: boolean;
}

interface Ejercicio {
  ExerciciId: number;
  Nom: string;
  UserId: number;
  PR: number;
  /** Descanso por defecto del ejercicio (s) */
  DescansoSeg?: number | null;
  /** Cómo se mide la serie (reps, s o m) y si usa peso; ausentes en datos antiguos = reps con peso */
  Unitat?: Unitat | null;
  UsaPes?: number | null;
  GrupMuscular1: number | null;
  GrupMuscular2: number | null;
  GrupMuscular3: number | null;
  GrupMuscular4: number | null;
  GrupMuscular5: number | null;
}

interface GrupoMuscular {
  GrupMuscularId: number;
  Nom: string;
}

type ValoresSerie = { ejercicioId: number; kg: number; reps: number; descansoSeg: number | null; rir?: number | null };

const route = useRoute();
const router = useRouter();
// Reactivo: /entreno/123 → /entreno/456 reutiliza este componente y debe recargar
const entrenoId = ref(0);

// Estados
const entreno = ref<Entreno | null>(null);
const series = ref<Serie[]>([]);
const ejercicios = ref<Ejercicio[]>([]);
const gruposMusculares = ref<GrupoMuscular[]>([]);
const isLoading = ref(true);
const isSaving = ref(false);
const error = ref('');

// Hojas inferiores
const showForm = ref(false);
const showDatos = ref(false);
const showTerminar = ref(false);
const showEjercicioModal = ref(false);
// Edición de una serie (la serie se conserva al cerrar para que el contenido no desaparezca durante la animación)
const editOpen = ref(false);
const editSerie = ref<Serie | null>(null);
const editGuardando = ref(false);
const editError = ref('');

// Avisos
const pr = ref<{ open: boolean; ejercicio: string; kg: number; reps: number; medida: Medida; posible: boolean }>({ open: false, ejercicio: '', kg: 0, reps: 0, medida: medidaDe(null), posible: false });
let prTimer: ReturnType<typeof setTimeout> | null = null;
const avisoOk = ref('');
const avisoError = ref('');
let avisoOkTimer: ReturnType<typeof setTimeout> | null = null;
let avisoErrorTimer: ReturnType<typeof setTimeout> | null = null;

// Formularios
const guardandoEjercicio = ref(false);
const errorGuardado = ref('');
const nuevaSerie = ref({ ejercicioId: 0, kg: 0, reps: 0 });
const nuevaSerieError = ref('');

// Modo de vista y tarjetas
const modoVisualizacion = ref<'lista' | 'tarjetas'>('tarjetas');
// Tarjetas: la pantalla cabe entera en el alto visible, sin scroll de la página (solo el interior de la tarjeta si hiciera falta)
const ajustado = computed(() => !isLoading.value && !error.value && !!entreno.value && modoVisualizacion.value === 'tarjetas' && series.value.length > 0);
const serieActualIdx = ref(0);
// Posición recordada: SerieId de la última tarjeta vista (solo se actualiza en modo tarjetas)
const serieIdVista = ref<number | null>(null);
const vistaRestaurada = ref(false);
const completadasMap = ref<Record<number, boolean>>({});
// Serie recién marcada por el usuario (solo esa anima el check)
const { recien, anotar: anotarMarca, olvidar: olvidarMarca } = useRecienMarcada();

// Tiempo de sesión: de la primera a la última serie marcada (los instantes se recuerdan por entreno)
const marcasSesion = ref<MarcasSesion | null>(null);

const restTimer = useRestTimer();
const { coachHabilitado } = useCoachAcceso();
// Entreno vacío: el botón verde abre el chat del coach (con bloque activo, con las preguntas «¿Cómo vienes hoy?»)
const planVista = usePlan();
const bloqueActivoVista = computed(() => hayBloqueActivo(planVista.bloque.value));
const crearConElCoach = () => {
  const query: Record<string, any> = { ...route.query, chat: '1' };
  if (bloqueActivoVista.value) query.prompt = 'hoy'; else delete query.prompt;
  void router.replace({ query });
};
const offline = useOffline();
// Coach: solo con el entreno ya en el servidor y la cola vacía (si no, trabajaría con datos que aún no existen allí)

// ---------- Datos derivados ----------
const isCompletada = (serieId: number) => completadasMap.value[serieId] ?? false;

// Última serie del ejercicio seleccionado en este entreno: sirve de referencia y para prerrellenar
const ultimaSerieEjercicio = computed(() => {
  for (let i = series.value.length - 1; i >= 0; i--) {
    if (series.value[i].ExerciciId === nuevaSerie.value.ejercicioId) return series.value[i];
  }
  return null;
});

const gruposDeEjercicio = (ej: Ejercicio | undefined): string[] => {
  if (!ej) return [];
  return [ej.GrupMuscular1, ej.GrupMuscular2, ej.GrupMuscular3, ej.GrupMuscular4, ej.GrupMuscular5]
    .filter((id): id is number => id !== null && id !== undefined)
    .map(id => gruposMusculares.value.find(g => g.GrupMuscularId === id)?.Nom)
    .filter((nom): nom is string => !!nom);
};
const gruposMuscularesDeSerie = (serie: { ExerciciId: number }): string[] =>
  gruposDeEjercicio(ejercicios.value.find(e => e.ExerciciId === serie.ExerciciId));
const gruposDeId = (id: number): string[] => gruposDeEjercicio(ejercicios.value.find(e => e.ExerciciId === id));
const nombreEjercicioId = (id: number) => ejercicios.value.find(e => e.ExerciciId === id)?.Nom || 'Ejercicio desconocido';
const nombreEjercicio = (serie: { ExerciciId: number }) => nombreEjercicioId(serie.ExerciciId);
// Cómo se mide cada ejercicio (reps/segundos/metros y con o sin peso)
const medidaEjercicioId = (id: number): Medida => medidaDe(ejercicios.value.find(e => e.ExerciciId === id));
const medidaDeSerie = (serie: { ExerciciId: number }): Medida => medidaEjercicioId(serie.ExerciciId);

const ejercicioDe = (id: number) => ejercicios.value.find(e => e.ExerciciId === id);
// Serie que toca a continuación: se empuja a la notificación del descanso (botón «Hecha») cada vez que cambia
// Una sola regla (la misma que infoTrasHecha): la primera pendiente tras la última marcada y, si no hay, la primera pendiente
// (las series saltadas se ofrecen cuando no queda nada detrás; desmarcar una serie la convierte en la próxima)
let ultimaMarcada: number | null = null;
const proximaActual = () => proximaSerie(series.value, isCompletada, entrenoId.value, ejercicioDe, ultimaMarcada);

const grupos = computed(() => agruparPorEjercicio(series.value, isCompletada));
const pendiente = computed(() => siguientePendiente(series.value, isCompletada));
const hechasCount = computed(() => series.value.filter(s => isCompletada(s.SerieId)).length);
const celdasMarcador = computed(() =>
  series.value.map(s => (isCompletada(s.SerieId) ? 'hecha' : s.SerieId === pendiente.value?.SerieId ? 'actual' : 'pendiente') as 'hecha' | 'actual' | 'pendiente'));

// Tira superior: huecos entre tramos y etiqueta (nombre del ejercicio) por serie
const cortesMarcador = computed(() => grupos.value.slice(1).map(g => g.filas[0].idx));
const etiquetasMarcador = computed(() => series.value.map(s => nombreEjercicio(s)));

// Duración: de la primera a la última serie marcada (null sin series hechas → no se muestra)
const duracionSeg = computed(() => duracionSesion(marcasSesion.value, hechasCount.value));
const tiempoSesion = computed(() => (duracionSeg.value === null ? null : formatoSesion(duracionSeg.value)));
const resumen = computed(() => resumenSesion(series.value, isCompletada, duracionSeg.value));

// Orden cronológico de la API (el mismo que usa el reordenado)
const seriesCardOrder = computed(() => series.value.slice());
const serieActual = computed(() => seriesCardOrder.value[serieActualIdx.value] || null);

// ---------- Avisos ----------
const PR_TOAST_MS = 4000;
const celebrarPr = (exerciciId: number, kg: number, reps: number, posible = false) => {
  pr.value = { open: true, ejercicio: nombreEjercicioId(exerciciId), kg, reps, medida: medidaEjercicioId(exerciciId), posible };
  // Solo el récord confirmado vibra; el aviso provisional («¿PR?») no promete nada todavía
  if (!posible) haptico.record();
  if (prTimer) clearTimeout(prTimer);
  prTimer = setTimeout(() => { pr.value.open = false; }, PR_TOAST_MS);
};
const alertWindow = (msg: string) => {
  haptico.error();
  avisoError.value = msg;
  if (avisoErrorTimer) clearTimeout(avisoErrorTimer);
  avisoErrorTimer = setTimeout(() => { avisoError.value = ''; }, 5000);
};
const avisoExito = (msg: string) => {
  avisoOk.value = msg;
  if (avisoOkTimer) clearTimeout(avisoOkTimer);
  avisoOkTimer = setTimeout(() => { avisoOk.value = ''; }, 3000);
};

// ---------- Completadas ----------
const cargarCompletadas = () => {
  const map: Record<number, boolean> = {};
  series.value.forEach(s => { map[s.SerieId] = (s as any).Completada === 1; });
  completadasMap.value = map;
};

// En tarjetas, al marcar la tarjeta que se está viendo se pasa a la siguiente (con una pausa para ver el cambio)
const AVANCE_MS = 450;
let avanceTimer: ReturnType<typeof setTimeout> | null = null;
const avanzarTrasHecha = (serieId: number) => {
  if (modoVisualizacion.value !== 'tarjetas' || serieActual.value?.SerieId !== serieId) return;
  if (avanceTimer) clearTimeout(avanceTimer);
  avanceTimer = setTimeout(() => {
    avanceTimer = null;
    // Solo si el usuario sigue en esa tarjeta y hay una siguiente
    if (modoVisualizacion.value === 'tarjetas' && serieActual.value?.SerieId === serieId && serieActualIdx.value < seriesCardOrder.value.length - 1) {
      serieActualIdx.value++;
    }
  }, AVANCE_MS);
};

/** `sinDescansoSiUltima`: orden «Hecha» de la notificación (no se pregunta el RIR; sin descanso si era la última serie). */
// ---------- RIR opcional tras marcar ----------
const { preguntarRir } = usePreguntarRir();
/**
 * Serie recién marcada a la que se ofrece el RIR. El selector va DENTRO de la tarjeta/fila de esa serie, ocupando su sitio:
 * no es temporal ni flotante, se queda hasta que el usuario elige, lo omite (X) o se va a otra serie. Sin tocar = sin dato.
 * En ejercicios por segundos o metros no se ofrece.
 */
const rirOferta = ref<number | null>(null);
const anuncioRir = ref('');
const cerrarRir = () => {
  rirOferta.value = null;
  anuncioRir.value = '';
};
/** Elegir u omitir cierra el selector y entonces (en tarjetas) se pasa a la serie siguiente, que se retuvo mientras se pedía el RIR */
const resolverRir = () => {
  const id = rirOferta.value;
  cerrarRir();
  if (id !== null) avanzarTrasHecha(id);
};
const numeroDeSerie = (serieId: number) => {
  const s = series.value.find(x => x.SerieId === serieId);
  return s ? series.value.filter(x => x.ExerciciId === s.ExerciciId).findIndex(x => x.SerieId === serieId) + 1 : 0;
};
/** ¿Se debe preguntar el RIR de esta serie? (ajuste activo y ejercicio por repeticiones) */
const pideRir = (serieId: number): boolean => {
  const s = series.value.find(x => x.SerieId === serieId);
  return preguntarRir.value && !!s && admiteRirUnitat(medidaDeSerie(s).unitat);
};
const ofrecerRir = (serieId: number) => {
  rirOferta.value = serieId;
  anuncioRir.value = `Opcional: RIR de la serie ${numeroDeSerie(serieId)}`;
};
const elegirRir = async (rir: number) => {
  const serieId = rirOferta.value;
  resolverRir();
  if (serieId === null) return;
  try {
    // Misma operación de marcar con el RIR: la cola la funde con la marca pendiente si aún no salió
    await colaRequerida().encolar({ kind: 'marcarSerieCompletada', serieId, entrenoId: entrenoId.value, completada: true, previa: true, rir });
    await cargarDesdeVista();
  } catch {
    alertWindow('Error al guardar el RIR');
  }
};
// Si se cambia de tarjeta a mano, la oferta de la serie anterior ya no se ve: se retira (sin dato)
watch([serieActualIdx, modoVisualizacion], () => {
  if (rirOferta.value === null) return;
  if (modoVisualizacion.value === 'tarjetas' && serieActual.value?.SerieId !== rirOferta.value) cerrarRir();
});

const toggleCompletadoCard = async (serieId: number, opciones: { sinDescansoSiUltima?: boolean; tsMs?: number } = {}) => {
  const currentState = completadasMap.value[serieId] ?? false;
  const newState = !currentState;
  // Mantenemos serie.Completada al día para que reconstruir el mapa no pierda cambios
  const setLocal = (state: boolean) => {
    completadasMap.value = { ...completadasMap.value, [serieId]: state };
    const serie = series.value.find(s => s.SerieId === serieId) as any;
    if (serie) serie.Completada = state ? 1 : 0;
  };
  const marcasPrevias = leerMarcas(entrenoId.value);
  // Un único instante para la duración local y para la hora real que se guarda en el servidor
  const ahoraMs = opciones.tsMs ?? Date.now();
  setLocal(newState);
  anotarMarca(serieId, currentState, newState, !opciones.sinDescansoSiUltima);
  ultimaMarcada = newState ? serieId : null;
  if (newState) marcasSesion.value = registrarMarca(entrenoId.value, Math.floor(ahoraMs / 1000));
  else if (!series.value.some(s => isCompletada(s.SerieId))) { borrarMarcas(entrenoId.value); marcasSesion.value = null; }
  if (newState) haptico.hecha(); else haptico.tick();
  if (newState) {
    // Temporizador de descanso (solo al marcar, no al desmarcar): serie > ejercicio > global
    const serieHecha = series.value.find(s => s.SerieId === serieId);
    const ejercicioHecho = serieHecha ? ejercicios.value.find(e => e.ExerciciId === serieHecha.ExerciciId) : undefined;
    // Para la notificación: ejercicio, serie siguiente y serie próxima («Hecha»); si no queda ninguna, el ejercicio recién hecho
    const info = infoTrasHecha(series.value, serieId, isCompletada, entrenoId.value, ejercicioDe);
    // «Última» = tras marcar esta no queda ninguna serie pendiente en el entreno (da igual el orden en que se marcaron).
    // Entonces no hay descanso que esperar: no se arranca y se cierra el que siguiera en marcha (de una serie anterior).
    // Desde la orden nativa («Hecha» de la notificación) la última no cierra aquí: lo hace confirmarHecha y así sale «Entreno completado»
    if (info.proxima) {
      restTimer.iniciarAuto(serieHecha, ejercicioHecho, info);
      // Sin descanso nuevo (descanso 0 o inicio automático apagado) no puede quedar el aviso de fin anterior hablando de otra serie
      if (!restTimer.estado.value && !opciones.sinDescansoSiUltima) restTimer.cerrar();
    } else if (!opciones.sinDescansoSiUltima && esDeHoy()) restTimer.cerrar();
    // Con RIR por pedir, la tarjeta se queda hasta que se elija u omita (entonces avanza)
    if (!opciones.sinDescansoSiUltima && pideRir(serieId)) ofrecerRir(serieId);
    else avanzarTrasHecha(serieId);
  }
  try {
    // `previa`: el valor que ve el usuario ahora (instantánea + cola), para que marcar y desmarcar sin enviar se anule
    // Al desmarcar se borra el RIR que tuviera; al marcar no se manda (queda sin dato hasta que el usuario lo elija)
    const tieneRir = (series.value.find(s => s.SerieId === serieId) as any)?.Rir != null;
    await colaRequerida().encolar({ kind: 'marcarSerieCompletada', serieId, entrenoId: entrenoId.value, completada: newState, previa: currentState, ...(!newState && tieneRir ? { rir: null } : {}), ...(newState ? { fetaEl: ahoraMs } : {}) });
    if (!newState && rirOferta.value === serieId) cerrarRir();
    await cargarDesdeVista();
    return true;
  } catch {
    setLocal(currentState);
    olvidarMarca();
    if (rirOferta.value === serieId) cerrarRir();
    restaurarMarcas(entrenoId.value, marcasPrevias);
    marcasSesion.value = marcasPrevias;
    alertWindow('Error al guardar el estado de la serie');
    return false;
  }
};



// ---------- Modo tarjetas ----------
const primerIdxNoCompletado = () => {
  for (let i = 0; i < seriesCardOrder.value.length; i++) {
    if (!isCompletada(seriesCardOrder.value[i].SerieId)) return i;
  }
  return 0;
};

const cambiarModoTarjetas = () => {
  modoVisualizacion.value = 'tarjetas';
  // Si hay una posición guardada de este entreno la respetamos; si no, la primera serie sin completar
  const guardada = leerVista(entrenoId.value);
  serieActualIdx.value = resolverIndiceTarjeta(guardada?.serieId, seriesCardOrder.value, primerIdxNoCompletado);
};

// Restaura modo y tarjeta al cargar (una sola vez, cuando ya hay series)
const restaurarVista = () => {
  if (vistaRestaurada.value) return;
  vistaRestaurada.value = true;
  const guardada = leerVista(entrenoId.value);
  if (!guardada) {
    // Sin vista guardada: tarjetas, en la primera serie sin hacer
    if (seriesCardOrder.value.length > 0) serieActualIdx.value = primerIdxNoCompletado();
    return;
  }
  serieIdVista.value = guardada.serieId;
  if (guardada.modo === 'tarjetas' && seriesCardOrder.value.length > 0) {
    modoVisualizacion.value = 'tarjetas';
    serieActualIdx.value = resolverIndiceTarjeta(guardada.serieId, seriesCardOrder.value, primerIdxNoCompletado);
  }
};

// Persistimos cada cambio de modo o de tarjeta (solo tras restaurar, para no pisar lo guardado)
watch([modoVisualizacion, () => serieActual.value?.SerieId], () => {
  if (!vistaRestaurada.value) return;
  if (modoVisualizacion.value === 'tarjetas' && serieActual.value) serieIdVista.value = serieActual.value.SerieId;
  guardarVista(entrenoId.value, { modo: modoVisualizacion.value, serieId: serieIdVista.value });
});

// Si se borran series y el índice se sale del rango, volvemos a la última
watch(() => series.value.length, (n) => {
  if (serieActualIdx.value >= n) serieActualIdx.value = Math.max(0, n - 1);
});

// Al cambiar de modo, de tarjeta o de entreno la fila o tarjeta se monta de nuevo: no debe repetir la animación
watch([modoVisualizacion, serieActualIdx, entrenoId], olvidarMarca);

// ---------- Cargas de datos ----------
// Una sola fuente de verdad: la vista local (instantánea del servidor + cola de cambios). Se pinta al instante desde ahí
// y se refresca en segundo plano desde el servidor cuando hay red; las lecturas frescas pasan siempre por aplicarLectura.
const capitalize = (s: string) => s.replace(/(^\w{1})|(\s+\w{1})/g, letter => letter.toUpperCase());

let cargaSeq = 0;
let vistaSeq = 0;
let posibleTimer: ReturnType<typeof setTimeout> | null = null;
const POSIBLE_RETARDO_MS = 600;

type Carga = 'completo' | 'parcial' | 'ninguno';
let ultimaCarga: Carga = 'ninguno';
/**
 * Lee instantánea + cola y pinta. `completo` = el entreno y sus series son fiables; `parcial` = solo se conoce su fila de la lista
 * (nunca se abrió con red): no se pinta, porque «0 series» sería falso; `ninguno` = no está en la vista.
 */
const cargarDesdeVista = async (): Promise<Carga> => {
  const c = offline.cola.value;
  if (!c) return 'ninguno';
  const mi = ++vistaSeq;
  const id = entrenoId.value;
  const [{ vista, mapa }, snap] = await Promise.all([c.vista(), c.db.leerSnapshot()]);
  if (mi !== vistaSeq || id !== entrenoId.value) return ultimaCarga; // llegó una lectura más nueva
  // Se fusiona con lo que ya se tiene (un ejercicio recién creado puede no estar aún en la instantánea)
  const delSnap = snap.ejercicios as unknown as Ejercicio[];
  const sueltos = ejercicios.value.filter(e => !delSnap.some(x => x.ExerciciId === e.ExerciciId));
  ejercicios.value = [...delSnap, ...sueltos];
  if (snap.grupos.length) gruposMusculares.value = snap.grupos as unknown as GrupoMuscular[];
  const det = detalleEntreno(vista, id, mapa);
  if (!det) return (ultimaCarga = 'ninguno');
  const eid = det.entreno.EntrenoId;
  const fiable = eid < 0 || det.series.length > 0 || !!snap.detalle?.[String(eid)];
  if (!fiable) return (ultimaCarga = 'parcial');
  entreno.value = { ...det.entreno, CargaTotal: parseFloat((det.entreno.CargaTotal / 1000).toFixed(2)) } as Entreno;
  series.value = det.series as unknown as Serie[];
  cargarCompletadas();
  restaurarVista();
  elegirEjercicioPorDefecto();
  return (ultimaCarga = 'completo');
};

const elegirEjercicioPorDefecto = () => {
  // Por defecto en «Nueva serie», solo ejercicios activos (los archivados siguen en la lista para los nombres)
  const activos = ejerciciosSeleccionables(ejercicios.value);
  if (activos.some(e => e.ExerciciId === nuevaSerie.value.ejercicioId)) return;
  // Con el formulario abierto no se cambia el ejercicio elegido por debajo del usuario
  if (showForm.value && ejercicios.value.some(e => e.ExerciciId === nuevaSerie.value.ejercicioId)) return;
  const lastSaved = localStorage.getItem('lastSelectedExerciseId');
  if (lastSaved && activos.some(e => e.ExerciciId === Number(lastSaved))) {
    nuevaSerie.value.ejercicioId = Number(lastSaved);
  } else if (activos.length > 0) {
    nuevaSerie.value.ejercicioId = activos[0].ExerciciId;
  }
};

/** Pide al servidor lo que pasa por la instantánea (entreno, ejercicios, grupos). Con red caída lanza; el llamador decide si lo muestra. */
const refrescarDelServidor = async () => {
  const c = colaRequerida();
  const id = entrenoId.value;
  const tareas: Promise<unknown>[] = [
    refrescarLectura(c, async () => ({ tipo: 'ejercicios' as const, datos: await apiFetch<any[]>('/api/getExercicis', {}) })),
    refrescarLectura(c, async () => {
      const g = await apiFetch<any[]>('/api/getGrupsMusculars', {});
      return { tipo: 'grupos' as const, datos: Array.isArray(g) ? g : [] };
    }),
  ];
  if (id > 0) {
    tareas.push(refrescarLectura(c, async () => {
      const d = await apiFetch<{ entreno: any[]; series: any[] }>('/api/getEntreno', { entrenoId: id });
      if (!d.entreno?.[0]) throw Object.assign(new Error('Este entreno ya no existe.'), { noExiste: true });
      return { tipo: 'entreno' as const, entreno: d.entreno[0], series: d.series };
    }));
  }
  // Si alguna lectura se rechaza por haber cambiado la cola mientras tanto, se repite al quedar vacía (alVaciarse)
  await Promise.all(tareas);
};

const loadEntreno = async () => {
  if (!authStore.isAuthenticated) return router.push('/login');
  const seq = ++cargaSeq;
  const hayCache = (await cargarDesdeVista()) === 'completo';
  if (seq !== cargaSeq) return;
  error.value = '';
  isLoading.value = !hayCache; // con datos guardados no hay esqueleto: se pinta ya
  try {
    await refrescarDelServidor();
    if (seq !== cargaSeq) return;
    const ok = (await cargarDesdeVista()) === 'completo';
    if (!ok && seq === cargaSeq) error.value = 'No se encontró el entreno.';
  } catch (err: any) {
    // Con datos guardados el fallo se calla (la píldora «Sin conexión» ya avisa); sin ellos se explica
    if (seq === cargaSeq && err?.noExiste) {
      error.value = 'Este entreno ya no existe (se borró desde otro dispositivo).';
    } else if (seq === cargaSeq && !hayCache) {
      error.value = esFalloDeRed(err) ? `${TEXTO_NECESITA_CONEXION}: este entreno todavía no está guardado en el dispositivo.` : (err?.message || 'No se pudo cargar el entreno.');
    }
  } finally {
    if (seq === cargaSeq) isLoading.value = false;
  }
};

const loadEjercicios = async () => {
  try {
    let frescos: any[] | null = null;
    await refrescarLectura(colaRequerida(), async () => {
      frescos = await apiFetch<any[]>('/api/getExercicis', {});
      return { tipo: 'ejercicios' as const, datos: frescos };
    });
    // Es la verdad del servidor aunque la lectura no se guardara: se usa tal cual
    if (frescos) ejercicios.value = frescos;
  } catch (e) { console.error(e); }
  elegirEjercicioPorDefecto();
};

const loadGruposMusculares = async () => {
  try {
    const data = await apiFetch<any[]>('/api/getGrupsMusculars', {});
    gruposMusculares.value = Array.isArray(data) ? data : [];
  } catch (e) { console.error(e); }
};

// /entreno/actual: el entreno de hoy (uno solo, local si no hay red) y se navega a él
const resolverActual = async () => {
  const seq = ++cargaSeq;
  try {
    isLoading.value = true;
    error.value = '';
    const c = colaRequerida();
    // Con red se intenta traer la lista reciente para adoptar un entreno de hoy ya existente en otro dispositivo
    try {
      const ahora = Math.floor(Date.now() / 1000);
      await refrescarLectura(c, async () => {
        const lista = await apiFetch<any[]>('/api/getEntrenos', { dataInici: ahora - 60 * 24 * 3600, dataFi: ahora + 3600 });
        return { tipo: 'entrenos' as const, datos: Array.isArray(lista) ? lista : [], desde: ahora - 60 * 24 * 3600, hasta: ahora + 3600 };
      });
    } catch { /* sin red: se usa lo guardado */ }
    const hoy = await c.asegurarEntrenoDeHoy();
    if (seq !== cargaSeq) return;
    // Conserva la query (chat=1): el watcher de la ruta cargará el entreno
    await router.replace({ name: 'detalleEntreno', params: { id: String(hoy.entrenoId) }, query: { ...route.query } });
  } catch (err: any) {
    if (seq === cargaSeq) { error.value = err?.message || 'No se pudo abrir el entreno de hoy'; isLoading.value = false; }
  }
};

const resetearEstado = () => {
  entreno.value = null;
  series.value = [];
  completadasMap.value = {};
  modoVisualizacion.value = 'tarjetas';
  serieActualIdx.value = 0;
  serieIdVista.value = null;
  vistaRestaurada.value = false;
  error.value = '';
  showForm.value = false;
  showDatos.value = false;
  showTerminar.value = false;
  editOpen.value = false;
  pr.value.open = false;
};

const cargarRuta = async () => {
  if (!authStore.isAuthenticated) return router.push('/login');
  const p = route.params.id;
  resetearEstado();
  if (p === 'actual') return resolverActual();
  const id = Number(p);
  if (!Number.isInteger(id) || id === 0) {
    error.value = 'Entreno no válido';
    isLoading.value = false;
    return;
  }
  if (id < 0) {
    // Un id local que ya se resolvió (enlace viejo, historial): se pasa al real
    const real = (await offline.cola.value?.db.leerMapa())?.entrenos[String(id)];
    if (real !== undefined) { trasladarMarcas(id, real); await router.replace({ name: 'detalleEntreno', params: { id: String(real) }, query: { ...route.query } }); return; }
  }
  entrenoId.value = id;
  // El reloj de sesión sobrevive a recargar: se recuerdan la primera y la última serie marcadas
  // Si el entreno era local y ya se resolvió (pantalla cerrada), las marcas se llevan al id real
  marcasSesion.value = leerMarcas(id);
  await loadEntreno();
};

// Al resolverse un entreno local (id negativo → real) la ruta se reemplaza sin recargar la pantalla
let saltarRuta = '';
watch(() => route.params.id, (nuevo, viejo) => {
  if (route.name !== 'detalleEntreno' || !nuevo || nuevo === viejo) return;
  if (String(nuevo) === saltarRuta) { saltarRuta = ''; return; }
  cargarRuta();
});

// Abrir el coach por URL (?chat=1, p. ej. al recargar) pasa por la misma comprobación que el botón
watch(() => [route.query.chat, entrenoId.value] as const, async ([c]) => {
  if (c !== '1' || route.name !== 'detalleEntreno' || entrenoId.value === 0) return;
  const r = await coachDisponible(offline.cola.value, entrenoId.value);
  if (r.ok) return;
  alertWindow(r.motivo ?? 'Sincroniza primero');
  const { chat: _quitar, ...resto } = route.query;
  router.replace({ query: resto });
}, { immediate: true });

// ---------- Capa offline: reacciones a la cola ----------
// Cada cambio de la cola (envío, confirmación, otra pestaña) relee el modelo: la pantalla nunca se queda con datos propios sueltos
watch(offline.version, () => { void cargarDesdeVista().catch(() => {}); });

const alResolverIds = async (mapa: MapaIds) => {
  const actual = entrenoId.value;
  const real = actual < 0 ? mapa.entrenos[String(actual)] : undefined;
  if (real !== undefined && route.name === 'detalleEntreno') {
    const guardada = leerVista(actual);
    entrenoId.value = real;
    saltarRuta = String(real);
    if (guardada) guardarVista(real, guardada);
    marcasSesion.value = trasladarMarcas(actual, real);
    if (rirOferta.value !== null) cerrarRir();
    await router.replace({ name: 'detalleEntreno', params: { id: String(real) }, query: { ...route.query } });
  }
  await cargarDesdeVista();
};

// Cola vacía: se relee el entreno del servidor (banderas de récord, orden real, kg forzado a 0 sin peso)
const relecturaTrasVaciar = async () => {
  try {
    await refrescarDelServidor();
    await cargarDesdeVista();
  } catch { /* sin red: se queda lo que hay */ }
};
// Confirmación real del servidor: de ahí sale el aviso de récord (`newPr`), nunca de deducirlo de la vista
const alConfirmar = (op: Operacion, resp: any) => {
  if (op.kind !== 'crearSerie' && op.kind !== 'editarSerie') return;
  if (op.entrenoId !== entrenoId.value && entrenoId.value > 0) return;
  if (resp?.newPr === true) {
    if (posibleTimer) { clearTimeout(posibleTimer); posibleTimer = null; }
    celebrarPr(op.exerciciId, op.kg, op.reps);
  } else if (op.kind === 'crearSerie') {
    if (posibleTimer) { clearTimeout(posibleTimer); posibleTimer = null; }
    if (pr.value.posible) pr.value.open = false; // no era récord: se retira el aviso provisional
  }
};
let quitarConfirmar: (() => void) | null = null;
let quitarIds: (() => void) | null = null;
let quitarVacia: (() => void) | null = null;

watch(() => nuevaSerie.value.ejercicioId, (newId) => {
  if (newId) {
    try { localStorage.setItem('lastSelectedExerciseId', newId.toString()); } catch { /* sin almacenamiento */ }
    // Al cambiar de ejercicio con el formulario abierto, tomamos su última serie como base
    if (showForm.value) prefillDesdeUltimaSerie();
  }
});

// ---------- Nueva serie ----------
const prefillDesdeUltimaSerie = () => {
  const ultima = ultimaSerieEjercicio.value;
  if (ultima) {
    nuevaSerie.value.kg = ultima.Kg;
    nuevaSerie.value.reps = ultima.Reps;
  }
};

const abrirFormularioSerie = () => {
  // Si no hay valores, empezamos desde la última serie de ese ejercicio
  if (nuevaSerie.value.kg <= 0 || nuevaSerie.value.reps <= 0) prefillDesdeUltimaSerie();
  nuevaSerieError.value = '';
  showForm.value = true;
};

// El formulario avisa cuando el usuario elige otro ejercicio
const onEjercicioNuevaSerie = (id: number) => { nuevaSerie.value.ejercicioId = id; };

/** Encola el alta de la serie (se ve al instante) y la envía en cuanto hay red. Devuelve true si quedó guardada. */
const crearSerie = async (valores: ValoresSerie): Promise<boolean> => {
  nuevaSerieError.value = '';
  try {
    isSaving.value = true;
    const medida = medidaEjercicioId(valores.ejercicioId);
    const alta = nuevaAltaSerie({
      entrenoId: entrenoId.value, exerciciId: valores.ejercicioId, kg: medida.usaPes ? valores.kg : 0, reps: valores.reps, descansoSeg: valores.descansoSeg,
    });
    await colaRequerida().encolar(alta);
    await cargarDesdeVista();
    // Récord: el definitivo llega con la confirmación del servidor (alConfirmar, con su `newPr`). Mientras tanto, y solo si la
    // serie sigue sin confirmar tras un momento (sin red o red lenta), se enseña «Posible récord»: con red no parpadea.
    if (posibleTimer) clearTimeout(posibleTimer);
    posibleTimer = setTimeout(() => {
      posibleTimer = null;
      const s = series.value.find(x => x.SerieId === alta.localId);
      if (s?.PosibleRecord && !pr.value.open) celebrarPr(valores.ejercicioId, alta.kg, alta.reps, true);
    }, POSIBLE_RETARDO_MS);
    return true;
  } catch (e: any) {
    nuevaSerieError.value = e?.message || 'No se pudo guardar la serie. Inténtalo de nuevo.';
    return false;
  } finally {
    isSaving.value = false;
  }
};

const guardarSerie = async (valores: ValoresSerie) => {
  // Mantenemos ejercicio, peso y reps como valores de partida de la siguiente serie (el descanso no se arrastra)
  nuevaSerie.value = { ejercicioId: valores.ejercicioId, kg: valores.kg, reps: valores.reps };
  if (await crearSerie(valores)) showForm.value = false;
};

// ---------- Editar / borrar ----------
const abrirEdicion = (serie: Serie) => {
  editSerie.value = serie;
  editError.value = '';
  editOpen.value = true;
};

const cerrarEdicion = () => {
  if (showEjercicioModal.value) return; // la hoja de «nuevo ejercicio» está encima
  editOpen.value = false;
};

const cerrarFormulario = () => {
  if (showEjercicioModal.value) return;
  showForm.value = false;
};

const guardarEdicion = async (valores: ValoresSerie) => {
  const serie = editSerie.value;
  if (!serie || !entreno.value) return;
  editGuardando.value = true;
  editError.value = '';
  try {
    const medida = medidaEjercicioId(valores.ejercicioId);
    // `descansoSeg` se manda siempre (número o null): omitirlo no lo tocaría y el servidor lo trataría distinto
    await colaRequerida().encolar({
      kind: 'editarSerie', serieId: serie.SerieId, entrenoId: entrenoId.value,
      exerciciId: valores.ejercicioId, kg: medida.usaPes ? valores.kg : 0, reps: valores.reps, descansoSeg: valores.descansoSeg ?? null,
    });
    // RIR cambiado en el editor: misma operación de marcar (conserva el estado hecha/pendiente) con el nuevo valor
    if (valores.rir !== undefined && (valores.rir ?? null) !== ((serie as any).Rir ?? null)) {
      const hecha = isCompletada(serie.SerieId);
      await colaRequerida().encolar({ kind: 'marcarSerieCompletada', serieId: serie.SerieId, entrenoId: entrenoId.value, completada: hecha, previa: hecha, rir: valores.rir });
    }
    await cargarDesdeVista();
    const s = series.value.find(x => x.SerieId === serie.SerieId);
    if (s?.PosibleRecord) celebrarPr(valores.ejercicioId, valores.kg, valores.reps, true);
    editOpen.value = false;
  } catch (e: any) {
    editError.value = e?.message || 'No se pudieron guardar los cambios. Inténtalo de nuevo.';
  } finally {
    editGuardando.value = false;
  }
};

// Borra una serie con opción de deshacer: sale ya de la pantalla y el borrado va a la cola con un retardo (noAntesDe) durante el que se puede deshacer
const eliminarSerie = async (serie: Serie) => {
  const serieId = serie.SerieId;
  const cola = colaRequerida();
  const nuevo = { kind: 'borrarSerie' as const, serieId, entrenoId: entrenoId.value };
  try {
    if (cola.modo === 'offline') {
      const op = await cola.encolar({ ...nuevo, noAntesDe: Date.now() + RETARDO_DESHACER_MS });
      await cargarDesdeVista();
      if (op) {
        ofrecerDeshacerCola({
          mensaje: 'Serie eliminada',
          deshacer: () => cola.deshacer(op.id),
          yaNoSePuede: () => alertWindow('Ya no se puede deshacer'),
          alDeshacer: () => { void cargarDesdeVista(); },
        });
      }
    } else {
      // Sin IndexedDB no hay cola persistente: se confirma tras el plazo, como antes
      const idx = series.value.findIndex(s => s.SerieId === serieId);
      if (idx === -1) return;
      eliminarConDeshacer({
        mensaje: 'Serie eliminada',
        aplicar: () => { series.value.splice(idx, 1); },
        revertir: () => { if (!series.value.some(s => s.SerieId === serieId)) series.value.splice(Math.min(idx, series.value.length), 0, serie); },
        confirmar: async () => { await cola.encolar(nuevo); await cargarDesdeVista(); },
      });
    }
  } catch (e: any) {
    alertWindow(e?.message || 'No se pudo eliminar la serie');
  }
};

const eliminarDesdeEdicion = () => {
  if (!editSerie.value) return;
  eliminarSerie(editSerie.value);
  editOpen.value = false;
};

// ---------- Datos y nombre del entreno ----------
const guardarDatos = async (valores: { descripcio: string; puntuacio: number }) => {
  if (!entreno.value) return;
  await colaRequerida().encolar({ kind: 'editarEntreno', entrenoId: entrenoId.value, ...normalizarEdicionEntreno({ descripcio: valores.descripcio, puntuacio: valores.puntuacio }) });
  await cargarDesdeVista();
};

const guardarNombre = async (nombre: string) => {
  if (!entreno.value) return;
  const nuevoNom = nombre.trim() || 'Sin nombre';
  if (nuevoNom === entreno.value.Nom) return;
  try {
    await colaRequerida().encolar({
      kind: 'editarEntreno', entrenoId: entrenoId.value,
      ...normalizarEdicionEntreno({ nom: nuevoNom, descripcio: entreno.value.Descripcio || '', puntuacio: entreno.value.Puntuacio }),
    });
    await cargarDesdeVista();
  } catch {
    alertWindow('Error al guardar el nombre');
  }
};

// ---------- Crear ejercicio ----------
const newExercici = async (valores: { Nom: string; gruposMusculares: number[] }) => {
  const newName = capitalize(valores.Nom);
  if (ejercicios.value.some(v => v.Nom == newName)) {
    errorGuardado.value = 'Ya existe un ejercicio con ese nombre';
    return;
  }
  guardandoEjercicio.value = true;
  errorGuardado.value = '';

  await guardarNuevoEjercicio(valores, async (id) => {
    await loadEjercicios();
    nuevaSerie.value.ejercicioId = id;
    try { localStorage.setItem('lastSelectedExerciseId', id.toString()); } catch { /* sin almacenamiento */ }
    showEjercicioModal.value = false;
    avisoExito('Ejercicio creado');
  }, (err) => { errorGuardado.value = err; });
  guardandoEjercicio.value = false;
};

const abrirModalEjercicio = () => {
  errorGuardado.value = '';
  showEjercicioModal.value = true;
  if (gruposMusculares.value.length === 0) loadGruposMusculares();
};

// ---------- Tira superior como navegación ----------
// En tarjetas el cursor es la tarjeta actual; en lista, la serie que queda justo bajo la banda.
const indiceScroll = ref(0);
const indiceCursor = computed(() => (modoVisualizacion.value === 'tarjetas' ? serieActualIdx.value : indiceScroll.value));
let bloqueoScroll = 0;
let rafScroll = 0;

const bordeBanda = () => document.querySelector('.marcador')?.getBoundingClientRect().bottom ?? 0;

const actualizarIndiceScroll = () => {
  rafScroll = 0;
  if (modoVisualizacion.value !== 'lista' || Date.now() < bloqueoScroll) return;
  const corte = bordeBanda() + 8;
  const filas = document.querySelectorAll<HTMLElement>('[data-serie-id]');
  let idx = Math.max(0, series.value.length - 1);
  for (const el of filas) {
    if (el.getBoundingClientRect().bottom > corte) {
      const i = series.value.findIndex(s => s.SerieId === Number(el.dataset.serieId));
      if (i >= 0) idx = i;
      break;
    }
  }
  indiceScroll.value = idx;
};
const alHacerScroll = () => { if (!rafScroll) rafScroll = requestAnimationFrame(actualizarIndiceScroll); };

const irASerie = (i: number) => {
  const s = series.value[i];
  if (!s) return;
  if (modoVisualizacion.value === 'tarjetas') { serieActualIdx.value = i; return; }
  indiceScroll.value = i;
  bloqueoScroll = Date.now() + 400;
  const fila = document.querySelector<HTMLElement>(`[data-serie-id="${s.SerieId}"]`);
  if (!fila) return;
  // La primera fila de un tramo lleva su cabecera (nombre del ejercicio): se apunta a ella
  const destino = grupos.value.some(g => g.filas[0].serie.SerieId === s.SerieId) ? (fila.closest('section') ?? fila) : fila;
  window.scrollTo({ top: Math.max(0, destino.getBoundingClientRect().top + window.scrollY - bordeBanda() - 8) });
};

watch([modoVisualizacion, () => series.value.length], () => nextTick(actualizarIndiceScroll));

// ---------- Cabecera ----------
const abrirCoach = async () => {
  // El entrenador lee del servidor: solo con el entreno ya allí y nada pendiente de enviar
  const r = await coachDisponible(offline.cola.value, entrenoId.value);
  if (!r.ok) { alertWindow(r.motivo ?? 'Sincroniza primero'); return; }
  router.replace({ query: { ...route.query, chat: '1' } });
};
const volver = () => router.push('/entrenos');

const terminar = () => {
  showTerminar.value = false;
  router.push('/entrenos');
};

let quitarEjecutor: (() => void) | null = null;
// Marcada, desmarcada, editada, borrada o cambio de entreno: la notificación del descanso muestra siempre la serie correcta
// Un entreno de otro día solo la cambia si es el dueño actual; «completado» solo si acabas de marcar la última serie de hoy
const esDeHoy = () => !!entreno.value && new Date(entreno.value.Data * 1000).toDateString() === new Date().toDateString();
watch([series, completadasMap, entrenoId], () => {
  if (!series.value.length) return;
  const p = proximaActual();
  const hoy = esDeHoy();
  const completado = p === null && hoy && ultimaMarcada !== null && series.value.every(s => isCompletada(s.SerieId));
  empujarProxima(p, entrenoId.value, hoy, completado);
}, { deep: true });
// Otro entreno: la «última marcada» del anterior no vale
watch(entrenoId, () => { ultimaMarcada = null; cerrarRir(); });

onMounted(() => {
  // Las órdenes «Hecha» de la notificación pasan por la misma función que el botón de la tarjeta
  quitarEjecutor = registrarEjecutorVista({
    // Solo con los datos de ESE entreno ya cargados (los ids de la orden llegan resueltos a reales): si no, se usa la cola
    coincide: (id) => !isLoading.value && entreno.value?.EntrenoId === id,
    ejecutor: {
      listo: () => !isLoading.value && series.value.length > 0,
      estaHecha: async (id) => (series.value.some(s => s.SerieId === id) ? isCompletada(id) : null),
      marcar: async (id, ts) => {
        if (isCompletada(id)) return;
        // Si no se pudo guardar se lanza: la orden no se confirma y el nativo la conserva para reintentarla
        if (!(await toggleCompletadoCard(id, { sinDescansoSiUltima: true, tsMs: ts }))) throw new Error('No se pudo marcar la serie');
      },
      proxima: async () => proximaActual(),
    },
  });
  quitarConfirmar = offline.cola.value?.alConfirmar(alConfirmar) ?? null;
  quitarIds = offline.alResolverIds(m => { void alResolverIds(m); });
  quitarVacia = offline.alVaciarse(() => { void relecturaTrasVaciar(); });
  cargarRuta();
  window.addEventListener('scroll', alHacerScroll, { passive: true });
});
onUnmounted(() => {
  quitarEjecutor?.();
  quitarIds?.();
  quitarConfirmar?.();
  cerrarRir();
  if (posibleTimer) clearTimeout(posibleTimer);
  quitarVacia?.();
  window.removeEventListener('scroll', alHacerScroll);
  if (rafScroll) cancelAnimationFrame(rafScroll);
  if (prTimer) clearTimeout(prTimer);
  if (avanceTimer) clearTimeout(avanceTimer);
  if (avisoOkTimer) clearTimeout(avisoOkTimer);
  if (avisoErrorTimer) clearTimeout(avisoErrorTimer);
});

// ---------- Reordenado (arrastre con ratón o pulsación larga) ----------
const dragSerieId = ref<number | null>(null);
const onDragStart = (id: number | null) => { dragSerieId.value = id; };
const onDrop = async (targetId: number) => {
  if (dragSerieId.value === null) return;
  const fromIdx = series.value.findIndex(s => s.SerieId === dragSerieId.value);
  const toIdx = series.value.findIndex(s => s.SerieId === targetId);
  dragSerieId.value = null;
  if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return;

  const prevOrder = [...series.value];
  const [moved] = series.value.splice(fromIdx, 1);
  series.value.splice(toIdx, 0, moved);

  try {
    // Orden completo (idempotente): la cola fusiona varios reordenados seguidos en uno
    await colaRequerida().encolar({ kind: 'fijarOrdenSeries', entrenoId: entrenoId.value, serieIds: series.value.map(s => s.SerieId) });
    await cargarDesdeVista();
  } catch (e) {
    series.value = prevOrder;
    alertWindow('No se pudo reordenar. Inténtalo de nuevo.');
  }
};

const irAEjercicio = (id: number) => router.push(`/ejercicio/${id}`);
</script>

<template>
  <div class="detalle-entreno" :class="{ 'detalle-entreno--ajustado': ajustado }">
    <!-- Avisos (la región viva del récord está dentro de PrToast) -->
    <PrToast :open="pr.open" :ejercicio="pr.ejercicio" :kg="pr.kg" :reps="pr.reps" :medida="pr.medida" :posible="pr.posible" />
    <!-- Contenedores persistentes: los lectores solo anuncian de forma fiable cambios dentro de una región ya presente -->
    <div role="status" aria-live="polite"><div v-if="avisoOk" class="aviso aviso--ok">{{ avisoOk }}</div></div>
    <div role="alert"><div v-if="avisoError" class="aviso aviso--alerta">{{ avisoError }}</div></div>

    <div v-if="isLoading" class="estado" role="status"><p>Cargando…</p></div>
    <div v-else-if="error" class="estado estado--error" role="alert">
      <p>{{ error }}</p>
      <button type="button" class="btn btn-secondary" @click="cargarRuta">Reintentar</button>
      <button type="button" class="btn btn-quiet" @click="volver">Volver a entrenos</button>
    </div>

    <template v-else-if="entreno">
      <MarcadorSesion
        :nombre="entreno.Nom"
        :hechas="hechasCount"
        :total="series.length"
        :celdas="celdasMarcador"
        :cortes="cortesMarcador"
        :etiquetas="etiquetasMarcador"
        :indice="indiceCursor"
        :compacto="ajustado"
        @ir="irASerie"
        @volver="volver"
        @renombrar="guardarNombre"
        @datos="showDatos = true"
        :coach="coachHabilitado"
        @coach="abrirCoach"
      >
        <template #descanso><RestTimer /></template>
      </MarcadorSesion>

      <!-- Barra de herramientas -->
      <div v-if="series.length > 0" class="herramientas">
        <div class="segmento" role="group" aria-label="Vista de las series">
          <button type="button" class="segmento-btn" :class="{ activo: modoVisualizacion === 'lista' }" :aria-pressed="modoVisualizacion === 'lista'" @click="modoVisualizacion = 'lista'">Lista</button>
          <button type="button" class="segmento-btn" :class="{ activo: modoVisualizacion === 'tarjetas' }" :aria-pressed="modoVisualizacion === 'tarjetas'" @click="cambiarModoTarjetas">Tarjetas</button>
        </div>
        <button v-if="ajustado" type="button" class="btn btn-secondary anadir-icono" aria-label="Añadir serie" @click="abrirFormularioSerie"><Plus :size="22" :stroke-width="2.5" aria-hidden="true" /></button>
        <button v-if="hechasCount > 0" type="button" class="btn btn-secondary terminar" aria-label="Terminar entreno" @click="showTerminar = true"><Flag :size="18" :stroke-width="2.25" aria-hidden="true" />Terminar</button>
      </div>

      <!-- RIR opcional: va dentro de la tarjeta (tarjetas) o bajo la fila (lista) de la serie recién marcada -->
      <p class="sr-only" role="status" aria-live="polite">{{ anuncioRir }}</p>

      <!-- Entreno completado: acceso al resumen del entrenador IA -->
      <div v-if="coachHabilitado && entrenoId > 0 && series.length > 0 && hechasCount === series.length" class="completado-coach">
        <span>Entreno completado</span>
        <button type="button" class="btn btn-secondary" @click="showTerminar = true">Ver resumen</button>
      </div>

      <!-- MODO LISTA: series agrupadas por ejercicio -->
      <div v-if="modoVisualizacion === 'lista' && series.length > 0" class="grupos">
        <section v-for="g in grupos" :key="g.filas[0].serie.SerieId" class="grupo" :aria-label="nombreEjercicioId(g.ejercicioId)">
          <header class="grupo-cab">
            <button type="button" class="grupo-nombre" @click="irAEjercicio(g.ejercicioId)">{{ nombreEjercicioId(g.ejercicioId) }}</button>
            <span class="grupo-cuenta" role="img" :aria-label="`${g.hechas} de ${g.filas.length} series hechas`">{{ g.hechas }}<span class="grupo-total">/{{ g.filas.length }}</span></span>
          </header>
          <ul v-if="gruposDeId(g.ejercicioId).length" class="chips" aria-label="Músculos">
            <li v-for="m in gruposDeId(g.ejercicioId)" :key="m" class="chip-m">{{ m }}</li>
          </ul>
          <div class="grupo-filas">
            <template v-for="f in g.filas" :key="f.serie.SerieId">
              <SerieItem
                :serie="f.serie"
                :medida="medidaDeSerie(f.serie)"
                :n="f.n"
                :completada="isCompletada(f.serie.SerieId)"
                :recien="recien === f.serie.SerieId"
                :actual="f.serie.SerieId === pendiente?.SerieId"
                @toggle="toggleCompletadoCard"
                @edit="abrirEdicion"
                @drag-start="onDragStart"
                @drop="onDrop"
              />
              <RirRapido v-if="rirOferta === f.serie.SerieId" :n="f.n" @elegir="elegirRir" @cerrar="resolverRir" />
            </template>
          </div>
        </section>
        <p class="pista-reordenar">Mantén pulsada una serie para moverla.</p>
      </div>

      <!-- MODO TARJETAS -->
      <ModoTarjetas
        v-else-if="modoVisualizacion === 'tarjetas' && series.length > 0"
        :series="seriesCardOrder"
        :indice="serieActualIdx"
        :hechas="completadasMap"
        :nombre-de="nombreEjercicio"
        :medida-de="medidaDeSerie"
        :grupos-de="gruposMuscularesDeSerie"
        :rir-serie-id="rirOferta"
        :recien-id="recien"
        @elegir-rir="elegirRir"
        @omitir-rir="resolverRir"
        @update:indice="serieActualIdx = $event"
        @toggle="toggleCompletadoCard"
        @editar="abrirEdicion"
        @ir-ejercicio="irAEjercicio"
      />
      <div v-else class="estado vacio">
        <p>Este entreno aún no tiene series.</p>
        <button v-if="coachHabilitado && entrenoId > 0" type="button" class="btn btn-primary crear-con-coach" @click="crearConElCoach"><Sparkles :size="20" :stroke-width="2.25" aria-hidden="true" />Preparar entreno con el coach</button>
      </div>

      <div v-if="!ajustado" class="anadir">
        <button type="button" class="btn btn-secondary anadir-btn" @click="abrirFormularioSerie"><Plus :size="20" :stroke-width="2.5" aria-hidden="true" />Añadir serie</button>
      </div>
    </template>
  </div>

  <!-- Hojas inferiores -->
  <BottomSheet :open="showForm" title="Nueva serie" @close="cerrarFormulario">
    <SerieForm
      mode="crear"
      :ejercicio-id="nuevaSerie.ejercicioId"
      :kg="nuevaSerie.kg"
      :reps="nuevaSerie.reps"
      :ejercicios="ejercicios"
      :ultima-serie="ultimaSerieEjercicio"
      :saving="isSaving"
      :error="nuevaSerieError"
      @ejercicio-change="onEjercicioNuevaSerie"
      @submit="guardarSerie"
      @cancel="showForm = false"
      @open-modal-ejercicio="abrirModalEjercicio"
    />
  </BottomSheet>

  <BottomSheet :open="editOpen" title="Editar serie" @close="cerrarEdicion">
    <SerieForm
      v-if="editSerie"
      mode="editar"
      borrable
      :ejercicio-id="editSerie.ExerciciId"
      :kg="editSerie.Kg"
      :reps="editSerie.Reps"
      :descanso-seg="editSerie.DescansoSeg ?? null"
      :rir="(editSerie as any).Rir ?? null"
      :ejercicios="ejercicios"
      :saving="editGuardando"
      :error="editError"
      @submit="guardarEdicion"
      @cancel="editOpen = false"
      @delete="eliminarDesdeEdicion"
      @open-modal-ejercicio="abrirModalEjercicio"
    />
  </BottomSheet>

  <BottomSheet :open="showDatos" title="Datos del entreno" @close="showDatos = false">
    <DatosEntreno
      v-if="entreno"
      :entreno="entreno"
      :series="series"
      :ejercicios="ejercicios"
      :grupos-musculares="gruposMusculares"
      :tiempo="tiempoSesion"
      :guardar="guardarDatos"
    />
  </BottomSheet>

  <BottomSheet :open="showTerminar" title="Entreno terminado" @close="showTerminar = false">
    <ResumenSesion :resumen="resumen" />
    <ResumenCoachEntreno v-if="coachHabilitado && entrenoId > 0" :entreno-id="entrenoId" :activo="showTerminar" :comprobar="() => coachDisponible(offline.cola.value, entrenoId)" />
    <template #footer>
      <button type="button" class="btn btn-primary cerrar-resumen" @click="terminar">Volver a entrenos</button>
    </template>
  </BottomSheet>

  <NuevoEjercicioSheet
    :open="showEjercicioModal"
    :grupos="gruposMusculares"
    :guardando="guardandoEjercicio"
    :error="errorGuardado"
    @close="showEjercicioModal = false"
    @guardar="newExercici"
  />


  <!-- El coach se abre con ?chat=1 (botón de la cabecera del entreno); se refresca si la IA cambia datos -->
  <Chatbot
    v-if="entreno && coachHabilitado && entrenoId > 0"
    :entreno-id="entrenoId"
    :entreno-data="entreno"
    :series="series"
    :ejercicios="ejercicios"
    @refresh="loadEntreno"
  />
</template>

<style src="../styles/detalle-entreno.css"></style>
