<script setup lang="ts">
import { computed } from 'vue';
import { haptico, INTENSIDADES, type Intensidad } from '../../native/haptico';

// Ajuste local de este dispositivo (no va al servidor): intensidad de la vibración de la app.
// Se muestra si el APK o el navegador pueden vibrar; si no, no hay nada que ajustar.
const ETIQUETAS: Record<Intensidad, string> = {
  apagado: 'Desactivada', suave: 'Suave', normal: 'Normal', fuerte: 'Fuerte', muyfuerte: 'Muy fuerte', maxima: 'Máxima',
};
const DESCRIPCION: Record<Intensidad, string> = {
  apagado: 'La app no vibra.',
  suave: 'Toques ligeros.',
  normal: 'Equilibrada.',
  fuerte: 'Pulsos marcados.',
  muyfuerte: 'Más fuerza y pulsos algo más largos.',
  maxima: 'Todo a tope: pulsos largos y a máxima potencia.',
};

const MAX = INTENSIDADES.length - 1;
const pos = computed(() => Math.max(0, INTENSIDADES.indexOf(haptico.intensidad.value)));
const etiqueta = computed(() => ETIQUETAS[haptico.intensidad.value]);

// Mientras se arrastra solo cambia el valor (sin vibrar: sonaría el nivel del paso anterior y marearía);
// al soltar (change; con teclado, en cada pulsación) se reproduce «hecha» para sentir el nivel elegido. «Desactivada» no vibra.
const alMover = (e: Event) => {
  const n = Number((e.target as HTMLInputElement).value);
  haptico.setIntensidad(INTENSIDADES[Math.min(MAX, Math.max(0, Number.isFinite(n) ? n : 0))]);
};
const alSoltar = () => { haptico.hecha(); };

const probar = () => { void haptico.probar(); };
</script>

<template>
  <section v-if="haptico.soportado" class="panel vib" aria-labelledby="vib-h">
    <div class="vib-cab">
      <h3 id="vib-h" class="panel-title">Vibración</h3>
      <span class="vib-nivel" aria-hidden="true">{{ etiqueta }}</span>
    </div>

    <div class="vib-fila">
      <div class="vib-slider" :style="{ '--frac': pos / MAX }">
        <input type="range" class="vib-rango" min="0" :max="MAX" step="1" :value="pos"
          aria-labelledby="vib-h" aria-describedby="vib-desc" :aria-valuetext="etiqueta"
          @input="alMover" @change="alSoltar" />
        <div class="vib-marcas" aria-hidden="true"><span v-for="(_, k) in INTENSIDADES" :key="k" class="vib-marca" :class="{ activa: k <= pos }"></span></div>
      </div>
      <button type="button" class="btn btn-secondary vib-probar" :disabled="haptico.intensidad.value === 'apagado' || haptico.probando.value"
        @click="probar">
        {{ haptico.probando.value ? 'Probando…' : 'Probar' }}
      </button>
    </div>
    <p id="vib-desc" class="vib-desc">
      {{ DESCRIPCION[haptico.intensidad.value] }}
      <template v-if="!haptico.nativo"> En el navegador solo cambia la duración de los pulsos.</template>
    </p>

    <details class="vib-mas">
      <summary>Más información</summary>
      <p class="vib-nota">«Probar» reproduce toca, hecha, récord, borrar, error y fin del descanso, uno tras otro.</p>
      <p v-if="haptico.nativo" class="vib-nota">El aviso del entrenador en segundo plano puede no llegar; al volver a la app verás la respuesta.</p>
      <p v-if="haptico.nativo" class="vib-nota">Hasta «Fuerte», errores, ticks y deshacer usan la vibración del sistema y no cambian con la intensidad; en «Muy fuerte» y «Máxima» usan la vibración propia de la app, también más intensa. El aviso de fin de descanso en segundo plano solo se apaga con «Desactivada».</p>
    </details>
  </section>
</template>

<style scoped>
.panel-title {
  margin: 0 0 0.5rem; font-family: var(--font-display); font-size: 0.85rem; font-weight: 700;
  color: var(--n6); text-transform: uppercase; letter-spacing: 0.12em;
}
.vib-cab { display: flex; align-items: baseline; justify-content: space-between; gap: 0.75rem; }
.vib-cab .panel-title { margin: 0; }
.vib-nivel { font-family: var(--font-display); font-size: 1.1rem; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--led-amber); }
.vib-fila { display: flex; align-items: center; gap: 0.75rem; }
.vib-slider { --pulgar: 28px; --pista: 10px; position: relative; flex: 1; min-width: 0; }
.vib-rango {
  display: block; width: 100%; height: var(--touch-min); min-height: 44px; margin: 0; padding: 0; background: transparent; cursor: pointer;
  appearance: none; -webkit-appearance: none; touch-action: pan-y;
}
.vib-rango::-webkit-slider-runnable-track {
  height: var(--pista); border-radius: var(--pista); border: 1px solid var(--n4);
  background: linear-gradient(to right, var(--led-amber) calc(var(--pulgar) / 2 + (100% - var(--pulgar)) * var(--frac)), var(--n2) 0);
}
.vib-rango::-webkit-slider-thumb {
  -webkit-appearance: none; appearance: none; box-sizing: border-box; width: var(--pulgar); height: var(--pulgar); border-radius: 50%;
  margin-top: calc((var(--pista) - var(--pulgar)) / 2 - 1px); background: var(--led-amber); border: 3px solid var(--n7);
}
.vib-rango::-moz-range-track { height: var(--pista); border-radius: var(--pista); border: 1px solid var(--n4); background: var(--n2); }
.vib-rango::-moz-range-progress { height: var(--pista); border-radius: var(--pista); background: var(--led-amber); }
.vib-rango::-moz-range-thumb { box-sizing: border-box; width: var(--pulgar); height: var(--pulgar); border-radius: 50%; background: var(--led-amber); border: 3px solid var(--n7); }
.vib-rango:focus-visible { outline: none; }
.vib-rango:focus-visible::-webkit-slider-thumb { outline: 2px solid var(--n7); outline-offset: 3px; }
.vib-rango:focus-visible::-moz-range-thumb { outline: 2px solid var(--n7); outline-offset: 3px; }
.vib-marcas { display: flex; justify-content: space-between; margin: -0.35rem calc(var(--pulgar) / 2 - 1px) 0; pointer-events: none; }
.vib-marca { width: 2px; height: 0.5rem; background: var(--n4); }
.vib-marca.activa { background: var(--led-amber); }
.vib-probar { flex-shrink: 0; min-height: var(--touch-min); }
.vib-desc { margin: 0.25rem 0 0; font-size: 0.8rem; color: var(--n7); }
.vib-mas summary { display: flex; align-items: center; min-height: var(--touch-min); font-size: 0.8rem; color: var(--n6); cursor: pointer; }
.vib-mas summary:focus-visible { outline: 2px solid var(--judge-white); outline-offset: 1px; }
.vib-nota { margin: 0 0 0.5rem; font-size: 0.8rem; color: var(--n6); }
</style>
