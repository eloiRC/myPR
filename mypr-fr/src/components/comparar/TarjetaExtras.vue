<script setup lang="ts">
// «Más datos»: volumen, racha actual, récords del período y a qué hora entrena cada persona. Todo agregado y sin nombres de ejercicios.
import { computed, useId } from 'vue';
import MarcaPersona from './MarcaPersona.vue';
import { formatoNumero, type Constancia, type Extras } from '../../utils/comparar';

const props = defineProps<{ extras: Extras; constancia: Constancia | null; apodoOtro: string }>();
const id = useId();
const QUIEN = ['yo', 'otro'] as const;
const nombre = (q: 'yo' | 'otro') => (q === 'yo' ? 'Tú' : props.apodoOtro);
const pct = (v: number, par: { yo: number; otro: number }) => { const m = Math.max(par.yo, par.otro); return m > 0 ? `${Math.max(2, (v / m) * 100)}%` : '0%'; };
const t = (kg: number) => formatoNumero(kg / 1000, 1);

const volSemana = computed(() => ({ yo: props.extras.volumen.yo.mediaSemanaKg, otro: props.extras.volumen.otro.mediaSemanaKg }));
const records = computed(() => props.extras.records);
const semanas = (n: number) => `${n} ${n === 1 ? 'semana' : 'semanas'}`;
const FRANJAS = [
  { k: 'manana', t: 'Mañana', rango: 'antes de las 12' },
  { k: 'tarde', t: 'Tarde', rango: '12 a 19' },
  { k: 'noche', t: 'Noche', rango: 'desde las 19' },
] as const;
const horaVisible = (q: 'yo' | 'otro') => props.extras.hora[q].manana !== null;
const textoHora = (q: 'yo' | 'otro') => FRANJAS.map((f) => `${f.t} ${props.extras.hora[q][f.k]} %`).join(', ');
</script>

<template>
  <section class="cmp-card" :aria-labelledby="`${id}-t`">
    <h2 :id="`${id}-t`" class="cmp-titulo">Más datos</h2>

    <div class="metrica">
      <h3 class="rotulo">Volumen por semana</h3>
      <p v-for="q in QUIEN" :key="q" class="linea">
        <MarcaPersona :quien="q" :nombre="nombre(q)" class="quien" />
        <span class="pista" aria-hidden="true"><span class="relleno" :class="q === 'yo' ? 'cmp-lleno yo' : 'cmp-trama otro'" :style="{ width: pct(volSemana[q], volSemana) }" /></span>
        <b class="valor">{{ t(volSemana[q]) }} t</b>
      </p>
      <p class="cmp-nota">Kilos levantados (peso × repeticiones), media semanal redondeada. Total del período: tú {{ t(extras.volumen.yo.totalKg) }} t · {{ apodoOtro }} {{ t(extras.volumen.otro.totalKg) }} t.</p>
    </div>

    <div v-if="constancia" class="metrica">
      <h3 class="rotulo">Racha actual</h3>
      <p v-for="q in QUIEN" :key="q" class="linea">
        <MarcaPersona :quien="q" :nombre="nombre(q)" class="quien" />
        <b class="valor texto">{{ semanas(constancia[q].actual) }}</b>
      </p>
      <p class="cmp-nota">Semanas seguidas con 2 días de entreno o más, hasta la última cerrada. Récord del período: tú {{ semanas(constancia.yo.racha) }} · {{ apodoOtro }} {{ semanas(constancia.otro.racha) }}.</p>
    </div>

    <div class="metrica">
      <h3 class="rotulo">Récords batidos</h3>
      <p v-for="q in QUIEN" :key="q" class="linea">
        <MarcaPersona :quien="q" :nombre="nombre(q)" class="quien" />
        <span class="pista" aria-hidden="true"><span class="relleno" :class="q === 'yo' ? 'cmp-lleno yo' : 'cmp-trama otro'" :style="{ width: pct(records[q], records) }" /></span>
        <b class="valor">{{ records[q] }}</b>
      </p>
      <p class="cmp-nota">Veces que cada uno superó su mejor marca en el período. Cada uno con sus propios ejercicios.</p>
    </div>

    <div class="metrica">
      <h3 class="rotulo">Hora a la que entrenáis</h3>
      <div v-for="q in QUIEN" :key="q" class="hora">
        <MarcaPersona :quien="q" :nombre="nombre(q)" class="quien" />
        <template v-if="horaVisible(q)">
          <span class="franjas" role="img" :aria-label="textoHora(q)">
            <span v-for="f in FRANJAS" :key="f.k" class="franja" :class="[q === 'yo' ? 'cmp-lleno yo' : 'cmp-trama otro', f.k]" :style="{ width: `${extras.hora[q][f.k]}%` }" />
          </span>
          <span class="leyenda" aria-hidden="true">{{ FRANJAS.map((f) => `${f.t} ${extras.hora[q][f.k]} %`).join(' · ') }}</span>
        </template>
        <span v-else class="leyenda">Sin datos suficientes</span>
      </div>
      <p class="cmp-nota">{{ FRANJAS.map((f) => `${f.t}: ${f.rango}`).join(' · ') }}. Solo cuentan sesiones con hora real de las series; hacen falta 3.</p>
    </div>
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
.valor.texto { font-family: var(--font-sans); font-size: 1rem; font-weight: 600; }
.hora { margin: 0.35rem 0; }
.franjas { display: flex; gap: 2px; height: 14px; margin: 0.2rem 0; background: var(--n2); border-radius: 2px; overflow: hidden; }
.franja { display: block; height: 100%; min-width: 0; }
.franja.tarde { opacity: 0.7; }
.franja.noche { opacity: 0.45; }
.leyenda { display: block; font-size: 0.85rem; color: var(--n7); }
</style>
