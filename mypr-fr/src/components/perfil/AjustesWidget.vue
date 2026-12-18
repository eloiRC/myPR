<script setup lang="ts">
import { onMounted } from 'vue';
import { ajustesWidget } from '../../native/widget';
import SwitchRow from './SwitchRow.vue';

// Ajuste local de este dispositivo (SharedPreferences nativo, no va al servidor). Solo existe en el APK.
onMounted(() => { void ajustesWidget.sincronizar(); });
</script>

<template>
  <section v-if="ajustesWidget.nativo" class="panel wdg" aria-labelledby="wdg-h">
    <h2 id="wdg-h" class="panel-title">Widget del entreno</h2>
    <SwitchRow id="wdg-ocultar" label="Ocultar pesos en el widget"
      hint="Solo «Serie 24/25» y el botón Hecha, sin ejercicio ni pesos"
      :model-value="ajustesWidget.ocultarPesos.value" @update:model-value="ajustesWidget.setOcultarPesos($event)" />
    <p class="wdg-nota">
      Por defecto el widget enseña ejercicio y pesos. Si lo añades a la página de widgets de la pantalla de bloqueo, se ve
      sin desbloquear el móvil: activa este ajuste si no quieres que se vean.
    </p>
  </section>
</template>

<style scoped>
.panel-title {
  margin: 0 0 0.5rem; font-family: var(--font-display); font-size: 0.85rem; font-weight: 700;
  color: var(--n6); text-transform: uppercase; letter-spacing: 0.12em;
}
.wdg-nota { margin: 0.5rem 0 0; font-size: 0.8rem; color: var(--n6); }
</style>
