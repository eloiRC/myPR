import { useAuthStore } from '../stores/auth';
import { asegurarOffline, SIN_ID } from '../composables/useOffline';

// Guard de sesión de las rutas protegidas (fichero aparte para poder probarlo sin crear el router, que necesita window)
export const requireAuth = async (_to: any, _from: any, next: any) => {
    const authStore = useAuthStore(); // Usar el store aquí dentro
    if (!authStore.isAuthenticated) {
        next('/login');
    } else {
        // Capa offline: una cola por usuario (tras login o restaurar sesión); si estaba en pausa por un 401 se reanuda
        // Con tope: si la cola tarda (IndexedDB bloqueada…) la navegación sigue; las vistas leen la cola cuando exista
        const uid = authStore.userId ?? authStore.userInfo?.UserId ?? SIN_ID;
        await Promise.race([asegurarOffline(uid).catch(() => null), new Promise(r => setTimeout(r, 6000))]);
        next();
    }
};
