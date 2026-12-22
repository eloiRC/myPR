<script setup lang="ts">
// Inicio de Comparar (§4.3): invitar o usar un código, y relaciones pendientes (código abierto, usado por alguien, a la espera de confirmación).
import { computed } from 'vue';
import MarcaPersona from './MarcaPersona.vue';
import type { Relacion } from '../../utils/comparar';
import { textoCaducidad } from '../../utils/comparar';

const props = withDefaults(defineProps<{ pendientes: Relacion[]; /** Con una comparación activa se omite la presentación */ hero?: boolean; ocupado?: string | null }>(), { hero: true, ocupado: null });
const emit = defineEmits<{
  (e: 'invitar'): void;
  (e: 'codigo'): void;
  (e: 'confirmar', id: string): void;
  (e: 'terminar', id: string): void;
  (e: 'actualizar'): void;
}>();

const porConfirmar = computed(() => props.pendientes.filter((r) => r.estado === 'por_confirmar' && r.rol === 'invita'));
const esperando = computed(() => props.pendientes.filter((r) => r.estado === 'por_confirmar' && r.rol === 'acepta'));
const abiertas = computed(() => props.pendientes.filter((r) => r.estado === 'invitada'));
const hayPendientes = computed(() => props.pendientes.length > 0);
const nombre = (r: Relacion) => r.apodo ?? 'La otra persona';
</script>

<template>
  <div>
    <section v-for="r in porConfirmar" :key="r.id" class="cmp-card cmp-hero aviso" :aria-label="`${nombre(r)} ha usado tu código`">
      <p class="cmp-titulo">{{ nombre(r) }} ha usado tu código</p>
      <p class="cmp-grande">¿Es la persona que esperabas?</p>
      <p class="cmp-texto">Aún no ve ninguno de tus datos.</p>
      <div class="cmp-columna-botones">
        <button type="button" class="cmp-btn principal ancho" :disabled="ocupado === r.id" @click="emit('confirmar', r.id)">Sí, comparar</button>
        <button type="button" class="cmp-btn suave ancho" :disabled="ocupado === r.id" @click="emit('terminar', r.id)">No es quien esperaba</button>
      </div>
    </section>

    <section v-for="r in esperando" :key="r.id" class="cmp-card" :aria-label="`Falta que ${nombre(r)} confirme`">
      <p class="cmp-titulo">A la espera</p>
      <p class="cmp-texto neutro">Falta que {{ nombre(r) }} confirme. Te aparecerá aquí.</p>
      <p v-if="r.caducaEn" class="cmp-nota">Caduca el {{ textoCaducidad(r.caducaEn) }}.</p>
      <div class="cmp-fila-botones">
        <button type="button" class="cmp-btn suave" @click="emit('actualizar')">Comprobar ahora</button>
        <button type="button" class="cmp-btn suave" :disabled="ocupado === r.id" @click="emit('terminar', r.id)">Retirar</button>
      </div>
    </section>

    <section v-for="r in abiertas" :key="r.id" class="cmp-card" aria-label="Código abierto">
      <p class="cmp-titulo">Código abierto</p>
      <p class="cmp-texto neutro">Esperando a que alguien lo use.<template v-if="r.caducaEn"> Caduca el {{ textoCaducidad(r.caducaEn) }}.</template></p>
      <p class="cmp-nota">Por seguridad el código no se puede volver a ver. Si lo perdiste, anúlalo y crea otro.</p>
      <div class="cmp-fila-botones">
        <button type="button" class="cmp-btn suave" @click="emit('actualizar')">Comprobar ahora</button>
        <button type="button" class="cmp-btn discreto-peligro" :disabled="ocupado === r.id" @click="emit('terminar', r.id)">Anular</button>
      </div>
    </section>

    <section v-if="hero" class="cmp-card cmp-hero" :class="{ separado: hayPendientes }" aria-labelledby="cmp-inicio-t">
      <div class="duo" aria-hidden="true">
        <MarcaPersona quien="yo" nombre="Tú" /><span class="linea yo" /><span class="linea otro" /><MarcaPersona quien="otro" nombre="?" />
      </div>
      <h2 id="cmp-inicio-t" class="cmp-grande">Compara con alguien de confianza</h2>
      <p class="cmp-texto">Tu constancia, tus marcas y tu reparto del trabajo frente a los de otra persona, solo si las dos queréis.</p>
      <div class="cmp-columna-botones">
        <button type="button" class="cmp-btn principal ancho" @click="emit('invitar')">Invitar a alguien</button>
        <button type="button" class="cmp-btn suave ancho" @click="emit('codigo')">Tengo un código</button>
      </div>
      <p class="cmp-nota">Nadie puede buscarte. Solo se conecta quien tenga tu código, y cualquiera de los dos puede dejarlo cuando quiera.</p>
    </section>
    <div v-else class="cmp-fila-botones">
      <button type="button" class="cmp-btn suave" @click="emit('invitar')">Invitar a alguien</button>
      <button type="button" class="cmp-btn suave" @click="emit('codigo')">Tengo un código</button>
    </div>
  </div>
</template>

<style scoped>
.aviso { border-color: var(--n5); }
.neutro { margin-top: 0; }
.separado { margin-top: 1.25rem; }
.duo { display: flex; align-items: center; gap: 0.5rem; margin-bottom: 1rem; font-size: 1rem; color: var(--n8); }
.linea { flex: 1 1 0; height: 0; min-width: 1rem; border-top: 2.5px solid var(--cmp-yo); }
.linea.otro { border-top: 2.5px dashed var(--cmp-otro); }
@media (forced-colors: active) { .linea { border-top-color: CanvasText; } }
</style>
