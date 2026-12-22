<script setup lang="ts">
// Tarjeta «Últimos 7 días» de la portada (estética actual de la app): hoy y los 6 días anteriores, hoy siempre a la derecha.
// Toda la tarjeta abre /estadisticas con UNA sola parada de tabulador: el enlace del título se estira sobre la tarjeta.
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { ChevronRight } from 'lucide-vue-next';
import SegDisplay from '../SegDisplay.vue';
import {
  INICIALES_SEMANA, ultimosDias, totalesCeldas, ultimoDiaEntrenado, formatoToneladas, etiquetaCelda,
  diaSemanaLunes, pluralSeries, ventanaSinInfo, textoPieSemana, textoUltimoEntreno, type ResumenEntrenos,
} from '../../utils/constancia';
import { fechaCorta } from '../../utils/rango';

const props = defineProps<{
  resumen: ResumenEntrenos;
  /** Día local del dispositivo (YYYY-MM-DD). La ventana termina en el mayor entre éste y `resumen.hoy` */
  hoyLocal: string;
}>();

const hoy = computed(() => (props.hoyLocal > props.resumen.hoy ? props.hoyLocal : props.resumen.hoy));
const celdas = computed(() => ultimosDias(props.resumen.dias, hoy.value, 7, props.resumen.hoy));
const tot = computed(() => totalesCeldas(celdas.value));
/** La instantánea es de un día anterior (sin red o sin refrescar) */
const desfasado = computed(() => props.resumen.hoy < hoy.value);
/** Instantánea tan antigua que no cubre ni un día de la ventana: no se afirma «0 sesiones» */
const sinInfo = computed(() => ventanaSinInfo(celdas.value));
const sinEntrenar = computed(() => !sinInfo.value && tot.value.sesiones === 0);
const textoUltimo = computed(() => textoUltimoEntreno(ultimoDiaEntrenado(props.resumen.dias, props.resumen.hoy)));
const pie = computed(() => textoPieSemana(props.resumen.racha, props.resumen.prs.ultimos7));
const resumenVoz = computed(() =>
  sinInfo.value
    ? 'sin datos recientes'
    : `${tot.value.sesiones} ${tot.value.sesiones === 1 ? 'sesión' : 'sesiones'}, ${pluralSeries(tot.value.series)}, ${formatoToneladas(tot.value.volumenT)} toneladas`,
);
</script>

<template>
  <section class="ult" :class="{ vacia: sinEntrenar }" aria-labelledby="ult-titulo">
    <header class="ult-cab">
      <h2 id="ult-titulo" class="ult-tit">
        <RouterLink to="/estadisticas" class="ult-enlace">
          Últimos 7 días<span class="sr-only">: ver estadísticas. {{ resumenVoz }}</span>
        </RouterLink>
      </h2>
      <span class="ult-ir" aria-hidden="true"><ChevronRight :size="20" /></span>
    </header>

    <p v-if="sinInfo" class="ult-sin" aria-hidden="true"><span class="ult-nada">–</span> sin datos recientes</p>
    <dl v-else class="ult-cifras" aria-hidden="true">
      <div class="cifra">
        <dd><SegDisplay :value="tot.sesiones" tone="white" class="ult-seg" /></dd>
        <dt>{{ tot.sesiones === 1 ? 'Sesión' : 'Sesiones' }}</dt>
      </div>
      <div class="cifra">
        <dd><SegDisplay :value="tot.series" tone="white" class="ult-seg" /></dd>
        <dt>{{ tot.series === 1 ? 'Serie' : 'Series' }}</dt>
      </div>
      <div class="cifra">
        <dd><SegDisplay :value="formatoToneladas(tot.volumenT).replace(',', '.')" tone="white" class="ult-seg" /><span class="ult-ud">t</span></dd>
        <dt>Volumen</dt>
      </div>
    </dl>

    <ul class="ult-dias">
      <li v-for="c in celdas" :key="c.fecha" class="dia" :class="[`n${c.nivel}`, { hoy: c.hoy, lit: c.entrenos > 0, sd: c.sinDatos }]">
        <span class="sr-only">{{ etiquetaCelda(c) }}</span>
        <span class="dia-letra" aria-hidden="true">{{ INICIALES_SEMANA[diaSemanaLunes(c.fecha)] }}</span>
        <span class="forma" aria-hidden="true"></span>
        <span class="num" aria-hidden="true">{{ Number(c.fecha.slice(8)) }}</span>
      </li>
    </ul>

    <p v-if="desfasado" class="ult-nota">Datos del {{ fechaCorta(resumen.hoy) }}</p>
    <p v-else-if="sinEntrenar" class="ult-nota">{{ textoUltimo }}</p>
    <p v-if="!sinInfo && pie" class="ult-pie">{{ pie }}</p>
  </section>
</template>

<style scoped>
/* Tarjeta como las demás de la portada (Plan): tokens de la app, sin paleta propia */
.ult {
  position: relative;
  isolation: isolate;
  margin-bottom: 0.75rem;
  padding: 0.85rem;
  background: var(--n1);
  border: 1px solid var(--n3);
  border-radius: var(--radius-lg);
  box-shadow: var(--bevel);
  color: var(--n8);
}
.ult:hover { background: var(--n2); border-color: var(--n5); }
.ult:active { transform: translateY(1px); }
.ult:has(.ult-enlace:focus-visible) { outline: 2px solid var(--judge-white); outline-offset: 2px; }

.ult-cab { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; margin-bottom: 0.7rem; }
.ult-tit { margin: 0; font-family: var(--font-display); font-size: 0.9rem; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--n6); }
.ult-enlace { color: inherit; text-decoration: none; }
/* El enlace cubre toda la tarjeta (por encima de cifras y días): única parada de tabulador y único objetivo táctil */
.ult-enlace::after { content: ''; position: absolute; inset: 0; z-index: 1; border-radius: inherit; }
.ult-enlace:focus-visible { outline: none; }
.ult-ir { flex-shrink: 0; display: grid; color: var(--n6); }

.ult-cifras { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 5.5rem), 1fr)); gap: 0.5rem; margin: 0 0 0.85rem; }
.cifra { display: flex; flex-direction: column-reverse; gap: 0.3rem; min-width: 0; }
.cifra dd { margin: 0; display: flex; align-items: flex-end; gap: 0.25rem; }
.cifra dt { font-family: var(--font-display); font-size: 0.8rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--n6); line-height: 1; }
.ult-seg { font-size: 1.9rem; }
.ult-ud { font-family: var(--font-display); font-size: 0.8rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--n6); line-height: 1; }
.ult-sin { margin: 0 0 0.85rem; font-size: 0.9rem; color: var(--n7); }
.ult-nada { font-family: var(--font-display); font-size: 1.9rem; font-weight: 700; color: var(--n6); vertical-align: middle; margin-right: 0.3rem; }

.ult-dias { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 0.2rem; }
.dia { position: relative; display: flex; flex-direction: column; align-items: center; gap: 0.3rem; min-width: 0; }
.dia-letra { font-family: var(--font-display); font-size: 0.95rem; font-weight: 700; letter-spacing: 0.06em; color: var(--n6); line-height: 1; }
.forma { position: relative; display: block; width: 100%; max-width: 2.4rem; aspect-ratio: 1; }
.forma::before { content: ''; position: absolute; inset: 0; border-radius: 50%; background: var(--seg-off); }
.num { font-size: 0.8rem; font-weight: 600; font-variant-numeric: tabular-nums; color: var(--n7); line-height: 1; }
/* Entrenado: rombo (la forma distingue sin depender del color); el nivel de series lo hace más lleno */
.dia.lit .forma::before { border-radius: 25%; transform: rotate(45deg) scale(0.74); background: var(--n7); opacity: 0.55; }
.dia.lit.n2 .forma::before { opacity: 0.7; transform: rotate(45deg) scale(0.78); }
.dia.lit.n3 .forma::before { opacity: 0.85; transform: rotate(45deg) scale(0.84); }
.dia.lit.n4 .forma::before { opacity: 1; transform: rotate(45deg) scale(0.9); }
/* Hoy: aro lima, siempre a la derecha */
.dia.hoy .forma::after { content: ''; position: absolute; inset: -0.2rem; border-radius: 50%; border: 2px solid var(--led-amber); }
.dia.hoy .dia-letra, .dia.hoy .num { color: var(--led-amber); }
.dia.hoy.lit .forma::before { background: var(--led-amber); }
.dia.sd .forma::before { background: transparent; border: 1px dashed var(--n5); }

.ult-nota { margin: 0.8rem 0 0; font-size: 0.85rem; color: var(--n7); }
.ult-pie { margin: 0.8rem 0 0; font-size: 0.9rem; color: var(--n7); overflow-wrap: anywhere; }
.ult-nota + .ult-pie { margin-top: 0.25rem; }
.vacia .ult-seg { opacity: 0.6; }

.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }

@media (prefers-reduced-motion: reduce) { .ult { transition: none; } }
</style>
