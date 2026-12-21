<script setup lang="ts">
import SwitchRow from './SwitchRow.vue';
import { usePreguntarRir } from '../../composables/useRir';

// Ajuste local de este dispositivo (no va al servidor): ofrecer o no el selector de RIR al marcar una serie.
const { preguntarRir, setPreguntarRir } = usePreguntarRir();
</script>

<template>
  <section class="panel" aria-labelledby="rir-h">
    <h2 id="rir-h" class="panel-title">Esfuerzo (RIR)</h2>
    <SwitchRow id="rir-preguntar" label="Preguntar RIR al marcar"
      hint="Tras marcar una serie, 0 1 2 3 4+ para anotar cuántas reps te sobraban"
      :model-value="preguntarRir" @update:model-value="setPreguntarRir($event)" />
    <p class="rir-nota">Es opcional: si no tocas nada, la serie queda sin dato y el entrenador asume RIR 2. Desde la notificación o el widget no se pregunta, ni en ejercicios por segundos o metros.</p>
  </section>
</template>

<style scoped>
.panel-title {
  margin: 0 0 0.5rem; font-family: var(--font-display); font-size: 0.85rem; font-weight: 700;
  color: var(--n6); text-transform: uppercase; letter-spacing: 0.12em;
}
.rir-nota { margin: 0.5rem 0 0; font-size: 0.8rem; color: var(--n6); }
</style>
