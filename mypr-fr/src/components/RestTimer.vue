<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted, nextTick } from 'vue';
import { SkipForward } from 'lucide-vue-next';
import SegDisplay from './SegDisplay.vue';
import {
  useRestTimer, restanteMs, progresoEstado, estaPausado, pausarEstado,
  reanudarEstado, ajustarEstado, formatearMmSs, PASO_AJUSTE_SEG, avisoNativoActivo,
} from '../composables/useRestTimer';
import { haptico } from '../native/haptico';

const { habilitado, estado, ciclo, iniciar, cerrar, ocultarTrasFin } = useRestTimer();

const ahora = ref(Date.now());
const terminado = ref(false);
const anuncio = ref('');
let intervalo: ReturnType<typeof setInterval> | null = null;
let tOcultar: ReturnType<typeof setTimeout> | null = null;
let audioCtx: AudioContext | null = null;

const restante = computed(() => (estado.value ? restanteMs(estado.value, ahora.value) : 0));
const pausado = computed(() => (estado.value ? estaPausado(estado.value) : false));
const progreso = computed(() => (estado.value ? progresoEstado(estado.value, ahora.value) : 0));
const texto = computed(() => formatearMmSs(restante.value));
const visible = computed(() => habilitado.value && estado.value !== null);
// La barra mide lo que queda del descanso: su longitud es la duración
const textoCelda = computed(() => (visible.value ? texto.value : '00:00'));
const tono = computed(() => (!visible.value || pausado.value ? 'muted' : 'amber') as 'muted' | 'amber');
const fraccionRestante = computed(() => (terminado.value ? 0 : 1 - progreso.value));

// iOS Safari solo deja sonar el audio web si el AudioContext se creó/reanudó dentro de un toque del usuario:
// al terminar el descanso ya no hay gesto, así que se desbloquea con el primer toque en la app.
const desbloquearAudio = () => {
  try {
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return;
    audioCtx = audioCtx ?? new Ctx();
    if (audioCtx.state === 'suspended') void audioCtx.resume();
    const buf = audioCtx.createBuffer(1, 1, 22050);
    const src = audioCtx.createBufferSource();
    src.buffer = buf;
    src.connect(audioCtx.destination);
    src.start(0);
  } catch {
    // Audio no disponible: se ignora
  }
};

const pitar = () => {
  try {
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return;
    audioCtx = audioCtx ?? new Ctx();
    const ctx = audioCtx as AudioContext;
    if (ctx.state === 'suspended') void ctx.resume();
    const t0 = ctx.currentTime;
    [0, 0.25].forEach((off) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, t0 + off);
      gain.gain.exponentialRampToValueAtTime(0.25, t0 + off + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + off + 0.18);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t0 + off);
      osc.stop(t0 + off + 0.2);
    });
  } catch {
    // Audio no disponible o bloqueado: se ignora
  }
};

const finalizar = () => {
  if (terminado.value) return;
  terminado.value = true;
  anuncio.value = '¡A por la siguiente serie!';
  // En el APK avisa la notificación nativa (sonido y vibración) si está viva y con permiso; si no
  // (web, notificaciones denegadas o plugin caído) suena el pitido y la vibración de la web
  if (!avisoNativoActivo()) {
    haptico.finDescanso();
    pitar();
  }
  // Autocierre de la UI: no es un cierre del descanso, no debe cancelar la alarma ni el aviso nativo
  tOcultar = setTimeout(() => ocultarTrasFin(), 4000);
};

const tick = () => {
  ahora.value = Date.now();
  if (estado.value && !terminado.value && !pausado.value && restante.value <= 0) finalizar();
};

const parar = () => {
  if (intervalo) { clearInterval(intervalo); intervalo = null; }
};
const arrancar = () => {
  parar();
  intervalo = setInterval(tick, 250);
};

// Inicio o reinicio: se limpia el estado de "terminado"
watch(ciclo, () => {
  if (tOcultar) { clearTimeout(tOcultar); tOcultar = null; }
  terminado.value = false;
  anuncio.value = '';
  tick();
});

// Intervalo solo mientras hay temporizador
watch(estado, (e) => {
  if (!e) {
    parar();
    if (tOcultar) { clearTimeout(tOcultar); tOcultar = null; }
    terminado.value = false;
    anuncio.value = '';
    return;
  }
  if (!intervalo) arrancar();
  tick();
});

// Recalcula al volver a la pestaña: el cálculo se basa en el timestamp objetivo
const onVisibilidad = () => { if (!document.hidden) tick(); };

onMounted(() => {
  document.addEventListener('visibilitychange', onVisibilidad);
  document.addEventListener('pointerdown', desbloquearAudio, { passive: true });
  document.addEventListener('touchend', desbloquearAudio, { passive: true });
  if (estado.value) { arrancar(); tick(); }
});
onUnmounted(() => {
  document.removeEventListener('visibilitychange', onVisibilidad);
  document.removeEventListener('pointerdown', desbloquearAudio);
  document.removeEventListener('touchend', desbloquearAudio);
  parar();
  if (tOcultar) clearTimeout(tOcultar);
  if (audioCtx) { void audioCtx.close().catch(() => {}); audioCtx = null; }
});

const ajustar = (seg: number) => {
  if (!estado.value || terminado.value) return;
  estado.value = ajustarEstado(estado.value, seg * 1000, Date.now());
  tick();
};
const pulsarCelda = () => {
  if (!visible.value) iniciar();
  else if (terminado.value) cerrar();
  else alternarPausa();
};
// Saltar el descanso: mismo cierre que antes (cancela alarma, aviso de fin y notificación; no suena el fin)
const saltar = async () => {
  if (!estado.value) return;
  cerrar();
  haptico.tick();
  // El watcher de `estado` borra el anuncio al quedar a null: se escribe después de que corra
  await nextTick();
  anuncio.value = 'Descanso saltado';
};
const alternarPausa = () => {
  if (!estado.value || terminado.value) return;
  const n = Date.now();
  estado.value = pausado.value ? reanudarEstado(estado.value, n) : pausarEstado(estado.value, n);
  tick();
};
</script>

<template>
  <!-- Región viva siempre presente: solo se anuncia el fin, no cada segundo -->
  <div class="sr-only" role="status" aria-live="polite" aria-atomic="true">{{ anuncio }}</div>

  <div
    v-if="habilitado"
    class="lectura"
    :class="{ viva: visible && !terminado && !pausado, done: terminado, paused: pausado }"
    role="group"
    aria-label="Temporizador de descanso"
  >
    <button
      type="button"
      class="principal"
      :aria-label="!visible ? 'Iniciar descanso' : terminado ? 'Cerrar descanso' : pausado ? `Descanso en pausa, quedan ${texto}. Reanudar` : `Descanso, quedan ${texto}. Pausar`"
      @click="pulsarCelda"
    >
      <span class="rotulo">{{ terminado ? 'A por la siguiente' : pausado ? 'Pausa' : 'Descanso' }}</span>
      <span class="valor"><SegDisplay :value="textoCelda" :tone="tono" aria-hidden="true" class="seg-valor" /></span>
    </button>
    <template v-if="visible && !terminado">
      <div class="ajustes">
        <button type="button" class="rest-btn" aria-label="Sumar 15 segundos" @click="ajustar(PASO_AJUSTE_SEG)">+15</button>
        <button type="button" class="rest-btn" aria-label="Restar 15 segundos" @click="ajustar(-PASO_AJUSTE_SEG)">−15</button>
      </div>
      <button type="button" class="saltar" aria-label="Saltar descanso" @click="saltar">
        <SkipForward :size="16" :stroke-width="2.5" aria-hidden="true" />
        <span class="saltar-texto" aria-hidden="true">Saltar</span>
      </button>
    </template>
    <span class="barra" aria-hidden="true"><span class="barra-fill" :style="{ transform: `scaleX(${visible ? fraccionRestante : 0})` }"></span></span>
  </div>
</template>

<style scoped>
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

/* Celda de la banda: misma caja hundida que SERIES, con los ajustes de ±15 s al costado */
.lectura {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  grid-template-rows: 1fr 4px;
  min-width: 0;
  container-type: inline-size;
  background: var(--n0);
  border: 1px solid var(--n3);
  border-radius: var(--radius-md);
  overflow: hidden;
}

.lectura.done { border-color: var(--led-amber); }
.principal {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.2rem;
  min-width: 0;
  padding: var(--rt-pad, 0.45rem 0.5rem 0.4rem 0.75rem);
  background: none;
  border: none;
  color: inherit;
  text-align: left;
  cursor: pointer;
}
.rotulo {
  font-family: var(--font-display);
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  line-height: 1;
  color: var(--n6);
  white-space: nowrap;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
}
.lectura.done .rotulo { color: var(--led-amber); }
.valor { display: flex; align-items: center; height: var(--rt-valor-h, 1.9rem); }
/* Las cifras son dibujos: no crecen con el texto del sistema (si no, el reloj no cabe a 150 %+) */
.seg-valor { font-size: min(var(--rt-seg, 1.9rem), 30px); }

/* +15 sobre −15, uno encima del otro */
.ajustes { display: flex; flex-direction: column; border-left: 1px solid var(--n3); }
.ajustes .rest-btn { flex: 1; min-width: 3rem; padding: 0 0.4rem; border-radius: 0; }
.ajustes .rest-btn + .rest-btn { border-top: 1px solid var(--n3); }
.rest-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: none;
  color: var(--n7);
  font-family: var(--font-display);
  font-size: 1.05rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
}
.rest-btn:hover { background: var(--n2); color: var(--n8); }

/* Saltar: tercera columna de la celda, a toda su altura (≥ 44 px táctiles); icono sobre texto */
.saltar {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.15rem;
  min-width: 44px;
  min-height: var(--touch-min, 44px);
  padding: 0 0.3rem;
  background: transparent;
  border: none;
  border-left: 1px solid var(--n3);
  color: var(--n7);
  cursor: pointer;
}
.saltar-texto {
  font-family: var(--font-display);
  font-size: 0.7rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  line-height: 1;
}
.saltar:hover { background: var(--n2); color: var(--n8); }
/* Celda estrecha (360 px o texto del sistema grande): solo el icono, para no invadir ±15 ni el reloj */
@container (max-width: 15rem) {
  .saltar-texto { display: none; }
  .saltar { min-width: 44px; padding: 0 0.2rem; }
}
.principal { overflow: hidden; }

.barra { grid-column: 1 / -1; display: block; background: var(--n2); }
.barra-fill { display: block; height: 100%; background: var(--n7); transform-origin: left center; transition: transform 0.25s linear; }
.lectura.paused .barra-fill { background: var(--n5); }
.lectura.done .barra-fill { background: var(--led-amber); }
</style>
