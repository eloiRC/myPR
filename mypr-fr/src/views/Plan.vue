<script setup lang="ts">
// Pantalla Plan: el bloque de entrenamiento del entrenador IA (base flexible, no un horario). Lectura, propuesta pendiente, chat y borrar el plan.
// Se llega desde la tarjeta «Plan» de la portada (no hay pestaña en la barra inferior). Sin conexión se enseña la última respuesta guardada.
import { ref, computed, onMounted, watch, nextTick } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ArrowLeft, MessageCircle, RefreshCw } from 'lucide-vue-next';
import { usePlan } from '../composables/usePlan';
import { useOnline } from '../composables/useOnline';
import { textoActualizado, type Propuesta } from '../utils/bloque';
import { mensajeLocalResolucion } from '../utils/chatPlan';
import { TEXTO_NECESITA_CONEXION } from '../offline/glue';
import { fechaConDia } from '../utils/bloque';
import Chatbot from '../components/Chatbot.vue';
import TarjetaPropuesta from '../components/plan/TarjetaPropuesta.vue';
import CabeceraPlan from '../components/plan/CabeceraPlan.vue';
import HoyToca from '../components/plan/HoyToca.vue';
import SemanaPlan from '../components/plan/SemanaPlan.vue';
import CumplimientoPlan from '../components/plan/CumplimientoPlan.vue';
import CambiosPlan from '../components/plan/CambiosPlan.vue';
import HojaBorrarPlan from '../components/plan/HojaBorrarPlan.vue';

const router = useRouter();
const route = useRoute();
const { online } = useOnline();
const plan = usePlan();
const { estado, cargando, cargado, error, sinRed, sinAcceso, guardadoEn, desdeCache, resolviendo, bloque, propuesta } = plan;

onMounted(() => { void plan.cargar(); });
// Al volver la red se relee: si no, los botones seguirían bloqueados
watch(online, (v) => { if (v) void plan.cargar(); });

// Sin red (o con la última lectura fallida por la red): solo lectura
const sinConexion = computed(() => !online.value || sinRed.value);
const sinDatos = computed(() => !estado.value || (!estado.value.bloque && !estado.value.propuesta));
const textoCache = computed(() => (desdeCache.value && guardadoEn.value ? `Actualizado ${textoActualizado(guardadoEn.value)}` : ''));

// Resultado de aplicar o descartar: se anuncia en una región aria-live
const resultado = ref('');
const resultadoOk = ref(true);
const aplicar = async (p: Propuesta) => {
  const r = await plan.confirmar(p);
  resultadoOk.value = r.ok;
  resultado.value = r.ok ? (p.tipo === 'crear' && bloque.value?.fechaInicio ? mensajeLocalResolucion('crear', 'aplicada', fechaConDia(bloque.value.fechaInicio)) : mensajeLocalResolucion(p.tipo, 'aplicada')) : r.mensaje;
};
const descartar = async (p: Propuesta) => {
  const r = await plan.descartar(p);
  resultadoOk.value = r.ok;
  resultado.value = r.ok ? mensajeLocalResolucion(p.tipo, 'descartada') : r.mensaje;
};

// Entreno de hoy con el coach: /entreno/actual resuelve (o crea) el entreno de hoy y conserva la query; no crea series
const preparando = ref(false);
const prepararEntreno = async () => {
  if (preparando.value) return;
  preparando.value = true;
  try { await router.push({ path: '/entreno/actual', query: { chat: '1', prompt: 'hoy' } }); }
  finally { preparando.value = false; }
};

const abrirChat = () => { void router.replace({ query: { ...route.query, chat: '1' } }); };

// Borrar el plan (abajo del todo); cambiarlo por otro se pide en el chat
const borrarAbierto = ref(false);
const falloBorrar = ref('');
const nombreBorrar = ref('');
const abrirBorrar = () => { falloBorrar.value = ''; resultado.value = ''; nombreBorrar.value = bloque.value?.nombre ?? ''; borrarAbierto.value = true; };
const borrar = async () => {
  falloBorrar.value = '';
  const r = await plan.borrar();
  if (!r.ok && bloque.value) { falloBorrar.value = r.mensaje; return; }
  borrarAbierto.value = false;
  resultadoOk.value = r.ok;
  resultado.value = r.mensaje;
  await nextTick();
  window.scrollTo({ top: 0 });
  raiz.value?.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
};
const volver = () => router.push('/entrenos');

// Al cerrar el chat el foco vuelve al botón que lo abrió (lo hace la hoja); aquí solo se recarga el plan tras cada respuesta
const alRefrescar = () => { void plan.cargar(); };

// El título de carga se anuncia una vez
const anuncioCarga = computed(() => (cargando.value && !estado.value ? 'Cargando el plan…' : ''));
const raiz = ref<HTMLElement | null>(null);
watch(sinAcceso, async (v) => { if (v) { await nextTick(); raiz.value?.querySelector<HTMLElement>('h1')?.focus?.(); } });
</script>

<template>
  <div ref="raiz" class="page plan">
    <header class="cab">
      <button type="button" class="icono" aria-label="Volver a entrenos" @click="volver"><ArrowLeft :size="22" aria-hidden="true" /></button>
      <h1 class="cab-titulo" tabindex="-1">Plan</h1>
    </header>

    <!-- Regiones en vivo: carga y resultado de las acciones -->
    <p class="sr-only" role="status" aria-live="polite">{{ anuncioCarga }}</p>
    <p v-if="resultado" class="resultado" :class="{ mal: !resultadoOk }" :role="resultadoOk ? 'status' : 'alert'" aria-live="polite">{{ resultado }}</p>

    <!-- Sin conexión: se sigue viendo lo guardado -->
    <p v-if="sinConexion && estado" class="aviso" role="status">
      Sin conexión. {{ textoCache || 'Estás viendo la última versión guardada.' }}
    </p>

    <p v-if="error && estado" class="aviso" role="status">
      No se pudo actualizar el plan{{ textoCache ? '. ' + textoCache : '' }}.
      <button type="button" class="btn btn-secondary reint" @click="plan.cargar()">Reintentar</button>
    </p>

    <div v-if="sinAcceso" class="vacio" role="status">
      <p>El entrenador no está activado en tu cuenta.</p>
      <button type="button" class="btn btn-secondary" @click="volver">Volver a entrenos</button>
    </div>

    <div v-else-if="!cargado && !estado" class="cargando" aria-hidden="true">
      <div class="sk sk-cab"></div><div class="sk sk-bloque"></div><div class="sk sk-bloque"></div>
    </div>

    <div v-else-if="error && !estado" class="state-box error" role="alert">
      <p>{{ error }}</p>
      <button type="button" class="btn" @click="plan.cargar()"><RefreshCw :size="16" aria-hidden="true" /> Reintentar</button>
    </div>

    <div v-else-if="sinConexion && !estado" class="vacio" role="status">
      <p>{{ TEXTO_NECESITA_CONEXION }} para ver el plan.</p>
      <button type="button" class="btn btn-secondary" @click="plan.cargar()"><RefreshCw :size="16" aria-hidden="true" /> Reintentar</button>
    </div>

    <template v-else>
      <TarjetaPropuesta
        v-if="propuesta"
        class="bloque-sec"
        :propuesta="propuesta"
        :ocupado="resolviendo"
        :sin-red="sinConexion"
        @aplicar="aplicar(propuesta)"
        @descartar="descartar(propuesta)"
      />

      <!-- Sin bloque -->
      <section v-if="!bloque" class="vacio vacio-plan" aria-labelledby="plan-vacio">
        <h2 id="plan-vacio">Todavía no tienes un plan</h2>
        <p>Un bloque son 4-8 semanas con los mismos ejercicios principales para poder progresar; cada entreno se adapta a cómo vienes. Es una herramienta de constancia y continuidad, no una promesa de más músculo.</p>
        <p v-if="sinDatos" class="nota">Si aún no tienes mucho historial, empezaremos con una semana de calibración.</p>
        <button type="button" class="btn btn-primary btn-lg" :disabled="sinConexion" @click="abrirChat">
          <MessageCircle :size="18" aria-hidden="true" /> Crear un bloque con el entrenador
        </button>
        <p v-if="sinConexion" class="nota">{{ TEXTO_NECESITA_CONEXION }} para hablar con el entrenador.</p>
      </section>

      <!-- Con bloque -->
      <template v-else>
        <CabeceraPlan :bloque="bloque" />

        <section v-if="bloque.fase === 'terminado'" class="panel terminado" aria-labelledby="plan-fin">
          <h2 id="plan-fin">Bloque terminado</h2>
          <p v-if="bloque.cumplimiento">
            <template v-if="bloque.cumplimiento.sesiones !== null">{{ bloque.cumplimiento.sesiones }} % de sesiones</template><template v-if="bloque.cumplimiento.ejes">, {{ bloque.cumplimiento.ejes.suben }} de {{ bloque.cumplimiento.ejes.total }} ejes suben</template>.
          </p>
          <button type="button" class="btn btn-primary" :disabled="sinConexion" @click="abrirChat">Planificar el siguiente</button>
        </section>

        <HoyToca :hoy="bloque.hoy" :fase="bloque.fase" :preparando="preparando" :sin-red="sinConexion" @preparar="prepararEntreno" />
        <!-- Acceso al chat arriba (con el progreso desplegable, abajo quedaría muy lejos); el seguimiento se pide con «¿Cómo va el plan?» -->
        <button type="button" class="btn btn-secondary hablar" :disabled="sinConexion" @click="abrirChat">
          <MessageCircle :size="18" aria-hidden="true" /> Hablar con el coach sobre el plan
        </button>
        <SemanaPlan v-if="bloque.estaSemana && bloque.fase === 'en_curso'" :semana="bloque.estaSemana" />
        <CumplimientoPlan v-if="bloque.cumplimiento" :cumplimiento="bloque.cumplimiento" />
        <CambiosPlan v-if="bloque.cambios.length" :cambios="bloque.cambios" />
        <button type="button" class="btn btn-quiet-danger borrar" aria-haspopup="dialog" :disabled="sinConexion" @click="abrirBorrar">Borrar plan</button>
      </template>
    </template>

    <HojaBorrarPlan
      :open="borrarAbierto"
      :nombre="nombreBorrar"
      :ocupado="resolviendo"
      :sin-red="sinConexion"
      :fallo="falloBorrar"
      @close="borrarAbierto = false"
      @borrar="borrar"
    />

    <!-- El chat del plan (hoja inferior, se abre con ?chat=1) -->
    <Chatbot v-if="!sinAcceso" modo="plan" :hay-bloque="cargado ? !!bloque : undefined" @refresh="alRefrescar" />
  </div>
</template>

<style scoped>
.plan { padding-bottom: calc(var(--bottom-nav-h) + env(safe-area-inset-bottom) + 1.5rem); }
.cab { display: flex; align-items: center; gap: 0.5rem; margin-bottom: 1rem; }
.cab-titulo { flex: 1; margin: 0; font-family: var(--font-display); font-size: clamp(1.6rem, 7vw, 2.2rem); font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; line-height: 1; outline: none; }
.icono { width: var(--touch-min); height: var(--touch-min); flex-shrink: 0; display: grid; place-items: center; background: var(--n1); border: 1px solid var(--n3); border-radius: var(--radius-md); color: var(--n7); cursor: pointer; }
.icono:hover { background: var(--n3); color: var(--n8); }
.icono:focus-visible { outline: 2px solid var(--judge-white); outline-offset: 2px; }
.borrar { width: 100%; min-height: var(--touch-min); }
.aviso, .resultado { margin: 0 0 0.75rem; padding: 0.5rem 0.75rem; background: var(--n2); border: 1px solid var(--n5); border-radius: var(--radius-md); color: var(--n8); font-size: 0.9rem; }
.resultado { border-color: var(--led-amber); }
.resultado.mal { border-color: var(--led-red); color: var(--led-red); }
.reint { min-height: var(--touch-min); margin-left: 0.5rem; }
.bloque-sec { margin-bottom: 1rem; }
.vacio { display: flex; flex-direction: column; align-items: center; gap: 0.9rem; padding: 2rem 1rem; margin-bottom: 1rem; background: var(--n1); border: 1px solid var(--n3); border-radius: var(--radius-lg); text-align: center; }
.vacio p { margin: 0; color: var(--n7); max-width: 32rem; line-height: 1.45; }
.vacio h2 { margin: 0; font-family: var(--font-display); font-size: 1.3rem; letter-spacing: 0.06em; text-transform: uppercase; color: var(--n8); }
.nota { font-size: 0.85rem; color: var(--n6); }
.terminado { margin-bottom: 1rem; }
.terminado h2 { margin: 0 0 0.4rem; font-family: var(--font-display); font-size: 0.85rem; letter-spacing: 0.12em; text-transform: uppercase; color: var(--n6); }
.terminado p { margin: 0 0 0.6rem; color: var(--n8); }
.hablar { width: 100%; min-height: var(--touch-min); margin-bottom: 1rem; }
.btn:focus-visible { outline: 2px solid var(--judge-white); outline-offset: 2px; }
.sk { background: var(--n1); border: 1px solid var(--n3); border-radius: var(--radius-lg); animation: pulso 1.4s ease-in-out infinite; }
.sk-cab { height: 7rem; margin-bottom: 0.75rem; }
.sk-bloque { height: 9rem; margin-bottom: 0.75rem; }
@keyframes pulso { 50% { opacity: 0.5; } }
@media (prefers-reduced-motion: reduce) { .sk { animation: none; } }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
</style>
