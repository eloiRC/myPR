<script setup lang="ts">
// Crear un código (§4.3): apodo + marcas opcionales → código con copiar, compartir y anular. El código se guarda solo como hash:
// al cerrar la hoja no se puede volver a ver.
import { computed, nextTick, ref, useId, watch } from 'vue';
import BottomSheet from '../BottomSheet.vue';
import ListaCompartido from './ListaCompartido.vue';
import { useComparar, errorDeAccion } from '../../composables/useComparar';
import { errorApodo, formatearCodigo, limpiarApodo, textoCaducidad } from '../../utils/comparar';

const props = defineProps<{ open: boolean; apodo: string | null }>();
const emit = defineEmits<{ (e: 'close'): void }>();
const cmp = useComparar();
const id = useId();

const apodo = ref('');
const marcas = ref(true);
const intento = ref(false);
const ocupado = ref(false);
const fallo = ref('');
const creado = ref<{ id: string; codigo: string; caducaEn: number | null } | null>(null);
const copiado = ref(false);
const puedeCompartir = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

watch(() => props.open, (a) => {
  if (!a) return;
  apodo.value = props.apodo ?? '';
  marcas.value = true; intento.value = false; fallo.value = ''; creado.value = null; copiado.value = false; ocupado.value = false;
});

const errorCampo = computed(() => (intento.value ? errorApodo(apodo.value) : null));
const textoCompartir = computed(() => (creado.value ? `Te invito a comparar nuestros entrenos en MyPR. Abre Comparar → «Tengo un código» y escribe: ${creado.value.codigo}${creado.value.caducaEn ? `. Caduca el ${textoCaducidad(creado.value.caducaEn)}.` : ''}` : ''));

const crear = async () => {
  if (ocupado.value) return;
  intento.value = true;
  if (errorApodo(apodo.value)) { document.getElementById(`${id}-apodo`)?.focus(); return; }
  ocupado.value = true; fallo.value = '';
  try {
    creado.value = await cmp.invitar(limpiarApodo(apodo.value), marcas.value);
    await nextTick();
    document.getElementById(`${id}-codigo`)?.focus(); // el foco pasa al código: el botón que se pulsó ya no existe
  }
  catch (e) { fallo.value = errorDeAccion(e).mensaje; }
  finally { ocupado.value = false; }
};
const copiar = async () => {
  try { await navigator.clipboard.writeText(creado.value!.codigo); copiado.value = true; } catch { fallo.value = 'No se pudo copiar. Selecciona el código y cópialo a mano.'; }
};
const compartir = async () => { try { await navigator.share({ text: textoCompartir.value }); } catch { /* cancelado */ } };
const anular = async () => {
  if (!creado.value || ocupado.value) return;
  ocupado.value = true;
  try { await cmp.terminar(creado.value.id); emit('close'); } catch (e) { fallo.value = errorDeAccion(e, 'relacion').mensaje; } finally { ocupado.value = false; }
};
</script>

<template>
  <BottomSheet :open="open" :title="creado ? 'Tu código' : 'Invitar a alguien'" @close="emit('close')">
    <div v-if="!creado">
      <form novalidate @submit.prevent="crear">
        <label class="cmp-campo" :for="`${id}-apodo`">
          <span>Tu apodo</span>
          <input :id="`${id}-apodo`" v-model="apodo" type="text" maxlength="40" autocomplete="off" :aria-invalid="errorCampo ? 'true' : undefined" :aria-describedby="`${id}-ayuda`" />
        </label>
        <p :id="`${id}-ayuda`" class="cmp-nota" :class="{ 'cmp-error': errorCampo }" :role="errorCampo ? 'alert' : undefined">{{ errorCampo || 'Es lo único que se verá de tu cuenta. De 2 a 20 caracteres.' }}</p>
        <ListaCompartido />
        <label class="cmp-casilla"><input v-model="marcas" type="checkbox" /><span>Compartir mis marcas en ejercicios comunes<small>Puedes desactivarlo cuando quieras.</small></span></label>
        <p v-if="fallo" class="cmp-error" role="alert">{{ fallo }}</p>
        <div class="cmp-columna-botones">
          <button type="submit" class="cmp-btn principal ancho" :disabled="ocupado">{{ ocupado ? 'Creando…' : 'Crear código' }}</button>
        </div>
      </form>
    </div>
    <div v-else>
      <p class="cmp-titulo">Díselo a la otra persona</p>
      <p :id="`${id}-codigo`" class="codigo" tabindex="-1" aria-label="Código">{{ formatearCodigo(creado.codigo) }}</p>
      <p v-if="creado.caducaEn" class="cmp-texto">Caduca el {{ textoCaducidad(creado.caducaEn) }}. Sirve para una sola persona.</p>
      <p class="cmp-nota">Al cerrar esta hoja no podrás volver a verlo. Si lo pierdes, anúlalo y crea otro.</p>
      <div class="cmp-fila-botones">
        <button type="button" class="cmp-btn principal" @click="copiar">{{ copiado ? 'Copiado' : 'Copiar' }}</button>
        <button v-if="puedeCompartir" type="button" class="cmp-btn suave" @click="compartir">Compartir</button>
        <button type="button" class="cmp-btn peligro" :disabled="ocupado" @click="anular">Anular</button>
      </div>
      <p v-if="copiado" class="cmp-nota" role="status">Código copiado.</p>
      <p v-if="fallo" class="cmp-error" role="alert">{{ fallo }}</p>
      <div class="cmp-columna-botones"><button type="button" class="cmp-btn suave ancho" @click="emit('close')">Hecho</button></div>
    </div>
  </BottomSheet>
</template>

<style scoped>
.codigo { margin: 0.4rem 0 0.6rem; padding: 0.9rem 0.5rem; text-align: center; font-family: ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace; font-size: clamp(1.4rem, 8vw, 2rem); font-weight: 700; letter-spacing: 0.1em; color: var(--n8); background: var(--n2); border: 1px solid var(--n4); border-radius: var(--radius-md); user-select: all; outline: none; overflow-wrap: anywhere; }
</style>
