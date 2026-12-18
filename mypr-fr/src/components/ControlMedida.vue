<script setup lang="ts">
// «Cómo se mide» un ejercicio: unidad de la cantidad (repeticiones, segundos o metros) y si usa peso.
// Lo comparten crear y editar ejercicio. Si cambia la medida de un ejercicio con historial, avisa de que se reinterpreta.
import { computed } from 'vue';
import SwitchRow from './perfil/SwitchRow.vue';
import { UNITATS, nombreUnitat, type Unitat } from '../utils/medidas';

const props = defineProps<{
  unitat: Unitat;
  usaPes: boolean;
  /** Prefijo único para los ids (varias hojas pueden coexistir en el DOM) */
  id: string;
  /** Aviso de «se recalculará el historial» (solo al editar un ejercicio con series y medida distinta) */
  avisoCambio?: boolean;
}>();
const emit = defineEmits<{
  (e: 'update:unitat', v: Unitat): void;
  (e: 'update:usaPes', v: boolean): void;
}>();

const ETIQUETAS: Record<Unitat, string> = { reps: 'Repeticiones', s: 'Tiempo', m: 'Distancia' };
const ayuda = computed(() => {
  if (props.unitat === 's') return 'Cada serie guarda los segundos (isométricos: plancha, sentadilla en pared…).';
  if (props.unitat === 'm') return 'Cada serie guarda los metros (trineo, acarreos, remo…).';
  return 'Cada serie guarda repeticiones.';
});
</script>

<template>
  <fieldset class="medida">
    <legend class="rotulo">Cómo se mide</legend>
    <div class="segmento" role="group" aria-label="Unidad de la serie">
      <button
        v-for="u in UNITATS"
        :key="u"
        type="button"
        class="segmento-btn"
        :class="{ activo: unitat === u }"
        :aria-pressed="unitat === u"
        :title="nombreUnitat(u)"
        @click="emit('update:unitat', u)"
      >{{ ETIQUETAS[u] }}</button>
    </div>
    <p class="ayuda">{{ ayuda }}</p>
    <SwitchRow
      :id="`${id}-usa-pes`"
      :model-value="usaPes"
      label="Usa peso (kg)"
      :hint="usaPes ? 'Cada serie lleva su peso.' : 'Sin peso externo: el récord es la cantidad.'"
      @update:model-value="emit('update:usaPes', $event)"
    />
    <p v-if="avisoCambio" class="aviso" role="status">
      Cambiar cómo se mide reinterpreta su historial: se recalculan las cargas y los récords. Las series no se borran.
    </p>
  </fieldset>
</template>

<style scoped>
.medida { display: flex; flex-direction: column; gap: 0.5rem; border: none; padding: 0; margin: 0 0 1rem; min-width: 0; }
.rotulo {
  padding: 0;
  margin-bottom: 0.4rem;
  font-family: var(--font-display);
  font-size: 0.8rem;
  font-weight: 700;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--n6);
}
.segmento { display: flex; border: 1px solid var(--n4); border-radius: var(--radius-md); overflow: hidden; }
.segmento-btn {
  flex: 1;
  min-width: 0;
  min-height: var(--touch-min);
  padding: 0 0.4rem;
  background: var(--n1);
  color: var(--n7);
  border: none;
  font-family: var(--font-display);
  font-size: 0.95rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  cursor: pointer;
}
.segmento-btn + .segmento-btn { border-left: 1px solid var(--n4); }
/* Activo: relleno n3 con texto y filete lima (10,3:1); el blanco pleno era lo más brillante de la pantalla */
.segmento-btn.activo { background: var(--n3); color: var(--led-amber); box-shadow: inset 0 0 0 1px var(--led-amber); }
/* Foco: aro n8 dentro del botón, visible tanto sobre n1 como sobre el relleno activo */
.segmento-btn:focus-visible { outline: 2px solid var(--n8); outline-offset: -4px; }
.ayuda { margin: 0; font-size: 0.85rem; color: var(--n6); }
.aviso {
  margin: 0;
  padding: 0.5rem 0.75rem;
  border: 1px solid var(--n4);
  border-radius: var(--radius-sm);
  background: var(--n2);
  color: var(--n8);
  font-size: 0.85rem;
}
</style>
