import type { CapacitorConfig } from '@capacitor/cli'

// Paleta D «pizarra y lima»: fondo n0 #0E1014 (ver src/style.css)
const config: CapacitorConfig = {
  appId: 'com.eloirebollo.mypr',
  appName: 'MyPR',
  webDir: 'dist',
  android: {
    // Solo https, sin tráfico en claro
    allowMixedContent: false,
    // El WebView pinta blanco por defecto: sin esto hay destello al recargar o restaurar la actividad
    backgroundColor: '#0E1014',
  },
  server: {
    androidScheme: 'https',
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 0,
      launchAutoHide: false,
      backgroundColor: '#0E1014',
      androidScaleType: 'CENTER_INSIDE',
      showSpinner: false,
    },
    // Android 15+ es de borde a borde: el color de la barra lo da el fondo de la web (paleta D).
    // 'native' + viewport-fit=cover => env(safe-area-inset-*) con los valores reales (o relleno nativo en WebView antiguo).
    SystemBars: {
      insetsHandling: 'native',
      initialViewportFitValueHint: 'cover',
      style: 'DARK', // iconos claros sobre fondo oscuro
    },
    StatusBar: {
      style: 'DARK',
    },
  },
}

export default config
