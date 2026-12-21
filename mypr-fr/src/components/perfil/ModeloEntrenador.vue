<script setup lang="ts">
// Desplegables del modelo de IA del entrenador: uno para el chat y otro para crear el plan. El catálogo y la
// disponibilidad (clave del proveedor) los manda el servidor; cada cambio se guarda al elegir.
import { ref, computed, onMounted } from 'vue';
import { ChevronDown } from 'lucide-vue-next';
import { apiFetch } from '../../services/api';
import * as datos from '../../services/datos';
import { PLAN_AUTO, agruparModelos, resumenModelo, textoOpcion, type ModeloIa } from '../../utils/modelosIa';

const modelos = ref<ModeloIa[]>([]);
const elegido = ref('');
const elegidoPlan = ref(PLAN_AUTO);
const cargando = ref(true);
const guardando = ref<'' | 'chat' | 'plan'>('');
const error = ref('');
const falloCarga = ref(false);

const grupos = computed(() => agruparModelos(modelos.value));
const porId = (id: string) => modelos.value.find(m => m.id === id);
const detalleChat = computed(() => { const m = porId(elegido.value); return m ? resumenModelo(m) : ''; });
const detallePlan = computed(() => {
  const m = porId(elegidoPlan.value);
  return m
    ? `${resumenModelo(m)} · el plan se crea con razonamiento alto`
    : 'Si el chat usa un modelo DeepSeek, el plan se crea con DeepSeek V4 Pro y razonamiento alto; con otro modelo, se usa el del chat.';
});

const cargar = async () => {
  cargando.value = true;
  falloCarga.value = false;
  error.value = '';
  try {
    const r = await apiFetch<{ selected: string; selectedPlan?: string | null; models: ModeloIa[] }>('/api/getLlmModels', {});
    modelos.value = r.models;
    elegido.value = r.selected;
    elegidoPlan.value = r.selectedPlan ?? PLAN_AUTO;
  } catch (e: any) {
    falloCarga.value = true;
    error.value = e?.message || 'No se pudieron cargar los modelos.';
  } finally {
    cargando.value = false;
  }
};

const guardar = async (cual: 'chat' | 'plan', nuevo: string) => {
  const estado = cual === 'chat' ? elegido : elegidoPlan;
  const antes = estado.value;
  if (nuevo === antes || guardando.value) return;
  estado.value = nuevo;
  guardando.value = cual;
  error.value = '';
  try {
    await (cual === 'chat' ? datos.guardarModeloIa(nuevo) : datos.guardarModeloPlanIa(nuevo));
  } catch (e: any) {
    estado.value = antes;
    error.value = e?.message || 'No se pudo guardar el modelo.';
  } finally {
    guardando.value = '';
  }
};

const alCambiar = (cual: 'chat' | 'plan', ev: Event) => guardar(cual, (ev.target as HTMLSelectElement).value);

onMounted(cargar);
</script>

<template>
  <section class="panel modelo" aria-labelledby="modelo-h">
    <h2 id="modelo-h" class="panel-title">Modelo del entrenador</h2>
    <p class="modelo-desc">Elige qué IA responde en el chat y cuál crea el plan. Los precios son en dólares por millón de tokens (entrada / salida); la velocidad es la media medida aquí en tus conversaciones.</p>

    <p v-if="cargando" class="modelo-estado" role="status">Cargando…</p>
    <button v-else-if="falloCarga" type="button" class="reintentar" @click="cargar">Reintentar</button>
    <template v-else>
      <div class="campo">
        <label for="modelo-chat" class="etiqueta">Modelo del chat</label>
        <div class="selector">
          <select id="modelo-chat" :value="elegido" :aria-busy="guardando !== ''" aria-describedby="modelo-chat-d" @change="alCambiar('chat', $event)">
            <optgroup v-for="g in grupos" :key="g.group" :label="g.group">
              <option v-for="m in g.modelos" :key="m.id" :value="m.id" :disabled="!m.available && m.id !== elegido">{{ textoOpcion(m) }}</option>
            </optgroup>
          </select>
          <ChevronDown class="flecha" :size="18" aria-hidden="true" />
        </div>
        <p id="modelo-chat-d" class="detalle" aria-live="polite">{{ guardando === 'chat' ? 'Guardando…' : detalleChat }}</p>
      </div>

      <div class="campo">
        <label for="modelo-plan" class="etiqueta">Modelo para crear el plan</label>
        <div class="selector">
          <select id="modelo-plan" :value="elegidoPlan" :aria-busy="guardando !== ''" aria-describedby="modelo-plan-d" @change="alCambiar('plan', $event)">
            <option :value="PLAN_AUTO">Automático (recomendado)</option>
            <optgroup v-for="g in grupos" :key="g.group" :label="g.group">
              <option v-for="m in g.modelos" :key="m.id" :value="m.id" :disabled="!m.available && m.id !== elegidoPlan">{{ textoOpcion(m) }}</option>
            </optgroup>
          </select>
          <ChevronDown class="flecha" :size="18" aria-hidden="true" />
        </div>
        <p id="modelo-plan-d" class="detalle" aria-live="polite">{{ guardando === 'plan' ? 'Guardando…' : detallePlan }}</p>
      </div>
    </template>

    <p v-if="error" class="modelo-error" role="alert">{{ error }}</p>
  </section>
</template>

<style scoped>
.panel-title {
  margin: 0 0 0.5rem; font-family: var(--font-display); font-size: 0.85rem; font-weight: 700;
  color: var(--n6); text-transform: uppercase; letter-spacing: 0.12em;
}
.modelo-desc { margin: 0 0 0.75rem; color: var(--n7); font-size: 0.9rem; }
.modelo-estado { margin: 0; color: var(--n6); }
.campo { margin-bottom: 0.9rem; }
.etiqueta { display: block; margin-bottom: 0.3rem; font-family: var(--font-display); font-size: 0.95rem; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: var(--n8); }
.selector { position: relative; }
select {
  appearance: none; width: 100%; min-height: var(--touch-min); padding: 0.5rem 2.25rem 0.5rem 0.75rem;
  font: inherit; color: var(--n8); background: var(--n0); border: 1px solid var(--n3); border-radius: var(--radius-md); cursor: pointer;
}
select:hover:not(:disabled) { border-color: var(--n5); }
select:focus-visible { outline: 2px solid var(--led-amber); outline-offset: 2px; }
select[aria-busy='true'] { opacity: 0.6; cursor: progress; }
.reintentar { min-height: var(--touch-min); padding: 0.5rem 1rem; font: inherit; color: var(--n8); background: var(--n0); border: 1px solid var(--n3); border-radius: var(--radius-md); cursor: pointer; }
.flecha { position: absolute; right: 0.75rem; top: 50%; transform: translateY(-50%); color: var(--n6); pointer-events: none; }
.detalle { margin: 0.35rem 0 0; font-size: 0.8rem; color: var(--n7); }
.modelo-error { margin: 0.5rem 0 0; font-size: 0.875rem; color: var(--led-red); }
</style>
