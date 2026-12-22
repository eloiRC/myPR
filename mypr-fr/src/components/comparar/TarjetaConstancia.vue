<script setup lang="ts">
// «Quién es más constante» (§4.6): semanas con 2 días o más. Tira de celdas (hasta 26 semanas) o barra «41 de 52».
import { computed, ref, useId } from 'vue';
import MarcaPersona from './MarcaPersona.vue';
import { MAX_CELDAS, lunesDeSemanas, veredictoConstancia, type Constancia, type Periodo } from '../../utils/comparar';
import { fechaCorta } from '../../utils/rango';

const props = defineProps<{ constancia: Constancia; apodoOtro: string; periodo: Periodo; hoy: string }>();
const id = useId();
const tabla = ref(false);

const v = computed(() => veredictoConstancia(props.constancia, props.apodoOtro));
const semanas = computed(() => Math.max(props.constancia.yo.porSemana.length, props.constancia.otro.porSemana.length, props.periodo.semanas));
const conCeldas = computed(() => semanas.value <= MAX_CELDAS);
const filas = computed(() => lunesDeSemanas(props.periodo.desde, semanas.value).map((l, i) => ({ semana: `Semana del ${fechaCorta(l, l.slice(0, 4) !== props.hoy.slice(0, 4))}`, yo: props.constancia.yo.porSemana[i] === true, otro: props.constancia.otro.porSemana[i] === true })));
const pct = (n: number) => `${semanas.value > 0 ? Math.min(100, (n / semanas.value) * 100) : 0}%`;
const celdas = (quien: 'yo' | 'otro') => Array.from({ length: semanas.value }, (_, i) => props.constancia[quien].porSemana[i] === true);
</script>

<template>
  <section class="cmp-card" :aria-labelledby="`${id}-t`">
    <h2 :id="`${id}-t`" class="cmp-titulo">Quién es más constante</h2>
    <p class="cmp-grande" :class="{ neutro: v.ganador === null }">{{ v.titular }}</p>
    <p v-if="v.detalle" class="cmp-texto">{{ v.detalle }}</p>

    <div v-for="q in (['yo', 'otro'] as const)" :key="q" class="persona">
      <p class="linea">
        <MarcaPersona :quien="q" :nombre="q === 'yo' ? 'Tú' : apodoOtro" />
        <span class="cifra"><b>{{ constancia[q].cumplidas }}</b> de {{ semanas }}</span>
      </p>
      <div v-if="conCeldas" class="tira" :aria-label="`Semanas cumplidas de ${q === 'yo' ? 'ti' : apodoOtro}: ${constancia[q].cumplidas} de ${semanas}`" role="img">
        <span v-for="(ok, i) in celdas(q)" :key="i" class="celda" :class="[q, { ok }]" />
      </div>
      <div v-else class="barra" role="img" :aria-label="`Semanas cumplidas de ${q === 'yo' ? 'ti' : apodoOtro}: ${constancia[q].cumplidas} de ${semanas}`">
        <span class="relleno" :class="q === 'yo' ? 'cmp-lleno' : 'cmp-trama'" :style="{ width: pct(constancia[q].cumplidas) }" />
      </div>
    </div>

    <p class="cmp-nota">Semana cumplida: {{ constancia.minDias }} días de entreno o más. Racha más larga: tú {{ constancia.yo.racha }} · {{ apodoOtro }} {{ constancia.otro.racha }}.</p>

    <button type="button" class="cmp-btn suave ver" :aria-expanded="tabla" :aria-controls="tabla ? `${id}-tabla` : undefined" @click="tabla = !tabla">{{ tabla ? 'Ocultar tabla' : 'Ver tabla' }}</button>
    <div v-if="tabla" :id="`${id}-tabla`" class="cmp-tabla-envuelta">
      <table class="cmp-tabla">
        <caption>Semanas cumplidas (sí / no)</caption>
        <thead><tr><th scope="col">Semana</th><th scope="col">Tú</th><th scope="col">{{ apodoOtro }}</th></tr></thead>
        <tbody>
          <tr v-for="f in filas" :key="f.semana"><th scope="row">{{ f.semana }}</th><td>{{ f.yo ? 'Sí' : 'No' }}</td><td>{{ f.otro ? 'Sí' : 'No' }}</td></tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<style scoped>
.neutro { font-size: clamp(1.2rem, 5.5vw, 1.5rem); }
.persona { margin-top: 0.9rem; }
.linea { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 0.25rem 0.75rem; margin: 0 0 0.35rem; font-size: 1rem; color: var(--n8); }
.cifra { color: var(--n7); font-variant-numeric: tabular-nums; }
.cifra b { font-family: var(--font-display); font-size: 1.4rem; color: var(--n8); }
.tira { display: flex; gap: 3px; margin: 0; padding: 0; list-style: none; }
.celda { flex: 1 1 0; min-width: 0; height: 22px; border: 1.5px solid var(--n5); border-radius: 2px; }
.celda.yo.ok { background: var(--cmp-yo); border-color: var(--cmp-yo); }
.celda.otro.ok { border-color: var(--cmp-otro); background: repeating-linear-gradient(135deg, var(--cmp-otro) 0 3px, transparent 3px 5px); }
.barra { height: 22px; border: 1.5px solid var(--n5); border-radius: var(--radius-sm); overflow: hidden; }
.relleno { display: block; height: 100%; }
.ver { margin-top: 0.9rem; }
@media (forced-colors: active) {
  .celda.yo.ok { background: CanvasText; }
  .celda.otro.ok { background: repeating-linear-gradient(135deg, CanvasText 0 3px, transparent 3px 5px); }
}
</style>
