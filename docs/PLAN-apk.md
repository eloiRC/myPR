# Plan: app Android (APK) de MyPR — para revisión previa

Estado a 2026-12-17. Es un plan, no hay nada construido. Se apoya en dos auditorías ya hechas con las guías de Modern Web Guidance (`docs/research/auditoria-web-pwa-offline.md`, `docs/research/auditoria-web-accesibilidad-ui.md`) y en la comprobación de requisitos de Capacitor 9 (§8). Lo marcado como «(suposición)» no está verificado.

## 1. Objetivos y alcance

1. **Funcionar sin conexión**: abrir la app, ver el entreno de hoy y los ejercicios, marcar series como hechas, añadir/editar series y crear entrenos en el gimnasio sin cobertura, y sincronizar sin duplicados al volver la red.
2. **Cronómetro de descanso fiable**: que avise (sonido, vibración, notificación) a la hora exacta aunque la pantalla esté bloqueada o la app en segundo plano.
3. **Sesión de login larga** en la app (semanas, no 7 días) sin renunciar a poder revocarla.
4. **Mismo diseño y mismas funciones que la web** (una sola base de código; paleta C). Lo que solo sea posible en nativo (alarmas exactas, almacenamiento seguro) se activa por detección de plataforma.
5. Fuera de alcance por ahora: iOS, Play Store, memoria del chat guardada en el dispositivo (se verá después), notificaciones push.

## 2. Decisión de arquitectura

**Capacitor 9** (WebView con los assets empaquetados + puente a plugins), no una TWA:
- Una TWA es Chrome en pantalla completa: no aporta alarmas nativas ni almacenamiento propio, así que no resuelve el objetivo 2 y el offline sigue dependiendo de la caché del navegador.
- Con Capacitor, todo el trabajo web de las fases 0-3 se comparte con la PWA; no se tira nada.
- Coste: mantener `android/`, plugins, firma y versiones; los assets van en el APK, así que cada cambio de la web exige nueva versión (§F4, actualizaciones).

## 3. Fases (en este orden)

### F0 · Endurecer la web (compartido web + APK) — esfuerzo S-M, sin dependencias
- Accesibilidad segura (en curso, agente aparte): hojas apiladas, títulos por ruta, 404, login/registro, `aria-live` del chat, etc.
- Mejoras rápidas de la auditoría PWA (§(c)): `apiFetch` con `AbortSignal.timeout`, errores tipados (red/HTTP/401), manejo global de 401; `useOnline` e indicador «sin conexión»; crear/reanudar el `AudioContext` en el gesto que arranca el descanso; Wake Lock opcional durante el descanso; rutas con `import()` dinámico; iconos reales (192/512, `any` y `maskable` separados), `id` y `lang: 'es'` en el manifest; `navigateFallbackDenylist: [/^\/api/]`; `sourcemap: 'hidden'`; CSP en `Report-Only`; duración del JWT en una sola constante.
- Criterio de aceptación: `yarn test`, `yarn build` y revisión visual; Lighthouse/CWV sin regresión.

### F1 · Contrato de API apto para offline — esfuerzo M
- **Idempotencia**: `clientId` (UUID v4) y `data` del cliente en `nouEntreno`, `novaSerie` y `nouExercici`; columna `ClientId` y índice único `(UserId, ClientId)` en `Entreno`, `Series` y `Exercici`; si llega un `clientId` ya existente, devolver el recurso existente (como ya hace el coach con `requestId`). `deleteSerie`/`deleteEntreno` con 404 se tratan como éxito; `toggleSerieCompletada`, `editSerie` ya fijan valores absolutos.
- **Orden de series**: `reorderSerie` usa `newIndex` absoluto: revisar que reenviarlo tarde no corrompa el orden (alternativa: enviar el orden completo).
- **Récords (PR)**: los calcula el servidor; offline la UI los marca como «pendiente de confirmar» y se reconcilian con la respuesta al sincronizar.
- Migración `0013` (aditiva) + tests; compatibilidad con clientes antiguos (columnas opcionales).

### F2 · Capa de datos offline en el cliente — esfuerzo L
- **IndexedDB** (`idb`): almacenes `cache` (lecturas con marca de tiempo), `outbox` (mutaciones con `clientId`, endpoint, cuerpo, intentos, estado) y `meta`; `navigator.storage.persist()`.
- **Lecturas** con *stale-while-revalidate*: `getEntrenos`, `getEntreno`, `getExercicis`, `getGrupsMusculars`, `getUser`; prioridad al entreno de hoy y al catálogo de ejercicios.
- **Escrituras**: se aplican primero en local (la UI ya es optimista), se encolan y se envían en orden con reintento y backoff; ids temporales (UUID) para lo creado offline con tabla de equivalencia al sincronizar; conflictos: último en escribir gana, el borrado gana.
- **Sincronización**: al volver la red, al volver a primer plano y al abrir; indicador «N cambios pendientes»; nunca perder una escritura por un fallo de red.
- **Coach IA**: requiere conexión; la app lo avisa («sin conexión») y no encola mensajes.
- Criterio: con el modo avión, registrar un entreno completo (crear, añadir y marcar series, ver récords pendientes), cerrar y reabrir la app, reconectar y comprobar en el servidor que no hay duplicados ni pérdidas (prueba automatizada del outbox + prueba manual en dispositivo).

### F3 · Sesión larga y segura — esfuerzo M
- Hoy: JWT HS256 de 7 días, sin refresh ni revocación, en `localStorage` (duración repetida en tres sitios de `src/index.ts`).
- **Access token corto** (15-60 min, en memoria) + **refresh token opaco** rotatorio (32 bytes; en D1 solo su hash SHA-256 con `UserId`, `DeviceId`, `CreadoEn`, `UltimoUso`, `CaducaEn`, `RevocadoEn`, `ReemplazadoPor`). Vigencia deslizante de 60-90 días con tope absoluto de 180. Rotación en cada uso con **ventana de gracia** de unos segundos para reintentos tras perder la respuesta; un refresh ya usado fuera de la ventana revoca la familia del dispositivo.
- Endpoints nuevos: `/api/refresh`, `/api/logout`, `/api/logoutAll`; revocar todo al cambiar la contraseña; límite de intentos de login (suposición: hoy no hay).
- **Dos modos de cliente**, indicados explícitamente en la petición: web (refresh en cookie `HttpOnly; Secure`, ver nota sobre dominios) y app (refresh en almacenamiento seguro de Android, enviado en cabecera/cuerpo; las cookies entre `https://localhost` y el Worker son de terceros).
- **Offline y caducidad**: con refresh vigente y sin red, la app trabaja con caché y cola y renueva al volver la red; nunca se cierra sesión por un fallo de red.
- Nota de dominios: la web en `*.pages.dev` y la API en `*.workers.dev` son orígenes distintos (cookies de terceros); lo más limpio sería servir la API bajo el mismo dominio (ruta de Cloudflare). Decisión abierta.
- Mínimo viable descartado: subir `exp` a 90 días (un token robado valdría 90 días sin revocación).

### F4 · Envoltorio Capacitor — esfuerzo M
- Proyecto: `capacitor.config.ts` y carpeta `android/` en `mypr-fr/` (o raíz del front), `appId` pendiente de decidir (p. ej. `app.mypr.fit`), nombre «MyPR», icono adaptativo y splash con la paleta C.
- Plugins: `@capacitor/local-notifications`, `app` (botón atrás, estado), `network`, `haptics`, `status-bar`, `splash-screen`, `keyboard`, `preferences` + almacenamiento seguro respaldado por Keystore (plugin comunitario a elegir y revisar; suposición).
- Backend: añadir `https://localhost` al CORS (hoy solo `localhost:5175` y `myprfr.pages.dev`); URL base de la API configurable por plataforma.
- WebView: barras del sistema (Capacitor 9 usa `insetsHandling: 'native'` por defecto; decidir si se mantiene `env(safe-area-inset-*)` en CSS), color de barra de estado = fondo blanco roto con iconos oscuros, teclado (`resizes-content`).
- Build: `yarn build` → `cap sync android` → Gradle `assembleRelease` (R8 por defecto en Capacitor 9); firma con keystore **propiedad del usuario** (guardar copia fuera del repo); `versionCode` derivado de la versión del `package.json`.
- Distribución inicial: APK instalado directamente (sideload) o canal interno; sin Play Store por ahora.
- Actualizaciones: los assets van empaquetados, así que cada cambio de la web exige un APK nuevo. Política de compatibilidad de API: el backend acepta las últimas N versiones de la app (N ≥ 2). Opción posterior: actualización en vivo (servicio de terceros; coste y complejidad).
- Entorno: Capacitor 9.2.0 (2026-12-11) exige **Node 24 o superior** (esta máquina tiene Node 22.20) y Android Studio ≥ 2026.1.4; el SDK de Android existe en `%LOCALAPPDATA%\Android\Sdk`; plataformas API 26 o superior (mínimo), compile/target 37 (según el resumen de la guía de migración, a verificar), AGP/Gradle según la plantilla. Hay que comprobar si los comandos de Gradle se pueden lanzar sin Android Studio (la documentación no lo dice).

### F5 · Cronómetro de descanso nativo — esfuerzo M
- Interfaz común `AvisoDescanso { programar(finMs), cancelar() }`; implementación web (sonido/vibración/Notification si la pestaña está visible) y nativa (`LocalNotifications.schedule({ at, allowWhileIdle: true })` con canal propio de importancia alta, sonido y vibración).
- Reprogramar o cancelar la notificación al pausar, reanudar, ajustar ±15 s o cerrar el descanso; al volver a primer plano, el estado se recalcula desde el timestamp objetivo (ya es así) y se cancela la notificación pendiente.
- Permisos: `POST_NOTIFICATIONS` (Android 13+) y alarma exacta (`SCHEDULE_EXACT_ALARM`, revocable por el usuario, o `USE_EXACT_ALARM`, pensada para apps de alarma/temporizador); flujo de petición y degradación a alarma inexacta con aviso.
- Limitaciones conocidas (según la documentación del plugin): en modo Doze las notificaciones `allowWhileIdle` solo pueden dispararse una vez cada 9 minutos por app; el comportamiento tras forzar la detención de la app o con optimizadores de batería de cada fabricante **no está documentado** (hay que probarlo en el dispositivo real). Si se quiere un cronómetro en vivo en la barra de notificaciones hace falta un servicio en primer plano: Capacitor no lo trae; sería un plugin propio (fase posterior y opcional).

### F6 · Pruebas y calidad — transversal
- Dispositivo(s) reales: al menos uno con Android 13+ y otro con un fabricante con gestor de batería agresivo (suposición: Xiaomi/Samsung); emulador para pruebas de regresión.
- Escenarios: modo avión de principio a fin; cambio de red a mitad de sincronización; app matada con descanso en marcha; pantalla bloqueada; permisos denegados; sesión caducada; dos dispositivos con la misma cuenta.
- TalkBack (lector de pantalla) en las pantallas principales; texto grande (200 %).
- Observabilidad: registro de errores de sincronización (local, exportable), `wrangler tail` en las primeras semanas.

## 4. Paridad de diseño y funciones web ↔ APK

Una sola base de código Vue y los mismos tokens (paleta C). Las diferencias de plataforma se aíslan tras `Capacitor.isNativePlatform()`: almacenamiento seguro, alarmas exactas, botón atrás, barras del sistema. Toda función nueva se escribe primero como web y se enchufa a nativo solo si aporta (regla de la auditoría: nada de lógica duplicada). Los cambios de diseño siguen en `style.css` y se reflejan en ambos sin trabajo extra; hay que revisar splash e icono al cambiar la paleta.

## 5. Orden y dependencias

`F0` (ya empezado) → `F1` y `F3` en paralelo (ambos tocan el backend; migraciones separadas) → `F2` (necesita F1) → `F4` (necesita F3 y CORS; puede empezar el esqueleto antes) → `F5` (necesita F4) → `F6` continuo. Hito mínimo útil: F0 + F1 + F2 (la PWA ya funciona offline) y después F4 + F5.

## 6. Decisiones abiertas

1. Capacitor frente a quedarse en PWA/TWA (recomendado: Capacitor).
2. ¿API bajo el mismo dominio que la web (cookie HttpOnly en web) o seguir con orígenes separados?
3. `appId` y nombre definitivo; quién guarda la clave de firma y dónde se hace la copia.
4. Distribución: solo APK directo o también canal de pruebas de Play más adelante.
5. Actualizaciones: reinstalar APK a mano (simple) o servicio de actualización en vivo.
6. Alcance offline: ¿se permite crear ejercicios offline o solo entrenos/series? (recomendado: todo lo del entreno; ejercicios nuevos también, con `clientId`).
7. Cronómetro: ¿basta la notificación exacta o se quiere cronómetro en vivo en la barra (plugin propio)?
8. Dispositivos de prueba disponibles.

## 7. Riesgos

- Doze y gestores de batería pueden retrasar las notificaciones; hay que medir en el dispositivo y documentar ajustes (excluir de optimización de batería).
- Sincronización con conflictos: un diseño sencillo (último gana) puede sobrescribir cambios hechos desde otro dispositivo.
- Mantener la compatibilidad de la API con APKs antiguos mientras se evoluciona el modelo de datos.
- Dependencia de plugins comunitarios (almacenamiento seguro) y de versiones nuevas de Capacitor/Android Studio.
- Node 24 en esta máquina: cambiar de versión puede afectar a otras herramientas (el proyecto usa yarn).

## 8. Fuentes

Auditorías de este repositorio; registro de npm (Capacitor 9.2.0, 2026-12-11; plugins oficiales 9.x); documentación de Capacitor consultada hoy (entorno, Android, guía de actualización a 9, notificaciones locales). Parte de las páginas se leyó resumida por un modelo: los valores de `targetSdk`, AGP y Gradle y los detalles de canales y escuchas del plugin hay que confirmarlos al empezar.
