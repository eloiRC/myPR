<script setup lang="ts">
import { ref } from 'vue';
import { haptico, INTENSIDADES, type Intensidad } from '../../native/haptico';

// Ajuste local de este dispositivo (no va al servidor): intensidad de la vibración de la app.
// Se muestra si el APK o el navegador pueden vibrar; si no, no hay nada que ajustar.
const ETIQUETAS: Record<Intensidad, string> = { apagado: 'Desactivada', suave: 'Suave', normal: 'Normal', fuerte: 'Fuerte' };
const DESCRIPCION: Record<Intensidad, string> = {
  apagado: 'La app no vibra.',
  suave: 'Toques ligeros.',
  normal: 'Equilibrada.',
  fuerte: 'Pulsos marcados.',
};

const grupo = ref<HTMLElement | null>(null);

const elegir = (i: Intensidad) => haptico.setIntensidad(i);

// Lista de opciones con una sola parada de tabulador; las flechas mueven la selección (patrón radiogroup)
const onTecla = (e: KeyboardEvent) => {
  const k = e.key;
  const paso = k === 'ArrowRight' || k === 'ArrowDown' ? 1 : k === 'ArrowLeft' || k === 'ArrowUp' ? -1 : 0;
  if (!paso) return;
  e.preventDefault();
  const n = INTENSIDADES.length;
  const nueva = INTENSIDADES[(INTENSIDADES.indexOf(haptico.intensidad.value) + paso + n) % n];
  elegir(nueva);
  grupo.value?.querySelector<HTMLElement>(`[data-i="${nueva}"]`)?.focus();
};

const probar = () => { void haptico.probar(); };
</script>

<template>
  <section v-if="haptico.soportado" class="panel vib" aria-labelledby="vib-h">
    <h2 id="vib-h" class="panel-title">Vibración</h2>

    <div ref="grupo" class="vib-opciones" role="radiogroup" aria-labelledby="vib-h" aria-describedby="vib-desc" @keydown="onTecla">
      <button v-for="i in INTENSIDADES" :key="i" type="button" role="radio" class="vib-op" :data-i="i"
        :aria-checked="haptico.intensidad.value === i" :tabindex="haptico.intensidad.value === i ? 0 : -1"
        @click="elegir(i)">{{ ETIQUETAS[i] }}</button>
    </div>
    <p id="vib-desc" class="vib-desc">
      {{ DESCRIPCION[haptico.intensidad.value] }}
      <template v-if="!haptico.nativo"> En el navegador solo cambia la duración de los pulsos.</template>
    </p>

    <button type="button" class="btn btn-secondary vib-probar" :disabled="haptico.intensidad.value === 'apagado' || haptico.probando.value"
      @click="probar">
      {{ haptico.probando.value ? 'Probando…' : 'Probar' }}
    </button>
    <p v-if="haptico.nativo" class="vib-nota">El aviso del entrenador en segundo plano puede no llegar; al volver a la app verás la respuesta.</p>
    <p v-if="haptico.nativo" class="vib-nota">Errores, ticks y deshacer usan la vibración del sistema; la intensidad afecta a hecha, récord y borrado.</p>
    <p class="vib-nota">Toca, hecha, récord, borrar, error y fin del descanso, uno tras otro.</p>
  </section>
</template>

<style scoped>
.panel-title {
  margin: 0 0 0.5rem; font-family: var(--font-display); font-size: 0.85rem; font-weight: 700;
  color: var(--n6); text-transform: uppercase; letter-spacing: 0.12em;
}
.vib-opciones { display: flex; flex-wrap: wrap; margin-bottom: 0.5rem; border: 1px solid var(--n4); border-radius: var(--radius-md); overflow: hidden; background: var(--n2); }
.vib-op {
  flex: 1 0 5rem; min-height: var(--touch-min); padding: 0 0.25rem; background: transparent; color: var(--n7);
  border: 0; border-left: 1px solid var(--n4); cursor: pointer; font-family: var(--font-display);
  font-size: 1.05rem; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase;
}
.vib-op:first-child { border-left: 0; }
.vib-op[aria-checked='true'] { background: var(--led-amber); color: var(--on-amber); }
.vib-op:focus-visible { outline-offset: -2px; position: relative; }
.vib-desc { margin: 0 0 0.75rem; font-size: 0.875rem; color: var(--n7); }
.vib-probar { width: 100%; }
.vib-nota { margin: 0.5rem 0 0; font-size: 0.8rem; color: var(--n6); }
@media (min-width: 768px) { .vib-probar { width: auto; } }
</style>
