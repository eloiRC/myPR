<script setup lang="ts">
// Indicador global de cambios sin enviar (junto a la píldora «Sin conexión») y hoja de conflictos.
// El estado se anuncia con role=status; el color nunca es la única señal (icono y texto distintos por estado).
import { ref, watch, computed } from 'vue';
import { CloudUpload, RefreshCw, KeyRound, TriangleAlert } from 'lucide-vue-next';
import BottomSheet from './BottomSheet.vue';
import { useOffline } from '../composables/useOffline';
import { textoOperacion, motivoConflicto } from '../offline/glue';
import type { Operacion } from '../offline/tipos';

const offline = useOffline();
const { indicador, conflictos, cola } = offline;

const abierta = ref(false);
const nombres = ref<Record<number, string>>({});
const ocupada = ref<string | null>(null);
const confirmando = ref<string | null>(null);

// Los nombres de ejercicio salen de la instantánea (para textos como «Añadir serie de Press banca»)
watch(abierta, async (v) => {
  confirmando.value = null;
  if (!v || !cola.value) return;
  try {
    const snap = await cola.value.db.leerSnapshot();
    nombres.value = Object.fromEntries(snap.ejercicios.map(e => [e.ExerciciId, e.Nom]));
  } catch { /* se usan nombres genéricos */ }
});
// Si ya no queda nada que resolver, la hoja se cierra sola
watch(() => conflictos.value.length, (n) => { if (n === 0) abierta.value = false; });

const texto = (op: Operacion) => textoOperacion(op, id => nombres.value[id] ?? 'un ejercicio');

async function accion(op: Operacion, que: 'reintentar' | 'descartar') {
  if (!cola.value || ocupada.value) return;
  // Descartar pierde el cambio: se pide un segundo toque
  if (que === 'descartar' && confirmando.value !== op.id) { confirmando.value = op.id; return; }
  ocupada.value = op.id;
  confirmando.value = null;
  try { await cola.value[que](op.id); } finally { ocupada.value = null; }
}

function abrir() {
  if (indicador.value.conflictos > 0) abierta.value = true;
}

const reintentarEnvio = () => { void cola.value?.reanudar(cola.value.userId); };

// Avisos secundarios que se pueden cerrar (una vez por sesión de la app)
const cerrados = ref<Set<string>>(new Set());
const descartesVistos = ref(0);
const avisos = computed(() => {
  const r: { id: string; texto: string }[] = [];
  if (indicador.value.soloLinea && !cerrados.value.has('solo-linea')) r.push({ id: 'solo-linea', texto: 'Sin guardado sin conexión en este dispositivo: necesitas red para guardar cambios.' });
  const n = indicador.value.descartadas - descartesVistos.value;
  if (n > 0) r.push({ id: 'descartes', texto: `${n === 1 ? '1 cambio no se pudo aplicar' : `${n} cambios no se pudieron aplicar`} porque ya no existía lo que modificaban.` });
  return r;
});
const cerrarAviso = (id: string) => {
  if (id === 'descartes') descartesVistos.value = indicador.value.descartadas;
  else cerrados.value = new Set([...cerrados.value, id]);
};

// Región viva aparte: solo anuncia transiciones relevantes (no cada «Sincronizando…» ni cada cuenta)
const anuncio = ref('');
watch(() => indicador.value.tipo, (nuevo, viejo) => {
  if (nuevo === viejo) return;
  if (nuevo === 'pendiente' && viejo === 'oculto') anuncio.value = 'Cambios guardados; se enviarán al volver la conexión.';
  else if (nuevo === 'oculto' && viejo && viejo !== 'oculto') anuncio.value = 'Todos los cambios enviados.';
  else if (nuevo === 'conflicto' || nuevo === 'pausa' || nuevo === 'aviso-db') anuncio.value = indicador.value.texto;
});
</script>

<template>
  <div class="sr-only" role="status" aria-live="polite" aria-atomic="true">{{ anuncio }}</div>
  <div class="ind-region">
    <template v-if="indicador.tipo !== 'oculto'">
      <button
        v-if="indicador.conflictos > 0"
        type="button" class="ind ind--aviso" @click="abrir"
        :aria-label="`${indicador.texto}. Abrir para resolver`"
      >
        <TriangleAlert :size="14" aria-hidden="true" /><span>{{ indicador.texto }}</span>
      </button>
      <button v-else-if="indicador.reintentable" type="button" class="ind ind--aviso" @click="reintentarEnvio">
        <RefreshCw :size="14" aria-hidden="true" /><span>{{ indicador.texto }} · Reintentar</span>
      </button>
      <div v-else class="ind" :class="indicador.tipo === 'pausa' || indicador.tipo === 'aviso-db' ? 'ind--aviso' : ''" aria-hidden="true">
        <RefreshCw v-if="indicador.tipo === 'sincronizando'" :size="14" class="ind-gira" aria-hidden="true" />
        <KeyRound v-else-if="indicador.tipo === 'pausa'" :size="14" aria-hidden="true" />
        <TriangleAlert v-else-if="indicador.tipo === 'aviso-db'" :size="14" aria-hidden="true" />
        <CloudUpload v-else :size="14" aria-hidden="true" />
        <span>{{ indicador.texto }}</span>
      </div>
    </template>
    <div v-for="a in avisos" :key="a.id" class="ind ind--nota">
      <span>{{ a.texto }}</span>
      <button type="button" class="ind-cerrar" @click="cerrarAviso(a.id)" aria-label="Cerrar aviso">×</button>
    </div>
  </div>

  <BottomSheet :open="abierta" title="Cambios con problemas" @close="abierta = false">
    <p class="conf-intro">Estos cambios no se pudieron enviar. Puedes reintentarlos o descartarlos (se perderán).</p>
    <ul class="conf-lista">
      <li v-for="op in conflictos" :key="op.id" class="conf-item">
        <p class="conf-texto">{{ texto(op) }}</p>
        <p class="conf-motivo">{{ motivoConflicto(op) }}</p>
        <div class="conf-acciones">
          <button type="button" class="btn btn-secondary" :disabled="ocupada !== null" @click="accion(op, 'reintentar')">Reintentar</button>
          <button type="button" class="btn btn-quiet" :disabled="ocupada !== null" @click="accion(op, 'descartar')">{{ confirmando === op.id ? 'Pulsa otra vez: se perderá' : 'Descartar' }}</button>
        </div>
      </li>
    </ul>
  </BottomSheet>
</template>

<style scoped>
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
.ind-region { display: flex; justify-content: center; pointer-events: none; }
.ind {
  pointer-events: none; /* solo el botón de conflictos recibe toques */
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  min-height: 1.75rem;
  padding: 0.2rem 0.75rem;
  background: var(--n3);
  border: 1px solid var(--n5);
  border-radius: var(--radius-md);
  color: var(--n8);
  font-family: var(--font-display);
  font-size: 0.95rem;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}
button.ind { pointer-events: auto; cursor: pointer; min-height: var(--touch-min); }
.ind--aviso { border-color: var(--led-red); border-style: dashed; }
.ind--nota { pointer-events: auto; max-width: 20rem; text-transform: none; font-family: var(--font-sans); font-size: 0.85rem; font-weight: 500; letter-spacing: 0; }
.ind-cerrar { min-width: 44px; min-height: 44px; margin: -0.6rem -0.75rem -0.6rem 0; background: none; border: none; color: inherit; font-size: 1.25rem; cursor: pointer; }
.ind-gira { animation: gira 1.2s linear infinite; }
@keyframes gira { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .ind-gira { animation: none; } }

.conf-intro { margin: 0 0 0.75rem; color: var(--n7); }
.conf-lista { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.6rem; }
.conf-item { padding: 0.75rem; background: var(--n2); border: 1px solid var(--n3); border-radius: var(--radius-md); }
.conf-texto { margin: 0; font-weight: 600; }
.conf-motivo { margin: 0.2rem 0 0.6rem; color: var(--n7); font-size: 0.9rem; }
.conf-acciones { display: flex; gap: 0.5rem; }
</style>
