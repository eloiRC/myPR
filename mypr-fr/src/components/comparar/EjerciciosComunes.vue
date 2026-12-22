<script setup lang="ts">
// «Ejercicios en común» (§4.6, §4.10): mejor marca del período (más kg) y mejora de cada persona al lado. Tres filas y «Ver los N».
import { computed, ref, useId } from 'vue';
import MarcaPersona from './MarcaPersona.vue';
import { textoMarca, textoMejora, type Ejercicios } from '../../utils/comparar';

const props = defineProps<{ ejercicios: Ejercicios; apodoOtro: string; /** Error al activar las marcas (se enseña junto al botón) */ error?: string }>();
const emit = defineEmits<{ (e: 'activar-marcas'): void }>();
const id = useId();
const todas = ref(false);
const FILAS_INICIALES = 3;

const visibles = computed(() => (todas.value ? props.ejercicios.lista : props.ejercicios.lista.slice(0, FILAS_INICIALES)));
const total = computed(() => props.ejercicios.total || props.ejercicios.lista.length);
const etiqueta = (m: 'yo' | 'otro' | 'igual', q: 'yo' | 'otro') => (m === 'igual' ? 'Igual' : m === q ? 'Mejor marca' : '');
</script>

<template>
  <section class="cmp-card" :aria-labelledby="`${id}-t`">
    <h2 :id="`${id}-t`" class="cmp-titulo">Ejercicios en común<template v-if="ejercicios.activo && total > 0"> · {{ total }}</template></h2>

    <template v-if="!ejercicios.activo">
      <template v-if="ejercicios.motivo === 'yo'">
        <p class="cmp-texto">Tienes desactivado compartir tus marcas.</p>
        <button type="button" class="cmp-btn principal" @click="emit('activar-marcas')">Compartir mis marcas</button>
        <p v-if="error" class="cmp-error" role="alert">{{ error }}</p>
      </template>
      <p v-else class="cmp-texto">La comparación de marcas no está activada.</p>
    </template>
    <p v-else-if="total === 0" class="cmp-texto">No coincide ningún ejercicio en estas fechas. Tienen que llamarse igual y medirse igual.</p>
    <template v-else>
      <ul class="lista">
        <li v-for="e in visibles" :key="e.nombre + e.unitat + e.usaPes" class="ejercicio">
          <h3 class="nombre">{{ e.nombre }}</h3>
          <div class="par">
            <div v-for="q in (['yo', 'otro'] as const)" :key="q" class="col" :class="{ gana: e.mejor === q }">
              <MarcaPersona :quien="q" :nombre="q === 'yo' ? 'Tú' : apodoOtro" class="quien" />
              <p class="marca">{{ textoMarca(e, e[q]) }}</p>
              <p v-if="textoMejora(e, e[q])" class="mejora">{{ textoMejora(e, e[q]) }}<span v-if="(e[q].mejora ?? 0) > 0" class="cmp-sr"> de mejora</span></p>
              <p v-if="etiqueta(e.mejor, q)" class="ficha">{{ etiqueta(e.mejor, q) }}</p>
            </div>
          </div>
        </li>
      </ul>
      <button v-if="ejercicios.lista.length > FILAS_INICIALES" type="button" class="cmp-btn suave ver" :aria-expanded="todas" @click="todas = !todas">{{ todas ? 'Ver menos' : `Ver los ${total}` }}</button>
      <p class="cmp-nota">Kilos levantados, sin ajustar por peso corporal ni máquina. La mejora compara con la mejor marca de cada uno antes del período.</p>
    </template>
  </section>
</template>

<style scoped>
.lista { margin: 0; padding: 0; list-style: none; }
.ejercicio { padding: 0.75rem 0; border-bottom: 1px solid var(--n3); }
.ejercicio:first-child { padding-top: 0.2rem; }
.nombre { margin: 0 0 0.4rem; font-family: var(--font-display); font-size: 1.15rem; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: var(--n8); overflow-wrap: anywhere; }
.par { display: grid; grid-template-columns: repeat(auto-fit, minmax(8rem, 1fr)); gap: 0.6rem; }
.col { min-width: 0; padding: 0.55rem 0.7rem; background: var(--n2); border: 1px solid var(--n3); border-radius: var(--radius-md); }
.col.gana { border-color: var(--n5); }
.quien { font-size: 0.85rem; color: var(--n7); }
.marca { margin: 0.25rem 0 0; font-family: var(--font-display); font-size: 1.3rem; font-weight: 700; line-height: 1.1; color: var(--n8); overflow-wrap: anywhere; }
.mejora { margin: 0.15rem 0 0; font-size: 0.9rem; color: var(--n7); }
.ficha { display: inline-block; margin: 0.35rem 0 0; padding: 0.05rem 0.55rem; border-radius: var(--radius-sm); background: var(--n8); color: var(--n0); font-size: 0.75rem; font-weight: 800; letter-spacing: 0.05em; text-transform: uppercase; }
.ver { margin-top: 0.8rem; }
</style>
