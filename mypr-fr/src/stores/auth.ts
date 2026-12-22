import { defineStore } from 'pinia';
import { ref, computed } from 'vue';

import { API_URL, CLIENTE } from '../services/config';
import { apiFetch } from '../services/api';
import { limpiarUsuarioNativo } from '../native/descanso';

const CABECERAS = { 'Content-Type': 'application/json', 'X-Cliente': CLIENTE };

export const useAuthStore = defineStore('auth', () => {


    // Estado (inicializado desde localStorage para persistencia al recargar)
    const token = ref<string | null>(localStorage.getItem('token'));
    const userId = ref<string | null>(localStorage.getItem('userId'));

    // Getters
    const isAuthenticated = computed(() => {
        if (!token.value) return false;
        const exp = localStorage.getItem('exp');
        if (!exp) return false;
        return parseInt(exp) > Math.floor(Date.now() / 1000);
    });

    const userInfo = computed(() => {
        if (!token.value) return null;
        try {
            const tokenParts = token.value.split('.');
            if (tokenParts.length === 3) {
                const payload = JSON.parse(atob(tokenParts[1]));
                return {
                    email: payload.email,
                    UserId: payload.UserId
                };
            }
            return null;
        } catch (error) {
            return null;
        }
    });

    // Acciones internas
    function setSession(newToken: string) {
        token.value = newToken;
        localStorage.setItem('token', newToken);

        try {
            const tokenParts = newToken.split('.');
            if (tokenParts.length === 3) {
                const payload = JSON.parse(atob(tokenParts[1]));

                if (payload.UserId) {
                    userId.value = payload.UserId.toString();
                    localStorage.setItem('userId', payload.UserId.toString());
                }
                if (payload.exp) {
                    localStorage.setItem('exp', payload.exp.toString());
                }
            }
        } catch (e) {
            console.error('Error parsing token', e);
        }
    }

    // Acciones públicas
    function logout(opciones: { avisarServidor?: boolean } = {}) {
        // Revoca la sesión en el servidor sin esperar y sin bloquear nunca el cierre local (sin red, 401, etc.)
        const tokenAnterior = token.value;
        if (opciones.avisarServidor !== false && tokenAnterior) {
            try {
                void fetch(`${API_URL}/api/auth/logout`, {
                    method: 'POST',
                    headers: { ...CABECERAS, Authorization: `Bearer ${tokenAnterior}` },
                    credentials: 'include',
                    keepalive: true,
                    signal: AbortSignal.timeout(5000),
                }).catch(() => { /* best-effort */ });
            } catch { /* best-effort */ }
        }
        // El widget y la notificación del descanso no pueden seguir con datos de este usuario (ni aceptar su «Hecha»)
        limpiarUsuarioNativo();
        token.value = null;
        userId.value = null;
        localStorage.removeItem('token');
        localStorage.removeItem('userId');
        localStorage.removeItem('exp');
        // Datos ligados al usuario que no deben pasar a otra cuenta en este dispositivo:
        // ajustes del temporizador (y su migración pendiente), chats del entrenador, vista por entreno y copias de Estadísticas
        try {
            Object.keys(localStorage)
                .filter(k => k.startsWith('mypr_rest_timer_') || k.startsWith('mypr_coach_') || k.startsWith('chatHistory') || k.startsWith('isFirstMessage') || k.startsWith('mypr_entreno_vista:') || k.startsWith('mypr_entreno_abierto:') || k.startsWith('mypr_entreno_marcas:') || k.startsWith('mypr_estadisticas:'))
                .forEach(k => localStorage.removeItem(k));
        } catch { /* sin almacenamiento disponible */ }
        // Opcional: router.push('/login');
    }

    /** Cierra la sesión en todos los dispositivos. Si el servidor no responde, lanza y NO cierra la sesión local. */
    async function cerrarSesionEnTodos() {
        await apiFetch('/api/auth/logoutAll', {});
        logout({ avisarServidor: false });
    }

    async function login(data: { email: string, password: string }) {
        const response = await fetch(`${API_URL}/api/auth/login`, {
            method: 'POST',
            headers: CABECERAS,
            body: JSON.stringify(data),
            credentials: 'include',
        });

        if (!response.ok) {
            // El servidor responde en texto plano (401 «invalid credentials», 429 con el aviso de espera)
            if (response.status === 401) throw new Error('Email o contraseña incorrectos.');
            const texto = await response.text().catch(() => '');
            let mensaje = texto;
            try { mensaje = JSON.parse(texto).message ?? texto; } catch { /* texto plano */ }
            throw new Error(mensaje || 'Error al iniciar sesión');
        }

        const responseData = await response.json();
        setSession(responseData.token);
    }

    async function register(data: { email: string, password: string }) {
        const response = await fetch(`${API_URL}/api/auth/signup`, {
            method: 'POST',
            headers: CABECERAS,
            body: JSON.stringify(data),
            credentials: 'include',
        });

        if (!response.ok) {
            const error = await response.text();
            throw new Error(error);
        }
        return await response.json();
    }

    return {
        token,
        userId,
        isAuthenticated,
        userInfo,
        login,
        register,
        logout,
        cerrarSesionEnTodos,
        setSession
    };
});