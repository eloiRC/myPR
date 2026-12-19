<script setup lang="ts">
// Resumen del entrenador IA de un entreno terminado (hoja «Entreno terminado»). Las cifras vienen calculadas del servidor y el
// modelo solo las redacta. Al abrirse solo LEE lo guardado (no gasta nada): redactar es una acción del usuario («Ver resumen»).
import { ref, watch, computed, nextTick, useId } from 'vue';
import { Sparkles, RefreshCw } from 'lucide-vue-next';
import { useResumenCoach } from '../../composables/useResumenCoach';
import { pedirResumenEntreno, lineasTexto, textoPr, MENSAJE_SIN_REDACTAR, type DatosEntreno } from '../../utils/coachResumen';

const props = defineProps<{
  entrenoId: number;
  activo: boolean;
  /** Antes de redactar: comprueba que el servidor tiene el entreno completo (nada pendiente en la cola). */
  comprobar?: () => Promise<{ ok: boolean; motivo?: string }>;
}>();
const idTitulo = `coach-res-${useId()}`;

const { resp, cargando, generando, error, sinRed, leer, generar, regenerar, reiniciar } = useResumenCoach<DatosEntreno>((o) => pedirResumenEntreno(props.entrenoId, o));
const boton = ref<HTMLButtonElement | null>(null);
const aviso = ref('');

// Cada vez que se abre la hoja se lee de nuevo (lo guardado puede haberse quedado obsoleto); el texto ya mostrado no se quita
const leerSiProcede = () => { if (props.activo && !cargando.value && !generando.value) void leer(); };
watch(() => props.entrenoId, () => { reiniciar(); leerSiProcede(); });
watch(() => props.activo, leerSiProcede, { immediate: true });

const lineas = computed(() => (resp.value?.texto ? lineasTexto(resp.value.texto) : []));
const sinRedactar = computed(() => !!resp.value && resp.value.fuente !== 'ia');
const ocupado = computed(() => cargando.value || generando.value);
const etiqueta = computed(() => (generando.value ? 'Redactando…' : !resp.value?.texto ? 'Ver resumen' : sinRedactar.value ? 'Reintentar con el entrenador' : 'Volver a redactar'));

const pulsar = async () => {
  aviso.value = '';
  if (props.comprobar) {
    const r = await props.comprobar();
    if (!r.ok) { aviso.value = r.motivo ?? 'Sincroniza primero'; return; }
  }
  await (!resp.value?.texto ? generar() : regenerar());
  // El botón es el mismo elemento y no se quita del DOM: se conserva el foco
  await nextTick();
  boton.value?.focus();
};
</script>

<template>
  <section class="coach-resumen" :aria-labelledby="idTitulo" :aria-busy="ocupado">
    <h3 :id="idTitulo" class="titulo">Resumen del entrenador</h3>

    <p v-if="cargando && !resp" class="estado" role="status">Cargando…</p>
    <p v-else-if="generando" class="estado" role="status"><span class="punto" aria-hidden="true"></span>Redactando el resumen…</p>

    <p v-if="error" :class="sinRed ? 'nota' : 'error'" :role="sinRed ? 'status' : 'alert'">{{ error }}</p>
    <p v-if="aviso" class="nota" role="status">{{ aviso }}</p>

    <template v-if="resp">
      <div v-if="lineas.length" class="texto">
        <p v-for="(l, i) in lineas" :key="i">{{ l }}</p>
      </div>
      <p v-if="resp.fuente === 'respaldo' && resp.error" class="nota">{{ MENSAJE_SIN_REDACTAR }}</p>
      <p v-if="resp.obsoleto" class="nota">Cambiaste series después de generar este resumen.</p>

      <ul v-if="resp.datos.prs.length" class="prs" aria-label="Récords del entreno">
        <li v-for="p in resp.datos.prs" :key="p.ejercicioId">{{ textoPr(p) }}</li>
      </ul>

      <div class="acciones">
        <button ref="boton" type="button" class="btn" :class="resp.texto ? 'btn-secondary' : 'btn-primary'" :disabled="ocupado" @click="pulsar">
          <Sparkles v-if="!resp.texto" :size="18" aria-hidden="true" /><RefreshCw v-else :size="16" aria-hidden="true" /> {{ etiqueta }}
        </button>
      </div>
    </template>
    <div v-else-if="error && !ocupado" class="acciones">
      <button type="button" class="btn btn-secondary" @click="leer">Reintentar</button>
    </div>
  </section>
</template>

<style scoped>
.coach-resumen { margin-top: 1rem; padding: 0.9rem 1rem; background: var(--n1); border: 1px solid var(--n3); border-radius: var(--radius-md); }
.titulo { margin: 0 0 0.6rem; font-family: var(--font-display); font-size: 0.85rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--n6); }
.estado { display: flex; align-items: center; gap: 0.5rem; margin: 0; color: var(--n7); }
.punto { width: 0.6rem; height: 0.6rem; border-radius: 50%; background: var(--led-amber); animation: pulso 1.2s ease-in-out infinite; }
@keyframes pulso { 50% { opacity: 0.3; } }
@media (prefers-reduced-motion: reduce) { .punto { animation: none; } }
.error { margin: 0 0 0.5rem; color: var(--led-red); font-size: 0.9rem; }
.texto p { margin: 0 0 0.45rem; color: var(--n8); line-height: 1.45; }
.nota { margin: 0.25rem 0 0.5rem; font-size: 0.8rem; color: var(--n6); }
.prs { margin: 0.5rem 0 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 0.25rem; font-size: 0.85rem; color: var(--n7); font-variant-numeric: tabular-nums; }
.prs li { padding-left: 0.9rem; position: relative; }
.prs li::before { content: ''; position: absolute; left: 0; top: 0.5em; width: 0.4rem; height: 0.4rem; border-radius: 50%; background: var(--led-amber); }
.acciones { display: flex; margin-top: 0.75rem; }
.acciones .btn { min-height: var(--touch-min); }
</style>
