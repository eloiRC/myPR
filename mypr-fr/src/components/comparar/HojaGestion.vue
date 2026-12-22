<script setup lang="ts">
// Gestionar conexiones (§4.10): apodo propio, conexiones (marcas y «Dejar de comparar» con confirmación), códigos abiertos, invitar y usar un código.
import { computed, nextTick, ref, useId, watch } from 'vue';
import BottomSheet from '../BottomSheet.vue';
import { useComparar, errorDeAccion } from '../../composables/useComparar';
import { errorApodo, limpiarApodo, textoCaducidad } from '../../utils/comparar';

const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{ (e: 'close'): void; (e: 'invitar'): void; (e: 'codigo'): void }>();
const cmp = useComparar();
const id = useId();

const apodo = ref('');
const intento = ref(false);
const guardado = ref(false);
const ocupado = ref(false);
const fallo = ref('');
const confirmando = ref<string | null>(null);
/** Conexión a la que se refiere el último error (se enseña junto a ella, no arriba de la hoja) */
const falloEn = ref<string | null>(null);

watch(() => props.open, (a) => {
  if (!a) return;
  apodo.value = cmp.estado.value?.apodo ?? ''; intento.value = false; guardado.value = false; fallo.value = ''; confirmando.value = null; ocupado.value = false;
});

const conexiones = computed(() => (cmp.estado.value?.relaciones ?? []).filter((r) => r.estado !== 'invitada'));
const abiertos = computed(() => (cmp.estado.value?.relaciones ?? []).filter((r) => r.estado === 'invitada'));
const errorCampo = computed(() => (intento.value ? errorApodo(apodo.value) : null));
const nombre = (apodoOtro: string | null) => apodoOtro ?? 'La otra persona';
const estadoTexto = (e: string, rol: string) => (e === 'activa' ? 'Comparando' : rol === 'invita' ? 'Espera tu confirmación' : 'Espera su confirmación');

const accion = async (f: () => Promise<unknown>, en: string | null = null) => {
  if (ocupado.value) return false;
  ocupado.value = true; fallo.value = ''; falloEn.value = null;
  try { await f(); return true; } catch (e) { fallo.value = errorDeAccion(e, 'relacion').mensaje; falloEn.value = en; return false; } finally { ocupado.value = false; }
};
// Si el cambio falla, la casilla vuelve a lo que de verdad está guardado: nunca debe mentir sobre lo que se comparte
const alCambiarMarcas = async (r: { id: string; misMarcas: boolean }, input: HTMLInputElement) => {
  const ok = await accion(() => cmp.cambiarMarcas(r.id, input.checked), r.id);
  if (!ok) input.checked = r.misMarcas;
};
const pedirConfirmar = async (rid: string) => { confirmando.value = rid; await nextTick(); document.getElementById(`${id}-conf-${rid}`)?.focus(); };
const cancelarConfirmar = async (rid: string) => { confirmando.value = null; await nextTick(); document.getElementById(`${id}-dejar-${rid}`)?.focus(); };
const guardar = async () => {
  intento.value = true; guardado.value = false;
  if (errorApodo(apodo.value)) { document.getElementById(`${id}-apodo`)?.focus(); return; }
  if (await accion(() => cmp.guardarApodo(limpiarApodo(apodo.value)))) guardado.value = true;
};
const dejar = async (rid: string) => { if (await accion(() => cmp.terminar(rid), rid)) confirmando.value = null; };
</script>

<template>
  <BottomSheet :open="open" title="Conexiones" @close="emit('close')">
    <form novalidate @submit.prevent="guardar">
      <label class="cmp-campo" :for="`${id}-apodo`" style="margin-top: 0">
        <span>Tu apodo</span>
        <input :id="`${id}-apodo`" v-model="apodo" type="text" maxlength="40" autocomplete="off" :aria-invalid="errorCampo ? 'true' : undefined" :aria-describedby="`${id}-msg`" />
      </label>
      <p :id="`${id}-msg`" class="cmp-nota" :class="{ 'cmp-error': errorCampo }" :role="errorCampo ? 'alert' : undefined">{{ errorCampo || 'Es lo único que ven de tu cuenta.' }}</p>
      <div class="cmp-fila-botones"><button type="submit" class="cmp-btn suave" :disabled="ocupado">Guardar apodo</button></div>
      <p v-if="guardado" class="cmp-nota" role="status">Apodo guardado.</p>
    </form>
    <p v-if="fallo && !falloEn" class="cmp-error" role="alert">{{ fallo }}</p>

    <h3 class="cmp-titulo sec">Personas</h3>
    <p v-if="conexiones.length === 0" class="cmp-nota">Aún no hay nadie conectado.</p>
    <ul v-else class="lista">
      <li v-for="r in conexiones" :key="r.id" class="conexion">
        <p class="quien">{{ nombre(r.apodo) }} <span class="est">{{ estadoTexto(r.estado, r.rol) }}</span></p>
        <label v-if="r.estado === 'activa'" class="cmp-casilla">
          <input type="checkbox" :checked="r.misMarcas" :disabled="ocupado" @change="alCambiarMarcas(r, $event.target as HTMLInputElement)" />
          <span>Compartir mis marcas<small>{{ r.misMarcas ? (r.marcasActivas ? 'Las dos partes las comparten.' : 'Solo se verán cuando la otra persona también las comparta.') : 'Ahora no se comparten.' }}</small></span>
        </label>
        <p v-if="fallo && falloEn === r.id" class="cmp-error" role="alert">{{ fallo }}</p>
        <template v-if="confirmando === r.id">
          <p :id="`${id}-conf-${r.id}`" tabindex="-1" class="cmp-texto conf">{{ nombre(r.apodo) }} y tú dejaréis de ver vuestros datos ahora mismo.</p>
          <div class="cmp-fila-botones">
            <button type="button" class="cmp-btn peligro" :disabled="ocupado" @click="dejar(r.id)">Sí, dejar de comparar</button>
            <button type="button" class="cmp-btn suave" @click="cancelarConfirmar(r.id)">Cancelar</button>
          </div>
        </template>
        <div v-else class="cmp-fila-botones">
          <button type="button" class="cmp-btn peligro" :disabled="ocupado" :id="`${id}-dejar-${r.id}`" @click="pedirConfirmar(r.id)">{{ r.estado === 'activa' ? 'Dejar de comparar' : r.rol === 'invita' ? 'Rechazar' : 'Retirar' }}</button>
        </div>
      </li>
    </ul>

    <h3 class="cmp-titulo sec">Códigos abiertos</h3>
    <p v-if="abiertos.length === 0" class="cmp-nota">No tienes códigos abiertos.</p>
    <ul v-else class="lista">
      <li v-for="r in abiertos" :key="r.id" class="conexion">
        <p class="quien">Código sin usar <span v-if="r.caducaEn" class="est">Caduca el {{ textoCaducidad(r.caducaEn) }}</span></p>
        <div class="cmp-fila-botones"><button type="button" class="cmp-btn peligro" :disabled="ocupado" @click="accion(() => cmp.terminar(r.id), r.id)">Anular</button></div>
      </li>
    </ul>

    <div class="cmp-fila-botones sec">
      <button type="button" class="cmp-btn principal" @click="emit('invitar')">Invitar</button>
      <button type="button" class="cmp-btn suave" @click="emit('codigo')">Tengo un código</button>
    </div>
  </BottomSheet>
</template>

<style scoped>
.sec { margin-top: 1.4rem; }
.lista { margin: 0; padding: 0; list-style: none; }
.conexion { margin-top: 0.6rem; padding: 0.8rem 0.9rem; background: var(--n2); border: 1px solid var(--n3); border-radius: var(--radius-md); }
.quien { margin: 0; font-size: 1.05rem; font-weight: 700; color: var(--n8); overflow-wrap: anywhere; }
.conf { outline: none; }
.est { display: block; font-size: 0.85rem; font-weight: 400; color: var(--n6); }
</style>
