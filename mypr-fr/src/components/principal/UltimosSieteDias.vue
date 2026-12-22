<script setup lang="ts">
// Tarjeta «Últimos 7 días» de la portada: hoy y los 6 días anteriores, hoy siempre a la derecha.
// Tres cifras en fila, las barras por día y una línea con la racha y los récords. Lo demás (comparación, mes, mejor racha) está en Estadísticas.
// Toda la tarjeta abre /estadisticas con UNA sola parada de tabulador: el enlace del título se estira sobre la tarjeta.
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { ChevronRight } from 'lucide-vue-next';
import SegDisplay from '../SegDisplay.vue';
import {
  INICIALES_SEMANA, ultimosDias, totalesCeldas, ultimoDiaEntrenado, formatoToneladas, etiquetaCelda,
  etiquetaRacha, diaSemanaLunes, pluralSeries, ventanaSinInfo, textoUltimoEntreno, type ResumenEntrenos,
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
const fechaDatos = computed(() => fechaCorta(props.resumen.hoy, props.resumen.hoy.slice(0, 4) !== hoy.value.slice(0, 4)));
/** Instantánea tan antigua que no cubre ni un día de la ventana: no se afirma «0 sesiones» */
const sinInfo = computed(() => ventanaSinInfo(celdas.value));
const sinEntrenar = computed(() => !sinInfo.value && tot.value.sesiones === 0);
const textoUltimo = computed(() => textoUltimoEntreno(ultimoDiaEntrenado(props.resumen.dias, props.resumen.hoy)));
const textoSesiones = (n: number) => `${n} ${n === 1 ? 'sesión' : 'sesiones'}`;
const textoTotales = (t: { sesiones: number; series: number; volumenT: number }) =>
  `${textoSesiones(t.sesiones)}, ${pluralSeries(t.series)}, ${formatoToneladas(t.volumenT)} toneladas`;
const resumenVoz = computed(() => (sinInfo.value ? 'sin datos recientes' : textoTotales(tot.value)));
/** Desde 100 t se omite el decimal: con él la cifra no cabe en su columna */
const cifraToneladas = (t: number) => (Math.round(t * 10) / 10 >= 100 ? String(Math.round(t)) : formatoToneladas(t).replace(',', '.'));
/** «Racha 4 semanas · 2 récords»: solo lo que hay que contar */
const pie = computed(() => {
  const partes: string[] = [];
  if (props.resumen.racha.actual > 0) partes.push(`Racha ${etiquetaRacha(props.resumen.racha.actual)}`);
  const n = props.resumen.prs.ultimos7 ?? 0;
  if (n > 0) partes.push(`${n} ${n === 1 ? 'récord' : 'récords'}`);
  return partes.join(' · ');
});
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
    <div v-else class="ult-cifras" aria-hidden="true">
      <div>
        <SegDisplay :value="tot.sesiones" tone="white" class="seg-c" />
        <span class="ult-lbl">{{ tot.sesiones === 1 ? 'Sesión' : 'Sesiones' }}</span>
      </div>
      <div>
        <SegDisplay :value="tot.series" tone="white" class="seg-c" />
        <span class="ult-lbl">{{ tot.series === 1 ? 'Serie' : 'Series' }}</span>
      </div>
      <div>
        <SegDisplay :value="cifraToneladas(tot.volumenT)" tone="white" class="seg-c" />
        <span class="ult-lbl">Toneladas</span>
      </div>
    </div>

    <ul class="ult-dias">
      <li v-for="c in celdas" :key="c.fecha" class="dia" :class="[`n${c.nivel}`, { hoy: c.hoy, lit: c.entrenos > 0, sd: c.sinDatos }]">
        <span class="sr-only">{{ etiquetaCelda(c) }}</span>
        <span class="dia-letra" aria-hidden="true">{{ INICIALES_SEMANA[diaSemanaLunes(c.fecha)] }}</span>
        <span class="dia-barras" aria-hidden="true">
          <i v-for="n in 4" :key="n" :class="{ on: c.nivel >= 5 - n }"></i>
        </span>
        <span class="num" aria-hidden="true">{{ Number(c.fecha.slice(8)) }}</span>
      </li>
    </ul>

    <p v-if="desfasado" class="ult-nota">Datos del {{ fechaDatos }}</p>
    <p v-else-if="sinEntrenar" class="ult-nota">{{ textoUltimo }}</p>

    <p v-if="!sinInfo && pie" class="ult-pie">{{ pie }}</p>
  </section>
</template>

<style scoped>
/* Tarjeta como las demás de la portada: tokens de la app, sin paleta propia */
.ult {
  position: relative;
  isolation: isolate;
  margin-bottom: 0.75rem;
  padding: 0.9rem 0.85rem;
  background: var(--n1);
  border: 1px solid var(--n3);
  border-radius: var(--radius-lg);
  box-shadow: var(--bevel);
  color: var(--n8);
}
.ult:hover { border-color: var(--n5); }
.ult:active { transform: translateY(1px); }
.ult:has(.ult-enlace:focus-visible) { outline: 2px solid var(--judge-white); outline-offset: 2px; }

.ult-cab { display: flex; align-items: center; gap: 0.5rem; margin-bottom: 0.9rem; }
.ult-tit { flex: 1; margin: 0; font-family: var(--font-display); font-size: 0.9rem; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--n6); line-height: 1.2; }
.ult-enlace { color: inherit; text-decoration: none; }
/* El enlace cubre toda la tarjeta (por encima de cifras y días): única parada de tabulador y único objetivo táctil */
.ult-enlace::after { content: ''; position: absolute; inset: 0; z-index: 1; border-radius: inherit; }
.ult-enlace:focus-visible { outline: none; }
.ult-ir { flex-shrink: 0; display: grid; color: var(--n6); }

.ult-cifras { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0.5rem; margin-bottom: 1.25rem; }
.ult-cifras > div { display: flex; flex-direction: column; align-items: center; gap: 0.5rem; min-width: 0; }
.seg-c { font-size: 2.6rem; }
.ult-lbl { font-family: var(--font-display); font-size: 0.85rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--n6); line-height: 1.1; }
.ult-sin { margin: 0 0 0.85rem; font-size: 0.9rem; color: var(--n7); }
.ult-nada { font-family: var(--font-display); font-size: 1.9rem; font-weight: 700; color: var(--n6); vertical-align: middle; margin-right: 0.3rem; }

/* Barras por día: hueco de 4 px entre barras de 3 px, siempre en lima */
.ult-dias { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 0.2rem; }
.dia { position: relative; display: flex; flex-direction: column; align-items: center; gap: 0.45rem; min-width: 0; }
.dia-letra { font-family: var(--font-display); font-size: 0.95rem; font-weight: 700; letter-spacing: 0.06em; color: var(--n6); line-height: 1; }
.dia-barras { display: flex; flex-direction: column; gap: 4px; width: 70%; max-width: 2.6rem; }
.dia-barras i { display: block; height: 3px; background: var(--seg-off); border-radius: 1px; box-sizing: border-box; }
.dia-barras i.on { background: var(--led-amber); }
.num { font-size: 0.8rem; font-weight: 600; font-variant-numeric: tabular-nums; color: var(--n7); line-height: 1; }
/* Hoy: siempre a la derecha, con la letra y el número en lima */
.dia.hoy .dia-letra, .dia.hoy .num { color: var(--led-amber); }
.dia.sd .dia-barras i { background: transparent; border: 1px dashed var(--n5); }

.ult-nota { margin: 0.8rem 0 0; font-size: 0.85rem; color: var(--n7); }

.ult-pie { margin: 1rem 0 0; font-size: 0.9rem; line-height: 1.2; color: var(--n7); text-align: center; font-variant-numeric: tabular-nums; }
.vacia .seg-c { opacity: 0.6; }

.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }

/* Pantallas estrechas: cifras algo más pequeñas para que no desborden */
@media (max-width: 374px) {
  .seg-c { font-size: 2.1rem; }
}

@media (forced-colors: active) {
  .dia-barras i.on { background: CanvasText; }
  .dia:not(.sd) .dia-barras i:not(.on) { background: GrayText; height: 1px; margin-block: 1px; }
}
</style>
