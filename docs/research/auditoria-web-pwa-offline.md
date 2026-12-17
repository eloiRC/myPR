# Auditoría web / PWA / offline antes del APK

Fecha: 2026-12-17. Alcance: `mypr-fr` (Vue 3 + Vite + vite-plugin-pwa) y backend `src/index.ts` + `src/jwt.ts` (Worker de Cloudflare). Solo lectura: no se ha ejecutado la app ni tocado producción. Todo lo que no he podido comprobar leyendo código o `dist/` está marcado como **(suposición)**.

Guías de *modern-web-guidance* usadas: `security`, `performance`, `privacy`, `sanitize-untrusted-html`, `trusted-types`, `optimize-image-priority`, `visually-stable-font-fallbacks`, `restrict-outbound-connections`, `install-web-app`. Aviso: el catálogo local **no tiene guías de service worker, offline, Wake Lock, Notifications, Background Sync ni manifest**. Esos puntos salen de mi conocimiento de la plataforma y están marcados "sin guía" en la tabla.

## Estado actual verificado (resumen)

- **Service worker**: generado por Workbox (`dist/sw.js`), `registerType: 'autoUpdate'` con `skipWaiting` y `clientsClaim`. Precachea el shell (15 URLs: `index.html`, JS, CSS, 7 woff2, `mypr.png`, manifest). Tiene `NavigationRoute` hacia `index.html`, así que **la app arranca sin red** una vez instalada.
- **Datos**: el SW no cachea nada de `/api`. Es lógico, porque todas las llamadas son `POST`, que Workbox no cachea. Sin red, ninguna pantalla puede cargar datos.
- **Sesión**: JWT HS256 de 7 días, sin refresh token, guardado en `localStorage` junto a `userId` y `exp`.
- **Temporizador de descanso**: basado en marca de tiempo (`finMs`), persistido en `localStorage`, con `setInterval` de 250 ms. Recalcula al volver la pestaña a primer plano. No hay Wake Lock ni notificación.
- **Escrituras**: online-first. Una serie marcada se revierte si falla la red; las demás escrituras muestran error.

---

## (a) Tabla priorizada de hallazgos

Orden: severidad y luego impacto en los tres objetivos del APK (offline, temporizador en segundo plano, sesión larga). Esfuerzo: S < 0,5 día, M 1-3 días, L > 3 días.

| Id | Área | Archivo:línea | Qué falla o falta | Guía | Sev. | Cambio sugerido | Esf. |
|---|---|---|---|---|---|---|---|
| F01 | Offline / datos | `services/api.ts:12-47`, `views/DetalleEntreno.vue:239,303,434` | No hay capa de datos offline. Cada pantalla hace `apiFetch` y, si falla, muestra error o revierte. Sin red no se puede abrir un entreno ni registrar series. | sin guía | alta | Cola de escrituras en IndexedDB (outbox) y caché de lectura (stale-while-revalidate) de entreno activo, ejercicios y grupos musculares. Detalle en la sección (b). | L |
| F02 | Idempotencia backend | `src/index.ts:211` (`nouEntreno`), `:232` (`novaSerie`) | `nouEntreno` y `novaSerie` no son idempotentes: un reintento tras timeout crea duplicados. No hay `requestId`/clave de idempotencia (el coach sí la tiene, `src/index.ts:800-805`). Los IDs son autoincrementales del servidor, así que el cliente no puede crear entidades offline con id estable. | sin guía | alta | Aceptar `clientId` (UUID) opcional en `nouEntreno`, `novaSerie`, `nouExercici`, con índice único `(UserId, ClientId)` y respuesta idéntica en el reintento. Prerrequisito de F01. | M |
| F03 | Sesión | `src/jwt.ts:8`, `src/index.ts:622,653` | JWT de 7 días fijos, sin refresh token, sin revocación. Al caducar hay que reescribir la contraseña. `exp` se repite en 3 sitios (y uno comentado). | `security` | alta | Access token corto (15-60 min) más refresh token opaco rotatorio (30-90 días) guardado con hash en D1. Detalle en (b). | M-L |
| F04 | Sesión / 401 | `services/api.ts:35-44`, `stores/auth.ts:14-19` | No hay manejo global de 401. Si el servidor rechaza el token (secreto rotado, usuario borrado) el cliente sigue "autenticado" hasta que pase `exp` local y cada pantalla muestra un error crudo (`invalid token`). Tampoco hay redirección a login tras un 401. | `security` | alta | En `apiFetch`, ante 401 intentar refresh una vez y, si falla, `logout()` más `router.push('/login')`. Distinguir 401 de error de red para no cerrar sesión sin conexión. | S |
| F05 | Sesión offline | `stores/auth.ts:14-19` | `isAuthenticated` depende de `exp` local. Con token caducado y sin red, el guard `requireAuth` manda a `/login`, y desde `/login` no se puede entrar sin red. El usuario pierde acceso a su entreno en el gimnasio. | `security` | alta | Con refresh token de larga vida, tratar "token caducado + sin red" como sesión válida en modo lectura/cola y refrescar al volver la red. No expulsar por `exp` si `navigator.onLine === false`. | S-M |
| F06 | Temporizador / segundo plano | `components/RestTimer.vue:63-110` | Con la pantalla bloqueada o la app en segundo plano, `setInterval` se suspende o se estrangula. Al terminar el descanso no suena nada ni vibra hasta que el usuario vuelve: `finalizar()` solo se ejecuta en `tick()`, que no corre. `visibilitychange` solo recalcula al volver y entonces dispara el pitido tarde. El cálculo de tiempo restante es correcto (marca de tiempo), lo que falla es el **aviso**. | sin guía (`efficient-background-processing` va en sentido contrario) | alta | En web: Notification con `showNotification` programada desde el SW es poco fiable. En el APK: notificación local programada con `AlarmManager` (plugin Capacitor `@capacitor/local-notifications` o un plugin propio). Programar al iniciar o ajustar, cancelar al pausar o cerrar. Ver (b). | M |
| F07 | Temporizador / pantalla | (ausente) `RestTimer.vue`, `DetalleEntreno.vue` | No se usa Screen Wake Lock. La pantalla se apaga en medio de un entreno y con ella se pierde el feedback del temporizador. No encontré `wakeLock` en `src/`. | sin guía | media | `navigator.wakeLock.request('screen')` mientras `estado` está en marcha o el entreno está abierto; volver a pedirlo en `visibilitychange` (el bloqueo se libera al ocultar). Comprobar la característica. En Capacitor, plugin `keep-awake`. Que sea ajuste opt-in por batería. | S |
| F08 | Temporizador / audio | `components/RestTimer.vue:29-52` | El `AudioContext` se crea dentro de `pitar()`, es decir, al terminar el descanso y no por un gesto del usuario. En Chrome/Android sin gesto previo en esa página el contexto puede quedar `suspended`. El pitido puede no sonar en el primer descanso tras abrir la app. **(suposición)** que falle: depende de la política de autoplay y del engagement de la PWA instalada. | sin guía | media | Crear y reanudar el `AudioContext` en el primer gesto (al marcar la serie que arranca el descanso, `iniciar()`), no al terminar. Alternativa: `<audio>` con un tono precargado. | S |
| F09 | Temporizador / precisión | `components/RestTimer.vue:73`, `views/DetalleEntreno.vue:680` | Hay dos `setInterval` periódicos: el de 250 ms (solo mientras hay temporizador, correcto) y el de 1 s del reloj de sesión (`relojTimer`), que corre siempre aunque la pestaña esté oculta. Sin pausa en segundo plano. | `performance` (`efficient-background-processing`) | baja | Pausar `relojTimer` con `document.hidden` y recalcular al volver (ya se calcula desde `Date.now()`). | S |
| F10 | Temporizador / reloj | `useRestTimer.ts:26-36,288`, `RestTimer.vue:19` | Todo se basa en `Date.now()`. Si el usuario cambia la hora del sistema o hay un salto de reloj (NTP, cambio de zona), el descanso salta. El estado restaurado tiene una gracia de 10 s tras terminar (`GRACIA_RESTAURAR_MS`). | `js` (fechas) | baja | Aceptable para este caso. Opción: guardar también `performance.now()`/`monotonic` en la sesión actual. No prioritario. | S |
| F11 | SW / actualización | `vite.config.ts:10`, `dist/registerSW.js` | `autoUpdate` con `skipWaiting`+`clientsClaim` recarga la app en caliente al desplegar. Con un temporizador o un formulario a medias eso puede interrumpir el entreno. No hay aviso "nueva versión". Además el chunk nuevo puede no coincidir con la API vieja durante la ventana de despliegue. | sin guía | media | Pasar a `registerType: 'prompt'` y mostrar un toast "Actualizar" que solo se aplica entre series (o al abrir la app). En el APK, la actualización del shell dependerá del empaquetado (ver (b)). | S-M |
| F12 | SW / caché de API | `vite.config.ts:39-44` | `workbox` solo tiene `globPatterns` y `maximumFileSizeToCacheInBytes`. Sin `runtimeCaching`, sin `navigateFallbackDenylist`. La API es `POST` y no es cacheable por Workbox, así que añadir una "caché de API" no sirve; hay que hacerlo en la capa de datos (F01). Además `maximumFileSizeToCacheInBytes: 4 MB` es innecesario: el mayor archivo precacheado es `mypr.png` (0,95 MB). | sin guía | media | Quitar el límite alto (o bajarlo a 1 MB para que `mypr.png` grande avise). Añadir `navigateFallbackDenylist: [/^\/api/]` por si en el futuro hay `GET`. Mover las lecturas a `GET` cacheables o a IndexedDB. | S |
| F13 | Manifest | `vite.config.ts:12-38`, `dist/manifest.webmanifest` | Iconos: un único `mypr.png` de 1254x1254 (999 KB) declarado como 192, 512 y 512 `any maskable`; los `sizes` no coinciden con la imagen real. Un icono `any maskable` en el mismo archivo con la silueta completa se recorta mal en Android (la máscara corta los bordes). El manifest no define `id`, `lang` (sale `en`; la app está en español), `categories` ni `screenshots`. `start_url` y `scope` son `/` (correcto). | `install-web-app` (parcial) | media | Generar 192x192, 512x512 y un maskable propio con zona segura del 80 %; separar `purpose: "any"` y `"maskable"`; añadir `id: "/"`, `lang: "es"`, `description` ya existe. Optimizar `mypr.png` (<50 KB). Android adaptive icon para el APK. | S |
| F14 | Manifest / orientación | `vite.config.ts:19` | `orientation: 'portrait'` fijo. Aceptable, pero en tablets o con teclado externo es limitante. El APK lo definirá en su propio manifest. | sin guía | baja | Mantener o usar `portrait-primary`; decidir según el APK. | S |
| F15 | Seguridad / token | `stores/auth.ts:41`, `services/api.ts:4` | El JWT vive en `localStorage`, legible por cualquier script (XSS). La guía `security` lo desaconseja. Mitigación actual: el chat escapa el HTML (`utils/chatMarkdown.ts`) y la CSP limita orígenes, pero `script-src` permite `'unsafe-inline'`. En Android, `localStorage` del WebView no está cifrado. | `security` | media | En web: refresh token en cookie `HttpOnly; Secure; SameSite` y access token solo en memoria. En el APK: almacenamiento seguro (Keystore) para el refresh token. Ver (b). | M |
| F16 | CSP / cabeceras | `mypr-fr/_headers` | CSP sin `object-src 'none'`, `base-uri 'none'`, `frame-ancestors`; `script-src` con `'unsafe-inline'` (no hay inline scripts en `index.html`, probablemente innecesario) **(suposición: faltaría comprobar el build)**. `connect-src` lista `https://mypr.workers.dev`, que debe coincidir con `VITE_API_URL` de `.env.production` (no he comparado el valor para no exponerlo en el informe). `HSTS` sin `preload`. Falta `Cross-Origin-Opener-Policy`. `_headers` termina sin salto de línea y `_redirects` va pegado en la misma línea en la lectura; verificar que Cloudflare los lee bien. | `security` | media | `script-src 'self'`; añadir `object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`. Probar primero en `Content-Security-Policy-Report-Only`. | S |
| F17 | Chat / XSS | `components/Chatbot.vue:451`, `utils/chatMarkdown.ts:1-30` | `v-html` con markdown propio. Mitigado: `escapeHtml` antes de formatear, y solo se generan `strong/em/code/h*/ul/ol/table`. No hay enlaces ni imágenes, lo que reduce mucho el riesgo. Riesgo residual: un fallo futuro al añadir enlaces. Hay tests (`chatMarkdown.test.ts`). | `sanitize-untrusted-html`, `trusted-types` | baja | Mantener. Como defensa en profundidad, pasar el resultado por `Element.setHTML()` con `Sanitizer` cuando esté disponible (aún no es Baseline: **(suposición)**, comprobar soporte en el WebView objetivo) o añadir `require-trusted-types-for 'script'` en modo report-only. | S |
| F18 | Red / robustez | `services/api.ts:29,66` | `fetch` sin `AbortController` ni timeout. En una red mala (gimnasio) la petición puede colgarse indefinidamente y el botón queda en "guardando". Sin reintentos con backoff para errores de red. `apiFetch` no distingue error de red (`TypeError`) de error HTTP; el mensaje al usuario es el de la excepción nativa ("Failed to fetch"). | sin guía | media | Timeout (p. ej. 15 s) con `AbortSignal.timeout`, reintento con backoff solo en lecturas e idempotentes, error tipado `OfflineError`/`HttpError` para que la UI muestre "sin conexión". | S |
| F19 | Red / estado | (ausente) | No se usa `navigator.onLine` ni eventos `online`/`offline`; no hay indicador de modo sin conexión ni de cambios pendientes. | sin guía (`spinner`/`skeleton` cubren solo carga) | media | Composable `useOnline` y un indicador discreto en la barra inferior; contador de "N cambios pendientes de subir". | S |
| F20 | Carga / bundle | `router/index.ts:2-8`, `vite.config.ts:53-56` | Todas las vistas se importan de forma estática: el chunk `index` (144 KB) incluye las 7 vistas. `chart.js` (166 KB) está separado con `manualChunks`, pero lo importan `Entrenos.vue` y `DetalleEjercicio.vue` de forma estática, así que se descarga al abrir la app (precacheado, pero se parsea al arrancar). Chart.js solo se necesita en dos vistas secundarias. | `performance` | media | `component: () => import('../views/...')` en las rutas y dejar `chart` como chunk compartido de carga diferida. Con el shell precacheado el beneficio offline es nulo; el beneficio es el arranque en frío (APK en gama baja). | S |
| F21 | Carga / sourcemaps | `vite.config.ts:49` | `sourcemap: true` publica 2,2 MB de mapas con el sitio. No se precachean (el glob no incluye `.map`) pero quedan públicos. | `security` | baja | `sourcemap: 'hidden'` y subirlos solo a la herramienta de errores. | S |
| F22 | Imágenes | `public/mypr.png` (999 KB, 1254x1254), `index.html:5-6`, `dist/sw.js` | El favicon, el apple-touch-icon y los iconos del manifest son el mismo PNG de 1 MB. Se precachea en cada instalación. No hay `<link rel="icon">` ligero. El bot (`assets/bot-*.png`) pesa 11 KB, bien. | `performance` | media | Reexportar a 512 (≈30 KB), 192, 180 (apple), 32 (favicon) y un SVG. | S |
| F23 | Fuentes | `main.ts:5-11` | Barlow y Barlow Condensed alojadas y precacheadas (bien, buen trabajo offline). 7 archivos woff2 (≈155 KB) cargados al arrancar. `@fontsource` usa `font-display: swap`: hay salto de maquetación al sustituir la fuente. | `visually-stable-font-fallbacks` | baja | `font-size-adjust: from-font` en el contenedor y, si el CLS molesta, `<link rel="preload">` de las dos fuentes críticas. Considerar variables (un archivo por familia). | S |
| F24 | Chat / reanudación | `components/Chatbot.vue:176-260`, `services/chatPending.ts` | Bien resuelto: job en cola, `requestId` idempotente, estado pendiente en `localStorage` con TTL de 24 h y reanudación del polling; el polling se salta iteraciones con `document.hidden` (línea 187). Falta: tras volver del segundo plano, el sondeo espera al siguiente ciclo; si se pierde la red, `MAX_POLL_FAILURES` corta y descarta el pendiente (línea 195-199) aunque el job siga vivo en el servidor. | sin guía | baja | No descartar `pending` por fallos de red: pausar el sondeo y reanudar al evento `online`. Solo descartarlo si el servidor responde "Job no encontrado". | S |
| F25 | Almacenamiento | varios (`useRestTimer.ts`, `chatgpt.ts`, `chatPending.ts`) | Estado en `localStorage` (síncrono, ~5 MB, se puede borrar sin aviso). Para la cola offline y la caché habrá que usar IndexedDB y pedir `navigator.storage.persist()` para que el navegador no la expulse. | sin guía | media | Introducir una capa pequeña de almacenamiento (p. ej. `idb`) y llamar a `navigator.storage.persist()` tras el login. En el APK el WebView mantiene el almacenamiento mientras no se limpien datos. | M |
| F26 | Logout | `stores/auth.ts:62-76` | El logout borra solo claves con prefijos conocidos de `localStorage`. No borra caches del SW ni, cuando exista, IndexedDB. No invalida el token en el servidor. | `security`, `privacy` | media | Al añadir IndexedDB, limpiar también ahí. Llamar a un endpoint `/logout` que revoque el refresh token. Opcional: `Clear-Site-Data` en la respuesta. | S |
| F27 | Contraseña / registro | `stores/auth.ts:95-107`, `src/index.ts:611-634` | Fuera del objetivo pero relevante para sesión larga: `signup` devuelve el JWT pero el cliente lo ignora (`register` no llama a `setSession`). `login` usa `credentials: 'include'` sin que el servidor emita cookies. Mensajes de error del signup con texto crudo (`'este email ya esta registrado'` con código 500). | `security` | baja | Emitir cookie del refresh token en login/signup (necesario para F03). Usar 409 para email duplicado. | S |
| F28 | CORS / APK | `src/index.ts:46-53` | CORS solo admite `http://localhost:5175` y `https://myprfr.pages.dev`. Capacitor sirve la app desde `https://localhost` (Android) o `capacitor://localhost` (iOS); con una TWA el origen es el de producción. Sin añadir el origen del WebView las peticiones del APK fallarán por CORS. Además `credentials: true` con lista cerrada está bien. | `security` | alta (bloqueante para Capacitor) | Añadir `https://localhost` y `capacitor://localhost` (solo si se elige Capacitor). Evitar `*` con credenciales. | S |
| F29 | Zona horaria | `useRestTimer.ts`, `DetalleEntreno.vue:130-135,680` | Las marcas de tiempo del servidor son epoch en segundos (`Math.floor(Date.now()/1000)`), correcto y neutro. El reloj de sesión se calcula en cliente a partir de la primera serie "si es de hoy". No vi formateo de fechas con zona explícita; **(suposición)** que funciona bien porque usa epoch. Offline, `Data` de una serie la fijaría el servidor en el momento de la sincronización y no cuando se hizo. | `js` (fechas) | media | La cola offline debe enviar `data` (epoch del cliente) para que la serie conserve la hora real. Hoy `addSerieToDb` ignora cualquier fecha del cliente (`src/index.ts:234-236`). | S |
| F30 | Accesibilidad / estados | `components/RestTimer.vue:131,143` | Muy cuidado: región viva solo para el fin, `aria-label` dinámico. Sin hallazgos negativos; se anota porque la notificación nativa del APK debería mantener el mismo texto ("¡A por la siguiente serie!"). | `accessibility` | baja | Reutilizar el texto en la notificación. | S |

---

## (b) Preparación para el APK

### Qué funciona ya sin conexión

- Abrir la app instalada: el shell (HTML, JS, CSS, fuentes, icono) está precacheado y la navegación SPA cae en `index.html`. Verificado en `dist/sw.js` (15 entradas y `NavigationRoute`).
- El **temporizador de descanso** sigue contando: es local, sin red, y su estado sobrevive a una recarga (`mypr_rest_timer_estado`).
- Los **ajustes del temporizador** funcionan sin red: caché local más cola de un cambio pendiente (`useRestTimer.ts:183-198,300-312`). Es la única escritura con comportamiento offline real hoy.
- El chat conserva historial (12 h) y un job pendiente (24 h) en `localStorage`.

### Qué se rompe sin conexión

| Flujo | Qué pasa |
|---|---|
| Entrar (login/registro) | Falla; sin sesión previa no hay nada que hacer. |
| Abrir lista de entrenos / ejercicios / perfil | `isLoading` y luego error; no hay datos cacheados. |
| Abrir un entreno (`getEntreno`, `getExercicis`, `getGrupsMusculars`) | Error; la pantalla queda vacía. Peor: no hay copia local del entreno de hoy, que es el caso de uso principal. |
| Marcar una serie como hecha | Se actualiza en pantalla, pero al fallar `toggleSerieCompletada` se **revierte** y sale "Error al guardar el estado de la serie" (`DetalleEntreno.vue:239-243`). Aun así el temporizador arranca antes de la llamada, lo cual es bueno. |
| Añadir/editar/borrar serie, crear entreno, reordenar | Error y se pierde el dato tecleado. |
| Récords (PR) | Se calculan en el servidor (`addSerieToDb`, `checkPr`); offline no hay celebración ni cálculo. |
| Coach IA | Imposible (requiere LLM); es aceptable, solo debe avisar "sin conexión". |
| Sesión caducada | Con token caducado y sin red te manda a `/login` (F05). |

### Qué cambiar en el código web ANTES de envolver (para compartirlo entre web y APK)

Orden recomendado. Los cuatro primeros son pequeños y no dependen del empaquetado.

1. **Cliente HTTP robusto** (F18, F04, F19): timeout, errores tipados (red/HTTP/401), manejo global de 401, `useOnline`. Sin esto la cola no sabe cuándo reintentar.
2. **Idempotencia en el backend** (F02, F29): `clientId` (UUID v4) en `nouEntreno`, `novaSerie`, `nouExercici`, más `data` del cliente. `toggleSerieCompletada`, `editSerie` y `deleteSerie` ya son idempotentes por naturaleza (fijan un valor absoluto o borran por id), solo hay que tratar el 404 en borrado como éxito. `reorderSerie` usa `newIndex` absoluto; es razonable pero depende del orden en el momento del reenvío (revisar).
3. **Capa de almacenamiento** (F25): IndexedDB (`idb`) con tres almacenes: `cache` (respuestas de lectura con marca de tiempo), `outbox` (mutaciones con `clientId`, endpoint, cuerpo, intentos) y `meta` (usuario, versión). Pedir `navigator.storage.persist()`.
4. **Lecturas con caché** (F01): envolver `apiFetch` para las lecturas (`getEntrenos`, `getEntreno`, `getExercicis`, `getGrupsMusculars`, `getUser`) con estrategia *stale-while-revalidate*: devolver lo guardado y refrescar en segundo plano. Prioridad: el entreno de hoy y la lista de ejercicios.
5. **Cola de escrituras (outbox)** (F01): las escrituras se aplican primero en local (la UI ya es optimista en `crearSerie`/toggle), se encolan y se envían en orden con reintento y backoff. Ids temporales negativos o UUID para series creadas offline, con tabla de equivalencia al sincronizar. Resolución de conflictos: último en escribir gana para una serie sencilla; para borrados, el borrado gana. El temporizador y los PR son cosas que el cliente no debe calcular de nuevo: marcar el PR como "pendiente de confirmar" hasta sincronizar.
6. **Sincronización**: dispararla en `online`, al volver a primer plano (`visibilitychange`) y al abrir. `Background Sync` del SW solo existe en Chromium y no es fiable; en el APK la sincronización de verdad en segundo plano requiere el lado nativo (WorkManager), pero para este caso basta con sincronizar al abrir la app.
7. **Sesión larga** (F03-F05, F15, F26-F28): ver el apartado siguiente.
8. **Temporizador** (F06-F08): extraer una pequeña interfaz `AvisoDescanso { programar(finMs), cancelar() }` con implementación web (sonido, vibración y `Notification` si la pestaña está visible) e implementación nativa (alarma exacta). El código común (`useRestTimer.ts`) ya está bien separado: la lógica pura no depende del DOM.
9. **Pulir**: rutas con `import()` (F20), `registerType: 'prompt'` (F11), iconos (F13, F22), CSP (F16), `sourcemap: 'hidden'` (F21).

### Qué aportaría el envoltorio nativo y trade-offs

| | Trusted Web Activity (TWA / Bubblewrap) | Capacitor |
|---|---|---|
| Qué es | Chrome (la PWA) en pantalla completa dentro de una app Android, verificada con Digital Asset Links. | Un WebView propio con tus assets locales y un puente a plugins nativos. |
| Temporizador en segundo plano | **No aporta nada**: sigue siendo Chrome; en segundo plano se estrangula igual y no hay alarmas nativas. Solo queda Web Push (requiere servidor y conexión) o la API de notificaciones del SW. | **Sí**: `@capacitor/local-notifications` programa una notificación con hora exacta aunque la app esté cerrada (necesita permiso `SCHEDULE_EXACT_ALARM`/`USE_EXACT_ALARM` en Android 12+ y el permiso de notificaciones en Android 13+). Un servicio en primer plano permitiría un cronómetro en vivo en la barra de notificaciones, pero es más trabajo y consume batería. |
| Offline | El mismo SW y la misma caché del navegador. Ninguna ventaja sobre la PWA instalada. | Los assets van empaquetados en el APK (arranque siempre disponible, sin depender del SW ni de la caché del navegador). Se puede usar SQLite nativo si IndexedDB resulta limitado. |
| Almacenamiento seguro | No hay; mismo `localStorage` o cookie del navegador. | Plugin de almacenamiento seguro respaldado por Android Keystore para el refresh token (hay plugins comunitarios; elegir uno mantenido: **(suposición)** habrá que evaluar cuál). |
| Actualizaciones | Inmediatas (es la web). | Los assets van en el APK: cada cambio de la web exige publicar versión, salvo que se use actualización en vivo (Capawesome Live Update u otro; coste y complejidad). Hay que mantener la API compatible con versiones antiguas. |
| Origen y CORS | El de producción (`myprfr.pages.dev`), sin cambios. | `https://localhost`: añadir al CORS (F28). El `connect-src` de la CSP no se aplica igual; definirla en el `index.html` del paquete. |
| Coste de mantener | Muy bajo. | Medio: `android/`, plugins, firmas, Play Console. |
| Riesgo | Si el usuario borra datos de Chrome pierde la caché y la sesión. El rendimiento depende del Chrome instalado. | Dos entornos (web y WebView) que probar; versiones de WebView antiguas (relevante para `Sanitizer`, Wake Lock, etc.). |

**Recomendación (opinión, no medida)**: si el temporizador fiable en segundo plano es un objetivo central, **Capacitor**; una TWA no resuelve ese objetivo. Si se aceptara un temporizador que solo avisa con la app abierta, la PWA instalada ya basta y no hace falta APK. Con Capacitor, todo lo de la lista "antes de envolver" es común y no se tira nada.

### Cómo alargar la sesión de forma segura

Estado: JWT HS256 de 7 días, secreto único, sin lista de revocación, guardado en `localStorage`.

1. **Access token corto + refresh token rotatorio.**
   - Access JWT de 15-60 min (como hoy, pero corto), solo en memoria del cliente.
   - Refresh token **opaco** (32 bytes aleatorios) con vigencia de 60-90 días, guardado en D1 como hash (SHA-256) con `UserId`, `DeviceId`, `CreadoEn`, `UltimoUso`, `CaducaEn`, `RevocadoEn`, `ReemplazadoPor`.
   - Endpoint `/refresh`: valida, **rota** (emite uno nuevo e invalida el anterior) y devuelve un nuevo access. Si se presenta un refresh ya usado, se interpreta como robo y se revoca toda la familia de ese dispositivo.
   - Ventana de gracia de unos segundos para el reintento si se pierde la respuesta (típico en redes móviles), o la rotación dejará al usuario fuera por un fallo de red.
   - Vigencia **deslizante** (se renueva con el uso) con tope absoluto (p. ej. 180 días) para forzar un login ocasional.
2. **Dónde guardarlos.**
   - Web/PWA: refresh en cookie `HttpOnly; Secure; SameSite=Lax` (o `None` si el origen del front y del Worker difieren, como ocurre hoy: `pages.dev` frente a `workers.dev`, que es un contexto de terceros y puede bloquearse, **(suposición)**; lo más limpio es servir la API bajo el mismo dominio, p. ej. con una ruta `/api` de Cloudflare en el mismo sitio). Access en memoria.
   - Capacitor: refresh en almacenamiento seguro (Keystore), access en memoria; las cookies `HttpOnly` entre `https://localhost` y el Worker son contexto de terceros, así que **en el APK conviene enviar el refresh en el cuerpo/cabecera** y no por cookie. Habrá dos modos de cliente (web = cookie; app = cabecera), identificados por un campo explícito en la petición, no por adivinar el origen.
3. **Revocación.**
   - Botón "cerrar sesión en todos los dispositivos" y `/logout` que marca el refresh como revocado.
   - Revocar todos los refresh al cambiar la contraseña.
   - Lista de dispositivos activos en Perfil (opcional).
   - El access sigue siendo válido hasta que caduque (≤ 1 h): aceptable; si se quiere corte inmediato, añadir una versión de sesión (`SessionVersion` en `Users`) dentro del JWT y comprobarla en el middleware (cuesta una lectura en D1 por petición).
4. **Offline y caducidad.** Si el refresh sigue vigente pero no hay red, la app debe trabajar con la caché y la cola (F05), y renovar al volver la red. Nunca cerrar sesión por un fallo de red.
5. **Detalles del servidor.**
   - Un solo punto con la duración (hoy está repetida 3 veces en `src/index.ts`).
   - Cambiar `signup`/`login` para emitir el par de tokens.
   - Limitar intentos de login (no vi límite de tasa, **(suposición)**: no he leído todo `index.ts`) y revisar los 100 000 iteraciones de PBKDF2: están por debajo de lo recomendado hoy (OWASP sugiere 600 000 para PBKDF2-SHA256), pero el límite de CPU de Workers condiciona esto; fuera de este alcance.
   - `jwt_secret` rotable: incluir `kid` en la cabecera.
6. **Si solo se quiere "alargar" sin refresh** (mínimo viable): subir `exp` a 90 días. Es una línea (tres sitios) pero un token robado vale 90 días y no se puede revocar. **No lo recomiendo** salvo como paso intermedio.

---

## (c) Mejoras rápidas seguras para aplicar ya

Todas son pequeñas, locales y no cambian el contrato con el servidor.

1. **Manejo de 401 y errores de red en `apiFetch`** (F04, F18): timeout con `AbortSignal.timeout(15000)`, error tipado de red, y en 401 hacer `logout()` y volver a login. S.
2. **`useOnline` y un indicador de "sin conexión"** (F19). S.
3. **Crear/reanudar el `AudioContext` en el gesto que arranca el descanso** (F08). S.
4. **Wake Lock opcional** mientras haya descanso en marcha, con re-petición en `visibilitychange` (F07). S.
5. **Rutas con `import()` dinámico** (F20). S. Verificar que el SW sigue precacheando los chunks (sí: el glob incluye `**/*.js`).
6. **Iconos y `mypr.png`** (F13, F22): reexportar a tamaños reales, separar `any` y `maskable`, añadir `id` y `lang: 'es'` al manifest. S.
7. **Quitar `maximumFileSizeToCacheInBytes: 4 MB`** y añadir `navigateFallbackDenylist: [/^\/api/]` (F12). S.
8. **`sourcemap: 'hidden'`** (F21). S.
9. **Endurecer la CSP en modo `Report-Only` primero** (F16): `object-src 'none'; base-uri 'none'; frame-ancestors 'none'`, y probar `script-src 'self'`. S.
10. **No descartar el job de chat por fallos de red** (F24) y **pausar `relojTimer` con la pestaña oculta** (F09). S.
11. **Centralizar la duración del JWT en una constante** (F03, paso previo): sin cambiar el valor, para preparar el cambio de política. S.

Lo que **no** conviene tocar todavía sin diseño: F01/F02/F03/F15 (cambian el contrato cliente-servidor y el modelo de datos), y `registerType: 'prompt'` (F11) hasta decidir cómo se actualizará el APK.

---

## Notas de verificación

- Leídos: `vite.config.ts`, `index.html`, `main.ts`, `services/api.ts`, `stores/auth.ts`, `router/index.ts`, `composables/useRestTimer.ts`, `components/RestTimer.vue` (líneas 1-150), `views/DetalleEntreno.vue` (tramos), `components/Chatbot.vue` (tramos), `services/chatPending.ts`, `services/chatgpt.ts`, `utils/chatMarkdown.ts` (inicio), `_headers`, `_redirects`, `_routes.json`, `src/jwt.ts`, `src/index.ts` (CORS, middleware, `nouEntreno`, `novaSerie`, `editSerie`, `toggleSerieCompletada`, `deleteSerie`, `signup`, `login`, inicio de `coach`), `dist/sw.js`, `dist/registerSW.js`, `dist/manifest.webmanifest` y la lista de `dist/assets`.
- No leído a fondo: el resto de `index.ts` (endpoints de memoria, `chatStatus`, límites de tasa), el resto de vistas y `User.vue`. Cualquier afirmación sobre límites de tasa es una suposición.
- `.env`/`.env.production`: solo comprobé que existen y definen `VITE_API_URL`; no se reproduce el valor.
- No ejecuté la app ni Lighthouse: las cifras de peso salen de los tamaños del `dist/` existente (que puede no corresponder al último commit).
