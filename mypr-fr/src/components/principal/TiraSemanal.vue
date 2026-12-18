<script setup lang="ts">
import { computed } from 'vue';
import SegDisplay from '../SegDisplay.vue';
import { INICIALES_SEMANA, construirSemana, etiquetaCelda, pluralSeries, type DiaResumen } from '../../utils/constancia';

// Semana en curso (lunes a domingo): los días entrenados encendidos, hoy marcado con marco lima.
const props = defineProps<{ hoy: string; dias: DiaResumen[] }>();
const semana = computed(() => construirSemana(props));
const diasEntrenados = computed(() => semana.value.filter((c) => c.entrenos > 0).length);
const seriesSemana = computed(() => semana.value.reduce((n, c) => n + c.series, 0));
</script>

<template>
  <section class="tira" aria-label="Esta semana">
    <header class="tira-cab">
      <h2 class="tira-tit">Esta semana · {{ diasEntrenados }} {{ diasEntrenados === 1 ? 'día' : 'días' }}</h2>
      <span class="tira-total">
        <SegDisplay :value="seriesSemana" tone="white" :label="pluralSeries(seriesSemana) + ' esta semana'" class="tira-seg" />
        <span class="tira-ud">series</span>
      </span>
    </header>
    <ul class="tira-dias">
      <li v-for="(c, i) in semana" :key="c.fecha" class="dia" :class="{ hoy: c.hoy, futuro: c.futuro, lit: c.entrenos > 0 }" :style="{ '--i': i }">
        <span class="sr-only">{{ etiquetaCelda(c) }}</span>
        <span class="dia-barras" aria-hidden="true">
          <i v-for="n in 4" :key="n" :class="{ on: c.nivel >= 5 - n }"></i>
        </span>
        <span class="dia-letra" aria-hidden="true">{{ INICIALES_SEMANA[i] }}</span>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.tira {
  background: var(--n1);
  border: 1px solid var(--n3);
  border-radius: var(--radius-lg);
  box-shadow: var(--bevel);
  padding: 0.85rem;
  margin-bottom: 0.75rem;
}
.tira-cab { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; margin-bottom: 0.7rem; }
.tira-tit {
  margin: 0;
  font-family: var(--font-display);
  font-size: 0.9rem;
  font-weight: 700;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--n6);
}
.tira-total { display: inline-flex; align-items: flex-end; gap: 0.35rem; }
.tira-seg { font-size: 1.5rem; }
.tira-ud { font-family: var(--font-display); font-size: 0.8rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--n6); line-height: 1; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
.dia { position: relative; }
.tira-dias { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(7, 1fr); gap: 0.35rem; }
.dia {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.35rem;
  padding: 0.4rem 0 0.3rem;
  border: 2px solid transparent;
  border-radius: var(--radius-md);
}
.dia.hoy { border-color: var(--led-amber); }
.dia-barras { display: flex; flex-direction: column; gap: 3px; width: 70%; max-width: 2.6rem; }
.dia-barras i { display: block; height: 5px; background: var(--seg-off); border-radius: 1px; }
.dia-barras i.on { background: var(--n7); }
.dia.lit .dia-barras i.on { background: var(--n7); }
.dia.hoy .dia-barras i.on { background: var(--led-amber); }
.dia.futuro .dia-barras i { background: transparent; border: 1px dashed var(--n4); height: 5px; box-sizing: border-box; }
.dia-letra { font-family: var(--font-display); font-size: 0.95rem; font-weight: 700; letter-spacing: 0.06em; color: var(--n6); line-height: 1; }
.dia.hoy .dia-letra { color: var(--led-amber); }

@media (prefers-reduced-motion: no-preference) {
  .dia { animation: entra 0.28s ease-out both; animation-delay: calc(var(--i) * 30ms); }
}
@keyframes entra { from { opacity: 0; transform: translateY(4px); } }
</style>
