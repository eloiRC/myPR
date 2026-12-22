<script setup lang="ts">
// «Ritmo» (§4.6): entrenos y series por semana (incluyen las semanas en blanco) y duración. La duración no declara ganador.
import { computed, useId } from 'vue';
import MarcaPersona from './MarcaPersona.vue';
import { duracionVisible, formatoNumero, porSemana, textoDuracionMedia, textoDuracionTotal, type Periodo, type Ritmo } from '../../utils/comparar';

const props = defineProps<{ ritmo: Ritmo; apodoOtro: string; periodo: Periodo }>();
const id = useId();

const n = computed(() => Math.max(1, props.periodo.semanas));
const entrenos = computed(() => ({ yo: porSemana(props.ritmo.yo.sesiones, n.value), otro: porSemana(props.ritmo.otro.sesiones, n.value) }));
const series = computed(() => ({ yo: porSemana(props.ritmo.yo.series, n.value), otro: porSemana(props.ritmo.otro.series, n.value) }));
const dur = computed(() => ({ yo: duracionVisible(props.ritmo.yo), otro: duracionVisible(props.ritmo.otro) }));
const pct = (v: number, par: { yo: number; otro: number }) => { const m = Math.max(par.yo, par.otro); return m > 0 ? `${Math.max(2, (v / m) * 100)}%` : '0%'; };
const sinDatos = 'Sin datos suficientes';
const algunaAprox = computed(() => (dur.value.yo?.aproximada || dur.value.otro?.aproximada) ?? false);
const nombre = (q: 'yo' | 'otro') => (q === 'yo' ? 'Tú' : props.apodoOtro);
const medidas = (p: 'yo' | 'otro') => `${props.ritmo[p].duracion?.medidas ?? 0} de ${props.ritmo[p].sesiones}`;
</script>

<template>
  <section class="cmp-card" :aria-labelledby="`${id}-t`">
    <h2 :id="`${id}-t`" class="cmp-titulo">Ritmo</h2>

    <div v-for="m in [{ t: 'Entrenos por semana', d: entrenos }, { t: 'Series por semana', d: series }]" :key="m.t" class="metrica">
      <h3 class="rotulo">{{ m.t }}</h3>
      <p v-for="q in (['yo', 'otro'] as const)" :key="q" class="linea">
        <MarcaPersona :quien="q" :nombre="nombre(q)" class="quien" />
        <span class="pista" aria-hidden="true"><span class="relleno" :class="q === 'yo' ? 'cmp-lleno yo' : 'cmp-trama otro'" :style="{ width: pct(m.d[q], m.d) }" /></span>
        <b class="valor">{{ formatoNumero(m.d[q], 1) }}</b>
      </p>
    </div>

    <div class="metrica">
      <h3 class="rotulo">Duración media</h3>
      <p v-for="q in (['yo', 'otro'] as const)" :key="q" class="linea">
        <MarcaPersona :quien="q" :nombre="nombre(q)" class="quien" />
        <b class="valor texto">{{ dur[q] ? `≈ ${textoDuracionMedia(dur[q]!.media)}` : sinDatos }}</b>
      </p>
    </div>
    <div class="metrica">
      <h3 class="rotulo">Duración total</h3>
      <p v-for="q in (['yo', 'otro'] as const)" :key="q" class="linea">
        <MarcaPersona :quien="q" :nombre="nombre(q)" class="quien" />
        <b class="valor texto">{{ dur[q] ? `${dur[q]!.aproximada ? 'al menos ' : ''}≈ ${textoDuracionTotal(dur[q]!.total)}` : sinDatos }}</b>
      </p>
    </div>
    <p class="cmp-nota">Sesiones con duración medida: tú {{ medidas('yo') }} · {{ apodoOtro }} {{ medidas('otro') }}.<template v-if="algunaAprox"> Con menos del 80 % medido, el total es un mínimo.</template> Las duraciones se redondean (media a 5 min, total a 30 min) para proteger cada sesión. Más tiempo no es mejor: no hay ganador.</p>
  </section>
</template>

<style scoped>
.metrica { margin-top: 0.85rem; }
.rotulo { margin: 0 0 0.25rem; font-family: var(--font-display); font-size: 0.95rem; font-weight: 600; letter-spacing: 0.05em; text-transform: uppercase; color: var(--n7); }
.linea { display: flex; align-items: center; flex-wrap: wrap; gap: 0.2rem 0.6rem; margin: 0.2rem 0; color: var(--n8); }
.quien { flex: 0 1 7.5rem; min-width: 4.5rem; font-size: 0.95rem; }
.pista { flex: 1 1 4rem; min-width: 3rem; height: 14px; background: var(--n2); border-radius: 2px; overflow: hidden; }
.relleno { display: block; height: 100%; border-radius: 2px; }
.valor { flex: 0 0 auto; min-width: 3.5ch; text-align: right; margin-left: auto; font-family: var(--font-display); font-size: 1.25rem; font-weight: 700; font-variant-numeric: tabular-nums; }
.valor.texto { font-family: var(--font-sans); font-size: 1rem; font-weight: 600; text-align: right; }
</style>
