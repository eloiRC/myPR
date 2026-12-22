<script setup lang="ts">
import { computed, ref } from 'vue';
import { ChevronDown } from 'lucide-vue-next';
import SegDisplay from '../SegDisplay.vue';
import { formatoToneladas, pluralSeries, segmentosEncendidos, type GrupoResumen } from '../../utils/constancia';
import { ejerciciosDeGrupo, gruposPorModo, mediaSemanalTexto, textoToneladasCorto, type EjercicioEstadisticas, type ModoGrupos } from '../../utils/estadisticas';

// Series por grupo muscular: cinco barras LED de 24 segmentos, la mayor en tinta.
// Sin props opcionales es el de la portada («30 días», cinco grupos). Con `ejercicios` pasa al modo ampliado de Estadísticas
// (docs/DISENO-estadisticas-comparar.md §3.6): cada fila se despliega con sus ejercicios, «Ver los N grupos» y media semanal.
//  - `titulo`: rótulo (y nombre accesible) en lugar del texto fijo de 30 días; `limite`: grupos visibles (5);
//  - `modo`: 'series' | 'volumen' (el volumen necesita `volumenKg` en cada grupo); `semanas`: duración del rango en semanas (para la media).
type GrupoBarra = GrupoResumen & { volumenKg?: number };
const props = withDefaults(defineProps<{
  grupos: GrupoBarra[];
  seriesDistintas: number;
  titulo?: string;
  limite?: number;
  modo?: ModoGrupos;
  ejercicios?: EjercicioEstadisticas[];
  semanas?: number;
}>(), { titulo: undefined, limite: 5, modo: 'series', ejercicios: undefined, semanas: undefined });

const SEGMENTOS = 24;
const ampliado = computed(() => props.ejercicios !== undefined);
const volumen = computed(() => ampliado.value && props.modo === 'volumen');
const valorDe = (g: GrupoBarra) => (volumen.value ? g.volumenKg ?? 0 : g.series);
// El servidor ya las ordena por series; en el modo ampliado se reordena por si acaso (y para el volumen)
const ordenados = computed(() => (ampliado.value ? gruposPorModo(props.grupos, props.modo) : props.grupos));
const todos = ref(false);
const top = computed(() => (ampliado.value && todos.value ? ordenados.value : ordenados.value.slice(0, props.limite)));
const maximo = computed(() => (ordenados.value[0] ? valorDe(ordenados.value[0]) : 0));

const tituloVisible = computed(() => props.titulo ?? 'Series por grupo · 30 días');
const nombreAccesible = computed(() => props.titulo ?? 'Series por grupo muscular, últimos 30 días');
const vacio = computed(() => (volumen.value && props.grupos.length > 0 ? 'Sin volumen en estas fechas.' : props.titulo ? 'Sin series en estas fechas.' : 'Sin series en los últimos 30 días.'));

const valorDisplay = (g: GrupoBarra) => (volumen.value ? (Math.max(0.1, Math.round(valorDe(g) / 100) / 10)).toFixed(1) : g.series);
const etiquetaSeg = (g: GrupoBarra) => (volumen.value ? `${g.nombre}: ${valorDe(g) < 50 ? 'menos de 0,1' : formatoToneladas(valorDe(g) / 1000)} toneladas` : `${g.nombre}: ${pluralSeries(g.series)}`);
const media = (g: GrupoBarra) => (props.semanas && props.semanas >= 2 ? mediaSemanalTexto(valorDe(g), props.semanas * 7, props.modo) : null);

const abiertos = ref(new Set<number>());
const alternar = (id: number) => {
  const s = new Set(abiertos.value);
  if (!s.delete(id)) s.add(id);
  abiertos.value = s;
};
const detalle = (g: GrupoBarra) => ejerciciosDeGrupo(props.ejercicios ?? [], g.grupoId, props.modo);
const valorEj = (v: number) => (volumen.value ? textoToneladasCorto(v) : pluralSeries(v));
const uid = `gr-${Math.random().toString(36).slice(2, 8)}`;
</script>

<template>
  <section class="grupos" :class="{ ampliado }" :aria-label="nombreAccesible">
    <header class="grupos-cab">
      <h2 class="grupos-tit">{{ tituloVisible }}</h2>
      <span v-if="seriesDistintas > 0" class="grupos-total" :aria-label="`${seriesDistintas} ${seriesDistintas === 1 ? 'serie' : 'series'} en total`">{{ seriesDistintas }} {{ seriesDistintas === 1 ? 'serie' : 'series' }}</span>
    </header>
    <slot name="controles" />
    <p v-if="top.length === 0" class="grupos-vacio">{{ vacio }}</p>
    <ul v-else class="grupos-lista">
      <li v-for="(g, i) in top" :key="g.grupoId" class="grupo-item" :style="{ '--i': i }">
        <component
          :is="ampliado ? 'button' : 'div'" class="grupo" :class="{ 'grupo-btn': ampliado }"
          :type="ampliado ? 'button' : undefined"
          :aria-expanded="ampliado ? abiertos.has(g.grupoId) : undefined"
          :aria-controls="ampliado ? `${uid}-${g.grupoId}` : undefined"
          @click="ampliado ? alternar(g.grupoId) : undefined"
        >
          <span class="grupo-nom"><span class="grupo-nombre">{{ g.nombre }}</span><span v-if="media(g)" class="grupo-media">{{ media(g) }}</span></span>
          <span class="grupo-barra" :class="{ mayor: i === 0 }" aria-hidden="true">
            <i v-for="n in SEGMENTOS" :key="n" :class="{ on: n <= segmentosEncendidos(valorDe(g), maximo, SEGMENTOS) }"></i>
          </span>
          <SegDisplay :value="valorDisplay(g)" tone="white" :label="etiquetaSeg(g)" class="grupo-seg" />
          <ChevronDown v-if="ampliado" :size="18" class="grupo-chev" :class="{ abierto: abiertos.has(g.grupoId) }" aria-hidden="true" />
        </component>
        <ul v-if="ampliado" v-show="abiertos.has(g.grupoId)" :id="`${uid}-${g.grupoId}`" class="grupo-ejs">
          <li v-for="e in detalle(g)" :key="e.ejercicioId" class="grupo-ej"><span class="ej-nom">{{ e.nombre }}</span><span class="ej-val">{{ valorEj(e.valor) }}</span></li>
          <li v-if="detalle(g).length === 0" class="grupo-ej"><span class="ej-nom">Sin ejercicios en estas fechas</span></li>
        </ul>
      </li>
    </ul>
    <button v-if="ampliado && ordenados.length > limite" type="button" class="grupos-mas" :aria-expanded="todos" @click="todos = !todos">
      {{ todos ? 'Ver menos grupos' : `Ver los ${ordenados.length} grupos` }}
    </button>
    <p v-if="volumen" class="grupos-nota">Los ejercicios sin peso no suman volumen.</p>
    <p v-if="ampliado" class="grupos-nota">Una serie cuenta en cada grupo de su ejercicio.</p>
  </section>
</template>

<style scoped>
.grupos {
  background: var(--n1);
  border: 1px solid var(--n3);
  border-radius: var(--radius-lg);
  box-shadow: var(--bevel);
  padding: 0.85rem;
  margin-bottom: 1.25rem;
}
.grupos-cab { display: flex; align-items: baseline; justify-content: space-between; margin-bottom: 0.7rem; }
.grupos-tit { margin: 0; font-family: var(--font-display); font-size: 0.9rem; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--n6); }
.grupos-total { font-family: var(--font-display); font-size: 1rem; font-weight: 700; color: var(--n7); font-variant-numeric: tabular-nums; }
.grupos-vacio { margin: 0; color: var(--n7); font-size: 0.9rem; }
.grupos-lista { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.6rem; }
.grupo { display: grid; grid-template-columns: 5.4rem minmax(0, 1fr) 2.4rem; align-items: center; gap: 0.6rem; }
.grupo-nom {
  font-family: var(--font-display);
  font-size: 0.95rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--n7);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.grupo-nombre { display: block; overflow: hidden; text-overflow: ellipsis; }
.grupo-barra { display: grid; grid-template-columns: repeat(24, 1fr); gap: 1.5px; height: 1rem; }
.grupo-barra i { background: var(--seg-off); border-radius: 1px; }
.grupo-barra i.on { background: var(--n7); }
.grupo-barra.mayor i.on { background: var(--n8); }
.grupo-seg { font-size: 1.3rem; justify-self: end; }

/* Modo ampliado: filas pulsables de 44 px; el nombre se parte en vez de recortarse y las cifras con decimales caben */
.ampliado .grupo-btn {
  width: 100%; min-height: var(--touch-min); padding: 0.25rem 0.4rem; margin: 0 -0.4rem; box-sizing: content-box;
  grid-template-columns: 5.6rem minmax(0, 1fr) auto 1.1rem;
  background: transparent; border: 0; border-radius: var(--radius-md); color: inherit; font: inherit; text-align: left; cursor: pointer;
}
.ampliado .grupo-btn:hover { background: var(--n2); }
.ampliado .grupo-btn:focus-visible { outline: 2px solid var(--judge-white); outline-offset: 1px; }
.ampliado { container-type: inline-size; }
.ampliado .grupo-nom { white-space: normal; overflow: visible; }
.ampliado .grupo-nombre { overflow-wrap: anywhere; }
/* Con el texto muy ampliado (o poco ancho) el nombre pasa a su propia línea y la barra no se aplasta */
@container (max-width: 16rem) {
  .ampliado .grupo-btn { grid-template-columns: minmax(0, 1fr) auto 1.1rem; row-gap: 0.25rem; }
  .ampliado .grupo-nom { grid-column: 1 / -1; }
}
.grupo-media { display: block; margin-top: 0.1rem; font-family: var(--font-body, inherit); font-size: 0.75rem; font-weight: 500; letter-spacing: 0; text-transform: none; color: var(--n6); }
.grupo-chev { color: var(--n6); transition: transform 0.2s ease; }
.grupo-chev.abierto { transform: rotate(180deg); }
.grupo-ejs { list-style: none; margin: 0.15rem 0 0.35rem; padding: 0 0 0 0.9rem; border-left: 2px solid var(--n3); display: grid; gap: 0.25rem; }
.grupo-ej { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 0.75rem; font-size: 0.9rem; color: var(--n7); }
.ej-nom { min-width: 0; flex: 1 1 8rem; overflow-wrap: anywhere; }
.ej-val { flex-shrink: 0; color: var(--n6); font-variant-numeric: tabular-nums; }
.grupos-mas { margin-top: 0.7rem; min-height: var(--touch-min); width: 100%; padding: 0 0.9rem; background: var(--n2); border: 1px solid var(--border-control); border-radius: var(--radius-md); color: var(--n7); font-family: var(--font-display); font-size: 0.95rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; cursor: pointer; }
.grupos-mas:hover { color: var(--n8); background: var(--n3); }
.grupos-mas:focus-visible { outline: 2px solid var(--judge-white); outline-offset: 1px; }
.grupos-nota { margin: 0.6rem 0 0; font-size: 0.8rem; color: var(--n6); }

@media (prefers-reduced-motion: no-preference) {
  .grupo-item { animation: entra 0.28s ease-out both; animation-delay: calc(var(--i) * 40ms); }
}
@keyframes entra { from { opacity: 0; transform: translateY(4px); } }
@media (prefers-reduced-motion: reduce) { .grupo-chev { transition: none; } }
</style>
