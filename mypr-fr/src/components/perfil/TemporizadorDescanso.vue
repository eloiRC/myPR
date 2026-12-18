<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount } from 'vue';
import { useRestTimer, DURACIONES_PRESET, DURACION_MIN_SEG, DURACION_MAX_SEG } from '../../composables/useRestTimer';
import { mmss } from '../../utils/segmentos';
import SegDisplay from '../SegDisplay.vue';
import { avisoDescanso, SONIDOS_DESCANSO, DURACION_PRUEBA_MS, sonidoPorTecla, type SonidoDescanso } from '../../native/descanso';
import SwitchRow from './SwitchRow.vue';

// Ajustes por usuario, guardados en el servidor a través de useRestTimer
const rest = useRestTimer();
const esNativo = avisoDescanso.nativo;
const esPersonalizada = ref(!DURACIONES_PRESET.includes(rest.duracionSeg.value));
const duracionPersonalizada = ref(rest.duracionSeg.value);
const valorSelector = computed(() => (esPersonalizada.value ? 'custom' : String(rest.duracionSeg.value)));

const elegir = (v: string) => {
  if (v === 'custom') {
    esPersonalizada.value = true;
    rest.setDuracion(duracionPersonalizada.value);
  } else {
    esPersonalizada.value = false;
    rest.setDuracion(Number(v));
  }
};
const onCambiarPersonalizada = (e: Event) => {
  const n = Number((e.target as HTMLInputElement).value);
  if (!Number.isFinite(n)) return;
  duracionPersonalizada.value = n;
  rest.setDuracion(n);
};

const ETIQUETAS_SONIDO: Record<SonidoDescanso, string> = { alarma: 'Alarma', notificacion: 'Notificación', tap: 'Tap (pitido corto)' };
const DESCRIPCION_SONIDO: Record<SonidoDescanso, string> = {
  alarma: 'Tono de alarma del sistema. Suena aunque el móvil esté en silencio.',
  notificacion: 'Tono de notificación. Respeta el modo silencio del móvil.',
  tap: 'Dos pitidos secos y cortos. Suena como una alarma, aunque el móvil esté en silencio.',
};
const grupoSonido = ref<HTMLElement | null>(null);
const probando = ref(false);
const volumenCero = ref(false);
let tProbando: ReturnType<typeof setTimeout> | null = null;

const elegirSonido = (s: SonidoDescanso) => { volumenCero.value = false; rest.setSonido(s); };
// Una sola parada de tabulador; las flechas mueven la selección (patrón radiogroup)
const onTeclaSonido = (e: KeyboardEvent) => {
  const nuevo = sonidoPorTecla(rest.sonido.value, e.key);
  if (!nuevo) return;
  e.preventDefault();
  elegirSonido(nuevo);
  grupoSonido.value?.querySelector<HTMLElement>(`[data-s="${nuevo}"]`)?.focus();
};
const probarSonido = async () => {
  if (probando.value) return;
  probando.value = true;
  volumenCero.value = false;
  try {
    volumenCero.value = (await avisoDescanso.probarSonido(rest.sonido.value)).volumenCero;
  } catch { /* sin plugin: no hay nada que probar */ }
  // Mientras suena (como máximo lo que dura la prueba nativa) no se encadenan otras
  tProbando = setTimeout(() => { probando.value = false; tProbando = null; }, DURACION_PRUEBA_MS);
};
onBeforeUnmount(() => { if (tProbando) clearTimeout(tProbando); });

onMounted(() => {
  rest.cargarDesdeServidor().then(() => {
    esPersonalizada.value = !DURACIONES_PRESET.includes(rest.duracionSeg.value);
    duracionPersonalizada.value = rest.duracionSeg.value;
  });
});
</script>

<template>
  <section class="panel tmp" aria-labelledby="tmp-h">
    <h2 id="tmp-h" class="panel-title">Temporizador de descanso</h2>

    <SwitchRow id="rest-on" label="Activar temporizador" :model-value="rest.habilitado.value"
      @update:model-value="rest.setHabilitado($event)" />

    <template v-if="rest.habilitado.value">
      <div class="tmp-readout">
        <span class="tmp-readout-label" id="tmp-dur-l">Duración por defecto</span>
        <SegDisplay class="tmp-seg" :value="mmss(rest.duracionSeg.value)" tone="red"
          :label="`Duración por defecto: ${mmss(rest.duracionSeg.value)}`" />
      </div>

      <div class="tmp-presets" role="radiogroup" aria-labelledby="tmp-dur-l">
        <button v-for="d in DURACIONES_PRESET" :key="d" type="button" role="radio" class="tmp-preset"
          :aria-checked="valorSelector === String(d)" @click="elegir(String(d))">{{ mmss(d) }}</button>
        <button type="button" role="radio" class="tmp-preset" :aria-checked="valorSelector === 'custom'"
          @click="elegir('custom')">Otro</button>
      </div>

      <div v-if="esPersonalizada" class="form-group tmp-custom">
        <label for="rest-custom">Segundos ({{ DURACION_MIN_SEG }}-{{ DURACION_MAX_SEG }})</label>
        <input id="rest-custom" type="number" inputmode="numeric" class="input" :min="DURACION_MIN_SEG"
          :max="DURACION_MAX_SEG" :value="rest.duracionSeg.value" @change="onCambiarPersonalizada" />
      </div>

      <template v-if="esNativo">
        <div class="tmp-readout">
          <span class="tmp-readout-label" id="tmp-son-l">Sonido del aviso de fin</span>
        </div>
        <div ref="grupoSonido" class="tmp-presets tmp-sonidos" role="radiogroup" aria-labelledby="tmp-son-l"
          aria-describedby="tmp-son-d" @keydown="onTeclaSonido">
          <button v-for="s in SONIDOS_DESCANSO" :key="s" type="button" role="radio" class="tmp-preset" :data-s="s"
            :aria-checked="rest.sonido.value === s" :tabindex="rest.sonido.value === s ? 0 : -1"
            @click="elegirSonido(s)">{{ ETIQUETAS_SONIDO[s] }}</button>
        </div>
        <p id="tmp-son-d" class="tmp-aviso-texto">{{ DESCRIPCION_SONIDO[rest.sonido.value] }}</p>
        <!-- aria-disabled y no disabled: el botón conserva el foco (teclado, TalkBack) mientras suena -->
        <button type="button" class="btn btn-secondary tmp-probar" :aria-disabled="probando" @click="probarSonido">
          <span aria-live="polite">{{ probando ? 'Sonando…' : 'Probar' }}</span>
        </button>
        <p v-if="volumenCero" class="tmp-aviso-texto tmp-cero" role="status">
          {{ rest.sonido.value === 'notificacion' ? 'El volumen de notificaciones' : 'El volumen de alarma' }} está a cero: no se oirá. Súbelo con los botones de volumen.
        </p>
      </template>

      <SwitchRow id="rest-auto" label="Iniciar al completar una serie" :model-value="rest.autoIniciar.value"
        @update:model-value="rest.setAutoIniciar($event)" />
    </template>

    <div v-if="esNativo && rest.habilitado.value && !rest.notificacionesOk.value" class="tmp-aviso" role="status">
      <p class="tmp-aviso-texto">Avisos del descanso desactivados: el aviso de fin solo sonará con la app abierta.</p>
      <button type="button" class="btn btn-secondary" @click="rest.solicitarPermisosNativos()">Activar avisos</button>
    </div>

    <p v-if="rest.errorGuardado.value" class="tmp-error" role="alert">{{ rest.errorGuardado.value }}</p>
  </section>
</template>

<style scoped>
.panel-title {
  margin: 0 0 0.5rem; font-family: var(--font-display); font-size: 0.85rem; font-weight: 700;
  color: var(--n6); text-transform: uppercase; letter-spacing: 0.12em;
}
.tmp-readout {
  display: flex; align-items: center; justify-content: space-between; gap: 1rem;
  margin: 0.5rem 0 0.75rem; padding: 0.75rem 1rem; background: var(--well-bg);
  border: 1px solid var(--n3); border-radius: var(--radius-md); box-shadow: var(--well-shadow);
}
.tmp-readout-label { font-family: var(--font-display); font-size: 0.8rem; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--n6); }
/* Cifras dibujadas: no crecen con el texto del sistema */
.tmp-seg { font-size: min(2.25rem, 36px); }
.tmp-presets { display: flex; flex-wrap: wrap; margin-bottom: 0.75rem; border: 1px solid var(--n4); border-radius: var(--radius-md); overflow: hidden; background: var(--n2); }
.tmp-preset {
  flex: 1 0 3rem; min-height: var(--touch-min); padding: 0 0.25rem; background: transparent; color: var(--n7);
  border: 0; border-left: 1px solid var(--n4); cursor: pointer; font-family: var(--font-display);
  font-size: 1.05rem; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase;
}
.tmp-preset:first-child { border-left: 0; }
.tmp-preset[aria-checked='true'] { background: var(--led-amber); color: var(--on-amber); }
.tmp-preset:focus-visible { outline-offset: -2px; position: relative; }
.tmp-custom { margin-bottom: 0.5rem; }
.tmp-sonidos { margin-bottom: 0.5rem; }
.tmp-sonidos .tmp-preset { flex: 1 1 0; font-size: 0.9rem; line-height: 1.15; padding: 0.4rem 0.35rem; }
.tmp-probar { width: 100%; margin: 0.5rem 0 0.75rem; }
.tmp-probar[aria-disabled='true'] { opacity: 0.6; cursor: default; }
.tmp-cero { margin: 0 0 0.75rem; color: var(--led-red); }
@media (min-width: 768px) { .tmp-probar { width: auto; } }
.tmp-aviso { display: flex; flex-direction: column; align-items: flex-start; gap: 0.5rem; margin: 0.75rem 0 0; }
.tmp-aviso-texto { margin: 0; font-size: 0.875rem; color: var(--n7); }
.tmp-error { margin: 0.5rem 0 0; font-size: 0.875rem; color: var(--led-red); }
</style>
