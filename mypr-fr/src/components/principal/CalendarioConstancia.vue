<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { ChevronLeft, ChevronRight } from 'lucide-vue-next';
import SegDisplay from '../SegDisplay.vue';
import {
  INICIALES_SEMANA, construirCalendario, diaCorto, diaLargo, diasEntrenados, etiquetaCelda,
  mesAbreviado, nivelDeSeries, pluralEntrenos, pluralSeries, sumarDias, UMBRALES_NIVEL,
  type CeldaDia, type DiaResumen,
} from '../../utils/constancia';

// Calendario de constancia: 7 filas (lunes arriba) x 12 semanas, solo color: celdas lisas con 5 niveles de lima, como GitHub.
// Rejilla accesible con foco itinerante (una sola parada de tabulador; flechas, Inicio y Fin) y tabla alternativa.
const props = defineProps<{ hoy: string; dias: DiaResumen[] }>();

const celdas = computed(() => construirCalendario(props));
const FILAS = 7;
const resumenDias = computed(() => diasEntrenados(celdas.value));
const modo = 'color';
const verTabla = ref(false);

const seleccion = ref(props.hoy);
watch(() => props.hoy, (h) => { seleccion.value = h; });
const primera = computed(() => celdas.value[0].fecha);
const celdaSel = computed(() => celdas.value.find((c) => c.fecha === seleccion.value) ?? celdas.value.find((c) => c.hoy)!);

const porFila = computed(() => Array.from({ length: FILAS }, (_, f) => celdas.value.filter((c) => c.fila === f)));
const meses = computed(() => {
  // Etiqueta de mes en la primera columna cuyo lunes cae en un mes nuevo
  let previo = '';
  return Array.from({ length: celdas.value.length / FILAS }, (_, col) => {
    const m = mesAbreviado(celdas.value[col * FILAS].fecha);
    const etiqueta = m !== previo ? m : '';
    previo = m;
    return etiqueta;
  });
});

const rejilla = ref<HTMLElement | null>(null);
const seleccionar = async (f: string, enfocar = false) => {
  seleccion.value = f;
  if (!enfocar) return;
  await nextTick();
  rejilla.value?.querySelector<HTMLElement>(`[data-f="${f}"]`)?.focus();
};

const mover = (c: CeldaDia, dc: number, df: number) => {
  const col = c.col + dc;
  const fila = c.fila + df;
  if (col < 0 || fila < 0 || fila >= FILAS) return;
  const destino = celdas.value[col * FILAS + fila];
  if (destino && !destino.futuro) seleccionar(destino.fecha, true);
};
const alTeclear = (e: KeyboardEvent, c: CeldaDia) => {
  anunciar.value = false;
  const pasos: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  if (pasos[e.key]) { e.preventDefault(); mover(c, ...pasos[e.key]); return; }
  if (e.key === 'Home' || e.key === 'End') {
    e.preventDefault();
    const fila = porFila.value[c.fila].filter((x) => !x.futuro);
    seleccionar((e.key === 'Home' ? fila[0] : fila[fila.length - 1]).fecha, true);
  }
};

// Día anterior / siguiente desde la lectura (objetivos de 44 px para el pulgar)
const hayAnterior = computed(() => seleccion.value > primera.value);
const haySiguiente = computed(() => seleccion.value < props.hoy);
// La región viva solo anuncia al usar los botones de día anterior/siguiente: con las flechas el lector ya lee la celda enfocada
const anunciar = ref(false);
const pasoDia = (n: number) => { anunciar.value = true; seleccionar(sumarDias(seleccion.value, n)); };

const filasTabla = computed(() =>
  [...props.dias].filter((d) => d.entrenos > 0).sort((a, b) => (a.fecha < b.fecha ? 1 : -1))
    .map((d) => ({ ...d, nivel: nivelDeSeries(d.series), etiqueta: diaLargo(d.fecha) })));

const leyenda = [0, 1, 2, 3, 4] as const;
const textoLectura = computed(() => {
  const c = celdaSel.value;
  const quien = c.hoy ? 'Hoy' : diaCorto(c.fecha);
  if (c.entrenos === 0) return `${quien} · sin entreno`;
  return `${quien} · ${pluralEntrenos(c.entrenos)} · ${pluralSeries(c.series)} · nivel ${c.nivel}`;
});
</script>

<template>
  <section class="cal" aria-labelledby="cal-tit">
    <header class="cal-cab">
      <h2 id="cal-tit" class="cal-tit">Últimas 12 semanas</h2>
      <span class="cal-cuenta">{{ resumenDias.entrenados }} de {{ resumenDias.transcurridos }} días</span>
    </header>

    <template v-if="!verTabla">
      <div ref="rejilla" class="rejilla" :class="`modo-${modo}`" role="grid" aria-label="Calendario de entrenos, últimas 12 semanas. Flechas para moverse entre días." :aria-rowcount="FILAS">
        <div v-for="(fila, f) in porFila" :key="f" role="row" class="fila">
          <span role="rowheader" class="letra"><span aria-hidden="true">{{ INICIALES_SEMANA[f] }}</span><span class="sr-only">{{ ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'][f] }}</span></span>
          <div v-for="c in fila" :key="c.fecha" role="gridcell" class="celda" :aria-selected="c.fecha === seleccion" :aria-disabled="c.futuro || undefined" :style="{ '--col': c.col }">
            <span v-if="c.futuro" class="cel cel-futuro" role="img" :aria-label="etiquetaCelda(c)"></span>
            <button
              v-else
              type="button"
              class="cel"
              :class="{ hoy: c.hoy, sel: c.fecha === seleccion }"
              :data-nivel="c.nivel"
              :data-f="c.fecha"
              :tabindex="c.fecha === seleccion ? 0 : -1"
              :aria-label="etiquetaCelda(c)"
              @click="anunciar = false; seleccionar(c.fecha)"
              @keydown="alTeclear($event, c)"
            >
            </button>
          </div>
        </div>
        <div class="meses" aria-hidden="true">
          <span class="letra"></span>
          <span v-for="(m, col) in meses" :key="col" class="mes">{{ m }}</span>
        </div>
      </div>

      <div class="lectura">
        <button type="button" class="paso" aria-label="Día anterior" :disabled="!hayAnterior" @click="pasoDia(-1)"><ChevronLeft :size="20" aria-hidden="true" /></button>
        <div class="lectura-cuerpo" role="status" :aria-live="anunciar ? 'polite' : 'off'">
          <SegDisplay :value="celdaSel.series" :tone="celdaSel.hoy ? 'amber' : 'white'" :label="pluralSeries(celdaSel.series)" class="lectura-seg" aria-hidden="true" />
          <span class="lectura-ud" aria-hidden="true">{{ celdaSel.series === 1 ? 'serie' : 'series' }}</span>
          <span class="lectura-txt">{{ textoLectura }}</span>
        </div>
        <button type="button" class="paso" aria-label="Día siguiente" :disabled="!haySiguiente" @click="pasoDia(1)"><ChevronRight :size="20" aria-hidden="true" /></button>
      </div>
    </template>

    <div v-else class="tabla-wrap" tabindex="0" role="region" aria-label="Tabla de entrenos de las últimas 12 semanas">
      <table class="tabla">
        <caption class="sr-only">Días con entreno de las últimas 12 semanas, del más reciente al más antiguo</caption>
        <thead><tr><th scope="col">Día</th><th scope="col">Entrenos</th><th scope="col">Series</th><th scope="col">Nivel</th></tr></thead>
        <tbody>
          <tr v-if="filasTabla.length === 0"><td colspan="4">Sin entrenos en estas semanas.</td></tr>
          <tr v-for="d in filasTabla" :key="d.fecha">
            <th scope="row">{{ diaCorto(d.fecha) }}</th><td>{{ d.entrenos }}</td><td>{{ d.series }}</td><td>{{ d.nivel }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <footer class="pie">
      <div class="leyenda" :class="`modo-${modo}`" :aria-label="`Niveles por series: 1 a ${UMBRALES_NIVEL[1] - 1}, ${UMBRALES_NIVEL[1]} a ${UMBRALES_NIVEL[2] - 1}, ${UMBRALES_NIVEL[2]} a ${UMBRALES_NIVEL[3] - 1}, ${UMBRALES_NIVEL[3]} o más`" role="img">
        <span class="leyenda-t">Menos</span>
        <span v-for="n in leyenda" :key="n" class="cel mini" :data-nivel="n">
        </span>
        <span class="leyenda-t">Más series</span>
      </div>
      <button type="button" class="ver-tabla" :aria-pressed="verTabla" @click="verTabla = !verTabla">{{ verTabla ? 'Ver gráfica' : 'Ver tabla' }}</button>
    </footer>
  </section>
</template>

<style scoped>
.cal {
  background: var(--n1);
  border: 1px solid var(--n3);
  border-radius: var(--radius-lg);
  box-shadow: var(--bevel);
  padding: 0.85rem;
  margin-bottom: 0.75rem;
}
.cal-cab { display: flex; align-items: baseline; justify-content: space-between; gap: 0.5rem; margin-bottom: 0.6rem; }
.cal-tit { margin: 0; font-family: var(--font-display); font-size: 0.9rem; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--n6); }
.cal-cuenta { font-family: var(--font-display); font-size: 0.95rem; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--n7); font-variant-numeric: tabular-nums; }

.paso:focus-visible, .ver-tabla:focus-visible { outline: 2px solid var(--judge-white); outline-offset: 1px; }
