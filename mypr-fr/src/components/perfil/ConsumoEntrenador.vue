<script setup lang="ts">
// Consumo del entrenador IA del propio usuario: este mes y total. El euro es la cifra principal; el dólar, secundaria.
// Son ESTIMACIONES (el proveedor factura el coste real). Solo se monta si la cuenta tiene acceso al coach.
import { ref, computed, onMounted } from 'vue';
import { apiFetch } from '../../services/api';
import { usoEsteMes, formatoTokens, formatoEur, formatoUsd, textoConsultas, etiquetaCoste, notaCoste, type ConsumoCoach } from '../../utils/consumoCoach';

const consumo = ref<ConsumoCoach | null>(null);
const cargando = ref(true);
const error = ref('');

const mes = computed(() => (consumo.value ? usoEsteMes(consumo.value) : null));

const cargar = async () => {
  try {
    consumo.value = await apiFetch<ConsumoCoach>('/api/coach/usage?meses=60', undefined, { method: 'GET' });
  } catch {
    error.value = 'No se pudo cargar el consumo.';
  } finally {
    cargando.value = false;
  }
};

onMounted(cargar);
</script>

<template>
  <section class="panel consumo" aria-labelledby="consumo-h">
    <h3 id="consumo-h" class="panel-title">Consumo del entrenador IA</h3>

    <p v-if="cargando" class="consumo-estado" role="status">Cargando…</p>
    <p v-else-if="error" class="consumo-error" role="alert">{{ error }}</p>
    <template v-else-if="consumo && mes">
      <dl class="cifras">
        <div class="bloque">
          <dt>Este mes</dt>
          <dd class="principal">{{ formatoEur(mes.costeEur) }}</dd>
          <dd class="sec">{{ formatoUsd(mes.costeUsd) }} · {{ etiquetaCoste(mes.costeReal) }}</dd>
          <dd class="sec">{{ textoConsultas(mes.consultas) }} · {{ formatoTokens(mes.tokens) }} tokens</dd>
        </div>
        <div class="bloque">
          <dt>Últimos 60 meses</dt>
          <dd class="principal">{{ formatoEur(consumo.total.costeEur) }}</dd>
          <dd class="sec">{{ formatoUsd(consumo.total.costeUsd) }} · {{ etiquetaCoste(consumo.total.costeReal) }}</dd>
          <dd class="sec">{{ textoConsultas(consumo.total.consultas) }} · {{ formatoTokens(consumo.total.tokens) }} tokens</dd>
        </div>
      </dl>
      <p class="nota">{{ notaCoste(consumo) }}</p>
    </template>
  </section>
</template>

<style scoped>
.panel-title {
  margin: 0 0 0.5rem; font-family: var(--font-display); font-size: 0.85rem; font-weight: 700;
  color: var(--n6); text-transform: uppercase; letter-spacing: 0.12em;
}
.consumo-estado { margin: 0; color: var(--n6); }
.consumo-error { margin: 0; font-size: 0.875rem; color: var(--led-red); }
.cifras { display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem; margin: 0; }
.bloque { background: var(--n0); border: 1px solid var(--n3); border-radius: var(--radius-md); padding: 0.6rem 0.75rem; min-width: 0; }
dt { font-size: 0.8rem; color: var(--n6); text-transform: uppercase; letter-spacing: 0.08em; }
dd { margin: 0; }
.principal { font-family: var(--font-display); font-size: 1.5rem; font-weight: 700; color: var(--n8); font-variant-numeric: tabular-nums; }
.sec { font-size: 0.8rem; color: var(--n7); font-variant-numeric: tabular-nums; }
.nota { margin: 0.6rem 0 0; font-size: 0.8rem; color: var(--n6); }
</style>
