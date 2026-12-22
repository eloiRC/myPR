<script setup lang="ts">
// Las 5 últimas sesiones de un ejercicio con sus series hechas; cada una abre su entreno. Se carga aparte para no
// bloquear el resto del detalle: con un Worker sin el endpoint la sección no aparece, y sin red lo dice.
import { ref, onMounted } from 'vue';
import { ChevronRight } from 'lucide-vue-next';
import { apiFetch, ApiError } from '../../services/api';
import { fechaFilaEntreno, desplazamientoLocalMin } from '../../utils/constancia';
import { fechaLocal } from '../../utils/rango';
import { textoRir } from '../../composables/useRir';
import { leyendaSeries, sesionesDeRespuesta, textoSerieSesion, type SesionEjercicio } from '../../utils/ultimasSesiones';
import type { Medida } from '../../utils/medidas';

const props = defineProps<{ exerciciId: number; medida: Medida }>();

const estado = ref<'cargando' | 'ok' | 'error' | 'oculta'>('cargando');
const sesiones = ref<SesionEjercicio[]>([]);
const mensaje = ref('');
const hoy = fechaLocal();

const cargar = async () => {
  estado.value = 'cargando';
  try {
    const r = sesionesDeRespuesta(await apiFetch('/api/getUltimasSesiones', { exerciciId: props.exerciciId, tzOffsetMin: desplazamientoLocalMin() }));
    if (!r) { estado.value = 'oculta'; return; }
    sesiones.value = r;
    estado.value = 'ok';
  } catch (e) {
    // Worker anterior a este endpoint
    if (e instanceof ApiError && e.status === 404) { estado.value = 'oculta'; return; }
    mensaje.value = e instanceof ApiError && (e.kind === 'red' || e.kind === 'timeout')
      ? 'Sin conexión: las últimas sesiones necesitan red.'
      : 'No se pudieron cargar las últimas sesiones.';
    estado.value = 'error';
  }
};

onMounted(cargar);
</script>

<template>
  <section v-if="estado !== 'oculta'" class="us" aria-labelledby="us-t" :aria-busy="estado === 'cargando'">
    <div class="us-cab">
      <h2 id="us-t" class="section-title">Últimas sesiones</h2>
      <span v-if="estado === 'ok' && sesiones.length && leyendaSeries(medida)" class="us-leyenda">{{ leyendaSeries(medida) }}</span>
    </div>

    <p v-if="estado === 'cargando'" class="us-nota" role="status">Cargando…</p>
    <div v-else-if="estado === 'error'" class="us-error" role="alert">
      <p>{{ mensaje }}</p>
      <button type="button" class="btn btn-secondary btn-sm" @click="cargar">Reintentar</button>
    </div>
    <p v-else-if="!sesiones.length" class="us-nota">Aún no hay series hechas con este ejercicio.</p>
    <ul v-else class="us-lista">
      <li v-for="s in sesiones" :key="s.entrenoId">
        <RouterLink :to="`/entreno/${s.entrenoId}`" class="us-fila">
          <span class="us-texto">
            <span class="us-titulo">
              <span class="us-fecha">{{ fechaFilaEntreno(s.data, hoy) }}</span>
              <span class="us-nombre">{{ s.nombre }}</span>
            </span>
            <span class="us-series">
              <span v-for="(x, i) in s.series" :key="i" class="us-serie">
                {{ textoSerieSesion(x, medida) }}<span v-if="textoRir(x.rir)" class="us-rir">{{ textoRir(x.rir) }}</span><span v-if="x.pr" class="us-pr">PR</span>
              </span>
            </span>
          </span>
          <ChevronRight :size="18" class="us-chev" aria-hidden="true" />
        </RouterLink>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.us-cab { display: flex; align-items: baseline; justify-content: space-between; gap: 0.5rem; }
.us-leyenda { font-size: 0.8rem; color: var(--n6); }
.us-nota { margin: 0; font-size: 0.9rem; color: var(--n6); }
.us-error p { margin: 0 0 0.5rem; font-size: 0.9rem; color: var(--n7); }
.us-lista { list-style: none; margin: 0; padding: 0; background: var(--n1); border: 1px solid var(--n3); border-radius: var(--radius-lg); box-shadow: var(--bevel); }
.us-lista li + li { border-top: 1px solid var(--n3); }
.us-fila { display: flex; align-items: center; gap: 0.6rem; min-height: var(--touch-min); padding: 0.65rem 0.75rem 0.65rem 1rem; color: inherit; text-decoration: none; }
.us-fila:hover { background: var(--n3); }
.us-fila:focus-visible { outline: 2px solid var(--judge-white); outline-offset: -2px; }
.us-texto { flex: 1; min-width: 0; display: grid; gap: 0.35rem; }
.us-titulo { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 0.6rem; }
.us-fecha { font-family: var(--font-display); font-size: 1.05rem; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; color: var(--n8); }
.us-nombre { font-size: 0.8rem; color: var(--n6); overflow-wrap: anywhere; }
.us-series { display: flex; flex-wrap: wrap; gap: 0.25rem 1rem; }
.us-serie { display: inline-flex; align-items: baseline; gap: 0.35rem; font-weight: 600; color: var(--n7); font-variant-numeric: tabular-nums; white-space: nowrap; }
.us-rir { font-size: 0.75rem; font-weight: 400; color: var(--n6); }
.us-pr { padding: 0 0.3rem; border: 1px solid var(--judge-white); border-radius: var(--radius-sm); font-family: var(--font-display); font-size: 0.7rem; font-weight: 700; letter-spacing: 0.1em; color: var(--judge-white); }
.us-chev { flex-shrink: 0; color: var(--n5); }
</style>
