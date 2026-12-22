<script setup lang="ts">
// Confirmación de «Borrar plan». Los entrenos y las series no se tocan.
import { nextTick, ref, useId, watch } from 'vue';
import BottomSheet from '../BottomSheet.vue';
import { TEXTO_NECESITA_CONEXION } from '../../offline/glue';

const props = defineProps<{ open: boolean; nombre: string; ocupado: boolean; sinRed: boolean; fallo: string }>();
const emit = defineEmits<{ (e: 'close'): void; (e: 'borrar'): void }>();
const idTexto = `borrar-plan-${useId()}`;
const error = ref<HTMLElement | null>(null);
// El botón pulsado se desactiva mientras borra y pierde el foco: si falla, el foco va al mensaje
watch(() => props.fallo, async (v) => { if (v) { await nextTick(); error.value?.focus(); } }, { flush: 'post' });
const cerrar = () => { if (!props.ocupado) emit('close'); };
</script>

<template>
  <BottomSheet :open="open" title="¿Borrar el plan?" @close="cerrar">
    <p :id="idTexto" class="texto">Se quita «{{ nombre }}» y no podrás recuperarlo. Tus entrenos y series se conservan.</p>
    <p v-if="sinRed" class="nota" role="status">{{ TEXTO_NECESITA_CONEXION }} para borrar el plan.</p>
    <p v-if="fallo" ref="error" class="fallo" role="alert" tabindex="-1">{{ fallo }}</p>
    <div class="botones">
      <button type="button" class="btn btn-danger" :aria-describedby="idTexto" :disabled="ocupado || sinRed" @click="emit('borrar')">{{ ocupado ? 'Borrando…' : 'Borrar plan' }}</button>
      <button type="button" class="btn btn-secondary" :disabled="ocupado" @click="cerrar">Cancelar</button>
    </div>
  </BottomSheet>
</template>

<style scoped>
.texto { margin: 0; color: var(--n8); line-height: 1.45; overflow-wrap: anywhere; }
.nota { margin: 0.75rem 0 0; font-size: 0.9rem; color: var(--n7); }
.fallo { margin: 0.75rem 0 0; color: var(--led-red); outline: none; }
.botones { display: flex; flex-direction: column; gap: 0.6rem; margin-top: 1.1rem; }
.botones .btn { width: 100%; min-height: var(--touch-min); }
.btn:focus-visible { outline: 2px solid var(--judge-white); outline-offset: 2px; }
</style>
