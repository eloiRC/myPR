<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { ChevronLeft, ChevronRight } from 'lucide-vue-next';
import SegDisplay from '../SegDisplay.vue';
import {
  INICIALES_SEMANA, construirCalendario, diaCorto, diaLargo, diasEntrenados, etiquetaCelda, guardarModoCalendario,
  leerModoCalendario, mesAbreviado, nivelDeSeries, pluralEntrenos, pluralSeries, sumarDias, UMBRALES_NIVEL,
  type CeldaDia, type DiaResumen, type ModoCalendario,
} from '../../utils/constancia';

// Calendario de constancia: 7 filas (lunes arriba) x 12 semanas. Dos vistas:
//  · Detallada (por defecto): cada celda lleva barras de nivel (0 a 4) además del tono.
//  · Solo color: celdas lisas con 5 niveles de lima, como GitHub.
// Rejilla accesible con foco itinerante (una sola parada de tabulador; flechas, Inicio y Fin) y tabla alternativa.
const props = defineProps<{ hoy: string; dias: DiaResumen[] }>();

const celdas = computed(() => construirCalendario(props));
const FILAS = 7;
const resumenDias = computed(() => diasEntrenados(celdas.value));
const modo = ref<ModoCalendario>(leerModoCalendario());
watch(modo, guardarModoCalendario);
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

    <div class="modo" role="group" aria-label="Vista del calendario">
      <button type="button" class="modo-btn" :class="{ activo: modo === 'detallada' }" :aria-pressed="modo === 'detallada'" @click="modo = 'detallada'">Detallada</button>
      <button type="button" class="modo-btn" :class="{ activo: modo === 'color' }" :aria-pressed="modo === 'color'" @click="modo = 'color'">Solo color</button>
    </div>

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
              <span v-if="modo === 'detallada'" class="barras" aria-hidden="true">
                <i v-for="n in 4" :key="n" :class="{ on: c.nivel >= 5 - n }"></i>
              </span>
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
          <span v-if="modo === 'detallada'" class="barras" aria-hidden="true"><i v-for="b in 4" :key="b" :class="{ on: n >= 5 - b }"></i></span>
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

/* Interruptor de vista: carriles ranurados como el del período */
.modo { display: flex; gap: 2px; padding: 3px; margin-bottom: 0.75rem; background: var(--well-bg); border: 1px solid var(--border-control); border-radius: var(--radius-md); box-shadow: var(--well-shadow); }
.modo-btn {
  flex: 1; min-height: var(--touch-min); border: 1px solid transparent; border-radius: var(--radius-sm); background: transparent; color: var(--n6);
  font-family: var(--font-display); font-size: 1rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; cursor: pointer;
}
.modo-btn:hover:not(.activo) { color: var(--n8); background: var(--n3); }
.modo-btn.activo { background: var(--n3); border-color: var(--led-amber); color: var(--led-amber); box-shadow: var(--bevel); }
.modo-btn:focus-visible, .paso:focus-visible, .ver-tabla:focus-visible { outline: 2px solid var(--judge-white); outline-offset: 1px; }

.rejilla { display: flex; flex-direction: column; gap: 3px; }
.fila, .meses { display: grid; grid-template-columns: 1.1rem repeat(12, minmax(0, 1fr)); gap: 3px; align-items: center; }
.celda { display: block; min-width: 0; }
.letra { font-family: var(--font-display); font-size: 0.8rem; font-weight: 700; color: var(--n6); text-align: left; line-height: 1; }
.mes { font-size: 0.7rem; color: var(--n6); text-transform: lowercase; white-space: nowrap; overflow: visible; }
.meses { margin-top: 0.1rem; }

/* Celda: cuadrada; en «Solo color» se rellena con la rampa; en «Detallada» es un pozo con barras */
.cel { position: relative; display: block; width: 100%; aspect-ratio: 1; padding: 0; border: 1px solid var(--n3); border-radius: 3px; background: var(--cal-0); cursor: pointer; box-sizing: border-box; }
button.cel { touch-action: manipulation; }
.cel[data-nivel='1'] { --c: var(--cal-1); } .cel[data-nivel='2'] { --c: var(--cal-2); }
.cel[data-nivel='3'] { --c: var(--cal-3); } .cel[data-nivel='4'] { --c: var(--cal-4); }
.modo-color .cel:not([data-nivel='0']), .leyenda.modo-color .cel:not([data-nivel='0']) { background: var(--c); border-color: var(--c); }
.cel-futuro { background: transparent; border: 1px dashed var(--n4); cursor: default; }
.barras { position: absolute; inset: 2px; display: flex; flex-direction: column; gap: 1px; }
.barras i { flex: 1; background: var(--seg-off); border-radius: 1px; }
.barras i.on { background: var(--c); }
.cel.hoy { box-shadow: inset 0 0 0 2px var(--led-amber); }
.modo-color .cel.hoy[data-nivel='2'], .modo-color .cel.hoy[data-nivel='3'], .modo-color .cel.hoy[data-nivel='4'] { box-shadow: inset 0 0 0 2px var(--on-amber); }
.cel.sel { outline: 2px solid var(--judge-white); outline-offset: 1px; z-index: 1; }
.cel:focus-visible { outline: 2px solid var(--judge-white); outline-offset: 1px; z-index: 1; }

.lectura { display: flex; align-items: center; gap: 0.25rem; margin-top: 0.7rem; padding-top: 0.6rem; border-top: 1px solid var(--n3); }
.paso { width: var(--touch-min); height: var(--touch-min); flex-shrink: 0; display: grid; place-items: center; background: var(--n2); border: 1px solid var(--n3); border-radius: var(--radius-md); color: var(--n7); cursor: pointer; }
.paso:hover:not(:disabled) { color: var(--n8); background: var(--n3); }
.paso:disabled { opacity: 0.3; cursor: not-allowed; }
.lectura-cuerpo { flex: 1; min-width: 0; display: flex; align-items: center; justify-content: center; gap: 0.4rem; flex-wrap: wrap; }
.lectura-seg { font-size: 1.9rem; }
.lectura-ud { font-family: var(--font-display); font-size: 0.85rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--n6); align-self: flex-end; line-height: 1; padding-bottom: 0.15rem; }
.lectura-txt { flex-basis: 100%; text-align: center; font-size: 0.8rem; color: var(--n7); }

.tabla-wrap { max-height: 15rem; overflow: auto; border: 1px solid var(--n3); border-radius: var(--radius-md); }
.tabla-wrap:focus-visible { outline: 2px solid var(--judge-white); outline-offset: 1px; }
.tabla { width: 100%; border-collapse: collapse; font-size: 0.9rem; font-variant-numeric: tabular-nums; }
.tabla th, .tabla td { padding: 0.45rem 0.6rem; text-align: right; border-bottom: 1px solid var(--n3); }
.tabla th:first-child, .tabla td:first-child { text-align: left; }
.tabla thead th { position: sticky; top: 0; background: var(--n2); color: var(--n6); font-family: var(--font-display); letter-spacing: 0.08em; text-transform: uppercase; font-size: 0.8rem; }
.tabla tbody th { font-weight: 600; color: var(--n8); }
.tabla td { color: var(--n7); }

.pie { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; margin-top: 0.6rem; }
.leyenda { display: flex; align-items: center; gap: 3px; }
.leyenda-t { font-size: 0.7rem; color: var(--n6); margin: 0 0.2rem; white-space: nowrap; }
.cel.mini { width: 14px; height: 14px; aspect-ratio: auto; cursor: default; flex-shrink: 0; }
.cel.mini .barras { inset: 1px; gap: 1px; }
.ver-tabla { min-height: var(--touch-min); padding: 0 0.9rem; background: var(--n2); border: 1px solid var(--border-control); border-radius: var(--radius-md); color: var(--n7); font-family: var(--font-display); font-size: 0.95rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; cursor: pointer; white-space: nowrap; }
.ver-tabla:hover { color: var(--n8); background: var(--n3); }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }

@media (prefers-reduced-motion: no-preference) {
  .celda { animation: aparece 0.3s ease-out both; animation-delay: calc(var(--col) * 25ms); }
}
@keyframes aparece { from { opacity: 0; } }
@media (forced-colors: active) {
  .cel { border-color: CanvasText; }
  .cel.sel, .cel:focus-visible { outline-color: Highlight; }
}
</style>
