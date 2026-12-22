<script setup lang="ts">
import { computed, ref, useId } from 'vue';
import { RouterLink } from 'vue-router';
import { ChevronRight } from 'lucide-vue-next';
import { fechaCorta } from '../../utils/rango';
import {
  ETIQUETA_TIPO, filasRecordsRango, filasRecordsSiempre, filtrarFilas, textoPrimeras, tiposPresentes,
  type FilaRecord, type RecordSiempre, type RespEstadisticas, type TipoMedida,
} from '../../utils/estadisticas';

// Récords del rango (docs/DISENO-estadisticas-comparar.md §3.5). «En estas fechas» sale de la respuesta del rango;
// «Siempre» se pide al pulsar la pestaña (el padre hace la petición y pasa `siempre`).
const props = defineProps<{
  datos: Pick<RespEstadisticas, 'records' | 'primeras' | 'ejercicios' | 'ultimoRecordPrevio'>;
  hoy: string;
  siempre: { estado: 'idle' | 'cargando' | 'ok' | 'error' | 'noDisponible'; records: RecordSiempre[] };
}>();
const emit = defineEmits<{ (e: 'pedir-siempre'): void }>();

const idTitulo = `rec-${useId()}`;
const vista = ref<'rango' | 'siempre'>('rango');
const tipo = ref<TipoMedida | 'todos'>('todos');
const texto = ref('');
const todas = ref(false);
const LIMITE = 5;
const BUSCADOR_DESDE = 12;

const elegirVista = (v: 'rango' | 'siempre') => {
  if (vista.value === v) return;
  vista.value = v;
  tipo.value = 'todos';
  texto.value = '';
  todas.value = false;
  if (v === 'siempre' && props.siempre.estado !== 'ok' && props.siempre.estado !== 'cargando') emit('pedir-siempre');
};

const base = computed<FilaRecord[]>(() => (vista.value === 'rango' ? filasRecordsRango(props.datos, props.hoy) : filasRecordsSiempre(props.siempre.records, props.hoy)));
const tipos = computed(() => tiposPresentes(base.value.map((f) => f.tipo)));
// Si el tipo elegido deja de existir (cambio de rango), vuelve a «Todos»
const tipoEfectivo = computed<TipoMedida | 'todos'>(() => (tipo.value !== 'todos' && tipos.value.includes(tipo.value) ? tipo.value : 'todos'));
const filtradas = computed(() => filtrarFilas(base.value, tipoEfectivo.value, vista.value === 'siempre' ? texto.value : ''));
const visibles = computed(() => (todas.value ? filtradas.value : filtradas.value.slice(0, LIMITE)));
const conBuscador = computed(() => vista.value === 'siempre' && base.value.length >= BUSCADOR_DESDE);

const nombresPrimeras = computed(() => {
  const porId = new Map(props.datos.ejercicios.map((e) => [e.ejercicioId, e.nombre]));
  return props.datos.primeras.map((p) => porId.get(p.ejercicioId) ?? 'Ejercicio eliminado');
});
const previo = computed(() => {
  const u = props.datos.ultimoRecordPrevio;
  if (!u) return '';
  const nombre = u.nombre ?? props.datos.ejercicios.find((e) => e.ejercicioId === u.ejercicioId)?.nombre ?? 'Ejercicio eliminado';
  return `El último: ${nombre}, ${fechaCorta(u.fecha, u.fecha.slice(0, 4) !== props.hoy.slice(0, 4))}`;
});
</script>

<template>
  <section class="records" :aria-labelledby="idTitulo">
    <header class="cab">
      <h2 :id="idTitulo" class="tit">Récords</h2>
      <div class="vistas" role="group" aria-label="Qué récords ver">
        <button type="button" class="vista" :class="{ activa: vista === 'rango' }" :aria-pressed="vista === 'rango'" @click="elegirVista('rango')">En estas fechas</button>
        <button type="button" class="vista" :class="{ activa: vista === 'siempre' }" :aria-pressed="vista === 'siempre'" @click="elegirVista('siempre')">Siempre</button>
      </div>
    </header>

    <p v-if="vista === 'siempre'" class="nota">De todo el historial</p>

    <div v-if="tipos.length > 1" class="tipos" role="group" aria-label="Filtrar por medida">
      <button type="button" class="tipo" :class="{ activa: tipoEfectivo === 'todos' }" :aria-pressed="tipoEfectivo === 'todos'" @click="tipo = 'todos'">Todos</button>
      <button v-for="t in tipos" :key="t" type="button" class="tipo" :class="{ activa: tipoEfectivo === t }" :aria-pressed="tipoEfectivo === t" @click="tipo = t">{{ ETIQUETA_TIPO[t] }}</button>
    </div>

    <label v-if="conBuscador" class="buscar">
      <span class="sr-only">Buscar ejercicio</span>
      <input v-model="texto" type="search" placeholder="Buscar ejercicio" autocomplete="off" />
    </label>

    <!-- Siempre: estados de la petición -->
    <template v-if="vista === 'siempre' && siempre.estado !== 'ok' && !(siempre.records.length > 0 && (siempre.estado === 'cargando' || siempre.estado === 'idle'))">
      <p v-if="(siempre.estado === 'cargando' || siempre.estado === 'idle') && siempre.records.length === 0" class="vacio" role="status">Cargando récords…</p>
      <p v-else-if="siempre.estado === 'noDisponible'" class="vacio">Los récords de todo el historial estarán disponibles en breve.</p>
      <div v-else class="vacio" role="alert">
        <p>No se pudieron cargar los récords. Revisa la conexión.</p>
        <button type="button" class="btn-sec" @click="emit('pedir-siempre')">Reintentar</button>
      </div>
    </template>

    <template v-else>
      <ul v-if="visibles.length" class="lista">
        <li v-for="f in visibles" :key="f.ejercicioId + f.fecha" class="fila">
          <RouterLink :to="`/ejercicio/${f.ejercicioId}`" class="enlace" :aria-label="f.accesible">
            <span class="textos">
              <span class="nombre">{{ f.nombre }}<span v-if="f.archivado" class="archivado">Archivado</span></span>
              <span class="detalle">{{ f.detalle }}</span>
            </span>
            <span class="marca">{{ f.marca }}</span>
            <ChevronRight :size="18" class="flecha" aria-hidden="true" />
          </RouterLink>
        </li>
      </ul>
      <p v-else-if="filtradas.length === 0 && base.length > 0" class="vacio">Ningún récord coincide.</p>
      <div v-else class="vacio">
        <p>{{ vista === 'rango' ? 'Sin récords en estas fechas.' : 'Todavía no hay marcas.' }}</p>
        <p v-if="vista === 'rango' && previo" class="previo">{{ previo }}</p>
      </div>

      <button v-if="filtradas.length > LIMITE" type="button" class="mas" :aria-expanded="todas" @click="todas = !todas">
        {{ todas ? 'Ver menos' : `Ver los ${filtradas.length} récords` }}
      </button>
      <p v-if="vista === 'rango' && nombresPrimeras.length" class="primeras">Primeras marcas: {{ textoPrimeras(nombresPrimeras) }}</p>
    </template>
  </section>
</template>

<style scoped>
.records { padding: 0.85rem; margin-bottom: 0.75rem; background: var(--n1); border: 1px solid var(--n3); border-radius: var(--radius-lg); box-shadow: var(--bevel); }
.cab { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem 0.75rem; margin-bottom: 0.6rem; }
.tit { margin: 0; font-family: var(--font-display); font-size: 0.9rem; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--n6); }
/* Interruptor ranurado, igual que el del período de la portada */
.vistas { display: flex; flex-wrap: wrap; gap: 2px; padding: 3px; background: var(--well-bg); border: 1px solid var(--border-control); border-radius: var(--radius-md); box-shadow: var(--well-shadow); }
.vista { min-height: var(--touch-min); padding: 0 0.7rem; border: 1px solid transparent; border-radius: var(--radius-sm); background: transparent; color: var(--n6); font-family: var(--font-display); font-size: 0.9rem; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; cursor: pointer; }
.vista:hover:not(.activa) { color: var(--n8); background: var(--n3); }
.vista.activa { background: var(--n3); border-color: var(--led-amber); color: var(--led-amber); box-shadow: var(--bevel); }
.tipos { display: flex; flex-wrap: wrap; gap: 0.35rem; margin-bottom: 0.6rem; }
.tipo { min-height: var(--touch-min); padding: 0 0.8rem; border: 1px solid var(--n4); border-radius: var(--radius-md); background: transparent; color: var(--n7); font-family: var(--font-display); font-size: 0.9rem; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; cursor: pointer; }
.tipo:hover:not(.activa) { color: var(--n8); background: var(--n3); }
.tipo.activa { background: var(--n3); border-color: var(--led-amber); color: var(--led-amber); }
.vista:focus-visible, .tipo:focus-visible { outline: 2px solid var(--judge-white); outline-offset: 2px; }
.nota { margin: 0 0 0.5rem; font-size: 0.8rem; color: var(--n6); }
.buscar { display: block; margin-bottom: 0.6rem; }
.buscar input { width: 100%; min-height: var(--touch-min); padding: 0 0.75rem; box-sizing: border-box; background: var(--n2); border: 1px solid var(--border-control); border-radius: var(--radius-md); color: var(--n8); font: inherit; }
.buscar input:focus-visible { outline: 2px solid var(--judge-white); outline-offset: 2px; }
.lista { list-style: none; margin: 0; padding: 0; }
.fila { border-bottom: 1px solid var(--n3); }
.fila:last-child { border-bottom: 0; }
.enlace { display: flex; align-items: center; gap: 0.6rem; min-height: var(--touch-min); padding: 0.55rem 0.25rem; color: inherit; text-decoration: none; }
.enlace:hover { background: var(--n2); }
.enlace:focus-visible { outline: 2px solid var(--judge-white); outline-offset: -2px; }
.textos { flex: 1; min-width: 0; display: grid; gap: 0.1rem; }
.nombre { font-family: var(--font-display); font-size: 1.05rem; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; color: var(--n8); overflow-wrap: anywhere; }
.archivado { margin-left: 0.5rem; padding: 0.05rem 0.45rem; border: 1px solid var(--n4); border-radius: var(--radius-sm); font-size: 0.7rem; letter-spacing: 0.06em; color: var(--n6); vertical-align: middle; }
.detalle { font-size: 0.85rem; color: var(--n6); }
.marca { flex-shrink: 0; font-family: var(--font-display); font-size: 1.1rem; font-weight: 700; color: var(--n8); font-variant-numeric: tabular-nums; text-align: right; }
.flecha { flex-shrink: 0; color: var(--n6); }
.vacio { margin: 0.3rem 0; color: var(--n7); font-size: 0.9rem; }
.vacio p { margin: 0 0 0.4rem; }
.previo { color: var(--n6); }
.btn-sec, .mas { min-height: var(--touch-min); padding: 0 1rem; background: var(--n2); border: 1px solid var(--border-control); border-radius: var(--radius-md); color: var(--n7); font-family: var(--font-display); font-size: 0.95rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; cursor: pointer; }
.mas { width: 100%; margin-top: 0.6rem; }
.btn-sec:hover, .mas:hover { color: var(--n8); background: var(--n3); }
.btn-sec:focus-visible, .mas:focus-visible { outline: 2px solid var(--judge-white); outline-offset: 2px; }
.primeras { margin: 0.7rem 0 0; font-size: 0.85rem; color: var(--n7); overflow-wrap: anywhere; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
@media (forced-colors: active) { .vista.activa, .tipo.activa { outline: 2px solid Highlight; } }
</style>
