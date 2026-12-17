<script setup lang="ts">
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from '../stores/auth';
import AuthShell from '../components/perfil/AuthShell.vue';

const router = useRouter();
const authStore = useAuthStore();

const email = ref('');
const password = ref('');
const confirmPassword = ref('');
const errorMessage = ref('');
// Campos marcados como inválidos (solo los que fallan, no todo el formulario)
const invalidos = ref<string[]>([]);
const isLoading = ref(false);

const falla = (mensaje: string, campos: string[]) => {
  errorMessage.value = mensaje;
  invalidos.value = campos;
  return false;
};

const validateForm = () => {
  // El error anterior se borra al reenviar
  errorMessage.value = '';
  invalidos.value = [];

  if (!email.value || !password.value || !confirmPassword.value) {
    return falla('Por favor, completa todos los campos', [
      !email.value && 'email', !password.value && 'password', !confirmPassword.value && 'confirmPassword',
    ].filter((c): c is string => !!c));
  }

  if (password.value !== confirmPassword.value) return falla('Las contraseñas no coinciden', ['confirmPassword']);
  if (password.value.length < 8) return falla('La contraseña debe tener al menos 8 caracteres', ['password']);
  if (!/[A-Za-z]/.test(password.value)) return falla('La contraseña debe contener al menos una letra', ['password']);
  if (!/\d/.test(password.value)) return falla('La contraseña debe contener al menos un número', ['password']);

  return true;
};

const handleRegister = async () => {
  if (!validateForm()) return;

  try {
    isLoading.value = true;
    await authStore.register({
      email: email.value,
      password: password.value
    });
    
    // Redirigir a la página de login después del registro exitoso
    router.push('/login');
  } catch (error: any) {
    errorMessage.value = error.message || 'Error al registrar usuario. Inténtalo de nuevo.';
    invalidos.value = ['email'];
    console.error('Error de registro:', error);
  } finally {
    isLoading.value = false;
  }
};
</script>

<template>
  <AuthShell titulo="Crear cuenta" subtitulo="Empieza a registrar tus entrenamientos hoy">
    <form @submit.prevent="handleRegister" class="au-form">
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
          placeholder="Mínimo 8 caracteres"
          required
          name="password"
          minlength="8"
          autocomplete="new-password"
          spellcheck="false"
          :aria-invalid="invalidos.includes('password') ? 'true' : undefined"
          :aria-describedby="invalidos.includes('password') ? 'password-ayuda auth-error' : 'password-ayuda'"
        />
        <p id="password-ayuda" class="au-help">Mínimo 8 caracteres, con al menos una letra y un número.</p>
      </div>

      <div class="form-group">
        <label for="confirmPassword">Confirmar contraseña</label>
        <input
          id="confirmPassword"
          type="password"
          v-model="confirmPassword"
          class="input"
          placeholder="Repite tu contraseña"
          required
          name="confirmPassword"
          minlength="8"
          autocomplete="new-password"
          spellcheck="false"
          :aria-invalid="invalidos.includes('confirmPassword') ? 'true' : undefined"
          :aria-describedby="invalidos.includes('confirmPassword') ? 'auth-error' : undefined"
        />
      </div>

      <p v-if="errorMessage" id="auth-error" class="au-error" role="alert">{{ errorMessage }}</p>

      <button type="submit" class="btn btn-primary au-submit" :disabled="isLoading">
        {{ isLoading ? 'Registrando...' : 'Registrarse' }}
      </button>

      <router-link to="/login" class="au-link">¿Ya tienes cuenta?<strong>Inicia sesión</strong></router-link>
    </form>
  </AuthShell>
</template>
