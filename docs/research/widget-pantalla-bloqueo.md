# Widget en pantalla de bloqueo para MyPR (Pixel 7) - investigación

Fecha de la investigación: 2026-12-18. Solo lectura web; no se ha probado nada en un dispositivo.

## Veredicto

- **Posible en un Pixel 7 hoy**: SÍ existen widgets en la pantalla de bloqueo de móviles Pixel desde Android 16 QPR2 (estable el 2025-12-02, Pixel 6 y posteriores, Pixel 7 incluido). El Pixel 7 además recibió Android 17 estable (2026-06-16) y Android 17 QPR2 (2026-11-10). Cualquier AppWidget normal puede aparecer ahí sin cambios, salvo que declare `not_keyguard`.
- **Pero no es una "pantalla de bloqueo" clásica**: viven en una página aparte a la que se llega deslizando desde el borde derecho (modo "hub"), hay que activar un interruptor (Ajustes > Pantalla y tacto > Pantalla de bloqueo > Widgets en pantalla de bloqueo), caben 3 widgets por página y se pueden ver sin desbloquear. No aparecen sobre el reloj de la pantalla de bloqueo principal.
- **Interactividad con el móvil bloqueado: NO verificada y probablemente limitada.** La documentación oficial solo habla de lanzar actividades (exige autenticación salvo `android:showWhenLocked="true"`). Dos medios (9to5Google, How-To Geek vía Yahoo) dicen que tocar un widget pide desbloquear. No encontré ninguna fuente que diga que un botón con `PendingIntent` de broadcast se ejecute sin desbloquear. Hay que probarlo en el Pixel 7 antes de comprometerse.
- **Lo que sí se puede garantizar**: una notificación ongoing con `RemoteViews` personalizado (con cronómetro y acciones) visible en el bloqueo, o un widget en la home. La opción "Live Updates" de Android 16 NO sirve para vista personalizada (prohíbe `RemoteViews`).
- **Recomendación**: notificación ongoing con vista personalizada + acciones (1,5-3 días) como pieza principal de la sesión, y widget de pantalla de inicio con Glance/RemoteViews (3-5 días) reutilizable también en la página de widgets del bloqueo. Hacer primero un spike de 0,5 días para medir si los botones del widget funcionan con el móvil bloqueado.

## Tabla de evidencias

| Dato | Fuente | Fecha | Notas |
|---|---|---|---|
| Widgets de bloqueo lanzados en Pixel Tablet; llegan a móviles en la versión posterior a Android 16 QPR1 | https://android-developers.googleblog.com/2025/03/widgets-on-lock-screen-faq.html | 2025-03-06 | FAQ oficial. Único opt-out: categoría `not_keyguard` en el XML appwidget-provider (carpeta `xml-36`, constante `WIDGET_CATEGORY_NOT_KEYGUARD`). Tamaño aprox. 4x3 celdas en tablet. Mismos requisitos que un widget normal. Lanzar actividad desde bloqueo exige autenticación o `showWhenLocked="true"`. El OEM decide el disparador (carga/dock). Sin requisitos CDD propios. |
| Beta 1 de Android 16 QPR2 añade segunda página de bloqueo en móviles ("hub mode") | https://9to5google.com/2025/08/20/android-qpr2-lock-screen-widgets/ | 2025-08-20 | Se abre deslizando de derecha a izquierda. Interruptor en ajustes. Editar o tocar widgets requiere dispositivo desbloqueado (según el artículo). |
| Detalle de uso en Pixel: 3 widgets por página, varias páginas, ver y usar sin desbloquear; editar pide huella | https://www.androidauthority.com/lock-screen-widgets-on-phones-android-16-qpr2-3589668/ | 2025-08-20 | Contradice parcialmente a 9to5Google sobre "usar" sin desbloquear. No menciona requisito de carga. |
| Estable en Pixel 6 y posteriores; cualquier widget existente vale; por defecto Gemini, Pixel Weather, Google Finance; hasta 3 widgets estándar por página | https://www.androidauthority.com/android-16-qpr2-lock-screen-widgets-pixel-phones-how-use-3621781/ | 2025-12-04 | Artículo "cómo usarlo". |
| Android 16 QPR2 estable desde el 2 de diciembre de 2025; Pixel 7/7 Pro/7a elegibles; función aún etiquetada beta; ver sin desbloquear, autenticar para abrir una app | https://9to5google.com/2025/12/02/android-16-qpr2-pixel/ | 2025-12-02 | Resumen vía búsqueda; no abrí la página completa. |
| Android 17 estable en Pixel; Pixel 7 en la lista | https://9to5google.com/2026/06/16/google-android-17-pixel-launch/ y https://www.gizmochina.com/2026/06/17/stable-android-17-rolling-out-to-google-pixels-check-eligible-devices-new-features-and-more/ | 2026-06-16/17 | Lista de dispositivos tomada de Gizmochina (secundaria). |
| Android 17 QPR2 en Pixel | https://9to5google.com/2026/11/10/android-17-qpr2-pixel/ | 2026-11-10 | Solo vista en resultados de búsqueda. |
| Rediseño de personalización de bloqueo (páginas de widgets, media) en Android 17 QPR3 beta | https://www.techtimes.com/articles/328609/20261006/pixel-lock-screen-overhaul-spotted-android-17-qpr3-beta-media-tab-added.htm y https://www.androidauthority.com/google-wallpaper-style-app-lock-screen-customization-teardown-3718877/ | 2026-10 | Solo resultados de búsqueda. Futuro, no disponible; puede cambiar dónde viven los widgets. |
| Live Updates: no permiten `customContentView`/RemoteViews; requieren `POST_PROMOTED_NOTIFICATIONS`, `setRequestPromotedOngoing`, ongoing, título; estilos permitidos: estándar, BigText, CallStyle, ProgressStyle, MetricStyle; no usarlos para "acceso rápido a funciones" (usar widget o tile) | https://developer.android.com/develop/ui/views/notifications/live-update | leída 2026-12-18 | Descarta Live Updates para una vista personalizada. Un entreno activo sí es "iniciado por el usuario y en curso", pero los botones de "siguiente serie" encajan mal con la guía. |
| `Notification.Action.Builder.setAuthenticationRequired(boolean)`: true = el SO muestra el keyguard y exige autenticación antes de lanzar el intent; false = el SO decide | https://developer.android.com/reference/android/app/Notification.Action.Builder | leída 2026-12-18 | Con false NO está garantizado que se ejecute bloqueado: "el SO decide". Desde Android 12 (target S) los broadcast/servicios de acciones no pueden iniciar actividades. |
| Actualización de widgets: `updatePeriodMillis` mínimo 30 min; actualización por interacción vía PendingIntent a Activity/Broadcast/Service; `partiallyUpdateAppWidget`; límite de memoria de bitmaps en Android 17; ANR a 10 s en receivers, usar `goAsync`/WorkManager; `FLAG_RECEIVER_FOREGROUND` para priorizar | https://developer.android.com/develop/ui/views/appwidgets/advanced | leída 2026-12-18 | |
| Tipos de widget, botones compuestos desde Android 12, Glance como vía recomendada | https://developer.android.com/develop/ui/views/appwidgets/overview | leída 2026-12-18 | |
| Plugins Capacitor de widgets: `@capgo/capacitor-widget-kit` (iOS orientado), `capacitor-widget-bridge` (kisimediaDE, guía DEV), `alesmraz/capacitor-native-widgets`, `capacitor-widget-image-store`; patrón DIY con `@capacitor/preferences` + broadcast | https://dev.to/kisimedia/add-widgets-to-your-capacitor-app-ios-android-14h8 , https://capgo.app/docs/plugins/widget-kit/ , https://forum.ionicframework.com/t/capacitorjs-2024-is-there-a-way-to-add-widgets-for-apps/242306 | varias | No verifiqué fechas de commit ni mantenimiento de ninguno. |

## Respuestas por punto

### 1. Soporte en la pantalla de bloqueo de móviles

- Android 5 eliminó los widgets de keyguard; Android 15 QPR1 los devolvió en Pixel Tablet (2024); Android 16 QPR2 (estable 2025-12-02) los trae a móviles Pixel; Android 17 y QPR2 (2026-11-10) siguen con el mismo modelo. Pixel 7 está en la lista de elegibles de ambas versiones.
- Opt-in del desarrollador: **ninguno**. El FAQ oficial solo define el opt-out `not_keyguard`. No hay evidencia en lo que leí de una categoría `keyguard` nueva obligatoria. (No verifiqué si la antigua `widgetCategory="keyguard"` sigue aceptada: no lo encontré.)
- Glance: no encontré documentación específica de Glance para bloqueo; al ser AppWidgets normales deberían funcionar igual (inferencia, no verificado).
- Tamaño: 3 widgets estándar por página en móvil (Android Authority), la mayoría puede ocupar 2 huecos, algunos una página entera. El FAQ cita ~4x3 celdas en tablet. Un widget de 4x2 o mayor para la serie actual es razonable, pero el ancho real en el Pixel 7 sin verificar.
- Solo hub/dock: en Pixel la página es accesible deslizando siempre que el interruptor esté activo; el artículo de Android Authority no menciona requisito de carga. 9to5Google sí describe visualización automática al cargar como opción. No se muestra encima de la pantalla de bloqueo principal.
- Los usuarios deben activarlo manualmente; la app no puede forzarlo.

### 2. Alternativas

(a) **Widget de inicio (RemoteViews/Glance)**. Botones con `setOnClickPendingIntent` a un `BroadcastReceiver` funcionan sin abrir la app. Cronómetro de cuenta atrás: `Chronometer` es una vista permitida en RemoteViews con `setChronometerCountDown` (API 24+), así el widget cuenta sin actualizaciones periódicas. No lo verifiqué en esta ronda en la documentación; confirmar en el spike. Actualización en vivo: solo cuando la app llama a `updateAppWidget`/`partiallyUpdateAppWidget` en cada acción; el periodo mínimo del sistema es 30 min. Este mismo widget aparece en la página de bloqueo.

(b) **Notificación ongoing**.
 - Live Updates/ProgressStyle de Android 16: NO permiten RemoteViews (doc oficial) y la guía los reserva para actividades con inicio y fin; no hay vista personalizada de ejercicio/peso/reps. Sí permiten texto estándar, BigText y acciones.
 - Vista personalizada clásica (`DecoratedCustomViewStyle` con RemoteViews + `Chronometer`): funciona en una notificación normal ongoing, visible en bloqueo con `VISIBILITY_PUBLIC` (el usuario debe permitir contenido sensible en bloqueo). Acciones: hasta 3 visibles (límite de plataforma, de memoria, no verificado en esta ronda).
 - Sin desbloquear: `setAuthenticationRequired(false)` solo significa "el SO decide" (doc oficial). Para broadcast el comportamiento habitual es ejecutar sin desbloquear si el dispositivo no tiene el ajuste de contenido sensible oculto, pero no lo verifiqué para Pixel 7 con Android 17. Probar.
 - Ya existe en el repo trabajo de notificación de descanso (`DescansoNotificaciones.kt`, `DescansoReceiver.kt`), lo que reduce el esfuerzo.

(c) **Tile de Quick Settings**: sirve para "marcar hecha / siguiente" con un toque, pero solo un estado simple; no muestra la serie completa. Los tiles pueden ejecutar código sin desbloquear si se marcan `unlockAndRun` no; por defecto en bloqueo piden desbloquear (no verificado en esta ronda). Esfuerzo bajo (1-2 días).

(d) **Accesos directos de pantalla de bloqueo** (esquinas inferiores): son solo atajos del sistema/Google Home; apps de terceros no pueden registrar uno propio de forma general (no verificado, conocimiento previo).

(e) **Always-on display / ambient**: sin API para terceros; solo lo que ya muestra el sistema de notificaciones (icono + cronómetro de notificación ongoing aparece en AOD). No es una vía de desarrollo.

### 3. Interactividad sin desbloquear

- Documentado: lanzar actividad desde widget de bloqueo exige autenticación o `showWhenLocked="true"` (FAQ 2025-03-06).
- Reportado por prensa: tocar un widget pide desbloquear (How-To Geek vía Yahoo, 9to5Google). Ninguna fuente describe botones de broadcast funcionando bloqueado.
- No verificado: qué ocurre con un `PendingIntent.getBroadcast` de un botón de widget en un dispositivo bloqueado en Pixel 7. Hipótesis: el sistema pide autenticar para toda interacción de widget en el hub, por lo que el flujo bloqueado no sería "un toque".
- Almacenamiento cifrado: antes del primer desbloqueo (Direct Boot) solo está disponible el almacenamiento protegido por dispositivo (DE); tras el primer desbloqueo, el almacenamiento CE está disponible aunque la pantalla esté bloqueada. Por tanto, tras el primer desbloqueo una acción de receiver puede leer SharedPreferences normales. Es conocimiento general de Android, no de las fuentes anteriores.

### 4. Ruta de implementación en Capacitor

- No hay plugin oficial. Opciones comunitarias (capgo widget-kit, capacitor-widget-bridge, capacitor-native-widgets, patrón DIY Preferences+broadcast) sin verificar mantenimiento; con Kotlin propio ya en el proyecto (`DescansoPlugin.kt`) lo más razonable es no depender de ellos.
- Estado compartido: el plugin Kotlin escribe un JSON de "serie actual" (ejercicio, nº de serie, peso, reps, fin de descanso) en SharedPreferences (el repo ya tiene `DescansoAlmacen.kt`/`EstadoDescanso.kt`) y llama a `AppWidgetManager.updateAppWidget`.
- Acción con la app cerrada: el `BroadcastReceiver` (o `WorkManager` con `goAsync`) aplica "marcar hecha / siguiente" sobre el JSON local, anota la operación en una cola local (outbox) y actualiza el widget y la notificación. Al abrir la WebView, JS lee la cola y la sincroniza con el backend de Cloudflare (la cola offline ya planificada). Con red, el receiver podría enviar directo, pero conviene dejar la sincronización a la app para evitar duplicados. Hay que definir ids idempotentes por serie.
- Batería: sin actualizaciones periódicas (`updatePeriodMillis=0`) y con `Chronometer` el coste es mínimo; solo se actualiza en acciones.
- Riesgo principal: dos fuentes de verdad (WebView y Kotlin) para la serie actual; hay que fijar que el estado vive en el almacén nativo durante la sesión o replicarlo con cuidado.

## Opciones y esfuerzo (1 desarrollador, estimación propia)

| Opción | Cubre | Esfuerzo | Riesgo |
|---|---|---|---|
| Spike: widget mínimo con 2 botones de broadcast, probado en el Pixel 7 con el móvil bloqueado | Resuelve la duda de la interactividad bloqueada | 0,5 día | Bajo |
| Notificación ongoing con RemoteViews + cronómetro + 2-3 acciones | Datos completos y botones en bloqueo (visibles), sin tocar el sistema de widgets | 1,5-3 días (ya hay base de notificaciones de descanso) | Medio: ajuste de privacidad del usuario, política de acciones en bloqueo |
| Widget de inicio (RemoteViews o Glance) con datos completos y botones; aparece también en la página de widgets del bloqueo | Ejercicio, serie, peso, reps, cuenta atrás, 2 botones | 3-5 días (RemoteViews 3-4; Glance +1 por curva de aprendizaje) | Medio: interactividad bloqueada sin verificar |
| Tile de Quick Settings | Acción rápida de "siguiente/hecha" | 1-2 días | Bajo, pero información pobre |
| Live Update (ProgressStyle) | Solo texto/progreso | 1-2 días | Alto: sin vista personalizada; guía lo desaconseja para acceso rápido |

## Recomendación

1. Spike de medio día en el Pixel 7 (bloqueado y desbloqueado) para decidir.
2. Construir la **notificación ongoing con vista personalizada y acciones** como experiencia principal durante el entreno, apoyándose en lo ya hecho para el descanso. Es lo único con garantía de visibilidad en bloqueo sin que el usuario configure nada.
3. Añadir el **widget** (RemoteViews, no Glance, para minimizar dependencias) como segundo paso; se verá en la home y en la página de widgets del bloqueo. No prometer al usuario "un toque sin desbloquear" hasta confirmar con el spike.
4. No usar Live Updates para esta vista. No esperar a Android 17 QPR3: el rediseño de bloqueo es beta y puede mover los widgets.

## No verificado

- Si los botones de widget con `PendingIntent` de broadcast funcionan con el Pixel 7 bloqueado (clave).
- Si existe requisito de carga o posición para que aparezca la página de widgets en móvil Pixel (fuentes distintas dicen cosas diferentes).
- Soporte actual de la categoría `keyguard` antigua y existencia de nuevos metadatos en Android 17.
- Soporte de Glance específico para bloqueo.
- Límite de 3 acciones, comportamiento de acciones de notificación en bloqueo en Android 17, `Chronometer` en RemoteViews y comportamiento de tiles en bloqueo: de conocimiento general, no confirmados con fuente en esta ronda.
- Estado de mantenimiento de los plugins Capacitor de widgets.
- Varias fuentes secundarias (TechTimes, Gizmochina, Yahoo/How-To Geek) vistas solo como resultados de búsqueda.
