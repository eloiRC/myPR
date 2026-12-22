<script setup lang="ts">
import { ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import BottomNav from './components/BottomNav.vue';
import DeshacerToast from './components/DeshacerToast.vue';
import IndicadorOffline from './components/IndicadorOffline.vue';
import { useAuthStore } from './stores/auth';
import { useRestTimer } from './composables/useRestTimer';
import { iniciarHechaNativa } from './composables/useHechaNativa';
import { useOnline } from './composables/useOnline';
import { useOffline } from './composables/useOffline';
import { useDeshacer } from './composables/useDeshacer';
import { useTransicionPantalla, limpiarTransicion } from './composables/useTransicionPantalla';

const route = useRoute();
const principal = ref<HTMLElement | null>(null);
useTransicionPantalla(useRouter(), principal);
const auth = useAuthStore();
const restTimer = useRestTimer();
iniciarHechaNativa(); // APK: ejecuta las órdenes «Hecha» de la notificación del descanso
const { online } = useOnline();
const { indicador } = useOffline();
const { actual: deshacerActual } = useDeshacer();

function hideNav() {
  return route.path === '/register' || route.path === '/login';
}

// Ajustes del temporizador de descanso: se leen del servidor al abrir la app y al iniciar sesión
watch(() => auth.isAuthenticated, (ok) => { if (ok) restTimer.cargarDesdeServidor(); }, { immediate: true });
</script>

<template>
  <div class="app-shell" :class="{ 'con-indicador': indicador.tipo !== 'oculto' }">
    <main ref="principal" class="app-main" @animationend="limpiarTransicion">
      <router-view />
    </main>
    <BottomNav v-if="!hideNav()" />
    <DeshacerToast />
    <div class="estado-region" :class="{ 'estado-region--sobre-toast': !!deshacerActual }">
      <div class="sin-conexion-region" role="status"><div v-if="!online" class="sin-conexion">Sin conexión</div></div>
      <IndicadorOffline />
    </div>
  </div>
</template>

<style>
.app-shell {
  min-height: 100vh;
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  /* La entrada lateral de la vista no abre scroll horizontal; «clip» (no «hidden») para no romper las bandas sticky */
  overflow-x: clip;
  background-color: var(--bg-primary);
  color: var(--text-primary);
}

.app-main {
  flex: 1 0 auto;
  padding-bottom: calc(var(--bottom-nav-h) + env(safe-area-inset-bottom));
}

.estado-region {
  position: fixed;
  bottom: calc(var(--bottom-nav-h) + env(safe-area-inset-bottom) + 0.5rem);
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.35rem;
  /* Por debajo de la barra inferior (900) y de las hojas (2000): nunca tapa botones ni hojas */
  z-index: 800;
  pointer-events: none;
}
.estado-region--sobre-toast { bottom: calc(var(--bottom-nav-h) + env(safe-area-inset-bottom) + 4rem); }
.con-indicador .app-main { padding-bottom: calc(var(--bottom-nav-h) + env(safe-area-inset-bottom) + 2.5rem); }

.sin-conexion {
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
