<script setup lang="ts">
// «Hoy toca»: la sesión sugerida por el código (con su motivo y los objetivos de los ejes) y el acceso al coach para preparar el entreno.
// No crea series: las propone el entrenador y las añade el usuario con su visto bueno.
import { computed, useId } from 'vue';
import { Sparkles } from 'lucide-vue-next';
import { rotuloSesionSugerida, type HoyToca } from '../../utils/bloque';
import { TEXTO_NECESITA_CONEXION } from '../../offline/glue';

const props = defineProps<{ hoy: HoyToca | null; fase: 'proximo' | 'en_curso' | 'terminado'; preparando: boolean; sinRed: boolean }>();
const emit = defineEmits<{ (e: 'preparar'): void }>();
const idTitulo = `plan-hoy-${useId()}`;
const texto = computed(() => (props.fase === 'proximo' ? 'El bloque aún no ha empezado: hasta entonces, sesión libre. Puedes pedirle al entrenador el entreno de hoy.' : props.fase === 'terminado' ? 'Este bloque ya terminó. Pídele al entrenador el siguiente.' : ''));
</script>

<template>
  <section class="panel hoy" :aria-labelledby="idTitulo">
    <h2 :id="idTitulo">{{ rotuloSesionSugerida(hoy) }}</h2>
    <template v-if="hoy && fase === 'en_curso'">
      <p class="sesion">{{ hoy.nombre }}</p>
      <p v-if="hoy.motivo" class="motivo">{{ hoy.motivo }}</p>
      <ul v-if="hoy.ejes.length" class="ejes" aria-label="Ejercicios principales y objetivo de hoy">
        <li v-for="(e, i) in hoy.ejes" :key="i"><span>{{ e.nombre }}</span><span v-if="e.objetivo" class="obj">{{ e.objetivo }}</span></li>
      </ul>
      <p v-if="hoy.alternativa" class="alt">Alternativa viable: {{ hoy.alternativa.nombre }}</p>
    </template>
    <p v-else class="motivo">{{ texto || 'Sin sesión sugerida. Pídele al entrenador el siguiente entreno.' }}</p>
    <!-- Ya entrenado hoy: el botón abriría el entreno de hoy (el terminado) y el coach repetiría la sesión; se prepara el día que toque -->
    <p v-if="hoy?.yaEntrenadoHoy" class="nota">Podrás prepararlo con el coach el día que entrenes.</p>
    <button v-else type="button" class="btn btn-primary" :disabled="preparando || sinRed" @click="emit('preparar')">
      <Sparkles :size="18" aria-hidden="true" /> {{ preparando ? 'Abriendo…' : 'Preparar el entreno con el coach' }}
    </button>
    <p v-if="sinRed" class="nota">{{ TEXTO_NECESITA_CONEXION }} para hablar con el entrenador.</p>
  </section>
</template>

<style scoped>
.hoy { margin-bottom: 1rem; }
.hoy h2 { margin: 0 0 0.5rem; font-family: var(--font-display); font-size: 0.85rem; font-weight: 700; color: var(--n6); text-transform: uppercase; letter-spacing: 0.12em; }
.sesion { margin: 0; font-family: var(--font-display); font-size: 1.5rem; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: var(--n8); }
.motivo { margin: 0.2rem 0 0.6rem; color: var(--n7); font-size: 0.9rem; }
.ejes { margin: 0 0 0.6rem; padding: 0; list-style: none; }
.ejes li { display: flex; justify-content: space-between; gap: 0.75rem; padding: 0.3rem 0; border-bottom: 1px solid var(--n2); font-size: 0.9rem; color: var(--n8); }
.obj { font-variant-numeric: tabular-nums; text-align: right; color: var(--n7); }
.alt { margin: 0 0 0.6rem; font-size: 0.85rem; color: var(--n6); }
.nota { margin: 0.4rem 0 0; font-size: 0.8rem; color: var(--n6); }
.hoy .btn { min-height: var(--touch-min); }
.btn:focus-visible { outline: 2px solid var(--judge-white); outline-offset: 2px; }
</style>
