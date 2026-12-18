<script setup lang="ts">
import { computed } from 'vue';
import SegDisplay from '../SegDisplay.vue';
import { pluralSeries, segmentosEncendidos, type GrupoResumen } from '../../utils/constancia';

// Series por grupo muscular en los últimos 30 días: cinco barras LED de 24 segmentos, la mayor en tinta.
const props = defineProps<{ grupos: GrupoResumen[]; seriesDistintas: number }>();
const SEGMENTOS = 24;
const top = computed(() => props.grupos.slice(0, 5));
const maximo = computed(() => top.value[0]?.series ?? 0);
</script>

<template>
  <section class="grupos" aria-label="Series por grupo muscular, últimos 30 días">
    <header class="grupos-cab">
      <h2 class="grupos-tit">Series por grupo · 30 días</h2>
      <span v-if="seriesDistintas > 0" class="grupos-total" :aria-label="`${seriesDistintas} ${seriesDistintas === 1 ? 'serie' : 'series'} en total`">{{ seriesDistintas }} {{ seriesDistintas === 1 ? 'serie' : 'series' }}</span>
    </header>
    <p v-if="top.length === 0" class="grupos-vacio">Sin series en los últimos 30 días.</p>
    <ul v-else class="grupos-lista">
      <li v-for="(g, i) in top" :key="g.grupoId" class="grupo" :style="{ '--i': i }">
        <span class="grupo-nom">{{ g.nombre }}</span>
        <span class="grupo-barra" :class="{ mayor: i === 0 }" aria-hidden="true">
          <i v-for="n in SEGMENTOS" :key="n" :class="{ on: n <= segmentosEncendidos(g.series, maximo, SEGMENTOS) }"></i>
        </span>
        <SegDisplay :value="g.series" tone="white" :label="`${g.nombre}: ${pluralSeries(g.series)}`" class="grupo-seg" />
      </li>
    </ul>
  </section>
</template>

<style scoped>
.grupos {
  background: var(--n1);
  border: 1px solid var(--n3);
  border-radius: var(--radius-lg);
  box-shadow: var(--bevel);
  padding: 0.85rem;
  margin-bottom: 1.25rem;
}
.grupos-cab { display: flex; align-items: baseline; justify-content: space-between; margin-bottom: 0.7rem; }
.grupos-tit { margin: 0; font-family: var(--font-display); font-size: 0.9rem; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--n6); }
.grupos-total { font-family: var(--font-display); font-size: 1rem; font-weight: 700; color: var(--n7); font-variant-numeric: tabular-nums; }
.grupos-vacio { margin: 0; color: var(--n7); font-size: 0.9rem; }
.grupos-lista { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.6rem; }
.grupo { display: grid; grid-template-columns: 5.4rem minmax(0, 1fr) 2.4rem; align-items: center; gap: 0.6rem; }
.grupo-nom {
  font-family: var(--font-display);
  font-size: 0.95rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--n7);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.grupo-barra { display: grid; grid-template-columns: repeat(24, 1fr); gap: 1.5px; height: 1rem; }
.grupo-barra i { background: var(--seg-off); border-radius: 1px; }
.grupo-barra i.on { background: var(--n7); }
.grupo-barra.mayor i.on { background: var(--n8); }
.grupo-seg { font-size: 1.3rem; justify-self: end; }

@media (prefers-reduced-motion: no-preference) {
  .grupo { animation: entra 0.28s ease-out both; animation-delay: calc(var(--i) * 40ms); }
}
@keyframes entra { from { opacity: 0; transform: translateY(4px); } }
</style>
