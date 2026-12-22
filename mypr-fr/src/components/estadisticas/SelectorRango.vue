<script setup lang="ts">
// Selector de rango compartido por Estadísticas (tono lima) y Comparar (tono tinta: el lima queda para «tú»).
// Presets + un sexto botón «Elegir fechas» que abre una hoja con dos <input type="date"> nativos.
import { ref, computed, watch, nextTick, useId } from 'vue';
import { CalendarRange } from 'lucide-vue-next';
import BottomSheet from '../BottomSheet.vue';
import { FECHA_MINIMA, fechaLocal, validarRangoManual, type AjusteRango, type OpcionRango } from '../../utils/rango';

interface Props {
  opciones: OpcionRango[];
  /** `valor` de la opción activa, o 'personalizado' */
  modelValue: string;
  tono?: 'lima' | 'tinta';
  etiqueta?: string;
  /** Fechas actuales si el rango es personalizado (rellenan la hoja) */
  personalizado?: { desde: string; hasta: string } | null;
  ajustar?: (desde: string, hasta: string) => AjusteRango | null;
  /** Hoy local; por defecto, el del dispositivo */
  hoy?: string;
  /** Último día elegible; por defecto, hoy */
  max?: string;
}
const props = withDefaults(defineProps<Props>(), { tono: 'lima', etiqueta: 'Rango de fechas', personalizado: null, ajustar: undefined, hoy: undefined, max: undefined });
const emit = defineEmits<{
  (e: 'update:modelValue', valor: string): void;
  (e: 'personalizar', rango: { desde: string; hasta: string }): void;
}>();

const idHoja = useId();
const abierta = ref(false);
const desde = ref('');
const hasta = ref('');
const intento = ref(false);
const hoyEfectivo = computed(() => props.hoy ?? fechaLocal());
const tope = computed(() => props.max ?? hoyEfectivo.value);

watch(abierta, (a) => {
  if (!a) return;
  intento.value = false;
  desde.value = props.personalizado?.desde ?? '';
  hasta.value = props.personalizado?.hasta ?? tope.value;
});

const validacion = computed(() => validarRangoManual(desde.value, hasta.value, tope.value));
const errorTexto = computed(() => (intento.value && !validacion.value.ok ? validacion.value.error ?? '' : ''));
// El campo con error es el que dice la validación (Desde o Hasta), no siempre Desde
const errorEn = (campo: 'desde' | 'hasta') => !!errorTexto.value && validacion.value.campo === campo;
const ajuste = computed(() => (validacion.value.ok && validacion.value.rango?.desde && props.ajustar ? props.ajustar(validacion.value.rango.desde, validacion.value.rango.hasta) : null));
const sinSemanas = computed(() => validacion.value.ok && !!props.ajustar && !ajuste.value);
const esPersonalizado = computed(() => props.modelValue === 'personalizado');

const aplicar = async () => {
  intento.value = true;
  const v = validacion.value;
  if (!v.ok || !v.rango || !v.rango.desde) {
    // El foco va al campo con error
    await nextTick();
    document.getElementById(`${idHoja}-${v.campo ?? 'desde'}`)?.focus();
    return;
  }
  if (props.ajustar) {
    const a = ajuste.value;
    if (!a) return;
    emit('personalizar', { desde: a.desde, hasta: a.hasta });
  } else {
    emit('personalizar', { desde: v.rango.desde, hasta: v.rango.hasta });
  }
  abierta.value = false;
};
</script>

<template>
  <!-- Una sola raíz: class, aria-busy y demás atributos del padre caen en el contenedor -->
  <div class="selector" :class="`tono-${tono}`">
    <div class="sel-grupo" role="group" :aria-label="etiqueta">
      <button
        v-for="o in opciones" :key="o.valor" type="button" class="sel-btn"
        :class="{ active: modelValue === o.valor }" :aria-pressed="modelValue === o.valor" :aria-label="o.nombre"
        @click="emit('update:modelValue', o.valor)"
      >{{ o.etiqueta }}</button>
      <button
        type="button" class="sel-btn sel-cal" :class="{ active: esPersonalizado }" :aria-pressed="esPersonalizado"
        aria-label="Elegir fechas" aria-haspopup="dialog" @click="abierta = true"
      ><CalendarRange :size="20" aria-hidden="true" /></button>
    </div>

    <BottomSheet :open="abierta" title="Elegir fechas" @close="abierta = false">
      <form class="hoja-fechas" :class="`tono-${tono}`" novalidate @submit.prevent="aplicar">
        <label class="campo" :for="`${idHoja}-desde`">
          <span>Desde</span>
          <input :id="`${idHoja}-desde`" v-model="desde" type="date" :min="FECHA_MINIMA" :max="tope" :aria-invalid="errorEn('desde') ? 'true' : undefined" :aria-describedby="errorEn('desde') ? `${idHoja}-error` : undefined" />
        </label>
        <label class="campo" :for="`${idHoja}-hasta`">
          <span>Hasta</span>
          <input :id="`${idHoja}-hasta`" v-model="hasta" type="date" :min="FECHA_MINIMA" :max="tope" :aria-invalid="errorEn('hasta') ? 'true' : undefined" :aria-describedby="errorEn('hasta') ? `${idHoja}-error` : undefined" />
        </label>
        <p v-if="errorTexto" :id="`${idHoja}-error`" class="error" role="alert">{{ errorTexto }}</p>
        <p v-if="ajuste" class="ajuste" role="status">{{ ajuste.texto }}</p>
        <p v-else-if="sinSemanas" class="error" role="status">Aún no hay una semana completa en esas fechas.</p>
        <div class="acciones">
          <button type="button" class="btn btn-secondary" @click="abierta = false">Cancelar</button>
          <button type="submit" class="btn btn-primary">Aplicar</button>
        </div>
      </form>
    </BottomSheet>
  </div>
</template>

<style scoped>
/* Mismo dibujo que el interruptor de período de Entrenos: carriles ranurados, la posición activa se enciende */
.sel-grupo {
  display: flex;
  flex-wrap: wrap;
  align-items: stretch;
  gap: 2px;
  padding: 3px;
  background: var(--well-bg);
  border: 1px solid var(--border-control);
  border-radius: var(--radius-md);
  box-shadow: var(--well-shadow);
}
.sel-btn {
  flex: 1 1 auto;
  min-width: max-content;
  min-height: var(--touch-min);
  padding: 0 0.25rem;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--n6);
  font-family: var(--font-display);
  font-size: 0.95rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  white-space: nowrap;
  cursor: pointer;
}
.sel-cal { flex: 0 0 var(--touch-min); min-width: var(--touch-min); display: grid; place-items: center; padding: 0; }
.sel-btn:hover:not(.active) { color: var(--n8); background: var(--n3); }
.sel-btn.active { background: var(--n3); box-shadow: var(--bevel); }
.tono-lima .sel-btn.active { border-color: var(--led-amber); color: var(--led-amber); }
.tono-tinta .sel-btn.active { border-color: var(--n8); color: var(--n8); }
.sel-btn:focus-visible { outline: 2px solid var(--judge-white); outline-offset: 1px; }
/* Con muy poco ancho o con el texto ampliado, los botones pasan a la línea siguiente en vez de solaparse */

.hoja-fechas { display: grid; gap: 0.85rem; padding: 0.25rem 0 0.75rem; }
.campo { display: grid; gap: 0.3rem; font-family: var(--font-display); font-size: 0.9rem; letter-spacing: 0.1em; text-transform: uppercase; color: var(--n7); }
.campo input {
  min-height: var(--touch-min);
  padding: 0 0.75rem;
  background: var(--n2);
  border: 1px solid var(--border-control);
  border-radius: var(--radius-md);
  color: var(--n8);
  font: inherit;
  letter-spacing: normal;
  text-transform: none;
  color-scheme: dark;
}
.campo input:focus-visible { outline: 2px solid var(--judge-white); outline-offset: 1px; }
.campo input[aria-invalid='true'] { border-color: var(--led-red); }
.error { margin: 0; color: var(--led-red); font-size: 0.9rem; }
.ajuste { margin: 0; color: var(--n7); font-size: 0.9rem; }
.acciones { display: flex; gap: 0.5rem; justify-content: flex-end; }
.acciones .btn { min-height: var(--touch-min); }
/* En Comparar el lima significa «tú»: la hoja usa tinta */
.hoja-fechas.tono-tinta .btn-primary { background: var(--n8); border-color: var(--n8); color: var(--n0); }
.hoja-fechas.tono-tinta .btn-primary:hover:not(:disabled) { background: var(--n7); border-color: var(--n7); }
.hoja-fechas.tono-tinta .btn:focus-visible, .hoja-fechas.tono-tinta .campo input:focus-visible { outline: 2px solid var(--judge-white); outline-offset: 2px; }
</style>
