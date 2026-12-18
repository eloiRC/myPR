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
- `novaSerie` atómica con `ClientId` (índice único `(UserId, ClientId)`), `CargaTotal` por `SUM`, comprobación de pertenencia; 404 tipados en `editSerie`/`toggle`/`delete`; `setOrdenSeries` idempotente; `deleteEntreno` en batch; `entrenoClientId`; `Data` del cliente acotada; migración `0014` (la `0013` es la de sesiones). Contrato de la cola: `docs/PLAN-p4-contrato-cola.md`.
- Contrato de errores de la cola: 2xx hecho, 404/410 descartar, 400/409/422 conflicto, 401 pausar, 5xx/red reintentar.
- Pruebas de integración contra D1 local.

### P5 · Capa offline (Hito 2)
- Instantánea por usuario en IndexedDB + cola en serie; ids locales negativos; entreno de hoy local único; «deshacer» en la cola con retardo 6 s; coach con cola vacía; indicador de pendientes. Fuera: gráficas, historial, ejercicios offline.

## 3. Decisiones tomadas por defecto (reversibles)
Capacitor 9 con Node 24 (fnm); aviso de fin como alarma con interruptor; Live Updates activadas; `com.eloirebollo.mypr`.

## 4. Paleta y háptica (peticiones del 2026-12-18)

### Contraste (próxima pasada de diseño, tras P3)
- Problema medido: dígitos violeta #7A40B5 = 6,2:1 pero con trazo fino y segmentos fantasma casi iguales al fondo (1,3:1); etiquetas n6 = 5,3:1.
- Propuesta C2 (misma identidad, más contraste): dígitos #3A1A66 (13,1:1), trazo de segmento de 10 a 14, fantasma más suave, etiquetas #4A3F59 (8,8:1), botón #5F2D94 (8,2:1), tarjeta blanca.
- Propuesta D (tema oscuro «pizarra y lima»): fondo #0E1014, tarjeta #171A21, dígitos #C8F23A (14,7:1), texto secundario #AEB6C4 (9,3:1), rojo #FF7A6B (6,8:1).
- Se cambia solo `style.css`, `SegDisplay.vue` (grosor) y tokens; el APK lo hereda. Decidir C2 o D (o ambas con interruptor de tema).

### P6 · Háptica y avisos (después de P3; reutiliza el plugin nativo)
- Capa `useHaptica()` con interfaz común: nativo = `VibrationEffect.Composition` de Android (primitivas CLICK, TICK, LOW_TICK, THUD, QUICK_RISE; el Pixel 7 las soporta, con comprobación `areAllPrimitivesSupported` y reserva a `createWaveform`); web = `navigator.vibrate` donde exista.
- Eventos: serie hecha (CLICK nítido; récord = doble pulso ascendente); fin del descanso (patrón largo y fuerte, a la vez que la notificación de alarma); paso entre tarjetas y scroll con snap (TICK suave en cada cambio de tarjeta, sin repetirse mientras se arrastra); borrar/deshacer (THUD corto); error (dos pulsos secos).
- Ajustes en Perfil: intensidad (apagado / suave / normal / fuerte) y respetar el modo del sistema.
- Aviso de respuesta del entrenador IA: canal propio `coach_respuesta` (importancia media, vibración corta, sin sonido por defecto) con notificación local solo si la app está en segundo plano; en primer plano, solo háptica. Necesita enlazar el fin del `ChatJob` (hoy se sondea): mientras la app esté abierta basta el sondeo y una notificación local; si se quiere avisar con la app cerrada, hará falta push (FCM), fuera de alcance por ahora.
- Pruebas: dispositivo real (el emulador no vibra) con una pantalla de calibración en Perfil que dispare cada patrón.
- **Estado (implementado, sin probar en dispositivo):** plugin `Haptico` (`PatronesHaptico.kt` puro + `HapticoMotor.kt`), `src/native/haptico.ts`, panel «Vibración» en Perfil con «Probar», plugin `Notificaciones` (`mostrarCoach`, canal `coach_respuesta`) y sondeo lento del coach con la app oculta. Lista de pruebas: `docs/APK-pruebas-P6.md`. **Límite explícito (sin FCM ni servicio, decisión tomada):** el aviso del entrenador en segundo plano solo llega si la respuesta termina en los primeros segundos, mientras Android deja correr el WebView (en Android 14+ el freezer de apps en caché lo congela a los ~10 s; las respuestas tardan 20-60 s). Con la app cerrada no hay aviso. Al volver a la app se ve la respuesta; así lo avisa Perfil junto al ajuste de vibración. El sondeo oculto tiene tope de 3 min. Alternativas si hace falta fiabilidad: servicio en primer plano corto (`shortService`) con sondeo en Kotlin, o FCM.

## 5. Rediseño de la página principal (decisión del 2026-12-18)

Elegido por el usuario: la dirección **B «Constancia»** como base (marcadores de racha y PR arriba, calendario de calor de 12 semanas tipo GitHub, barras LED de series por grupo muscular) más la **tira semanal de la dirección A**. Propuestas y datos en `docs/research/diseno-pagina-principal/` (PNG y `propuestas.md`).
- Datos: la tira semanal y el calendario salen de `getEntrenos`; racha, PR y series por grupo muscular necesitan un endpoint agregado `getResumenEntrenos` (backend pequeño, solo lectura).
- Accesibilidad: cada celda del calendario indica su nivel también con número de barras o texto, no solo por color; alternativa en tabla; respeta `prefers-reduced-motion`; háptica TICK/CLICK al tocar celdas (P6).
- La gráfica de carga actual se sustituye o se enriquece con el calendario y, opcionalmente, el ecualizador de A.
- Orden: tras desplegar P4, antes de P5 (P5 reescribe la capa de datos y toca las mismas vistas). Implementación + revisión Opus.
- **Vista del calendario (petición del usuario):** interruptor en el propio bloque con dos modos: «Detallada» (cada celda con barras de nivel, por defecto, apta para daltonismo) y «Solo color» tal cual GitHub (celdas lisas, 5 niveles de lima de menos a más luminosidad, sin barras ni números). El modo se guarda en las preferencias del usuario. En «Solo color» se mantienen las etiquetas accesibles de cada celda («12 mar: 3 series, nivel 2») y la tabla alternativa, y la rampa va en pasos monótonos de luminosidad para que se distinga también sin ver el matiz.
