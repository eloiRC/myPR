<script setup lang="ts">
// Tres marcadores separados (sesiones, volumen, ejercicios principales que han mejorado): nunca una nota única ni rojo de fallo.
// «Ejercicios principales» se despliega con el detalle por ejercicio (marca al inicio → ahora y mejora), los que han mejorado primero.
import { computed, ref, useId } from 'vue';
import { ChevronDown } from 'lucide-vue-next';
import { grupoEje, ordenarEjesMejora, textoEvolucionEje, textoMejoraEje, type Cumplimiento } from '../../utils/bloque';

const props = defineProps<{ cumplimiento: Cumplimiento }>();
const idTitulo = `plan-cum-${useId()}`;
const idDetalle = `plan-cum-det-${useId()}`;
const abierto = ref(false);

const simples = computed(() => {
  const c = props.cumplimiento;
  const m: { rotulo: string; valor: string; sub: string }[] = [];
  if (c.sesiones !== null) m.push({ rotulo: 'Sesiones', valor: `${c.sesiones} %`, sub: 'de las previstas (semanas cerradas)' });
  if (c.volumen !== null) m.push({ rotulo: 'Volumen', valor: `${c.volumen} %`, sub: 'del objetivo' });
  return m;
});
const ejes = computed(() => props.cumplimiento.ejes);
// Sin detalle (Worker anterior) el marcador no se despliega
const filas = computed(() => ordenarEjesMejora(ejes.value?.detalle ?? []));
const sinDatos = computed(() => filas.value.filter((e) => e.sube === null).length);
const desplegable = computed(() => filas.value.length > 0);
</script>

<template>
  <section class="panel cum" :aria-labelledby="idTitulo">
    <h2 :id="idTitulo">Progreso del plan</h2>
    <dl class="marc">
      <div v-for="m in simples" :key="m.rotulo" class="m">
        <dt>{{ m.rotulo }}</dt>
        <dd>{{ m.valor }}</dd>
        <dd class="sub">{{ m.sub }}</dd>
      </div>
      <div v-if="ejes" class="m">
        <dt>Ejercicios principales</dt>
        <dd>{{ ejes.suben }} de {{ ejes.total }}</dd>
        <dd class="sub">han mejorado{{ sinDatos ? ` · ${sinDatos} sin datos aún` : '' }}</dd>
      </div>
    </dl>

    <button
      v-if="ejes && desplegable"
      type="button"
      class="ver"
      :aria-expanded="abierto"
      :aria-controls="idDetalle"
      @click="abierto = !abierto"
    >
      <span>Detalle por ejercicio</span>
      <ChevronDown :size="18" aria-hidden="true" class="chev" :class="{ abierto }" />
    </button>

    <ul v-if="desplegable" v-show="abierto" :id="idDetalle" class="lista" role="list">
      <li v-for="e in filas" :key="e.exerciseId" class="fila" :class="`g-${grupoEje(e)}`">
        <span class="nombre">{{ e.nombre }}</span>
        <span class="evol">{{ textoEvolucionEje(e) }}</span>
        <span v-if="textoMejoraEje(e)" class="mejora">{{ textoMejoraEje(e) }}</span>
      </li>
    </ul>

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
.ver { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; width: 100%; min-height: var(--touch-min); margin-top: 0.5rem; padding: 0 0.75rem; background: var(--n1); border: 1px solid var(--n3); border-radius: var(--radius-md); color: var(--n7); font: inherit; font-size: 0.9rem; text-align: left; cursor: pointer; }
.ver:hover { background: var(--n3); color: var(--n8); }
.ver:focus-visible { outline: 2px solid var(--judge-white); outline-offset: 2px; }
.chev { flex-shrink: 0; transition: transform 0.15s ease; }
.chev.abierto { transform: rotate(180deg); }
.lista { list-style: none; margin: 0.5rem 0 0; padding: 0; display: grid; gap: 0.35rem; }
.fila { display: grid; grid-template-columns: 1fr auto; gap: 0.1rem 0.75rem; align-items: baseline; padding: 0.5rem 0.6rem; background: var(--n0); border: 1px solid var(--n3); border-radius: var(--radius-md); }
.nombre { grid-column: 1; min-width: 0; overflow-wrap: anywhere; color: var(--n8); font-weight: 600; font-size: 0.95rem; }
.evol { grid-column: 1; color: var(--n6); font-size: 0.8rem; font-variant-numeric: tabular-nums; }
.mejora { grid-column: 2; grid-row: 1 / span 2; align-self: center; color: var(--n8); font-family: var(--font-display); font-weight: 700; font-variant-numeric: tabular-nums; white-space: nowrap; }
.g-mejora { border-color: var(--n5); }
.g-sin-mejora .mejora, .g-sin-datos .evol { color: var(--n6); font-weight: 400; }
.g-sin-mejora .mejora { font-family: var(--font-sans); font-size: 0.8rem; }
.nota { margin: 0.6rem 0 0; font-size: 0.8rem; color: var(--n6); }
@media (prefers-reduced-motion: reduce) { .chev { transition: none; } }
</style>
