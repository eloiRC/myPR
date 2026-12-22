<script setup lang="ts">
// «Trabajo por zona» (§4.6): radar con vista «Series» (por semana, misma escala) o «Reparto %» (sobre el total de cada persona).
import { computed, ref, useId } from 'vue';
import MarcaPersona from './MarcaPersona.vue';
import RadarZonas from './RadarZonas.vue';
import { resumenRadar, sumaZonas, textoCifra, valoresZonas, zonaOtros, type ModoZonas, type Zona } from '../../utils/comparar';

const props = defineProps<{ zonas: Zona[]; semanas: number; apodoOtro: string }>();
const id = useId();
const modo = ref<ModoZonas>('series');
const tabla = ref(false);

const filas = computed(() => valoresZonas(props.zonas, modo.value, props.semanas));
const sufijo = computed(() => (modo.value === 'reparto' ? ' %' : ''));
const resumen = computed(() => resumenRadar(filas.value, modo.value, props.apodoOtro));
const sinSeries = computed(() => sumaZonas(filas.value, 'yo') === 0 && sumaZonas(filas.value, 'otro') === 0);
const soloUno = computed(() => !sinSeries.value && (sumaZonas(filas.value, 'yo') === 0 || sumaZonas(filas.value, 'otro') === 0));
const otros = computed(() => zonaOtros(props.zonas));
const fmt = (v: number) => `${textoCifra(v)}${sufijo.value}`;
const fmtOtros = (v: number) => (modo.value === 'series' ? textoCifra(props.semanas > 0 ? v / props.semanas : 0) : '—');
</script>

<template>
  <section class="cmp-card" :aria-labelledby="`${id}-t`">
    <div class="cab">
      <h2 :id="`${id}-t`" class="cmp-titulo">Trabajo por zona</h2>
      <div class="cmp-seg" role="group" aria-label="Qué mostrar">
        <button type="button" :aria-pressed="modo === 'series'" @click="modo = 'series'">Series</button>
        <button type="button" :aria-pressed="modo === 'reparto'" @click="modo = 'reparto'">Reparto %</button>
      </div>
    </div>

    <p v-if="sinSeries" class="cmp-texto">Ninguno de los dos tiene series con zona en este período.</p>
    <template v-else>
      <RadarZonas :filas="filas" :resumen="resumen" :sufijo="sufijo" />
      <p class="leyenda">
        <MarcaPersona quien="yo" nombre="Tú" />
        <MarcaPersona quien="otro" :nombre="apodoOtro" />
      </p>
      <p v-if="soloUno" class="cmp-nota">{{ resumen.split('. ').slice(1).join('. ') }}</p>
      <p class="cmp-nota">{{ modo === 'series' ? 'Series por semana, misma escala para los dos. El área crece más que la diferencia: las cifras exactas están en la tabla.' : 'Porcentaje de las series de cada persona en cada zona: compara el enfoque aunque el volumen sea distinto.' }}</p>
    </template>

    <button type="button" class="cmp-btn suave ver" :aria-expanded="tabla" :aria-controls="tabla ? `${id}-tabla` : undefined" @click="tabla = !tabla">{{ tabla ? 'Ocultar tabla' : 'Ver tabla' }}</button>
    <div v-if="tabla" :id="`${id}-tabla`" class="cmp-tabla-envuelta">
      <table class="cmp-tabla">
        <caption>{{ modo === 'series' ? 'Series por semana y zona' : 'Reparto del trabajo por zona (%)' }}</caption>
        <thead><tr><th scope="col">Zona</th><th scope="col">Tú</th><th scope="col">{{ apodoOtro }}</th></tr></thead>
        <tbody>
          <tr v-for="f in filas" :key="f.id"><th scope="row">{{ f.nombre }}</th><td>{{ fmt(f.yo) }}</td><td>{{ fmt(f.otro) }}</td></tr>
          <tr v-if="otros"><th scope="row">Otros</th><td>{{ fmtOtros(otros.yo) }}</td><td>{{ fmtOtros(otros.otro) }}</td></tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<style scoped>
.cab { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem 0.75rem; margin-bottom: 0.4rem; }
.cab .cmp-titulo { margin: 0; }
.leyenda { display: flex; flex-wrap: wrap; justify-content: center; gap: 0.3rem 1.2rem; margin: 0.4rem 0 0; font-size: 0.95rem; color: var(--n8); }
.ver { margin-top: 0.9rem; }
</style>
