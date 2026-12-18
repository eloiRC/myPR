# Revisión de P2 · APK con red (Capacitor)

Fecha: 2026-12-18. Alcance: cambios sin commit sobre `9e3b856` (diff de `mypr-fr/` y no versionados: `mypr-fr/android/`, `src/native/index.ts`, `capacitor.config.ts`, `.env.apk`, `scripts/generar-iconos-android.mjs`, `docs/APK-build.md`, `.node-version`). Referencias: `docs/PLAN-apk.md` §P2 y `docs/research/revision-plan-apk.md` (H8, H12, H14). Revisión de solo lectura: no se ha editado, commiteado ni desplegado nada.

## Veredicto: **GO-CON-CAMBIOS**

No hay nada bloqueante: no se filtran secretos, el build web no cambia de comportamiento, los tests pasan y el APK compila, firma y apunta a un Worker que acepta el CORS de `https://localhost`. Antes de dar P2 por aceptada conviene arreglar el bucle del botón atrás (H-1) y la protección del splash (H-2), y probar en el Pixel la lista del final.

## Comprobaciones ejecutadas (Node 24.24.0, yarn 1.22.22)

| Comprobación | Resultado |
|---|---|
| `mypr-fr`: `yarn vue-tsc -b` | OK |
| `mypr-fr`: `yarn test` | 18 ficheros, 145 tests OK (ninguno cubre `src/native`) |
| `mypr-fr`: `yarn build` (web) | OK. `dist/` con `sw.js`, `registerSW.js`, `manifest.webmanifest`, sin CSP meta, sin URL absoluta de API (mismo origen) |
| `vite build --mode apk` (a un directorio temporal) | OK. Sin SW ni manifest, sin sourcemaps, CSP meta e `interactive-widget=resizes-content` inyectados, URL `https://mypr.eloirebollo97.workers.dev` horneada |
| Raíz: `yarn test` | 13 ficheros, 194 tests OK |
| APK ya compilado (`app-debug.apk`) | `com.eloirebollo.mypr`, versionCode 1, target/compile 37, `application-debuggable`, firmado con `CN=MyPR, O=Eloi Rebollo, C=ES` (clave propia, no la de debug). Permisos: INTERNET, VIBRATE, ACCESS_NETWORK_STATE (+ el permiso interno de androidx) |
| CORS producción (credenciales falsas) | `OPTIONS` desde `Origin: https://localhost` con `content-type,x-cliente,authorization` → 204, `Allow-Origin: https://localhost`, `Allow-Credentials: true`, `Allow-Headers` incluye `X-Cliente`, `Expose-Headers` incluye `X-Token-Renovado`. `POST /api/auth/login` falso → 401 con cabeceras CORS. `POST` con token falso → 401 con CORS (el cliente lo trata como `auth`) |
| Secretos | La contraseña del keystore (leída de `mypr-keystore.txt` y `~/.gradle/gradle.properties`, sin imprimirla) **no aparece** en el árbol de trabajo ni en los últimos 20 commits. No hay `*.jks/*.keystore/*.p12` en el repo. `MYPR_KEYSTORE_FILE` usa barras `/` (bien en un `.properties`) |
| `git status --ignored` en `android/` | Ignorados: `.gradle/`, `build/`, `app/build/`, `app/src/main/assets/` (web copiada + configs generadas), `res/xml/config.xml`, `capacitor-cordova-android-plugins/`, `local.properties`. Commiteables: solo fuentes de plantilla, gradle, wrapper, recursos e iconos (677 KB) |
| `adb devices` | Sin dispositivos. Existe un AVD `Pixel_3a_API_34` (no arrancado) |
| Pages `myprfr` | Ver H-9: Git conectado pero sin builds de Git desde 2025-07; todos los despliegues recientes son subidas directas (`ad_hoc`). Producción actual = `9e3b856` sin los cambios de P2 |

## Hallazgos

### H-1 · alta · El botón atrás entra en bucle tras iniciar sesión y nunca minimiza
- Evidencia: `mypr-fr/src/native/index.ts:66-70` decide con `history.state.back`; `mypr-fr/src/views/Login.vue:17-19` hace `router.push('/entrenos')` si ya hay sesión, y `Login.vue:36` también usa `push` tras el login.
- Secuencia: arranque sin sesión → `/login` → login → `push('/entrenos')` (state.back = `/login`). Atrás → `router.back()` → `/login` → el setup de Login hace `push('/entrenos')` → otra vez state.back = `/login`. El usuario ve un parpadeo del login y la app no se minimiza nunca. Pasa también tras un 401 (`main.ts` hace `push('/login')`). Además, al navegar entre pestañas (BottomNav con `push`) y con `volver()` de `DetalleEntreno.vue:672` (`push('/entrenos')`), el historial crece y «atrás» recorre pestañas en lugar de salir, que no es lo esperado en Android.
- Arreglo: (a) en `Login.vue` usar `router.replace('/entrenos')` en las dos llamadas; (b) en el manejador, si la ruta actual es raíz (`entrenos`, `ejercicios`, `user`, `login`, `register`), `App.minimizeApp()` sin mirar el historial; solo `router.back()` en rutas de detalle (`detalleEntreno`, `detalleEjercicio`, `noEncontrado`). Añadir un test unitario de la función de decisión (extraerla como función pura: `(hojas, nombreRuta, hayAtras) => 'cerrarHoja' | 'atras' | 'minimizar'`).

### H-2 · media · El splash puede quedarse para siempre si algo falla en el arranque
- Evidencia: `mypr-fr/capacitor.config.ts:17-18` (`launchShowDuration: 0`, `launchAutoHide: false`); el único `hide()` está en `src/native/index.ts:95-96`, después de `await router.isReady()`. `main.ts:42` y `main.ts:45` usan `void` sin `catch`.
- Si `router.isReady()` rechaza (fallo en la navegación inicial o en la carga de un chunk), si `createApp`/`mount` lanza, o si `Preferences.get` no responde nunca (`index.ts:24`, sin timeout), el splash tapa la app de forma indefinida. Solo se sale matando la app, y el fallo volvería a ocurrir.
- Arreglo: `ocultarSplash()` en un `finally`, más un temporizador de seguridad (p. ej. `setTimeout(ocultarSplash, 3000)` al principio de `arrancar`). Envolver `restaurarSesionNativa` en `Promise.race` con un timeout de unos 1,5 s. Poner `.catch(console.error)` en `arrancar()` e `iniciarNativo()`.

### H-3 · media · «Descargar historial» no hace nada en el APK
- Evidencia: `mypr-fr/src/views/User.vue:63-73` crea un `<a download href="blob:…">`. El WebView de Android ignora `download` y Capacitor no registra `DownloadListener`, así que no pasa nada y no sale ningún error.
- Arreglo (P2 o siguiente): en nativo, escribir con `@capacitor/filesystem` (Directory.Documents o Cache) y abrir `@capacitor/share`. Como mínimo, ocultar el botón o avisar «disponible en la web» cuando `esNativo`.

### H-4 · media · La copia de la clave de firma está en el mismo PC
- Evidencia: `C:/Users/eloir/Documents/respaldos-mypr/` contiene `mypr.jks` y `mypr-keystore.txt`. `docs/APK-build.md:50-52` pide una copia externa, pero no hay prueba de que exista.
- Si se pierde, no se puede actualizar el APK sin desinstalar, y desinstalar borra IndexedDB y la cola pendiente cuando existan (H12). Arreglo: guardar ya los dos ficheros en el gestor de contraseñas o en una nube personal, y anotar la huella SHA-256 en `APK-build.md` (no es secreta).

### H-5 · baja · CSP del APK: correcta, se puede endurecer un poco
- Evidencia: `mypr-fr/vite.config.ts:7-17`. Comprobado contra lo que usa la app: fuentes `@fontsource` empaquetadas (`'self'`), sin fuentes ni imágenes externas, Chart.js en canvas, pitido por WebAudio (sin `media-src`), estilos inline y `:style` (permitidos por `'unsafe-inline'` en `style-src`), `img-src data: blob:`. `connect-src` = `'self'` + Worker. El puente nativo de Capacitor no depende de la CSP. Debería cargar sin bloqueos en `https://localhost`.
- Mejora: el build del APK no tiene scripts inline, así que `script-src 'self'` sin `'unsafe-inline'` es más estricto y no rompe nada. Pendiente de verificar en el dispositivo con `chrome://inspect` (consola sin «Refused to…»).
- `loadEnv(mode, process.cwd(), …)` (`vite.config.ts:32`) depende del directorio de trabajo. Con `yarn` desde `mypr-fr` es correcto, pero es más robusto usar el directorio del propio config (`fileURLToPath(new URL('.', import.meta.url))`).

### H-6 · baja · Zonas seguras: sin regresión en la web y con detalles en nativo
- Web: con `env()` = 0, `max(2.5rem, 0 + 0.75rem)` = 2.5rem, igual que antes (`BottomSheet.vue:103,113`, `chatbot.css:8-9`). El `body::before` mide 0 px y las cabeceras `sticky` quedan en `top: 0`. Sin cambios visibles.
- Nativo (`style.css:120-132`):
  - el pseudo-elemento de la barra de estado tiene `z-index: 9000`, por encima del fondo de las hojas (2000). Con una hoja abierta, la franja de la barra de estado no se oscurece. Es estético; si molesta, bajar a 1500 o pintarla con `--scrim` cuando `hojasAbiertas() > 0`;
  - `.toast` de `Ejercicios.vue:315` (`style.css:606-607`, `top: 1.25rem`, z 9999) queda debajo de los iconos de la barra de estado. Usar `top: max(1.25rem, env(safe-area-inset-top) + 0.5rem)`, como ya hacen `PrToast` y `.aviso`;
  - `AuthShell.vue:27` (`min-height: 100dvh`) dentro de `.app-shell` con `padding-top` hace que el login sea desplazable unos píxeles (el alto de la barra de estado). Usar `min-height: calc(100dvh - env(safe-area-inset-top))`.
- No hay doble relleno: Capacitor 9 con `insetsHandling: 'native'` y WebView ≥ 140 deja `env()` con valores reales y no rellena el WebView (`SystemBars.java`, ruta *passthrough*). Con un WebView anterior a la 140 rellena la vista y pone `env()` a 0, así que tampoco hay doble relleno.
- Teclado: con *passthrough* el WebView recibe `padding-bottom` igual al IME, `innerHeight` se reduce y `--chat-kb` (`Chatbot.vue:122`) debería quedar cerca de 0. Comprobar en el dispositivo que la hoja del chat no se encoge dos veces.

### H-7 · baja · Restaurar la sesión desde Preferences: orden correcto, alguna arista
- Orden: `restaurarSesionNativa()` se ejecuta antes de `app.use(router)` (`main.ts:21-27`), y la navegación inicial con el guard ocurre en `app.use(router)`. Ningún módulo importado lee `token` al importarse. Correcto.
- Espejo (`native/index.ts:34-55`): el `watch` del token cubre el login, la renovación (`setTokenRenovadoHandler` → `setSession`), el logout, el 401 (`logout({avisarServidor:false})`) y `cerrarSesionEnTodos`. Los fallos de Preferences se capturan y solo dejan un aviso en consola.
- Aristas: (a) dos escrituras asíncronas que se solapan (logout y login seguidos en milisegundos) pueden dejar `exp` borrado en Preferences: la próxima restauración pediría login. Es improbable; se arregla serializando con una promesa encadenada. (b) Solo se restaura si falta `token`: si faltara solo `exp`, no se repara. (c) En la práctica el `localStorage` del WebView no lo limpia el sistema (vive en `app_webview/`, no en caché), así que el espejo es casi redundante. Inofensivo y acorde al plan.
- Web: todo depende de `esNativo`, los plugins se cargan con `import()` dinámico (chunks `web-*.js` que la web no pide nunca) y el build web compila y pasa los tests. Es un no-op real.

### H-8 · baja · Manifiesto y Gradle
- Bien: `allowBackup="false"`, `fullBackupContent="false"`, `dataExtractionRules` excluye todo, `usesCleartextTraffic="false"` y `network_security_config` solo con CA del sistema. Única actividad exportada: el launcher. FileProvider no exportado.
- `res/xml/file_paths.xml:3` (`external-path path="."`) es de la plantilla y la app no comparte ficheros. Quitar el `<provider>` o acotarlo a `cache-path` (si H-3 usa Share, hará falta `cache-path`).
- `debuggable`: decidido en H12 (permite `chrome://inspect`). Implica que con USB y el móvil desbloqueado se puede usar `run-as` y leer el token. Es aceptable y está documentado.
- Firma (`app/build.gradle:28-51,67-73`): en un clon nuevo sin `MYPR_KEYSTORE_FILE`, cualquier `assemble*`, `install*`, `bundle*` o `package*` falla con un mensaje claro que remite a `APK-build.md`. La sincronización del IDE y los `test` no fallan. Bien. Si hay `MYPR_KEYSTORE_FILE` pero falta la contraseña, el error lo da AGP y es menos claro. Ampliar la comprobación a `MYPR_KEYSTORE_PASSWORD`.
- `versionCode` fijo en `variables.gradle:3` y manual. `adb install -r` acepta el mismo versionCode, así que olvidarlo no rompe la instalación, pero sí se pierde el rastro de versiones. Opcional: derivarlo de `git rev-list --count HEAD`.
- `@capacitor/status-bar` duplica lo que ya hace `SystemBars` del core (`capacitor.config.ts:24-32`, `native/index.ts:76-81`). Es coherente (`LIGHT` = iconos oscuros en los dos), pero sobra uno.
- `MainActivity.java` llama a `EdgeToEdge.enable` además de lo que hace Capacitor. Es inofensivo.
- Quedan restos de la plantilla: `androidTest/.../ExampleInstrumentedTest.java:24` espera el paquete `com.getcapacitor.app` y fallaría si se ejecutara. Borrar los dos tests de ejemplo o corregir el paquete.
- `gradlew` se commitea desde Windows sin bit de ejecución: en Linux/macOS haría falta `git update-index --chmod=+x mypr-fr/android/gradlew`. Hoy da igual, solo hay un PC con Windows.

### H-9 · baja · Riesgo de push en Pages (Git conectado)
- API de Cloudflare (solo lectura): el proyecto `myprfr` tiene `source.type = github` (`eloiRC/myPR`), `deployments_enabled` y `production_deployments_enabled` = true, rama `main`, *preview* en todas las ramas. Comando de build `cd ./mypr-fr npm run build` (**mal formado**, le falta `&&`, y usa npm), imagen v2, sin `NODE_VERSION`.
- Historial: 82 despliegues `ad_hoc` correctos, 11 `github:push` **todos fallidos**. El último fue en 2025-07-09; desde entonces no ha habido ningún build de Git, aunque `9e3b856` ya está en `origin/main` (probablemente la app de GitHub está desconectada o suspendida). Producción es la subida directa de `9e3b856` (CSS `index-Dc7fTU_D.css` ≠ el local con P2): los cambios de P2 **no** están en producción.
- Qué pasa al hacer push: lo más probable es que no pase nada. Si la integración se reactiva, el build falla antes de instalar (comando mal formado; y con Node por defecto, yarn rechazaría `@capacitor/cli` por `engines >=24`). Un build fallido **no** sustituye la producción. El riesgo real es solo ruido (correo de fallo). Si alguien arreglara el comando, `.node-version` = 24 ya dejaría usar Node 24.
- Arreglo: en el panel, desactivar los despliegues automáticos (o desconectar Git) del proyecto `myprfr`, ya que se despliega con `yarn deploy-front`. Es una acción del usuario en la configuración del proyecto.

### H-10 · baja · Iconos y splash
- `ic_launcher_foreground` y el monocromo se generan bien (logo sobre transparente; el monocromo en blanco). El splash de Android 12+ recorta en círculo, así que las esquinas negras del recorte cuadrado de la ficha (`splash_icon.png`) no se ven en el Pixel.
- El logo ocupa 56 dp de ancho y unos 36 de alto: su diagonal (unos 66,6 dp) roza la zona segura de 66 dp. Con máscara circular, las esquinas de la «m» y la «r» pueden quedar justo en el borde. Comprobarlo en el lanzador y, si se cortan, bajar el ancho a 52/108 en `generar-iconos-android.mjs:35`. La «r» parece tocar el borde derecho del recorte `LOGO` (`:18`, `left+width = 1025`): ampliar `width` unos 10 px.
- El script importa `sharp` desde el `node_modules` de la raíz, donde es una dependencia transitiva y no declarada (0.35.5). Puede desaparecer al actualizar wrangler. Documentarlo o declararlo como `devDependency` de la raíz.

### H-11 · baja · Ficheros no versionados ajenos a P2
- `.claude/launch.json` usa `npx` (va contra la regla de usar siempre yarn) y `.impeccable/review/*.jpg` son capturas de revisión. Decidir si se versionan; no forman parte de P2. `mypr-fr/.env.apk` no contiene secretos (URL pública y `VITE_CLIENTE`): se puede versionar.
- El APK llama directamente a `*.workers.dev`, no a `myprfr.pages.dev/api`. Es válido (CORS comprobado), pero si algún día se desactiva la ruta `workers.dev`, el APK dejaría de funcionar. Documentado en `APK-build.md:56`.
- Peligro de copiar la web equivocada: `cap sync` a mano después de `yarn build` (web) metería en el APK un build con API del mismo origen (`https://localhost/api`, que no existe). `yarn cap:sync` lo evita al compilar siempre con `--mode apk`. Avisarlo en `APK-build.md`.

## Lista de pruebas manuales en el Pixel 7

Preparación: `adb install -r …/app-debug.apk`, `chrome://inspect` abierto con la consola visible.

1. **Arranque**: el splash (fondo #F6F2EA) desaparece en menos de 1 s y no hay errores `Refused to …` (CSP) ni 404 en la consola.
2. **Login** con la cuenta real: entra en Entrenos. En la pestaña Red, la petición a `workers.dev` lleva `X-Cliente: apk` y `Authorization`, y no hay cookie.
3. **Persistencia**: matar la app desde Recientes y volver a abrir → sigue con la sesión. Ajustes > Apps > MyPR > Forzar detención → sigue con la sesión.
4. **Logout** desde Perfil → vuelve a /login. Matar y reabrir → sigue en /login (Preferences vaciado).
5. **Botón atrás** (gesto y 3 botones):
   - con una hoja abierta la cierra;
   - con hojas apiladas cierra solo la de arriba;
   - con el chat abierto lo cierra;
   - desde el detalle de un entreno vuelve a la lista;
   - en Entrenos tras un login fresco **minimiza** (H-1);
   - nunca cierra la app (al volver a abrirla sigue en la misma pantalla);
   - con el teclado abierto, el primer «atrás» solo cierra el teclado;
   - con el gesto predictivo de Android 16 no aparece la animación de «salir a inicio» si se va a cerrar una hoja.
6. **Descanso en marcha** + atrás en la raíz → minimiza. Al volver, el temporizador sigue (aunque el pitido en segundo plano no está garantizado: es P3).
7. **Zonas seguras**:
   - la barra de estado no tapa ni la cabecera ni el marcador `sticky` de un entreno al hacer scroll;
   - el contenido no se ve por debajo de la barra de estado;
   - la barra inferior respeta la barra de gestos y la de 3 botones;
   - las hojas a altura completa (chat) no llegan debajo de la barra de estado;
   - el toast de Ejercicios no queda bajo los iconos (H-6);
   - en el login no se puede desplazar la pantalla (H-6).
8. **Teclado**:
   - abrir el chat y escribir: la hoja se encoge una sola vez y el campo queda visible justo sobre el teclado;
   - editar una serie y el ejercicio (hojas con formulario): el campo enfocado sigue visible;
   - al cerrar el teclado no queda ningún hueco.
9. **Sin red** (modo avión): aparece «Sin conexión»; una acción da error de red pero **no** cierra la sesión. Al volver la red, todo funciona.
10. **Sesión caducada o revocada**: «Cerrar sesión en todos» desde la web → en el APK, la siguiente acción lleva a /login y en Preferences ya no queda el token (al reabrir pide login).
11. **Renovación del token**: tras varios días, comprobar en `chrome://inspect` que `localStorage.exp` se actualiza (si no se puede esperar, saltar este punto).
12. **Descargar historial** (Perfil): anotar qué pasa (H-3).
13. **Vibración** al marcar una serie (`navigator.vibrate`) y el **pitido** del descanso con la app en primer plano.
14. **Iconos**: icono adaptativo con la máscara del lanzador (logo sin cortar, H-10), icono temático monocromo (Android 13+), nombre «MyPR» y splash con el logo.
15. **Rotación y modo oscuro del sistema**: la app sigue clara y sin parpadeos; al girar no pierde el estado.
16. **Actualización encima**: subir `appVersionCode`, recompilar y `adb install -r` → instala sin `INSTALL_FAILED_UPDATE_INCOMPATIBLE` y conserva la sesión.
17. **Copias**: `adb shell bmgr backupnow com.eloirebollo.mypr` no debe copiar nada (allowBackup=false).
