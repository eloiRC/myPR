// Comportamiento solo del APK (Capacitor). En la web nada de esto se ejecuta: todo cuelga de esNativo.
import { Capacitor } from '@capacitor/core'
import type { Router } from 'vue-router'
import { watch } from 'vue'
import { hojasAbiertas } from '../utils/sheetStack'
import { useAuthStore } from '../stores/auth'
import { rutaDesdeUrl } from './notificaciones'

export const esNativo: boolean = Capacitor.isNativePlatform()

/** Claves de localStorage que se duplican en Preferences (almacén nativo, sobrevive a que el sistema limpie el WebView). */
const CLAVES_SESION = ['token', 'userId', 'exp'] as const

/**
 * Antes de montar la app y de que el router evalúe el guard: restaura la sesión desde Preferences
 * a localStorage (camino rápido y síncrono que ya usa el store de autenticación).
 * Si localStorage ya tiene token no se pisa; si Preferences falla se sigue con lo que haya.
 */
export async function restaurarSesionNativa(): Promise<void> {
  if (!esNativo) return
  try {
    const { Preferences } = await import('@capacitor/preferences')
    if (!localStorage.getItem('token')) {
      for (const k of CLAVES_SESION) {
        const { value } = await Preferences.get({ key: k })
        if (value) localStorage.setItem(k, value)
      }
    }
  } catch (e) {
    console.warn('No se pudo restaurar la sesión nativa', e)
  }
}

/** Duplica la sesión en Preferences cada vez que cambia el token (inicio, renovación, cierre). */
function persistirSesionNativa(): void {
  const auth = useAuthStore()
  watch(
    () => auth.token,
    async (token) => {
      try {
        const { Preferences } = await import('@capacitor/preferences')
        if (token) {
          for (const k of CLAVES_SESION) {
            const v = localStorage.getItem(k)
            if (v) await Preferences.set({ key: k, value: v })
          }
        } else {
          for (const k of CLAVES_SESION) await Preferences.remove({ key: k })
        }
      } catch (e) {
        console.warn('No se pudo guardar la sesión nativa', e)
      }
    },
    { immediate: true },
  )
}

async function configurarBotonAtras(router: Router): Promise<void> {
  const { App } = await import('@capacitor/app')
  await App.addListener('backButton', () => {
    // 1) hoja abierta: la cierra con Escape, igual que en la web
    if (hojasAbiertas() > 0) {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      return
    }
    // 2) historial de la app
    const enRaiz = ['/entrenos', '/ejercicios', '/user', '/login', '/'].includes(router.currentRoute.value.path)
    const hayAtras = !enRaiz && !!(window.history.state && window.history.state.back)
    if (hayAtras) {
      router.back()
      return
    }
    // 3) raíz: se minimiza, nunca se sale con exitApp (así un descanso en marcha no se pierde)
    void App.minimizeApp()
  })
}

let lanzamientoConsumido = false

/** Toque en un aviso local (p. ej. respuesta del entrenador): abre la ruta que lleva la URL `mypr://app/...`. */
async function configurarEnlaces(router: Router): Promise<void> {
  const { App } = await import('@capacitor/app')
  const abrir = (url: string | null | undefined) => {
    const ruta = rutaDesdeUrl(url)
    if (ruta) void router.push(ruta).catch(() => {})
  }
  await App.addListener('appUrlOpen', (e) => abrir(e.url))
  // Arranque en frío desde la notificación: el evento llega antes de que haya oyente
  // Se consume una sola vez por proceso (el lado nativo ya quita el enlace al volver desde Recientes)
  if (lanzamientoConsumido) return
  lanzamientoConsumido = true
  try { abrir((await App.getLaunchUrl())?.url) } catch { /* sin URL de arranque */ }
}

async function configurarBarras(): Promise<void> {
  try {
    const { StatusBar, Style } = await import('@capacitor/status-bar')
    await StatusBar.setStyle({ style: Style.Dark }) // fondo oscuro, iconos claros
  } catch { /* plugin no disponible */ }
}

async function ocultarSplash(): Promise<void> {
  try {
    const { SplashScreen } = await import('@capacitor/splash-screen')
    await SplashScreen.hide({ fadeOutDuration: 150 })
  } catch { /* plugin no disponible */ }
}

/** Se llama tras montar la app. */
export async function iniciarNativo(router: Router): Promise<void> {
  if (!esNativo) return
  persistirSesionNativa()
  await Promise.allSettled([configurarBotonAtras(router), configurarBarras(), configurarEnlaces(router)])
  // El splash se oculta siempre: si el router tarda o falla, no puede quedarse tapando la app
  try {
    await Promise.race([router.isReady(), new Promise((r) => setTimeout(r, 3000))])
  } finally {
    await ocultarSplash()
  }
}
