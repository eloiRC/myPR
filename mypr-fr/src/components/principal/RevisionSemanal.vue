<script setup lang="ts">
// Tarjeta «Revisión semanal» de Entrenos (solo con acceso al entrenador IA). Las cifras las calcula el servidor y el modelo
// elegido las redacta. Al abrir solo LEE lo guardado y las cifras (no gasta nada): redactar o regenerar es una acción del usuario.
import { ref, computed, onMounted, nextTick, useId } from 'vue';
import { Sparkles, RefreshCw } from 'lucide-vue-next';
import { useResumenCoach } from '../../composables/useResumenCoach';
import {
  pedirRevisionSemanal, lineasTexto, textoPr, textoProgresion, textoVolumen, textoDias, tituloSemana, etiquetaTendencia,
  MENSAJE_SIN_REDACTAR, type DatosSemana, type SemanaPedida,
} from '../../utils/coachResumen';

const idTitulo = `revision-${useId()}`;
const semana = ref<SemanaPedida>('anterior');
const { resp, cargando, generando, error, sinRed, leer, generar, regenerar, reiniciar } = useResumenCoach<DatosSemana>((o) => pedirRevisionSemanal(semana.value, o));

const elegir = (s: SemanaPedida) => {
  if (s === semana.value) return;
  semana.value = s;
  reiniciar();
  void leer();
};
onMounted(() => { void leer(); });

const datos = computed(() => resp.value?.datos ?? null);
const lineas = computed(() => (resp.value?.texto ? lineasTexto(resp.value.texto) : []));
const ocupado = computed(() => cargando.value || generando.value);
const sinRedactar = computed(() => !!resp.value && resp.value.fuente !== 'ia');
const boton = ref<HTMLButtonElement | null>(null);
const etiqueta = computed(() => (generando.value ? 'Redactando…' : !resp.value?.texto ? 'Redactar revisión' : sinRedactar.value ? 'Reintentar con el entrenador' : resp.value.obsoleto ? 'Actualizar revisión' : 'Volver a redactar'));
const pulsar = async () => {
  await (!resp.value?.texto ? generar() : regenerar());
  // El botón es el mismo elemento y no se quita del DOM: se conserva el foco
  await nextTick();
  boton.value?.focus();
};
const grupos = computed(() => (datos.value?.volumen ?? []).slice(0, 6));
</script>

<template>
  <section class="panel revision" :aria-labelledby="idTitulo" :aria-busy="ocupado">
    <div class="cab">
      <h2 :id="idTitulo" class="titulo">Revisión semanal</h2>
      <div class="selector" role="group" aria-label="Semana a revisar">
        <button type="button" class="sel" :class="{ activo: semana === 'anterior' }" :aria-pressed="semana === 'anterior'" :disabled="ocupado" @click="elegir('anterior')">Semana pasada</button>
        <button type="button" class="sel" :class="{ activo: semana === 'actual' }" :aria-pressed="semana === 'actual'" :disabled="ocupado" @click="elegir('actual')">Esta semana</button>
      </div>
    </div>

    <p v-if="cargando && !resp" class="estado" role="status">Cargando…</p>
    <p v-else-if="generando" class="estado" role="status"><span class="punto" aria-hidden="true"></span>Redactando la revisión…</p>
    <p v-if="error" :class="sinRed ? 'nota' : 'error'" :role="sinRed ? 'status' : 'alert'">{{ error }}</p>

    <template v-if="datos">
      <p class="rango">{{ tituloSemana(datos) }}</p>

      <p v-if="datos.vacio" class="vacio">{{ datos.enCurso ? 'Todavía no hay entrenos esta semana.' : 'No hubo entrenos esta semana.' }}</p>
      <template v-else>
        <dl class="cifras">
          <div class="cifra">
            <dt>Días de entreno</dt>
            <dd :class="{ ok: datos.entrenos.cumple }">{{ textoDias(datos.entrenos) }}</dd>
          </div>
          <div class="cifra">
            <dt>Series</dt>
            <dd>{{ datos.entrenos.series }}</dd>
          </div>
          <div class="cifra">
            <dt>Récords</dt>
            <dd>{{ datos.prs.length }}</dd>
          </div>
        </dl>

        <div v-if="lineas.length" class="texto">
          <p v-for="(l, i) in lineas" :key="i">{{ l }}</p>
        </div>
        <p v-if="resp?.fuente === 'respaldo' && resp.error" class="nota">{{ MENSAJE_SIN_REDACTAR }}</p>
        <p v-if="resp?.obsoleto" class="nota">Hay entrenos nuevos desde que se generó esta revisión.</p>

        <div class="acciones">
          <button ref="boton" type="button" class="btn" :class="resp?.texto ? 'btn-secondary' : 'btn-primary'" :disabled="ocupado" @click="pulsar">
            <Sparkles v-if="!resp?.texto" :size="18" aria-hidden="true" /><RefreshCw v-else :size="16" aria-hidden="true" /> {{ etiqueta }}
          </button>
        </div>

        <details class="cifras-detalle">
          <summary>Ver cifras</summary>
          <h3>Volumen por grupo (series · frente a la media de 4 semanas)</h3>
          <ul class="lista">
            <li v-for="g in grupos" :key="g.grupoId"><span>{{ g.nombre }}</span><span class="v">{{ g.series }} · {{ textoVolumen(g) }}</span></li>
          </ul>
          <template v-if="datos.progresion.principales.length">
            <h3>Progresión (8 semanas)</h3>
            <ul class="lista">
              <li v-for="e in datos.progresion.principales" :key="e.ejercicioId">
                <span>{{ e.nombre }}</span>
                <span class="v" :class="`t-${e.tendencia}`" :title="textoProgresion(e)">{{ etiquetaTendencia(e.tendencia) }}<template v-if="e.estancado"> · estancado</template></span>
              </li>
            </ul>
          </template>
          <template v-if="datos.prs.length">
            <h3>Récords</h3>
            <ul class="lista"><li v-for="p in datos.prs" :key="p.ejercicioId"><span>{{ textoPr(p) }}</span></li></ul>
          </template>
          <template v-if="datos.descompensaciones.length">
            <h3>Descompensaciones</h3>
            <ul class="lista"><li v-for="(x, i) in datos.descompensaciones" :key="i"><span>{{ x }}</span></li></ul>
          </template>
          <h3>Propuesta para la semana siguiente</h3>
          <ul class="lista"><li v-for="(x, i) in datos.propuesta" :key="i"><span>{{ x }}</span></li></ul>
        </details>
      </template>
    </template>

    <div v-else-if="error && !ocupado" class="acciones">
      <button type="button" class="btn btn-secondary" @click="leer">Reintentar</button>
    </div>
  </section>
</template>

<style scoped>
.revision { margin-top: 0.75rem; }
.cab { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem; margin-bottom: 0.6rem; }
.titulo { margin: 0; font-family: var(--font-display); font-size: 0.85rem; font-weight: 700; color: var(--n6); text-transform: uppercase; letter-spacing: 0.12em; }
.selector { display: flex; gap: 2px; padding: 3px; background: var(--well-bg); border: 1px solid var(--border-control); border-radius: var(--radius-md); }
.sel { min-height: var(--touch-min); padding: 0 0.7rem; border: 1px solid transparent; border-radius: var(--radius-sm); background: transparent; color: var(--n6); font-family: var(--font-display); font-size: 0.85rem; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; cursor: pointer; }
.sel.activo { background: var(--n3); border-color: var(--led-amber); color: var(--led-amber); }
.sel:disabled { opacity: 0.5; cursor: not-allowed; }
.sel:focus-visible, summary:focus-visible { outline: 2px solid var(--judge-white); outline-offset: 1px; }
.estado { display: flex; align-items: center; gap: 0.5rem; margin: 0; color: var(--n7); }
.punto { width: 0.6rem; height: 0.6rem; border-radius: 50%; background: var(--led-amber); animation: pulso 1.2s ease-in-out infinite; }
@keyframes pulso { 50% { opacity: 0.3; } }
@media (prefers-reduced-motion: reduce) { .punto { animation: none; } }
.error { margin: 0 0 0.5rem; color: var(--led-red); font-size: 0.9rem; }
.rango { margin: 0 0 0.5rem; font-family: var(--font-display); font-size: 0.85rem; letter-spacing: 0.1em; text-transform: uppercase; color: var(--n6); font-variant-numeric: tabular-nums; }
.vacio { margin: 0; color: var(--n7); }
.cifras { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0.5rem; margin: 0 0 0.75rem; }
.cifra { margin: 0; padding: 0.5rem 0.6rem; background: var(--n0); border: 1px solid var(--n3); border-radius: var(--radius-md); min-width: 0; }
.cifra dt { font-size: 0.7rem; color: var(--n6); text-transform: uppercase; letter-spacing: 0.08em; }
.cifra dd { margin: 0.1rem 0 0; font-family: var(--font-display); font-size: 1.5rem; font-weight: 700; color: var(--n8); font-variant-numeric: tabular-nums; }
.cifra dd.ok { color: var(--led-amber); }
.texto p { margin: 0 0 0.45rem; color: var(--n8); line-height: 1.45; }
.nota { margin: 0.25rem 0 0.5rem; font-size: 0.8rem; color: var(--n6); }
.acciones { display: flex; margin-top: 0.5rem; }
.acciones .btn { min-height: var(--touch-min); }
.cifras-detalle { margin-top: 0.75rem; border-top: 1px solid var(--n3); padding-top: 0.5rem; }
summary { cursor: pointer; min-height: var(--touch-min); display: flex; align-items: center; color: var(--n7); font-family: var(--font-display); font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; font-size: 0.85rem; }
h3 { margin: 0.6rem 0 0.3rem; font-size: 0.75rem; color: var(--n6); text-transform: uppercase; letter-spacing: 0.08em; }
.lista { margin: 0; padding: 0; list-style: none; }
.lista li { display: flex; justify-content: space-between; gap: 0.75rem; padding: 0.25rem 0; border-bottom: 1px solid var(--n2); font-size: 0.85rem; color: var(--n7); }
.v { font-variant-numeric: tabular-nums; text-align: right; color: var(--n8); }
.t-sube { color: var(--led-amber); }
.t-baja { color: var(--led-red); }
</style>
