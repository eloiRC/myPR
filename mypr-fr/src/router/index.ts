import { createRouter, createWebHistory } from 'vue-router';
import Login from '../views/Login.vue';
import Register from '../views/Register.vue';
import Entrenos from '../views/Entrenos.vue';
import DetalleEntreno from '../views/DetalleEntreno.vue';
import Ejercicios from '../views/Ejercicios.vue';
import DetalleEjercicio from '../views/DetalleEjercicio.vue';
import User from '../views/User.vue';
import Plan from '../views/Plan.vue';
import NoEncontrado from '../views/NoEncontrado.vue';
import { tituloDocumento } from '../utils/titulo';
import { useAuthStore } from '../stores/auth'; // Importar el store
import { asegurarOffline, SIN_ID } from '../composables/useOffline';

// Función para verificar si el usuario está autenticado usando Pinia
const requireAuth = async (_to: any, _from: any, next: any) => {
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

const router = createRouter({
    history: createWebHistory(),
    routes: [
        {
            path: '/login',
            name: 'login',
            meta: { title: 'Iniciar sesión' },
            component: Login
        },
        {
            path: '/register',
            name: 'register',
            meta: { title: 'Crear cuenta' },
            component: Register
        },
        {
            path: '/',
            name: 'home',
            redirect: '/entrenos',
            beforeEnter: requireAuth
        },
        {
            path: '/entrenos',
            name: 'entrenos',
            meta: { title: 'Entrenos' },
            component: Entrenos,
            beforeEnter: requireAuth
        },
        {
            path: '/entreno/:id',
            name: 'detalleEntreno',
            meta: { title: 'Entreno' },
            component: DetalleEntreno,
            beforeEnter: requireAuth
        },
        {
            path: '/ejercicios',
            name: 'ejercicios',
            meta: { title: 'Ejercicios' },
            component: Ejercicios,
            beforeEnter: requireAuth
        },
        {
            path: '/ejercicio/:id',
            name: 'detalleEjercicio',
            meta: { title: 'Ejercicio' },
            component: DetalleEjercicio,
            beforeEnter: requireAuth
        },
        {
            // Sin entrada en la barra inferior: se llega desde la tarjeta «Plan» de la portada (solo con el entrenador activado)
            path: '/plan',
            name: 'plan',
            meta: { title: 'Plan' },
            component: Plan,
            beforeEnter: requireAuth
        },
        {
            path: '/user',
            name: 'user',
            meta: { title: 'Perfil' },
            component: User,
            beforeEnter: requireAuth
        },
        {
            path: '/:pathMatch(.*)*',
            name: 'noEncontrado',
            component: NoEncontrado,
            meta: { title: 'Página no encontrada' }
        }
    ]
});

// Título de la pestaña por ruta (los lectores de pantalla lo anuncian al cambiar de vista)
router.afterEach((to) => {
    document.title = tituloDocumento(to.meta?.title);
});

export default router;