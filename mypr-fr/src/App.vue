<script setup lang="ts">
import { watch } from 'vue';
import { useRoute } from 'vue-router';
import BottomNav from './components/BottomNav.vue';
import DeshacerToast from './components/DeshacerToast.vue';
import { useAuthStore } from './stores/auth';
import { useRestTimer } from './composables/useRestTimer';
import { useOnline } from './composables/useOnline';

const route = useRoute();
const auth = useAuthStore();
const restTimer = useRestTimer();
const { online } = useOnline();

function hideNav() {
  return route.path === '/register' || route.path === '/login';
}

// Ajustes del temporizador de descanso: se leen del servidor al abrir la app y al iniciar sesión
watch(() => auth.isAuthenticated, (ok) => { if (ok) restTimer.cargarDesdeServidor(); }, { immediate: true });
</script>

<template>
  <div class="app-shell">
    <main class="app-main">
      <router-view />
    </main>
    <BottomNav v-if="!hideNav()" />
    <DeshacerToast />
    <div class="sin-conexion-region" role="status"><div v-if="!online" class="sin-conexion">Sin conexión</div></div>
  </div>
</template>

<style>
.app-shell {
  min-height: 100vh;
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  background-color: var(--bg-primary);
  color: var(--text-primary);
}

.app-main {
  flex: 1 0 auto;
  padding-bottom: calc(var(--bottom-nav-h) + env(safe-area-inset-bottom));
}

.sin-conexion {
  position: fixed;
  bottom: calc(var(--bottom-nav-h) + env(safe-area-inset-bottom) + 0.5rem);
  left: 50%;
  transform: translateX(-50%);
  padding: 0.2rem 0.75rem;
  background: var(--n3);
  border: 1px solid var(--n5);
  border-radius: var(--radius-md);
  color: var(--n8);
  font-family: var(--font-display);
  font-size: 0.95rem;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  pointer-events: none;
  z-index: 10000;
}

::-webkit-scrollbar {
  width: 8px;
  height: 8px;
}

::-webkit-scrollbar-track {
  background: var(--bg-primary);
}

::-webkit-scrollbar-thumb {
  background: var(--n4);
  border-radius: var(--radius-sm);
}

::-webkit-scrollbar-thumb:hover {
  background: var(--text-muted);
}


</style>
