<script setup lang="ts">
// Selector rápido y opcional del RIR de la serie recién marcada. Va EN FLUJO, dentro del recuadro de la serie (debajo del peso en
// tarjetas, bajo la fila en lista): ocupa su hueco, no tapa botones y no desaparece solo. Se cierra al elegir un valor, con la X
// («Omitir») o con Escape; sin tocar nada, la serie queda sin dato.
import { onMounted, onBeforeUnmount } from 'vue';
import { X } from 'lucide-vue-next';
import { RIR_OPCIONES } from '../../composables/useRir';

defineProps<{ n: number }>();
const emit = defineEmits<{ (e: 'elegir', rir: number): void; (e: 'cerrar'): void }>();

const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') emit('cerrar'); };
onMounted(() => document.addEventListener('keydown', onKey));
onBeforeUnmount(() => document.removeEventListener('keydown', onKey));
</script>

<template>
  <div class="rir-caja">
  <div class="rir-rapido" role="group" :aria-label="`RIR de la serie ${n}, opcional`" @click.stop>
    <span class="rir-rotulo" aria-hidden="true">RIR</span>
    <button v-for="o in RIR_OPCIONES" :key="o.valor" type="button" class="rir-chip" :aria-label="o.aria" @click.stop="emit('elegir', o.valor)">{{ o.etiqueta }}</button>
    <button type="button" class="rir-omitir" aria-label="Omitir RIR" @click.stop="emit('cerrar')"><X :size="18" :stroke-width="2.5" aria-hidden="true" /></button>
  </div>
  </div>
</template>

<style scoped>
.rir-caja { container-type: inline-size; width: 100%; }
.rir-rapido {
  display: flex; align-items: center; gap: 0.25rem; padding: 0.25rem; box-sizing: border-box; width: 100%; flex: 0 0 auto;
  background: var(--n2); border: 1px solid var(--n5); border-radius: var(--radius-md);
}
.rir-rotulo { flex: 0 0 auto; padding: 0 0.25rem; font-family: var(--font-display); font-size: 0.75rem; font-weight: 700; letter-spacing: 0.12em; color: var(--n6); }
.rir-chip, .rir-omitir {
  min-height: var(--touch-min); min-width: var(--touch-min); padding: 0; background: var(--n3); border: 1px solid var(--n4);
  border-radius: var(--radius-sm); color: var(--n8); font-family: var(--font-display); font-size: 1.2rem; font-weight: 700; cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.rir-chip { flex: 1 1 0; }
.rir-omitir { flex: 0 0 var(--touch-min); display: inline-flex; align-items: center; justify-content: center; background: none; border-color: transparent; color: var(--n6); }
/* Pantallas estrechas (360-375 px): sin el rótulo y con menos hueco para que la X no quede cortada */
@container (max-width: 21rem) {
  .rir-rotulo { display: none; }
  .rir-rapido { gap: 0.15rem; padding: 0.2rem; }
}
.rir-chip:active { background: var(--led-amber-dim); border-color: var(--led-amber); }
.rir-chip:focus-visible, .rir-omitir:focus-visible { outline: 2px solid var(--led-amber); outline-offset: 2px; }
</style>
