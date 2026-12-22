<script setup lang="ts">
// Tarjeta «Comparar» de la portada: la única azul (excepción documentada en DESIGN.md), enlace completo a /comparar.
// Se muestra solo si el resumen trae el estado de Comparar (si no, el Worker aún no lo soporta).
import { computed, useId } from 'vue';
import { RouterLink } from 'vue-router';
import { ArrowLeftRight, ChevronRight } from 'lucide-vue-next';
import { textoComparar, type ResumenComparar } from '../../utils/constancia';

const props = defineProps<{ comparar: ResumenComparar }>();
const id = `comparar-portada-${useId()}`;

const aviso = computed(() => props.comparar.porConfirmar);
const texto = computed(() => textoComparar(props.comparar));
// La pareja ●/◆ solo cuando ya se compara con alguien y no hay avisos pendientes
const conDuo = computed(() => props.comparar.activas > 0 && aviso.value === 0);
// El nombre accesible incluye el texto secundario y el aviso, separados por punto para que no suenen pegados
const etiquetadoPor = computed(() => (aviso.value > 0 ? `${id}-t ${id}-d ${id}-a` : `${id}-t ${id}-d`));
</script>

<template>
  <RouterLink to="/comparar" class="tarjeta-cmp" :aria-labelledby="etiquetadoPor">
    <span class="placa" aria-hidden="true"><ArrowLeftRight :size="24" /></span>
    <span class="txt">
      <span :id="`${id}-t`" class="tit">Comparar<span class="sr-only">.</span></span>
      <span :id="`${id}-d`" class="det">{{ texto }}<span v-if="aviso > 0" class="sr-only">.</span></span>
      <span v-if="aviso > 0" :id="`${id}-a`" class="aviso">{{ aviso }} {{ aviso === 1 ? 'aviso' : 'avisos' }}</span>
    </span>
    <span v-if="conDuo" class="duo" aria-hidden="true">
      <svg class="forma yo" viewBox="0 0 12 12" focusable="false"><circle cx="6" cy="6" r="5" /></svg>
      <i class="l-yo"></i><i class="l-otro"></i>
      <svg class="forma otro" viewBox="0 0 12 12" focusable="false"><polygon points="6,0.5 11.5,6 6,11.5 0.5,6" /></svg>
    </span>
    <ChevronRight :size="20" aria-hidden="true" class="flecha" />
  </RouterLink>
</template>

<style scoped>
/* Chapa azul, placa con el icono y pareja ● continua / ◆ discontinua: el color nunca es la única señal */
.tarjeta-cmp { display: flex; align-items: center; gap: 0.75rem; min-height: 4.25rem; margin-bottom: 0.75rem; padding: 0.7rem 0.85rem 0.7rem 0.7rem; background: var(--cmp-chapa); border: 1px solid var(--cmp-borde); border-radius: var(--radius-lg); box-shadow: var(--bevel); color: var(--n8); text-decoration: none; }
.tarjeta-cmp:hover { background: var(--cmp-chapa-hover); border-color: var(--cmp-otro); }
.tarjeta-cmp:focus-visible { outline: 2px solid var(--judge-white); outline-offset: 2px; }
.placa { flex-shrink: 0; display: grid; place-items: center; width: var(--touch-min); height: var(--touch-min); background: var(--cmp-otro); color: var(--on-cmp); border-radius: var(--radius-md); }
.txt { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.tit { font-family: var(--font-display); font-size: 1.2rem; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; line-height: 1.15; }
.det { font-size: 0.9rem; line-height: 1.35; color: var(--cmp-tinta); overflow-wrap: anywhere; }
.aviso { align-self: flex-start; margin-top: 0.3rem; padding: 0.1rem 0.45rem; background: var(--cmp-otro); color: var(--on-cmp); border-radius: var(--radius-sm); font-family: var(--font-display); font-size: 0.85rem; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; line-height: 1.3; }
.duo { display: flex; align-items: center; gap: 0.3rem; width: 6.5rem; flex-shrink: 0; }
.duo i { flex: 1; height: 0; border-top: 2.5px solid var(--cmp-yo); }
.duo i.l-otro { border-top: 2.5px dashed var(--cmp-otro); }
.forma { width: 12px; height: 12px; flex-shrink: 0; }
.forma.yo { fill: var(--cmp-yo); }
.forma.otro { fill: var(--cmp-otro); }
.flecha { flex-shrink: 0; color: var(--cmp-tinta); }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
@media (max-width: 359px) { .duo { width: 3.5rem; } }
@media (forced-colors: active) {
  .placa, .aviso { border: 1px solid CanvasText; }
  .duo i, .duo i.l-otro { border-top-color: CanvasText; }
  .forma.yo, .forma.otro { fill: CanvasText; }
}
</style>
