<script setup lang="ts">
import { computed } from 'vue';
import SegDisplay from '../SegDisplay.vue';
import {
  diferenciaTexto, diferenciaToneladasTexto, minutosDe, textoCobertura, textoCoberturaInsuficiente, toneladasDisplay, toneladasTexto,
  type AnteriorEstadisticas, type TotalesEstadisticas,
} from '../../utils/estadisticas';

// Cifras del rango (docs/DISENO-estadisticas-comparar.md §3.3): sesiones, series, volumen y tiempo medio (y total si hay datos).
// Una sola tarjeta con separadores de 1 px, como los marcadores de la portada anterior.
// La comparación con el período anterior es texto neutro (menos volumen puede ser una descarga: ni verde ni rojo).
const props = defineProps<{ totales: TotalesEstadisticas; anterior: AnteriorEstadisticas | null }>();

const media = computed(() => props.totales.duracion.mediaSeg);
const minutos = computed(() => (media.value === null ? null : minutosDe(media.value)));
const medidas = computed(() => props.totales.duracion.medidas);
const totalMin = computed(() => (props.totales.duracion.totalSeg > 0 && media.value !== null ? minutosDe(props.totales.duracion.totalSeg) : null));
const totalTexto = computed(() => {
  const m = totalMin.value;
  if (m === null) return '';
  return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min en total` : `${m} min en total`;
});
</script>

<template>
  <section class="cifras" aria-labelledby="cifras-tit">
    <h2 id="cifras-tit" class="sr-only">Cifras</h2>
    <div class="cifra">
      <p class="rotulo">Sesiones</p>
      <SegDisplay :value="totales.sesiones" tone="white" :label="`${totales.sesiones} ${totales.sesiones === 1 ? 'sesión' : 'sesiones'}`" class="seg" />
      <p v-if="anterior" class="sub">{{ diferenciaTexto(totales.sesiones, anterior.sesiones) }}</p>
    </div>
    <div class="cifra">
      <p class="rotulo">Series</p>
      <SegDisplay :value="totales.series" tone="white" :label="`${totales.series} ${totales.series === 1 ? 'serie' : 'series'}`" class="seg" />
      <p v-if="anterior" class="sub">{{ diferenciaTexto(totales.series, anterior.series) }}</p>
    </div>
    <div class="cifra">
      <p class="rotulo">Volumen</p>
      <p class="valor">
        <SegDisplay :value="toneladasDisplay(totales.volumenKg)" tone="white" :label="toneladasTexto(totales.volumenKg)" class="seg" />
        <span class="unidad" aria-hidden="true">T</span>
      </p>
      <p v-if="anterior" class="sub">{{ diferenciaToneladasTexto(totales.volumenKg, anterior.volumenKg) }}</p>
    </div>
    <div class="cifra">
      <p class="rotulo">Tiempo medio</p>
      <template v-if="minutos !== null">
        <p class="valor">
          <SegDisplay :value="minutos" tone="white" :label="`${minutos} minutos por sesión`" class="seg" />
          <span class="unidad" aria-hidden="true">min</span>
        </p>
        <p class="sub">{{ textoCobertura(medidas, totales.sesiones) }}</p>
        <p v-if="totalTexto" class="sub">{{ totalTexto }}</p>
      </template>
      <template v-else>
        <p class="valor"><span class="vacio" role="img" aria-label="Sin datos de tiempo">—</span></p>
        <p v-if="medidas > 0" class="sub">{{ textoCoberturaInsuficiente(medidas, totales.sesiones) }}</p>
        <p v-else class="sub">Se mide desde ahora al marcar cada serie</p>
      </template>
    </div>
    <p class="ayuda">Tiempo: de la primera a la última serie marcada.</p>
  </section>
</template>

<style scoped>
.cifras {
  display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 8.5rem), 1fr)); gap: 1px;
  background: var(--n3); border: 1px solid var(--n3); border-radius: var(--radius-lg);
  box-shadow: var(--bevel); overflow: hidden; margin-bottom: 0.75rem;
}
.cifra, .ayuda { background: var(--n1); }
.cifra { min-width: 0; padding: 0.85rem; }
.rotulo { margin: 0 0 0.35rem; font-family: var(--font-display); font-size: 0.8rem; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--n6); }
.valor { margin: 0; display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 0.4rem; }
.seg { font-size: 2.2rem; max-width: 100%; }
.unidad { font-family: var(--font-display); font-size: 0.95rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--n6); }
.vacio { font-family: var(--font-display); font-size: 2.2rem; line-height: 1; color: var(--n6); }
.sub { margin: 0.4rem 0 0; font-size: 0.85rem; color: var(--n6); overflow-wrap: anywhere; }
.ayuda { grid-column: 1 / -1; margin: 0; padding: 0.5rem 0.85rem; font-size: 0.75rem; color: var(--n6); }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
</style>
