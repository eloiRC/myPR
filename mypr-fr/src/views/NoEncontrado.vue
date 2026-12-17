<script setup lang="ts">
// Ruta comodín: cualquier dirección que no existe.
</script>

<template>
  <div class="page no-encontrado">
    <h1 class="ne-titulo">Página no encontrada</h1>
    <p class="ne-texto">La dirección no existe o ya no está disponible.</p>
    <router-link to="/entrenos" class="btn btn-primary">Ir a mis entrenos</router-link>
  </div>
</template>

<style scoped>
.no-encontrado { display: flex; flex-direction: column; align-items: flex-start; gap: 0.75rem; padding-top: 3rem; }
.ne-titulo {
  margin: 0; font-family: var(--font-display); font-size: 1.75rem; font-weight: 700;
  letter-spacing: 0.04em; text-transform: uppercase; color: var(--n8);
}
.ne-texto { margin: 0 0 0.5rem; color: var(--n7); }
.no-encontrado .btn { text-decoration: none; }
</style>
