import { createApp } from 'vue'
import { createPinia } from 'pinia'
// Tipografías alojadas en la app (solo subconjunto latino, incluye tildes y ñ):
// se precachean con el PWA para que en el gimnasio sin cobertura no caiga a una fuente del sistema
import '@fontsource/barlow/latin-400.css'
import '@fontsource/barlow/latin-500.css'
import '@fontsource/barlow/latin-600.css'
import '@fontsource/barlow/latin-700.css'
import '@fontsource/barlow-condensed/latin-500.css'
import '@fontsource/barlow-condensed/latin-600.css'
import '@fontsource/barlow-condensed/latin-700.css'
import './style.css'
import App from './App.vue'
import router from './router'
import { setUnauthorizedHandler, setTokenRenovadoHandler } from './services/api'
import { useAuthStore } from './stores/auth'

const app = createApp(App)
const pinia = createPinia()

app.use(pinia)
app.use(router)

// 401 en una llamada autenticada: sesión caducada o revocada. Se limpia y se va a /login.
// (api.ts nunca lo dispara por fallos de red o timeouts.)
setUnauthorizedHandler(() => {
  const auth = useAuthStore()
  auth.logout({ avisarServidor: false })
  if (router.currentRoute.value.path !== '/login') router.push('/login')
})

// Sesión deslizante: el servidor manda un token nuevo cuando al actual le quedan pocos días
setTokenRenovadoHandler((nuevo) => useAuthStore().setSession(nuevo))

app.mount('#app')