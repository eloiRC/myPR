<script setup lang="ts">
// Página Estadísticas (docs/DISENO-estadisticas-comparar.md §3). Un solo rango, en la URL, gobierna cifras, calendario,
// récords y grupos; la racha y «Siempre» son de todo el historial. La Revisión semanal va al final.
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ArrowLeft } from 'lucide-vue-next';
import SelectorRango from '../components/estadisticas/SelectorRango.vue';
import CifrasRango from '../components/estadisticas/CifrasRango.vue';
import RecordsRango from '../components/estadisticas/RecordsRango.vue';
import CalendarioConstancia from '../components/principal/CalendarioConstancia.vue';
import BarrasGrupos from '../components/principal/BarrasGrupos.vue';
import RevisionSemanal from '../components/principal/RevisionSemanal.vue';
import { useCoachAcceso } from '../composables/useCoachAcceso';
import { colaRequerida } from '../composables/useOffline';
import { nuevaAltaEntreno } from '../offline/outbox';
import { useEstadisticas, useHoy, MENSAJE_ERROR_ESTADISTICAS, MENSAJE_NO_DISPONIBLE, MENSAJE_SIN_COPIA } from '../composables/useEstadisticas';
import {
  OPCIONES_ESTADISTICAS, claveRango, esPreset, seleccionDeConsulta, consultaDeSeleccion, rangoDeSeleccion, textoRangoFechas, type Rango, type SeleccionRango,
} from '../utils/rango';
import { anuncioDeRango, cubiertoDe, nombreSeleccion, planCalendario, textoActualizado, type ModoGrupos } from '../utils/estadisticas';

const route = useRoute();
const router = useRouter();
const raiz = ref<HTMLElement | null>(null);
const { hoy } = useHoy();
const { coachHabilitado } = useCoachAcceso();

const seleccion = computed(() => seleccionDeConsulta(route.query, hoy.value));
const rango = computed(() => rangoDeSeleccion(seleccion.value, hoy.value));
const personalizado = computed(() => (seleccion.value.preset === 'personalizado' ? { desde: seleccion.value.desde, hasta: seleccion.value.hasta } : null));
const { datos, actuales, refrescando, problema, copiaDe, guardados, siempre, cargar, cargarSiempre, datosClave } = useEstadisticas(seleccion, hoy);

// router.replace: volver atrás sale de la página en vez de recorrer los rangos
const ir = (s: SeleccionRango) => { void router.replace({ query: consultaDeSeleccion(s) }); };
const elegir = (valor: string) => { if (esPreset(valor)) ir({ preset: valor }); };
const personalizar = (r: { desde: string; hasta: string }) => ir({ preset: 'personalizado', ...r });
const volver = () => { void router.push('/entrenos'); };

onMounted(() => raiz.value?.querySelector<HTMLElement>('h1')?.focus());

/* Las fechas que se enseñan son las de los datos que hay en pantalla (con una copia antigua, las de la copia) */
const rangoMostrado = computed<Rango>(() => {
  const d = datos.value;
  if (!d || !actuales.value) return rango.value;
  return { desde: datosClave.value === 'todo' ? null : d.rango.desde, hasta: d.rango.hasta };
});
const seleccionMostrada = computed<SeleccionRango>(() => (actuales.value && datos.value && seleccion.value.preset === 'personalizado'
  ? { preset: 'personalizado', desde: datos.value.rango.desde, hasta: datos.value.rango.hasta } : seleccion.value));

/* Crear el primer entreno desde el vacío (mismo alta que «Nuevo entreno» de la portada) */
const creando = ref(false);
const errorCrear = ref('');
const crearPrimero = async () => {
  if (creando.value) return;
  creando.value = true; errorCrear.value = '';
  try {
    const cola = colaRequerida();
    const alta = nuevaAltaEntreno({ nomLocal: 'Entreno' });
    await cola.encolar(alta);
    const real = (await cola.db.leerMapa()).entrenos[String(alta.localId)];
    void router.push(`/entreno/${real ?? alta.localId}`);
  } catch (e) {
    console.error('Error al crear entreno:', e);
    errorCrear.value = 'No se pudo crear el entreno. Inténtalo de nuevo.';
  } finally { creando.value = false; }
};

/* Estado de la vista */
const sinNada = computed(() => !!datos.value && datos.value.primeraSesion === null && datos.value.totales.sesiones === 0);
const rangoVacio = computed(() => !!datos.value && !sinNada.value && datos.value.totales.sesiones === 0);
const sugiere90 = computed(() => rangoVacio.value && (seleccion.value.preset === '7d' || seleccion.value.preset === '30d'));
const primeraCarga = computed(() => !datos.value && !problema.value);
const textoCopia = computed(() => (copiaDe.value !== null && !refrescando.value ? textoActualizado(copiaDe.value, hoy.value) : ''));
const textoProblema = computed(() => (problema.value === 'noDisponible' ? MENSAJE_NO_DISPONIBLE : problema.value === 'sinCopia' ? MENSAJE_SIN_COPIA : MENSAJE_ERROR_ESTADISTICAS));
const otrosGuardados = computed(() => guardados.value
  .filter((g) => g.clave !== claveRango(seleccion.value))
  .map((g) => ({ ...g, texto: nombreSeleccion(g.seleccion, rangoDeSeleccion(g.seleccion, hoy.value), hoy.value) })));

/* Calendario */
const plan = computed(() => {
  const d = datos.value;
  if (!d) return null;
  return planCalendario({ desde: datosClave.value === 'todo' ? null : d.rango.desde, hasta: d.rango.hasta }, d.primeraSesion);
});
const rangoCalendario = computed(() => (datos.value && plan.value ? { desde: plan.value.desde, hasta: datos.value.rango.hasta } : undefined));

const cubierto = computed(() => (datos.value ? cubiertoDe(datos.value) : undefined));

/* Grupos */
const modoGrupos = ref<ModoGrupos>('series');
const semanasRango = computed(() => (datos.value ? datos.value.rango.dias / 7 : undefined));

/* Anuncio único al asentarse un rango nuevo («Últimos 90 días: 38 sesiones, 590 series») */
const anuncio = ref('');
watch([datos, actuales, refrescando], () => {
  if (datos.value && actuales.value && !refrescando.value) anuncio.value = anuncioDeRango(nombreSeleccion(seleccionMostrada.value, rangoMostrado.value, hoy.value), datos.value.totales);
});
</script>

<template>
  <div ref="raiz" class="page estadisticas">
    <header class="cab">
      <button type="button" class="icono" aria-label="Volver a entrenos" @click="volver"><ArrowLeft :size="22" aria-hidden="true" /></button>
      <h1 class="cab-titulo" tabindex="-1">Estadísticas</h1>
    </header>

    <SelectorRango
      :opciones="OPCIONES_ESTADISTICAS" :model-value="seleccion.preset" tono="lima" etiqueta="Rango de las estadísticas"
      :personalizado="personalizado" :hoy="hoy" @update:model-value="elegir" @personalizar="personalizar"
    />
    <p class="rango-texto">{{ textoRangoFechas(rangoMostrado, hoy) }}</p>
    <p v-if="textoCopia" class="copia">{{ textoCopia }}</p>
    <p class="sr-only" role="status">{{ anuncio }}</p>

    <!-- Primera carga: esqueletos con la forma de los bloques -->
    <div v-if="primeraCarga" class="esq" role="status" aria-label="Cargando estadísticas">
      <div class="sk sk-cifras"></div>
      <div class="sk sk-cal"></div>
      <div class="sk sk-rec"></div>
      <div class="sk sk-gru"></div>
    </div>

    <!-- Problemas sin datos -->
    <div v-else-if="!datos" class="caja" :class="{ suave: problema !== 'error' }" :role="problema === 'error' ? 'alert' : 'status'">
      <p>{{ textoProblema }}</p>
      <button v-if="problema !== 'noDisponible'" type="button" class="btn btn-secondary" @click="cargar">Reintentar</button>
      <template v-if="problema === 'sinCopia' && otrosGuardados.length">
        <p class="guardados-tit">Rangos guardados en este dispositivo</p>
        <ul class="guardados">
          <li v-for="g in otrosGuardados" :key="g.clave"><button type="button" class="btn btn-secondary" @click="ir(g.seleccion)">{{ g.texto }}</button></li>
        </ul>
      </template>
    </div>

    <!-- Sin ningún entreno -->
    <div v-else-if="sinNada" class="caja suave">
      <p class="vacio-tit">Tus estadísticas empiezan con el primer entreno</p>
      <button type="button" class="btn btn-primary" :disabled="creando" @click="crearPrimero">Crear tu primer entreno</button>
      <p v-if="errorCrear" class="error-crear" role="alert">{{ errorCrear }}</p>
    </div>

    <div v-else class="contenido" :class="{ atenuado: !actuales }" :aria-busy="refrescando || !actuales">
      <p v-if="problema" class="aviso" role="status">{{ textoProblema }}</p>

      <CifrasRango :totales="datos.totales" :anterior="datos.anterior" />

      <div v-if="rangoVacio" class="caja suave vacio-rango">
        <p>Sin sesiones en estas fechas.</p>
        <button v-if="sugiere90" type="button" class="btn btn-secondary" @click="elegir('90d')">Ver 90 días</button>
      </div>

      <CalendarioConstancia
        v-if="plan && rangoCalendario"
        :hoy="hoy" :dias="datos.dias" :rango="rangoCalendario" :semanas="plan.semanas" :fin="plan.fin" :anual="plan.anual"
        titulo="Constancia" :racha="datos.racha" :cubierto="cubierto" :primera="datos.primeraSesion"
        :cuenta="{ entrenados: datos.totales.dias, total: datos.rango.dias }"
      />

      <RecordsRango :datos="datos" :hoy="hoy" :siempre="siempre" @pedir-siempre="cargarSiempre" />

      <BarrasGrupos
        class="gr"
        :grupos="datos.grupos" :series-distintas="datos.totales.series" titulo="Por grupo muscular"
        :modo="modoGrupos" :ejercicios="datos.ejercicios" :semanas="semanasRango"
      >
        <template #controles>
          <div class="modos" role="group" aria-label="Medir grupos por">
            <button type="button" class="modo" :class="{ activa: modoGrupos === 'series' }" :aria-pressed="modoGrupos === 'series'" @click="modoGrupos = 'series'">Series</button>
            <button type="button" class="modo" :class="{ activa: modoGrupos === 'volumen' }" :aria-pressed="modoGrupos === 'volumen'" @click="modoGrupos = 'volumen'">Volumen</button>
          </div>
        </template>
      </BarrasGrupos>
    </div>

    <RevisionSemanal v-if="coachHabilitado" class="revision" />
  </div>
</template>

<style scoped>
.cab { display: flex; align-items: center; gap: 0.5rem; margin-bottom: 1rem; }
.cab-titulo { flex: 1; margin: 0; font-family: var(--font-display); font-size: clamp(1.6rem, 7vw, 2.2rem); font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; line-height: 1; outline: none; overflow-wrap: anywhere; }
.icono { width: var(--touch-min); height: var(--touch-min); flex-shrink: 0; display: grid; place-items: center; background: var(--n1); border: 1px solid var(--n3); border-radius: var(--radius-md); color: var(--n7); cursor: pointer; }
.icono:hover { background: var(--n3); color: var(--n8); }
.icono:focus-visible { outline: 2px solid var(--judge-white); outline-offset: 2px; }
.rango-texto { margin: 0.6rem 0 0.9rem; text-align: center; font-family: var(--font-display); font-size: 0.9rem; letter-spacing: 0.1em; text-transform: uppercase; color: var(--n7); }
.copia { margin: -0.5rem 0 0.9rem; text-align: center; font-size: 0.85rem; color: var(--n6); }
.contenido { transition: opacity 0.2s ease; }
.contenido.atenuado { opacity: 0.55; }
.aviso { margin: 0 0 0.75rem; padding: 0.5rem 0.75rem; background: var(--n2); border: 1px solid var(--n5); border-radius: var(--radius-md); color: var(--n8); font-size: 0.9rem; }

.caja { margin: 0.5rem 0 1rem; padding: 1.1rem 1.2rem; border-radius: var(--radius-lg); background: var(--n1); border: 1px solid var(--led-red); box-shadow: var(--bevel); text-align: center; }
.caja.suave { border-color: var(--n3); }
.caja p { margin: 0 0 0.75rem; color: var(--n7); }
.vacio-tit { font-family: var(--font-display); font-size: 1.2rem; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; color: var(--n8) !important; }
.error-crear { margin: 0.75rem 0 0 !important; color: var(--led-red) !important; font-size: 0.9rem; }
.vacio-rango { margin-top: 0; }
.vacio-rango p { margin-bottom: 0.5rem; }
.caja .btn { min-height: var(--touch-min); display: inline-flex; align-items: center; justify-content: center; }
.guardados-tit { margin-top: 1rem !important; font-size: 0.85rem; color: var(--n6) !important; }
.guardados { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; justify-content: center; gap: 0.4rem; }

/* Esqueletos con la forma de los cuatro bloques */
.esq { display: grid; gap: 0.75rem; }
.sk { background: var(--n1); border: 1px solid var(--n3); border-radius: var(--radius-lg); }
.sk-cifras { height: 13rem; }
.sk-cal { height: 11rem; }
.sk-rec { height: 12rem; }
.sk-gru { height: 12rem; }
@media (prefers-reduced-motion: no-preference) { .sk { animation: pulso 1.4s ease-in-out infinite; } }
@keyframes pulso { 50% { opacity: 0.55; } }

.contenido .gr { margin-bottom: 0.75rem; }
.revision { margin-top: 0.5rem; }

/* Interruptor ranurado, igual que el del período de la portada */
.modos { display: flex; flex-wrap: wrap; gap: 2px; padding: 3px; margin-bottom: 0.7rem; background: var(--well-bg); border: 1px solid var(--border-control); border-radius: var(--radius-md); box-shadow: var(--well-shadow); }
.modo { flex: 1 1 auto; min-height: var(--touch-min); padding: 0 0.7rem; border: 1px solid transparent; border-radius: var(--radius-sm); background: transparent; color: var(--n6); font-family: var(--font-display); font-size: 0.9rem; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; cursor: pointer; }
.modo:hover:not(.activa) { color: var(--n8); background: var(--n3); }
.modo.activa { background: var(--n3); border-color: var(--led-amber); color: var(--led-amber); box-shadow: var(--bevel); }
.modo:focus-visible { outline: 2px solid var(--judge-white); outline-offset: 2px; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
</style>
