<script setup lang="ts">
// Tarjeta de una propuesta del entrenador (crear, cambiar o cerrar el bloque). El resumen y los avisos los escribe el código del
// servidor; se pintan como texto. Nada cambia en el plan hasta pulsar el botón principal.
import { computed, useId } from 'vue';
import { Check } from 'lucide-vue-next';
import { lineas, ETIQUETA_APLICAR, ETIQUETA_DESCARTAR, TITULO_PROPUESTA, type Propuesta } from '../../utils/bloque';
import { TEXTO_NECESITA_CONEXION } from '../../offline/glue';

const props = withDefaults(defineProps<{
  propuesta: Propuesta;
  /** Hay una acción en curso (aplicar o descartar) */
  ocupado?: boolean;
  sinRed?: boolean;
  /** Nivel del encabezado (2 en la pantalla Plan, 3 dentro del chat) */
  nivel?: 2 | 3;
}>(), { ocupado: false, sinRed: false, nivel: 2 });
const emit = defineEmits<{ (e: 'aplicar'): void; (e: 'descartar'): void }>();

const idTitulo = `propuesta-${useId()}`;
const resumen = computed(() => lineas(props.propuesta.resumen));
const bloqueado = computed(() => props.ocupado || props.sinRed);
</script>

<template>
  <section class="propuesta" :aria-labelledby="idTitulo" :aria-busy="ocupado">
    <component :is="`h${nivel}`" :id="idTitulo" class="titulo">{{ TITULO_PROPUESTA[propuesta.tipo] }}</component>
    <p class="pendiente">Pendiente de tu visto bueno: hasta que la aceptes, el plan no cambia.</p>
    <div v-if="resumen.length" class="resumen">
      <p v-for="(l, i) in resumen" :key="i">{{ l }}</p>
    </div>
    <p v-if="propuesta.motivo" class="motivo">Motivo: {{ propuesta.motivo }}</p>
    <ul v-if="propuesta.avisos.length" class="avisos" aria-label="Avisos">
      <li v-for="(a, i) in propuesta.avisos" :key="i"><span class="marca" aria-hidden="true">!</span>{{ a }}</li>
    </ul>
    <p v-if="sinRed" class="nota" role="status">{{ TEXTO_NECESITA_CONEXION }} para aplicar o descartar la propuesta.</p>
    <div class="botones">
      <button type="button" class="btn btn-primary" :disabled="bloqueado" @click="emit('aplicar')">
        <Check :size="18" aria-hidden="true" /> {{ ocupado ? 'Aplicando…' : ETIQUETA_APLICAR[propuesta.tipo] }}
      </button>
      <button type="button" class="btn btn-secondary" :disabled="bloqueado" @click="emit('descartar')">{{ ETIQUETA_DESCARTAR[propuesta.tipo] }}</button>
    </div>
  </section>
</template>

<style scoped>
.propuesta { padding: 0.85rem; background: var(--n1); border: 1px solid var(--led-amber); border-radius: var(--radius-lg); box-shadow: var(--bevel); }
.titulo { margin: 0 0 0.25rem; font-family: var(--font-display); font-size: 0.95rem; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--led-amber); }
.pendiente { margin: 0 0 0.6rem; font-size: 0.8rem; color: var(--n6); }
.resumen p { margin: 0 0 0.35rem; color: var(--n8); line-height: 1.45; font-size: 0.9rem; overflow-wrap: anywhere; }
.motivo { margin: 0.25rem 0 0.5rem; font-size: 0.85rem; color: var(--n7); }
.avisos { margin: 0.5rem 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 0.35rem; }
.avisos li { display: flex; gap: 0.5rem; align-items: flex-start; padding: 0.4rem 0.6rem; background: var(--n0); border: 1px solid var(--n4); border-radius: var(--radius-md); font-size: 0.85rem; color: var(--n8); }
.marca { flex-shrink: 0; width: 1.1rem; height: 1.1rem; display: grid; place-items: center; border: 1px solid var(--led-amber); border-radius: 50%; color: var(--led-amber); font-size: 0.7rem; font-weight: 700; line-height: 1; }
.nota { margin: 0.4rem 0; font-size: 0.8rem; color: var(--n6); }
.botones { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-top: 0.6rem; }
.botones .btn { min-height: var(--touch-min); }
.btn:focus-visible { outline: 2px solid var(--judge-white); outline-offset: 2px; }
</style>
