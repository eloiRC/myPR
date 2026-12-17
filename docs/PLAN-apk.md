# Plan: app Android (APK) de MyPR — versión 2

Estado a 2026-12-18. Versión 2 = plan inicial + revisión Opus (`docs/research/revision-plan-apk.md`, GO CON CAMBIOS) + decisiones del usuario. **(verificar)** = dato no comprobado todavía.

## 1. Contexto y decisiones

- Un solo usuario real (la cuenta 13: 2.472 de 2.503 series; base de 172 KB). Nada de rotación de refresh tokens, Keystore, N versiones de API ni conflictos multidispositivo.
- Pixel 7, solo para el usuario, sin tienda ni firma de publicación; instalación con `adb install -r`. Nombre MyPR, `appId` `com.eloirebollo.mypr` (permanente).
- API en el mismo dominio que la web (Pages Function + service binding).
- Cronómetro en vivo en la notificación.
- Capacitor se justifica solo por el cronómetro y el aviso fiable con pantalla bloqueada; offline y sesión larga valen también para la web.
- Una sola base Vue (paleta C); lo exclusivo de Android va tras `Capacitor.isNativePlatform()`.

## 2. Partes (cada una se ejecuta y la revisa un agente Opus antes de seguir)

### P0 · Base
- `apiFetch` con `AbortSignal.timeout` y errores tipados (red/HTTP/401); no cerrar sesión por fallo de red; `useOnline`.
- Concentrar las escrituras (12 llamadas, 5 archivos) en `services/datos.ts` sin cambiar el comportamiento.
- Duración del JWT en una constante (hoy en 3 sitios de `src/index.ts`).
- Herramientas: Capacitor 9 exige Node ≥ 24 y yarn 1 hace cumplir `engines` (con Node 22 rompe el `yarn install`). Android Studio actual 2023.3, SDK con plataformas 33/34, faltan `cmdline-tools`, `JAVA_HOME`, `ANDROID_HOME`.
- Aceptación: tests y build en verde; `gradlew`/`sdkmanager` operativos.

### P1 · Mismo dominio y sesión
- Pages Function `functions/api/[[path]].ts` → Worker por service binding; mover `/login` y `/signup` a `/api/auth/*` (alias antiguos); `_routes.json` solo `/api/*`.
- Tabla `Sesiones`; JWT con `sid`, `exp` deslizante de 30 días, tope 180; `logout`/`logoutAll`; revocar al cambiar contraseña; límite de intentos en login; JWT antiguos válidos hasta caducar.
- Web: cookie `HttpOnly; Secure; SameSite=Strict; Path=/api`. APK: token en `@capacitor/preferences` + cabecera, `allowBackup=false`.
- 401 ⇒ cola en pausa, nunca borrada. CORS: `http://localhost:5175` y `https://localhost`.

### P2 · APK con red
- Capacitor, `appId`, icono/splash paleta C; plugins `app`, `preferences`, `network`, `haptics`, `status-bar`, `splash-screen`, `keyboard`.
- Botón atrás (cierra hoja → `router.back()` → minimizar), SW desactivado en nativo, CSP por meta, zonas seguras, teclado.
- Keystore propio fijo `mypr.jks` (fuera del repo), `assembleDebug` sin R8, `allowBackup=false`.
- Aceptación: APK instalado en el Pixel con todo funcionando con red.

### P3 · Cronómetro en vivo (Hito 1)
- Plugin propio Kotlin: notificación ongoing con `setUsesChronometer` + `setChronometerCountDown` + `setWhen`; alarma exacta de fin (`ELAPSED_REALTIME_WAKEUP`, `USE_EXACT_ALARM`) y `setTimeoutAfter` de respaldo; canales `descanso_en_curso` y `descanso_fin` (alarma, con interruptor); acciones +15 s/Pausa/Cerrar por `BroadcastReceiver`; estado en `SharedPreferences`; Live Updates en Android 16.
- Lógica de estado en Kotlin puro con pruebas JUnit; web lee el estado al volver a primer plano y silencia su propio pitido en nativo.

### P4 · Backend apto para offline
- `novaSerie` atómica con `ClientId` (índice único `(UserId, ClientId)`), `CargaTotal` por `SUM`, comprobación de pertenencia; 404 tipados en `editSerie`/`toggle`/`delete`; `setOrdenSeries` idempotente; `deleteEntreno` en batch; `entrenoClientId`; `Data` del cliente acotada; migración `0013`.
- Contrato de errores de la cola: 2xx hecho, 404/410 descartar, 400/409/422 conflicto, 401 pausar, 5xx/red reintentar.
- Pruebas de integración contra D1 local.

### P5 · Capa offline (Hito 2)
- Instantánea por usuario en IndexedDB + cola en serie; ids locales negativos; entreno de hoy local único; «deshacer» en la cola con retardo 6 s; coach con cola vacía; indicador de pendientes. Fuera: gráficas, historial, ejercicios offline.

## 3. Decisiones tomadas por defecto (reversibles)
Capacitor 9 con Node 24 (fnm); aviso de fin como alarma con interruptor; Live Updates activadas; `com.eloirebollo.mypr`.
