<script setup lang="ts">
// Tarjeta «Comparar» de la portada (estética actual de la app): enlace completo a /comparar.
// Se muestra solo si el resumen trae el estado de Comparar (si no, el Worker aún no lo soporta).
import { computed, useId } from 'vue';
import { RouterLink } from 'vue-router';
import { ArrowLeftRight, ChevronRight } from 'lucide-vue-next';
import { textoComparar, type ResumenComparar } from '../../utils/constancia';

const props = defineProps<{ comparar: ResumenComparar }>();
const id = `comparar-portada-${useId()}`;

const aviso = computed(() => props.comparar.porConfirmar);
const texto = computed(() => textoComparar(props.comparar));
// El nombre accesible incluye el texto secundario y el aviso, separados por punto para que no suenen pegados
const etiquetadoPor = computed(() => (aviso.value > 0 ? `${id}-t ${id}-d ${id}-a` : `${id}-t ${id}-d`));
</script>

<template>
  <RouterLink to="/comparar" class="tarjeta-cmp" :aria-labelledby="etiquetadoPor">
    <ArrowLeftRight :size="22" aria-hidden="true" class="ico" />
    <span class="txt">
      <span :id="`${id}-t`" class="tit">Comparar<span class="sr-only">.</span></span>
      <span :id="`${id}-d`" class="det">{{ texto }}<span v-if="aviso > 0" class="sr-only">.</span></span>
      <span v-if="aviso > 0" :id="`${id}-a`" class="aviso">{{ aviso }} {{ aviso === 1 ? 'aviso' : 'avisos' }}</span>
    </span>
    <ChevronRight :size="20" aria-hidden="true" class="flecha" />
  </RouterLink>
</template>

<style scoped>
/* Misma construcción que TarjetaPlanPortada (tokens de la app); el icono en --n7, sin lima, para no competir con «Nuevo entreno» */
.tarjeta-cmp { display: flex; align-items: center; gap: 0.75rem; min-height: var(--touch-min); margin-bottom: 0.75rem; padding: 0.75rem 0.85rem; background: var(--n1); border: 1px solid var(--n3); border-radius: var(--radius-lg); box-shadow: var(--bevel); color: var(--n8); text-decoration: none; }
.tarjeta-cmp:hover { background: var(--n2); border-color: var(--n5); }
.tarjeta-cmp:focus-visible { outline: 2px solid var(--judge-white); outline-offset: 2px; }
.ico { flex-shrink: 0; color: var(--n7); }
.txt { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 0.1rem; }
.tit { font-family: var(--font-display); font-size: 0.9rem; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--n6); }
.det { font-size: 0.9rem; color: var(--n7); overflow-wrap: anywhere; }
.aviso { align-self: flex-start; margin-top: 0.25rem; padding: 0 0.45rem; border: 1px solid var(--n5); border-radius: var(--radius-sm); font-family: var(--font-display); font-size: 0.8rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--n8); }
.flecha { flex-shrink: 0; color: var(--n6); }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
</style>
