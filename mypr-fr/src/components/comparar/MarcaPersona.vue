<script setup lang="ts">
// ● (tú) o ◆ (la otra persona) con su nombre. La marca va en todas las secciones: el color nunca es la única señal (§4.7).
withDefaults(defineProps<{ quien: 'yo' | 'otro'; nombre?: string; /** Solo el dibujo, sin texto visible (el nombre queda para lectores) */ soloMarca?: boolean }>(), { nombre: undefined, soloMarca: false });
</script>

<template>
  <span class="marca" :class="quien">
    <svg class="forma" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
      <circle v-if="quien === 'yo'" cx="6" cy="6" r="5" />
      <polygon v-else points="6,0.5 11.5,6 6,11.5 0.5,6" />
    </svg>
    <span :class="soloMarca ? 'cmp-sr' : 'nombre'">{{ nombre ?? (quien === 'yo' ? 'Tú' : 'La otra persona') }}</span>
  </span>
</template>

<style scoped>
.marca { display: inline-flex; align-items: center; gap: 0.4rem; min-width: 0; max-width: 100%; }
.forma { width: 0.8em; height: 0.8em; min-width: 10px; min-height: 10px; flex-shrink: 0; }
.yo .forma { fill: var(--cmp-yo); }
.otro .forma { fill: var(--cmp-otro); }
.nombre { min-width: 0; overflow-wrap: anywhere; }
@media (forced-colors: active) { .forma { fill: CanvasText; } }
</style>
