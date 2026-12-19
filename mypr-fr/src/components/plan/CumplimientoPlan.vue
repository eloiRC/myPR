<script setup lang="ts">
// Tres marcadores separados (sesiones, volumen, ejes que suben): nunca una nota única ni rojo de fallo.
import { computed, useId } from 'vue';
import type { Cumplimiento } from '../../utils/bloque';

const props = defineProps<{ cumplimiento: Cumplimiento }>();
const idTitulo = `plan-cum-${useId()}`;
const marcadores = computed(() => {
  const c = props.cumplimiento;
  const m: { rotulo: string; valor: string; sub: string }[] = [];
  if (c.sesiones !== null) m.push({ rotulo: 'Sesiones', valor: `${c.sesiones} %`, sub: 'de las previstas' });
  if (c.volumen !== null) m.push({ rotulo: 'Volumen', valor: `${c.volumen} %`, sub: 'del objetivo' });
  if (c.ejes) m.push({ rotulo: 'Ejes', valor: `${c.ejes.suben} de ${c.ejes.total}`, sub: 'suben' });
  return m;
});
</script>

<template>
  <section class="panel cum" :aria-labelledby="idTitulo">
    <h2 :id="idTitulo">Cumplimiento del bloque</h2>
    <dl class="marc">
      <div v-for="m in marcadores" :key="m.rotulo" class="m">
        <dt>{{ m.rotulo }}</dt>
        <dd>{{ m.valor }}</dd>
        <dd class="sub">{{ m.sub }}</dd>
      </div>
    </dl>
    <p class="nota">Las sesiones adaptadas (cansancio, poco tiempo, dolor) no restan: el plan es una base flexible.</p>
  </section>
</template>

<style scoped>
.cum { margin-bottom: 1rem; }
.cum h2 { margin: 0 0 0.6rem; font-family: var(--font-display); font-size: 0.85rem; font-weight: 700; color: var(--n6); text-transform: uppercase; letter-spacing: 0.12em; }
.marc { display: grid; grid-template-columns: repeat(auto-fit, minmax(6rem, 1fr)); gap: 0.5rem; margin: 0; }
.m { margin: 0; padding: 0.5rem 0.6rem; background: var(--n0); border: 1px solid var(--n3); border-radius: var(--radius-md); min-width: 0; }
dt { font-size: 0.7rem; color: var(--n6); text-transform: uppercase; letter-spacing: 0.08em; }
dd { margin: 0.1rem 0 0; font-family: var(--font-display); font-size: 1.5rem; font-weight: 700; color: var(--n8); font-variant-numeric: tabular-nums; }
dd.sub { font-family: var(--font-sans); font-size: 0.75rem; font-weight: 400; color: var(--n6); }
.nota { margin: 0.6rem 0 0; font-size: 0.8rem; color: var(--n6); }
</style>
