<script setup lang="ts">
// Historial de cambios aplicados al plan (fecha, resumen y motivo).
import { useId } from 'vue';
import { fechaLista } from '../../utils/constancia';
import { fechaLocal } from '../../utils/rango';
import { lineas, type CambioPlan } from '../../utils/bloque';

defineProps<{ cambios: CambioPlan[] }>();
const idTitulo = `plan-camb-${useId()}`;
</script>

<template>
  <section class="panel camb" :aria-labelledby="idTitulo">
    <h2 :id="idTitulo">Cambios del plan</h2>
    <ul class="lista">
      <li v-for="(c, i) in cambios" :key="i">
        <time v-if="c.fecha" class="f" :datetime="c.fecha">{{ fechaLista(c.fecha, fechaLocal()) }}</time>
        <div>
          <p v-for="(l, j) in lineas(c.resumen)" :key="j" class="r">{{ l }}</p>
          <p v-if="c.motivo" class="m">Motivo: {{ c.motivo }}</p>
        </div>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.camb { margin-bottom: 1rem; }
.camb h2 { margin: 0 0 0.5rem; font-family: var(--font-display); font-size: 0.85rem; font-weight: 700; color: var(--n6); text-transform: uppercase; letter-spacing: 0.12em; }
.lista { margin: 0; padding: 0; list-style: none; }
.lista li { display: flex; gap: 0.75rem; padding: 0.5rem 0; border-bottom: 1px solid var(--n2); }
.f { flex: 0 0 5rem; font-size: 0.8rem; color: var(--n6); font-variant-numeric: tabular-nums; }
.r { margin: 0; font-size: 0.85rem; color: var(--n8); overflow-wrap: anywhere; }
.m { margin: 0.15rem 0 0; font-size: 0.8rem; color: var(--n6); }
</style>
