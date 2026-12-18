<script setup lang="ts">
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from '../stores/auth';
import AuthShell from '../components/perfil/AuthShell.vue';

const router = useRouter();
const authStore = useAuthStore();

const email = ref('');
const password = ref('');
const errorMessage = ref('');
// Campos marcados como inválidos (solo los que fallan, no todo el formulario)
const invalidos = ref<string[]>([]);
const isLoading = ref(false);

if (authStore.isAuthenticated) {
  router.replace('/entrenos');
}

const handleLogin = async () => {
  errorMessage.value = '';
  invalidos.value = [];
  if (!email.value || !password.value) {
    errorMessage.value = 'Por favor, completa todos los campos';
    invalidos.value = [!email.value && 'email', !password.value && 'password'].filter((c): c is string => !!c);
    return;
  }

  try {
    isLoading.value = true;
    await authStore.login({
      email: email.value,
      password: password.value
    });
    router.replace('/entrenos');
  } catch (error: any) {
    errorMessage.value = error.message || 'Error al iniciar sesión. Inténtalo de nuevo.';
    invalidos.value = ['email', 'password'];
    console.error('Error de login:', error);
  } finally {
    isLoading.value = false;
  }
};
</script>

<template>
  <AuthShell titulo="Iniciar sesión" subtitulo="Registra tus entrenos y supera tus marcas">
    <form @submit.prevent="handleLogin" class="au-form">
      <div class="form-group">
        <label for="email">Correo electrónico</label>
        <input
          id="email"
          type="email"
          v-model="email"
          class="input"
          placeholder="tu@email.com"
          required
          name="email"
          autocomplete="username"
          spellcheck="false"
          autocapitalize="none"
          :aria-invalid="invalidos.includes('email') ? 'true' : undefined"
          :aria-describedby="invalidos.includes('email') ? 'auth-error' : undefined"
        />
      </div>

      <div class="form-group">
        <label for="password">Contraseña</label>
        <input
          id="password"
          type="password"
          v-model="password"
          class="input"
          placeholder="Tu contraseña"
          required
          name="password"
          autocomplete="current-password"
          spellcheck="false"
          :aria-invalid="invalidos.includes('password') ? 'true' : undefined"
          :aria-describedby="invalidos.includes('password') ? 'auth-error' : undefined"
        />
      </div>

      <p v-if="errorMessage" id="auth-error" class="au-error" role="alert">{{ errorMessage }}</p>

      <button type="submit" class="btn btn-primary au-submit" :disabled="isLoading">
        {{ isLoading ? 'Iniciando sesión...' : 'Iniciar sesión' }}
      </button>

      <router-link to="/register" class="au-link">¿No tienes cuenta?<strong>Regístrate</strong></router-link>
    </form>
  </AuthShell>
</template>
