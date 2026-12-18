import type { CapacitorConfig } from '@capacitor/cli'

// Paleta C: fondo n0 #F6F2EA (ver src/style.css)
const config: CapacitorConfig = {
  appId: 'com.eloirebollo.mypr',
  appName: 'MyPR',
  webDir: 'dist',
  android: {
    // Solo https, sin tráfico en claro
    allowMixedContent: false,
  },
  server: {
    androidScheme: 'https',
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 0,
      launchAutoHide: false,
      backgroundColor: '#F6F2EA',
      androidScaleType: 'CENTER_INSIDE',
      showSpinner: false,
    },
    // Android 15+ es de borde a borde: el color de la barra lo da el fondo de la web (paleta C).
    // 'native' + viewport-fit=cover => env(safe-area-inset-*) con los valores reales (o relleno nativo en WebView antiguo).
    SystemBars: {
      insetsHandling: 'native',
      initialViewportFitValueHint: 'cover',
      style: 'LIGHT', // iconos oscuros sobre fondo claro
    },
    StatusBar: {
      style: 'LIGHT',
    },
  },
}

export default config
