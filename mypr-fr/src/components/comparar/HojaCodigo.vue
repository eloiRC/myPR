<script setup lang="ts">
// «Tengo un código» (§4.3): escribir el código → ver quién invita y qué se comparte → apodo y marcas → aceptar → «Falta que X confirme».
import { computed, nextTick, ref, useId, watch } from 'vue';
import BottomSheet from '../BottomSheet.vue';
import ListaCompartido from './ListaCompartido.vue';
import { useComparar, errorDeAccion } from '../../composables/useComparar';
import { codigoValido, errorApodo, formatearCodigo, limpiarApodo, normalizarCodigo } from '../../utils/comparar';

const props = defineProps<{ open: boolean; apodo: string | null }>();
const emit = defineEmits<{ (e: 'close'): void }>();
const cmp = useComparar();
const id = useId();

type Paso = 'codigo' | 'datos' | 'hecho';
const paso = ref<Paso>('codigo');
const codigo = ref('');
const invitador = ref('');
const apodo = ref('');
const marcas = ref(true);
const intento = ref(false);
const ocupado = ref(false);
const fallo = ref('');

watch(() => props.open, (a) => {
  if (!a) return;
  paso.value = 'codigo'; codigo.value = ''; invitador.value = ''; apodo.value = props.apodo ?? ''; marcas.value = true;
  intento.value = false; ocupado.value = false; fallo.value = '';
});

const errorCodigo = computed(() => (intento.value && !codigoValido(codigo.value) ? 'El código tiene 10 letras y números, por ejemplo K7QM-3XRT-9P.' : ''));
const errorCampoApodo = computed(() => (intento.value ? errorApodo(apodo.value) : null));
const alEscribir = () => { codigo.value = formatearCodigo(codigo.value); fallo.value = ''; };

const continuar = async () => {
  if (ocupado.value) return;
  intento.value = true;
  if (!codigoValido(codigo.value)) { document.getElementById(`${id}-codigo`)?.focus(); return; }
  ocupado.value = true; fallo.value = '';
  try {
    const r = await cmp.probarCodigo(normalizarCodigo(codigo.value));
    invitador.value = r.apodo; paso.value = 'datos'; intento.value = false;
    await nextTick();
    document.getElementById(`${id}-apodo`)?.focus();
  } catch (e) { fallo.value = errorDeAccion(e).mensaje; } finally { ocupado.value = false; }
};
const aceptar = async () => {
  if (ocupado.value) return;
  intento.value = true;
  if (errorApodo(apodo.value)) { document.getElementById(`${id}-apodo`)?.focus(); return; }
  ocupado.value = true; fallo.value = '';
  try {
    await cmp.aceptar(normalizarCodigo(codigo.value), limpiarApodo(apodo.value), marcas.value); paso.value = 'hecho';
    await nextTick();
    document.getElementById(`${id}-hecho`)?.focus();
  }
  catch (e) { fallo.value = errorDeAccion(e).mensaje; } finally { ocupado.value = false; }
};
</script>

<template>
  <BottomSheet :open="open" :title="paso === 'hecho' ? 'Código aceptado' : 'Tengo un código'" @close="emit('close')">
    <form v-if="paso === 'codigo'" novalidate @submit.prevent="continuar">
      <label class="cmp-campo cmp-codigo-campo" :for="`${id}-codigo`">
        <span>Código</span>
        <input :id="`${id}-codigo`" v-model="codigo" type="text" inputmode="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="14" placeholder="XXXX-XXXX-XX" :aria-invalid="errorCodigo || fallo ? 'true' : undefined" :aria-describedby="`${id}-msg`" @input="alEscribir" />
      </label>
      <p :id="`${id}-msg`" class="cmp-nota" :class="{ 'cmp-error': errorCodigo || fallo }" :role="errorCodigo || fallo ? 'alert' : undefined">{{ errorCodigo || fallo || 'Puedes escribirlo en minúsculas, con espacios o con guiones.' }}</p>
      <div class="cmp-columna-botones"><button type="submit" class="cmp-btn principal ancho" :disabled="ocupado">{{ ocupado ? 'Comprobando…' : 'Continuar' }}</button></div>
    </form>

    <form v-else-if="paso === 'datos'" novalidate @submit.prevent="aceptar">
      <p class="cmp-grande">{{ invitador }} te invita a comparar</p>
      <ListaCompartido />
      <label class="cmp-campo" :for="`${id}-apodo`">
        <span>Tu apodo</span>
        <input :id="`${id}-apodo`" v-model="apodo" type="text" maxlength="40" autocomplete="off" :aria-invalid="errorCampoApodo ? 'true' : undefined" :aria-describedby="`${id}-ayuda`" />
      </label>
      <p :id="`${id}-ayuda`" class="cmp-nota" :class="{ 'cmp-error': errorCampoApodo }" :role="errorCampoApodo ? 'alert' : undefined">{{ errorCampoApodo || `Es lo único que verá ${invitador} de tu cuenta. De 2 a 20 caracteres.` }}</p>
      <label class="cmp-casilla"><input v-model="marcas" type="checkbox" /><span>Compartir mis marcas en ejercicios comunes<small>Puedes desactivarlo cuando quieras.</small></span></label>
      <p v-if="fallo" class="cmp-error" role="alert">{{ fallo }}</p>
      <div class="cmp-columna-botones">
        <button type="submit" class="cmp-btn principal ancho" :disabled="ocupado">{{ ocupado ? 'Aceptando…' : 'Aceptar' }}</button>
        <button type="button" class="cmp-btn suave ancho" @click="emit('close')">Cancelar</button>
      </div>
    </form>

    <div v-else>
      <p :id="`${id}-hecho`" class="cmp-grande" tabindex="-1" style="outline: none">Falta que {{ invitador }} confirme</p>
      <p class="cmp-texto">Te aparecerá en Comparar cuando lo haga. Hasta entonces nadie ve datos de nadie.</p>
      <div class="cmp-columna-botones"><button type="button" class="cmp-btn principal ancho" @click="emit('close')">Entendido</button></div>
    </div>
  </BottomSheet>
</template>
