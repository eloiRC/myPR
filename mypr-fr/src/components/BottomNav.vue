<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { Dumbbell, ListChecks, UserRound } from 'lucide-vue-next';
import { seccionDe } from '../utils/movimiento';

const route = useRoute();

const items = [
  { to: '/entrenos', label: 'Entrenos', icon: Dumbbell },
  { to: '/ejercicios', label: 'Ejercicios', icon: ListChecks },
  { to: '/user', label: 'Perfil', icon: UserRound },
];

const activo = computed(() => seccionDe(route.path));
const indice = computed(() => items.findIndex(i => i.to === activo.value));
</script>

<template>
  <nav class="bottom-nav" aria-label="Navegación principal">
    <router-link
      v-for="item in items"
      :key="item.to"
      :to="item.to"
      class="bottom-nav-item"
      :class="{ active: activo === item.to }"
      :aria-current="activo === item.to ? 'page' : undefined"
    >
      <component :is="item.icon" class="bottom-nav-icon" :size="22" :stroke-width="2" aria-hidden="true" />
      <span class="bottom-nav-label">{{ item.label }}</span>
    </router-link>
    <!-- Recién insertado no transiciona: al cargar aparece ya en su sitio -->
    <span v-if="indice >= 0" class="bottom-nav-marca" :style="{ transform: `translateX(${indice * 100}%)` }" aria-hidden="true"></span>
  </nav>
</template>

<style scoped>
.bottom-nav {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 900;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  height: calc(var(--bottom-nav-h) + env(safe-area-inset-bottom));
  padding-bottom: env(safe-area-inset-bottom);
  background: var(--n0);
  border-top: 1px solid var(--n3);
}
@media (min-width: 768px) {
  .bottom-nav {
    max-width: var(--max-content);
    margin-inline: auto;
    border-left: 1px solid var(--n3);
    border-right: 1px solid var(--n3);
  }
}
.bottom-nav-item {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.2rem;
  min-height: var(--touch-min);
  color: var(--n6);
  text-decoration: none;
  font-family: var(--font-display);
  font-size: 0.72rem;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
.bottom-nav-item:hover { color: var(--n8); }
/* Activo: ámbar LED y una barra en el borde superior, como el piloto encendido de una consola */
.bottom-nav-item.active { color: var(--led-amber); }
/* Un tercio de la barra: desplazarla el 100 % de su ancho la lleva a la pestaña siguiente, mida lo que mida */
.bottom-nav-marca {
  position: absolute;
  top: -1px;
  left: 0;
  width: calc(100% / 3);
  height: 3px;
  pointer-events: none;
}
.bottom-nav-marca::before {
  content: '';
  position: absolute;
  inset: 0 28%;
  background: var(--led-amber);
}
@media (prefers-reduced-motion: no-preference) {
  .bottom-nav-marca { transition: transform var(--mov-medio) var(--mov-curva); }
}
</style>
