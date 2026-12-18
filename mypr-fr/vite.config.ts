import { defineConfig, loadEnv, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'

// Solo en el APK (--mode apk): el _headers de Pages no se aplica dentro de la app, así que la CSP va por <meta>,
// y el viewport pide que el teclado redimensione el contenido.
function apkHtml(apiUrl: string): Plugin {
  const csp = [
    "default-src 'self'",
    `connect-src 'self' ${apiUrl}`,
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ')
  return {
    name: 'mypr-apk-html',
    transformIndexHtml(html) {
      return html
        .replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`)
        .replace('viewport-fit=cover', 'viewport-fit=cover, interactive-widget=resizes-content')
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const esApk = mode === 'apk'
  const apiUrl = loadEnv(mode, process.cwd(), 'VITE_').VITE_API_URL ?? ''
  if (esApk && !/^https:\/\/[^\s;'"]+$/.test(apiUrl)) {
    throw new Error('El build del APK necesita VITE_API_URL con una URL https (ver .env.apk)')
  }
  return {
  plugins: [
    vue(),
    esApk && apkHtml(apiUrl.replace(/\/+$/, '')),
    VitePWA({
      // En el APK los recursos ya van empaquetados: sin service worker ni registerSW.js
      disable: esApk,
      registerType: 'autoUpdate',
      includeAssets: ['mypr.png'],
      manifest: {
        name: 'MyPR - Tu Entrenador Personal',
        short_name: 'MyPR',
        description: 'Registro de entrenos, series y récords personales',
        theme_color: '#0E1014',
        background_color: '#0E1014',
        display: 'standalone',
        orientation: 'portrait',
        icons: [
          {
            src: 'mypr.png',
            sizes: '192x192',
            type: 'image/png'
          },
          {
            src: 'mypr.png',
            sizes: '512x512',
            type: 'image/png'
          },
          {
            src: 'mypr.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable'
          }
        ]
      },
      workbox: {
        // Cachea imágenes, fuentes, scripts y estilos para uso offline
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        // Aumentar límite de tamaño para caché si es necesario
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024
      }
    })
  ],
  build: {
    sourcemap: !esApk,
    minify: 'terser',
    target: 'esnext',
    rollupOptions: {
      output: {
        manualChunks: {
          'vue-vendor': ['vue', 'vue-router', 'pinia'],
          'chart': ['chart.js', 'vue-chartjs']
        }
      }
    }
  }
}
})
