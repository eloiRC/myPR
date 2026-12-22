<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { ChevronLeft, ChevronRight } from 'lucide-vue-next';
import {
  INICIALES_SEMANA, celdaDe, diaCorto, diaLargo, diasEntrenados, etiquetaCelda, etiquetaRacha,
  mesAbreviado, nivelDeSeries, UMBRALES_NIVEL,
  type CeldaDia, type DiaResumen,
} from '../../utils/constancia';
import { diasEntre, domingoDe, lunesDe, sumarDias } from '../../utils/rango';
import { anioMinimo, moverAnio } from '../../utils/estadisticas';

// Calendario de constancia: 7 filas (lunes arriba) x N semanas, solo color: celdas lisas con 5 niveles de lima, como GitHub.
// Rejilla accesible con foco itinerante (una sola parada de tabulador; flechas, Inicio y Fin) y tabla alternativa.
// Sin props opcionales es el de la portada (12 semanas hasta hoy). Con ellas sirve a Estadísticas (docs/DISENO-estadisticas-comparar.md §3.4):
//  - `semanas` y `fin`: columnas y último día de la vista (por defecto 12 y `hoy`);
//  - `rango`: los días fuera quedan atenuados y no cuentan en «N de M días»;
//  - `anual`: una vista por año natural con «Año anterior / siguiente»;
//  - `titulo`: rótulo de la tarjeta y de los textos accesibles; `racha`: línea de racha de todo el historial;
//  - `cubierto`: días que cubre la respuesta; fuera de él (y desde `primera`) un día es «sin datos», no «sin entreno»;
//  - `cuenta`: «N de M días» del rango entero (en la vista anual el recuento del año va junto al selector).
const props = defineProps<{
  hoy: string;
  dias: DiaResumen[];
  rango?: { desde: string | null; hasta: string };
  semanas?: number;
  fin?: string;
  titulo?: string;
  anual?: boolean;
  racha?: { actual: number; mejor: number } | null;
  cubierto?: { desde: string; hasta: string };
  primera?: string | null;
  cuenta?: { entrenados: number; total: number };
}>();

const FILAS = 7;
const TITULO_DEFECTO = 'Últimas 12 semanas';
const titulo = computed(() => props.titulo ?? TITULO_DEFECTO);
const ampliado = computed(() => props.titulo !== undefined);
const finVista = computed(() => {
  const f = props.fin ?? props.hoy;
  return f > props.hoy ? props.hoy : f;
});

// Vista anual: año natural que se está viendo
const anio = ref(Number(finVista.value.slice(0, 4)));
watch([finVista, () => props.anual, () => props.rango?.desde], () => { anio.value = Number(finVista.value.slice(0, 4)); seleccion.value = finVista.value; });
const anioMin = computed(() => {
  const d = props.rango?.desde ?? props.dias.reduce<string | null>((m, x) => (m === null || x.fecha < m ? x.fecha : m), null) ?? finVista.value;
  return anioMinimo(d, props.primera ?? null);
});
const anioMax = computed(() => Number(finVista.value.slice(0, 4)));

const inicio = computed(() => (props.anual
  ? lunesDe(`${anio.value}-01-01`)
  : sumarDias(lunesDe(finVista.value), -((props.semanas ?? 12) - 1) * 7)));
const columnas = computed(() => (props.anual
  ? diasEntre(inicio.value, domingoDe(`${anio.value}-12-31`)) / 7
  : (props.semanas ?? 12)));
const ancho = computed(() => !!props.anual || columnas.value > 16);

interface Celda extends CeldaDia { fuera: boolean }
const sinInfo = (fecha: string) => {
  const cub = props.cubierto;
  if (!cub || fecha > props.hoy) return false;
  if (props.primera && fecha < props.primera) return false; // antes de la primera sesión: sin entreno
  return fecha < cub.desde || fecha > cub.hasta;
};
const celdas = computed<Celda[]>(() => {
  const porFecha = new Map(props.dias.map((d) => [d.fecha, d]));
  const r = props.rango;
  const out: Celda[] = [];
  for (let i = 0; i < columnas.value * FILAS; i++) {
    const fecha = sumarDias(inicio.value, i);
    const c = celdaDe(fecha, props.hoy, porFecha.get(fecha)) as Celda;
    c.col = Math.floor(i / FILAS);
    c.fuera = (!!r && ((r.desde !== null && fecha < r.desde) || fecha > r.hasta)) || (!!props.anual && fecha.slice(0, 4) !== String(anio.value));
    if (sinInfo(fecha)) c.sinDatos = true;
    out.push(c);
  }
  return out;
});
const etiqueta = (c: Celda) => etiquetaCelda(c) + (c.fuera && !c.futuro ? ', fuera de las fechas' : '');
const resumenAnio = computed(() => diasEntrenados(celdas.value.filter((c) => !c.fuera)));
const resumenDias = computed(() => (props.cuenta ? { entrenados: props.cuenta.entrenados, transcurridos: props.cuenta.total } : resumenAnio.value));
const modo = 'color';
const verTabla = ref(false);

// Selección inicial: el último día del rango (o hoy); si desaparece al cambiar de vista, el último día seleccionable
const seleccion = ref(finVista.value);
watch(() => props.hoy, (h) => { seleccion.value = h; });
watch(finVista, (f) => { seleccion.value = f; });
const seleccionEfectiva = computed(() => {
  const ok = celdas.value.find((c) => c.fecha === seleccion.value && !c.futuro);
  if (ok) return ok.fecha;
  const pasadas = celdas.value.filter((c) => !c.futuro);
  return (pasadas.filter((c) => !c.fuera).pop() ?? pasadas.pop())?.fecha ?? '';
});

const porFila = computed(() => Array.from({ length: FILAS }, (_, f) => celdas.value.filter((c) => c.fila === f)));
const meses = computed(() => {
  // Etiqueta de mes en la primera columna cuyo lunes cae en un mes nuevo (en la vista anual, el jueves: sin «dic» y «ene» pegados)
  let previo = '';
  return Array.from({ length: columnas.value }, (_, col) => {
    const m = mesAbreviado(celdas.value[col * FILAS + (props.anual ? 3 : 0)].fecha);
    const etiqueta = m !== previo ? m : '';
    previo = m;
    return etiqueta;
  });
});

const rejilla = ref<HTMLElement | null>(null);
const desplaza = ref<HTMLElement | null>(null);
const seleccionar = async (f: string, enfocar = false) => {
  seleccion.value = f;
  if (!enfocar) return;
  await nextTick();
  const el = rejilla.value?.querySelector<HTMLElement>(`[data-f="${f}"]`);
  el?.focus();
  el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
};

const mover = (c: Celda, dc: number, df: number) => {
  const col = c.col + dc;
  const fila = c.fila + df;
  if (col < 0 || fila < 0 || fila >= FILAS) return;
  const destino = celdas.value[col * FILAS + fila];
  if (destino && !destino.futuro) seleccionar(destino.fecha, true);
};
const alTeclear = (e: KeyboardEvent, c: Celda) => {
  const pasos: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  if (pasos[e.key]) { e.preventDefault(); mover(c, ...pasos[e.key]); return; }
  if (e.key === 'Home' || e.key === 'End') {
    e.preventDefault();
    const fila = porFila.value[c.fila].filter((x) => !x.futuro);
    seleccionar((e.key === 'Home' ? fila[0] : fila[fila.length - 1]).fecha, true);
  }
};

// En la vista ancha se empieza por la parte más reciente (el último día que existe)
const alFinal = async () => {
  if (!ancho.value || verTabla.value) return;
  await nextTick();
  const el = desplaza.value;
  if (!el) return;
  const ultima = [...celdas.value].reverse().find((c) => !c.futuro);
  const paso = 17; // 14 px de celda + 3 px de hueco
  el.scrollLeft = ultima ? Math.max(0, (ultima.col + 1) * paso + 20 - el.clientWidth) : 0;
};
onMounted(alFinal);
watch([anio, columnas, () => props.anual, verTabla], alFinal);

const cambiarAnio = (d: number) => {
  const n = moverAnio(anio.value, d, anioMin.value, anioMax.value);
  if (n === anio.value) return;
  anio.value = n;
  seleccion.value = n === anioMax.value ? finVista.value : `${n}-12-31`;
};

const filasTabla = computed(() => {
  const dentro = new Set(celdas.value.filter((c) => !c.fuera).map((c) => c.fecha));
  const hay = props.rango || props.anual;
  return [...props.dias].filter((d) => d.entrenos > 0 && (!hay || dentro.has(d.fecha))).sort((a, b) => (a.fecha < b.fecha ? 1 : -1))
    .map((d) => ({ ...d, nivel: nivelDeSeries(d.series), etiqueta: diaLargo(d.fecha) }));
});

const leyenda = [0, 1, 2, 3, 4] as const;
</script>

<template>
  <section class="cal" aria-labelledby="cal-tit">
    <header class="cal-cab">
      <h2 id="cal-tit" class="cal-tit">{{ titulo }}</h2>
      <span class="cal-cuenta">{{ resumenDias.entrenados }} de {{ resumenDias.transcurridos }} días</span>
    </header>

    <div v-if="anual" class="anios">
      <button type="button" class="anio-btn" aria-label="Año anterior" :disabled="anio <= anioMin" @click="cambiarAnio(-1)"><ChevronLeft :size="20" aria-hidden="true" /></button>
      <span class="anio-n">{{ anio }}</span>
      <button type="button" class="anio-btn" aria-label="Año siguiente" :disabled="anio >= anioMax" @click="cambiarAnio(1)"><ChevronRight :size="20" aria-hidden="true" /></button>
    </div>
    <p v-if="anual && cuenta" class="anio-cuenta" role="status">{{ anio }}: {{ resumenAnio.entrenados }} {{ resumenAnio.entrenados === 1 ? 'día' : 'días' }} de entreno</p>

    <template v-if="!verTabla">
      <div ref="desplaza" class="desplaza" :class="{ 'desplaza-ancho': ancho }">
        <div
          ref="rejilla" class="rejilla" :class="[`modo-${modo}`, { ancho }]" role="grid"
          :aria-label="ampliado ? `Calendario de entrenos, ${titulo}${anual ? ' ' + anio : ''}. Flechas para moverse entre días.` : 'Calendario de entrenos, últimas 12 semanas. Flechas para moverse entre días.'"
          :aria-rowcount="FILAS" :style="{ '--cols': columnas }"
        >
          <div v-for="(fila, f) in porFila" :key="f" role="row" class="fila">
            <span role="rowheader" class="letra"><span aria-hidden="true">{{ INICIALES_SEMANA[f] }}</span><span class="sr-only">{{ ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'][f] }}</span></span>
            <div v-for="c in fila" :key="c.fecha" role="gridcell" class="celda" :class="{ fuera: c.fuera }" :aria-selected="c.fecha === seleccionEfectiva" :aria-disabled="c.futuro || undefined" :style="{ '--col': c.col }">
              <span v-if="c.futuro" class="cel cel-futuro" role="img" :aria-label="etiquetaCelda(c)"></span>
              <button
                v-else
                type="button"
                class="cel"
                :class="{ hoy: c.hoy, sel: c.fecha === seleccionEfectiva, sin: c.sinDatos }"
                :data-nivel="c.nivel"
                :data-f="c.fecha"
                :tabindex="c.fecha === seleccionEfectiva ? 0 : -1"
                :aria-label="etiqueta(c)"
                @click="seleccionar(c.fecha)"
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
      </div>

    </template>

    <div v-else class="tabla-wrap" tabindex="0" role="region" :aria-label="ampliado ? `Tabla de entrenos: ${titulo}${anual ? ' ' + anio : ''}` : 'Tabla de entrenos de las últimas 12 semanas'">
      <table class="tabla">
        <caption class="sr-only">{{ ampliado ? `Días con entreno: ${titulo}, del más reciente al más antiguo` : 'Días con entreno de las últimas 12 semanas, del más reciente al más antiguo' }}</caption>
        <thead><tr><th scope="col">Día</th><th scope="col">Entrenos</th><th scope="col">Series</th><th scope="col">Nivel</th></tr></thead>
        <tbody>
          <tr v-if="filasTabla.length === 0"><td colspan="4">{{ ampliado ? 'Sin entrenos en estas fechas.' : 'Sin entrenos en estas semanas.' }}</td></tr>
          <tr v-for="d in filasTabla" :key="d.fecha">
            <th scope="row">{{ diaCorto(d.fecha) }}</th><td>{{ d.entrenos }}</td><td>{{ d.series }}</td><td>{{ d.nivel }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <p v-if="racha" class="racha">
      <span>Racha <strong>{{ etiquetaRacha(racha.actual) }}</strong></span>
      <span aria-hidden="true"> · </span>
      <span>Mejor <strong>{{ racha.mejor }}</strong></span>
      <span class="racha-nota"> De todo el historial</span>
    </p>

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

/* Interruptor de vista: carriles ranurados como el del período */
.ver-tabla:focus-visible { outline: 2px solid var(--judge-white); outline-offset: 1px; }

/* Rejilla compacta: las celdas son cuadradas y salen del ancho, así que limitarlo la hace más pequeña (≈ 16 px por celda) */
.rejilla { display: flex; flex-direction: column; gap: 3px; }
.fila, .meses { display: grid; grid-template-columns: 1.1rem repeat(var(--cols, 12), minmax(0, 1fr)); gap: 3px; align-items: center; }
.celda { display: block; min-width: 0; }
.celda.fuera { opacity: 0.35; }
.letra { font-family: var(--font-display); font-size: 0.8rem; font-weight: 700; color: var(--n6); text-align: left; line-height: 1; }
.mes { font-size: 0.7rem; color: var(--n6); text-transform: lowercase; white-space: nowrap; overflow: visible; }
.meses { margin-top: 0.1rem; }

/* Vista ancha (17 a 53 semanas y años): celdas fijas de 14 px con desplazamiento; la columna L-D se queda a la izquierda */
.desplaza-ancho { overflow-x: auto; overscroll-behavior-x: contain; padding-bottom: 0.25rem; }
.rejilla.ancho { width: max-content; min-width: 100%; }
.rejilla.ancho .fila, .rejilla.ancho .meses { grid-template-columns: 1.1rem repeat(var(--cols), 14px); }
.rejilla.ancho .cel { aspect-ratio: 1; height: 14px; }
.rejilla.ancho .letra { position: sticky; left: 0; z-index: 2; align-self: stretch; display: flex; align-items: center; background: var(--n1); }
.desplaza-ancho { scroll-padding-left: 1.6rem; }
.rejilla.ancho .celda { animation: none; }

.anios { display: flex; align-items: center; justify-content: center; gap: 0.75rem; margin-bottom: 0.5rem; }
.anio-n { min-width: 4ch; text-align: center; font-family: var(--font-display); font-size: 1.1rem; font-weight: 700; letter-spacing: 0.08em; color: var(--n8); font-variant-numeric: tabular-nums; }
.anio-cuenta { margin: -0.25rem 0 0.5rem; text-align: center; font-size: 0.85rem; color: var(--n6); }
.anio-btn { width: var(--touch-min); height: var(--touch-min); display: grid; place-items: center; background: var(--n2); border: 1px solid var(--border-control); border-radius: var(--radius-md); color: var(--n7); cursor: pointer; }
.anio-btn:hover:not(:disabled) { color: var(--n8); background: var(--n3); }
.anio-btn:disabled { opacity: 0.35; cursor: default; }
.anio-btn:focus-visible { outline: 2px solid var(--judge-white); outline-offset: 1px; }

/* Celda: cuadrada; en «Solo color» se rellena con la rampa; en «Detallada» es un pozo con barras */
.cel { position: relative; display: block; width: 100%; aspect-ratio: 2; padding: 0; border: 1px solid var(--n3); border-radius: 3px; background: var(--cal-0); cursor: pointer; box-sizing: border-box; }
button.cel { touch-action: manipulation; }
.cel[data-nivel='1'] { --c: var(--cal-1); } .cel[data-nivel='2'] { --c: var(--cal-2); }
.cel[data-nivel='3'] { --c: var(--cal-3); } .cel[data-nivel='4'] { --c: var(--cal-4); }
.modo-color .cel:not([data-nivel='0']), .leyenda.modo-color .cel:not([data-nivel='0']) { background: var(--c); border-color: var(--c); }
.cel.sin { background: repeating-linear-gradient(135deg, transparent 0 3px, var(--n3) 3px 4px); border-style: dotted; border-color: var(--n4); }
.cel-futuro { background: transparent; border: 1px dashed var(--n4); cursor: default; }
.cel.hoy { box-shadow: inset 0 0 0 2px var(--led-amber); }
.modo-color .cel.hoy[data-nivel='2'], .modo-color .cel.hoy[data-nivel='3'], .modo-color .cel.hoy[data-nivel='4'] { box-shadow: inset 0 0 0 2px var(--on-amber); }
.cel.sel { outline: 2px solid var(--judge-white); outline-offset: 1px; z-index: 1; }
.cel:focus-visible { outline: 2px solid var(--judge-white); outline-offset: 1px; z-index: 1; }


.tabla-wrap { max-height: 15rem; overflow: auto; border: 1px solid var(--n3); border-radius: var(--radius-md); }
.tabla-wrap:focus-visible { outline: 2px solid var(--judge-white); outline-offset: 1px; }
.tabla { width: 100%; border-collapse: collapse; font-size: 0.9rem; font-variant-numeric: tabular-nums; }
.tabla th, .tabla td { padding: 0.45rem 0.6rem; text-align: right; border-bottom: 1px solid var(--n3); }
.tabla th:first-child, .tabla td:first-child { text-align: left; }
.tabla thead th { position: sticky; top: 0; background: var(--n2); color: var(--n6); font-family: var(--font-display); letter-spacing: 0.08em; text-transform: uppercase; font-size: 0.8rem; }
.tabla tbody th { font-weight: 600; color: var(--n8); }
.tabla td { color: var(--n7); }

.racha { margin: 0.6rem 0 0; font-size: 0.9rem; color: var(--n7); display: flex; flex-wrap: wrap; column-gap: 0.25rem; }
.racha strong { color: var(--n8); font-variant-numeric: tabular-nums; }
.racha-nota { color: var(--n6); font-size: 0.8rem; flex-basis: 100%; }

.pie { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 0.5rem; margin-top: 0.6rem; }
.leyenda { display: flex; align-items: center; gap: 3px; }
.leyenda-t { font-size: 0.7rem; color: var(--n6); margin: 0 0.2rem; white-space: nowrap; }
.cel.mini { width: 14px; height: 14px; aspect-ratio: auto; cursor: default; flex-shrink: 0; }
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
