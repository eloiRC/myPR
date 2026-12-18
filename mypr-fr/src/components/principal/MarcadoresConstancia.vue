<script setup lang="ts">
import { computed } from 'vue';
import SegDisplay from '../SegDisplay.vue';
import { etiquetaRacha, mesAbreviado, reglaRacha } from '../../utils/constancia';

// Tres marcadores de la parte alta: racha (semanas), entrenos del mes y récords de los últimos 30 días.
const props = defineProps<{
  racha: number;
  mejorRacha: number;
  minDias: number;
  entrenosMes: number;
  prs30: number;
  hoy: string;
}>();
const mes = computed(() => mesAbreviado(props.hoy));
</script>

<template>
  <section class="marcadores" aria-label="Constancia">
    <div class="marc">
      <span class="marc-rot">Racha</span>
      <SegDisplay :value="racha" tone="white" :label="etiquetaRacha(racha)" class="marc-seg" />
      <span class="marc-sub">{{ racha === 1 ? 'Semana' : 'Semanas' }}</span>
    </div>
    <div class="marc">
      <span class="marc-rot">Entrenos {{ mes }}</span>
      <SegDisplay :value="entrenosMes" tone="white" :label="`${entrenosMes} ${entrenosMes === 1 ? 'entreno' : 'entrenos'} este mes`" class="marc-seg" />
      <span class="marc-sub">Este mes</span>
    </div>
    <div class="marc">
      <span class="marc-rot">PRs 30 d</span>
      <SegDisplay :value="prs30" tone="white" :label="`${prs30} ${prs30 === 1 ? 'ejercicio con récord nuevo' : 'ejercicios con récord nuevo'} en 30 días`" class="marc-seg" />
      <span class="marc-sub">Ejercicios</span>
    </div>
    <p class="marc-regla">{{ reglaRacha(minDias) }}<template v-if="mejorRacha > racha"> · mejor: {{ etiquetaRacha(mejorRacha) }}</template></p>
  </section>
</template>

<style scoped>
.marcadores {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  background: var(--n1);
  border: 1px solid var(--n3);
  border-radius: var(--radius-lg);
  box-shadow: var(--bevel);
  margin-bottom: 0.75rem;
}
.marc {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.4rem;
  padding: 0.85rem 0.5rem 0.7rem 0.85rem;
  min-width: 0;
}
.marc + .marc { border-left: 1px solid var(--n3); }
.marc-rot, .marc-sub {
  font-family: var(--font-display);
  font-size: 0.8rem;
  font-weight: 700;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--n6);
  white-space: nowrap;
}
.marc-seg {
  font-size: 2.6rem;
  padding: 0.3rem 0.4rem;
  margin-left: -0.1rem;
  background: var(--n0);
  border-radius: var(--radius-sm);
}
.marc-regla {
  grid-column: 1 / -1;
  margin: 0;
  padding: 0.5rem 0.85rem;
  border-top: 1px solid var(--n3);
  font-size: 0.75rem;
  color: var(--n6);
}
</style>
