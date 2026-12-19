<script setup lang="ts">
// Tarjeta «Plan» de la portada (solo con acceso al entrenador IA): resume el bloque y abre la pantalla /plan.
// Lee del estado compartido (con la última respuesta guardada al instante) y se refresca en segundo plano; nunca muestra errores.
import { computed, onMounted, useId } from 'vue';
import { RouterLink } from 'vue-router';
import { CalendarRange, ChevronRight } from 'lucide-vue-next';
import { usePlan } from '../../composables/usePlan';
import { resumenPortada } from '../../utils/bloque';

const idTitulo = `plan-portada-${useId()}`;
const plan = usePlan();
const r = computed(() => resumenPortada(plan.estado.value));
onMounted(() => { void plan.cargar(); });
</script>

<template>
  <RouterLink to="/plan" class="tarjeta-plan" :aria-labelledby="idTitulo">
    <CalendarRange :size="24" aria-hidden="true" class="ico" />
    <span class="txt">
      <span :id="idTitulo" class="tit">Plan</span>
      <span class="det"><strong>{{ r.titulo }}</strong> · {{ r.detalle }}</span>
    </span>
    <ChevronRight :size="20" aria-hidden="true" class="flecha" />
  </RouterLink>
</template>

<style scoped>
.tarjeta-plan { display: flex; align-items: center; gap: 0.75rem; min-height: var(--touch-min); margin-bottom: 0.75rem; padding: 0.75rem 0.85rem; background: var(--n1); border: 1px solid var(--n3); border-radius: var(--radius-lg); box-shadow: var(--bevel); color: var(--n8); text-decoration: none; }
.tarjeta-plan:hover { background: var(--n2); border-color: var(--n5); }
.tarjeta-plan:focus-visible { outline: 2px solid var(--judge-white); outline-offset: 2px; }
.ico { flex-shrink: 0; color: var(--led-amber); }
.txt { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 0.1rem; }
.tit { font-family: var(--font-display); font-size: 0.9rem; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--n6); }
.det { font-size: 0.9rem; color: var(--n7); overflow-wrap: anywhere; }
.det strong { color: var(--n8); font-weight: 600; }
.flecha { flex-shrink: 0; color: var(--n6); }
</style>
