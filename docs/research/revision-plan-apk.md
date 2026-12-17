# Revisión crítica del plan del APK (`docs/PLAN-apk.md`)

Fecha: 2026-12-17. Revisión previa a empezar, solo lectura: código de `mypr-fr` y `src/`, las dos auditorías, consultas `SELECT` a producción, registro de npm, documentación de Android y Cloudflare, y el código fuente del plugin `@capacitor/local-notifications` 9.0.0 (leído del tarball del registro, sin instalar nada). Lo marcado **(verificar)** no lo he podido comprobar.

Incluye los datos que el usuario ha dado durante la revisión: solo un **Pixel 7**, el APK es **solo para él** (sin tienda), **API en el mismo dominio que la web**, nombre **MyPR** y quiere un **cronómetro en vivo en la notificación**.

---

## Veredicto: **GO CON CAMBIOS**

Capacitor es la decisión correcta, sobre todo ahora que el usuario quiere un cronómetro en vivo en la notificación: eso no se puede hacer en una PWA ni en una TWA. Pero el plan, tal como está:

1. **Está dimensionado para un producto con muchos usuarios y es para una sola persona.** Producción tiene 14 cuentas y **1 usuario activo** (UserId 13: 166 de 176 entrenos y 2.472 de 2.503 series; 21 entrenos en 90 días, 15 series de media y 26 como máximo). La base entera ocupa 172 KB. La rotación de refresh tokens con ventana de gracia, el almacenamiento con Keystore, la compatibilidad con N versiones del APK y la resolución de conflictos entre dispositivos cuestan más de lo que aportan.
2. **Infravalora el backend para el modo offline.** Varios endpoints no son atómicos ni seguros ante reintentos o envíos simultáneos. Hay errores que dejarían la cola atascada para siempre: `editSerie` sobre una serie borrada devuelve 500, y el router no acepta ids temporales (detalle en H1-H4).
3. **Tiene un bloqueo de herramientas sin resolver en esta máquina.** Con yarn 1, `@capacitor/cli` 9 (que exige Node ≥ 24) rompe el `yarn install` de todo el front con Node 22. Además, Android Studio es la 2023.3 y el SDK solo tiene las plataformas 33 y 34.
4. **El orden retrasa lo que más valor tiene y menos cuesta.** El temporizador nativo y la sesión larga no dependen del offline. Propongo un primer hito con el APK en línea, el cronómetro nativo y la sesión larga, y el offline como segundo hito (§4).

---

## 1. Hallazgos

Severidad: **bloqueante** (no se puede ejecutar esa fase tal cual), **alta**, **media**, **baja**.

### H1 · bloqueante (F1) · Los endpoints de escritura no aguantan una cola de reintentos

Evidencia en `src/index.ts`:
- **`addSerieToDb` (l. 91-139)** tiene dos `batch` separados. Primero lee el máximo y `MAX(Orden)+1`, y después inserta y suma `CargaTotal=CargaTotal+?`. Dos `novaSerie` simultáneas reciben el mismo `Orden` y las dos pueden quedar marcadas como PR. Un reintento duplica la serie **y** vuelve a sumar la carga, porque la carga es incremental y no se recalcula. En producción ya hay **1 entreno con `CargaTotal` distinta de la suma de sus series**.
- **`editSerie` (l. 259-296)**: si la serie no existe, `updateSerie.results[0].SerieId` lanza un `TypeError` y responde **500, no 404**. En una cola, ese mensaje se reintentaría para siempre. Además usa el `entrenoId` que manda el cliente sin comprobar que la serie pertenece a ese entreno.
- **`novaSerie` no comprueba que `entrenoId` sea del usuario.** Se puede insertar una serie en un entreno ajeno (la serie queda con el `UserId` propio). `updateCargaTotal` (l. 1125) suma `Series WHERE EntrenoId=?` **sin filtrar por `UserId`**.
- **`reorderSerie` (l. 437-473)** hace N `UPDATE` sueltos (sin `batch`). Si falla a mitad, el orden queda a medias. Además `newIndex` es relativo a la lista del servidor, que no incluye las series aún pendientes del cliente.
- **`deleteEntreno`** hace cuatro pasos separados (borrar series, recalcular PR, borrar el entreno).
- **`deleteSerie`** ya devuelve 200 «Serie NO Borrada» si no existe. **`deleteEntreno`** devuelve 404. **`toggleSerieCompletada`** devuelve 404. El plan dice tratar 404 como éxito, pero cada endpoint responde distinto.
- Los esquemas zod exigen ids `z.number().min(1)` (`schema.ts:81-145`), así que un id temporal (UUID o negativo) no pasa la validación.

**Cambio en F1**, además del `clientId`:
1. `novaSerie`: un solo `batch` (o `INSERT … SELECT`) que haga lo siguiente:
   - comprobar que el entreno es del usuario;
   - calcular `Orden`;
   - insertar con `ON CONFLICT(UserId, ClientId) DO NOTHING`;
   - recalcular `CargaTotal` como `SUM` (nunca `+=`);
   - recalcular el PR con `checkPr`.

   Si ya existía, devolver la fila existente.
2. `editSerie` y `toggleSerieCompletada`: 404 tipado si la serie no existe; comprobar la pertenencia entreno-serie.
3. Sustituir `reorderSerie(newIndex)` por **`setOrdenSeries({ entrenoId, serieIds[] })`**: idempotente, en un `batch`, y que ignore los ids que no existan.
4. `deleteEntreno` en un `batch`.
5. Contrato de errores único para la cola: **2xx** = hecho; **404/410** = descartar (ya no existe); **400/409/422** = error permanente que pasa a una lista de «conflictos» visible; **401** = pausar la cola; **5xx o red** = reintentar con *backoff*.
6. `Data` del cliente en `novaSerie` y `nouEntreno`, recortada al rango [ahora - 7 días, ahora + 5 min].

### H2 · bloqueante (F2) · Falta el diseño de las referencias entre entidades creadas offline

El plan propone «tabla de equivalencia» de ids temporales. Pero tal como está el código:
- La ruta es `/entreno/:id` y `cargarRuta` rechaza todo lo que no sea un entero positivo (`DetalleEntreno.vue:384-389`).
- Las series de un entreno creado offline necesitan su `entrenoId`.
- Todo el front indexa por `SerieId` numérico: `completadasMap`, la vista guardada, el arrastre, `useDeshacer`.

**Cambio**: el servidor acepta referencias por `clientId`. Por ejemplo `novaSerie({ clientId, entrenoClientId | entrenoId, … })` y `nouEntreno({ clientId, data })`. El servidor resuelve `entrenoClientId` y la cola no tiene que reescribir los cuerpos.

En el cliente:
- Ids locales **negativos** (enteros) para lo creado offline. Pasan por todas las estructuras actuales sin tocar tipos.
- La ruta acepta `-N`.
- Al sincronizar, `router.replace` al id real.
- Cambiar `z.number().min(1)` en los esquemas que lo necesiten, o no enviar nunca ids negativos (preferible: la cola traduce el id local a `clientId`).

### H3 · alta (F2) · `/entreno/actual` crea un entreno solo con abrir la pantalla

`resolverActual` (`DetalleEntreno.vue:343-361`) pide `getEntrenos` y, si no hay entreno de hoy, llama a `nouEntreno`. Offline, cada apertura crearía uno nuevo. **Cambio**: elegir el entreno actual a partir de la caché más la cola, y crearlo en local con `clientId` **una sola vez por día** (guardar en `meta` el `clientId` del entreno de hoy).

### H4 · alta (F2) · El coach y la cola se pisan

- El coach lee el entreno **de D1** (`procesarChatJob`, l. 902-905). No ve las series que siguen pendientes en la cola y puede añadir, editar o borrar series del mismo entreno (`coachTools.ts`: `add_sets`, `edit_set`, `delete_set`).
- Cuando el coach termina, el chat emite `refresh` y `loadEntreno` sustituye `series` con lo que devuelve el servidor. Eso **borra de la pantalla lo que aún está pendiente**.

**Cambio**:
1. Antes de enviar un mensaje al coach, vaciar la cola de ese entreno. Si no se puede (sin red), mostrar «sin conexión».
2. El modelo de lectura siempre es «instantánea del servidor + operaciones pendientes aplicadas encima». Nunca se sustituye a ciegas.
3. Si el entreno todavía tiene id local, el coach queda desactivado.

### H5 · alta (F2) · El borrado con «deshacer» se pierde en el APK

`useDeshacer.ts:65-68` confirma el borrado pendiente en `pagehide`. En el WebView de Android ese evento no se dispara de forma fiable cuando la app pasa a segundo plano o el sistema la mata. Si se cierra la app en los 6 s de margen, el borrado no llega al servidor y la serie vuelve a aparecer. **Cambio**: encolar el borrado al momento con `noAntesDe = ahora + 6 s`. «Deshacer» quita la operación de la cola. Así se elimina el caso especial.

### H6 · alta (alcance) · El plan dice que la UI ya es optimista y no es así

`crearSerie` espera la respuesta de `novaSerie` antes de añadir la serie (`DetalleEntreno.vue:430-458`). `editSerie` también espera. El arrastre y el marcado revierten si falla. Pasar a «primero en local» cambia el flujo de **todas** las escrituras de la vista de entreno, más `Entrenos.vue` (`nouEntreno`, `deleteEntreno`), `Ejercicios.vue`, `DetalleEjercicio.vue` y `ejercicioUtils.ts`. Son 12 llamadas de escritura repartidas en 5 archivos. F2 es **L de verdad** aunque se recorte el alcance.

**Cambio**: concentrar las escrituras en un único módulo (`services/datos.ts`) antes de añadir la cola. Es una refactorización sin cambio de comportamiento que se puede hacer en F0 y probar por separado.

### H7 · alta (F2) · IndexedDB + cola + SWR por endpoint está sobredimensionado. Hay un diseño más simple

Con un solo usuario y un historial completo de unos 2.500 series (unos 400 KB en JSON), no hace falta una caché por endpoint con marca de tiempo. **Alcance mínimo propuesto**:
- **Una instantánea por usuario** en IndexedDB:
  - catálogo de ejercicios;
  - grupos musculares;
  - lista de entrenos de los últimos 60 días con sus series (unos 25 entrenos y 400 series);
  - ajustes.

  Se descarga entera al abrir la app o al volver la red, con un `getSnapshot` nuevo o reutilizando los endpoints actuales.
- **Cola de operaciones** (`outbox`) con `clientId`. Se envía **una a una, en orden y con un único envío activo**, porque H1 demuestra que los envíos en paralelo rompen `Orden` y el PR.
- Las vistas leen de un *store* (Pinia) que es la instantánea más la cola aplicada encima.
- Fuera de alcance offline: gráficas e historial por ejercicio (`getPesosHistorial`, `getCargaHistorial`), descarga de historial, memoria del coach y elección de modelo. Muestran «necesita conexión».
- PR offline: «posible récord» si la marca supera `Exercici.PR` de la caché (la regla ya existe en `utils/record.ts`). Se confirma con la respuesta del servidor.
- Conflictos: con un usuario, el último que escribe gana y basta. Se quita el riesgo «dos dispositivos» de F6 como requisito (queda como prueba de humo).
- IndexedDB separada por `UserId`. Al cerrar sesión con operaciones pendientes, avisar y bloquear el cierre.

### H8 · bloqueante (F4) · Herramientas: yarn 1 + Capacitor 9 + Node 22 no instalan

Comprobado:
- `@capacitor/cli` 9.2.0 declara `engines.node >= 24.0.0`. El resto de paquetes 9.x no declaran `engines`.
- **yarn 1 hace cumplir `engines` en todas las dependencias.** Con Node 22.20, `yarn install` de `mypr-fr` fallaría en cuanto `@capacitor/cli` esté en `devDependencies`, y eso afecta a **todo** el front, no solo al APK.

Otros datos de la máquina:
- **Android Studio** instalado: build 233 (Iguana 2023.3), con JBR 17.
- **SDK**: solo `platforms/android-33` y `android-34`, `build-tools` 33.0.1 y 34.0.0, sin `cmdline-tools` (no hay `sdkmanager`).
- `JAVA_HOME` y `ANDROID_HOME` sin definir.

Fechas de Node y Capacitor:
- Capacitor 9.0.0 salió el **2026-11-30** (hace 17 días).
- **Capacitor 8.7.1** (2026-12-11, todavía mantenido) pide Node ≥ 22.
- Node 22 entra en fin de vida el **2027-04-30**. Node 24 (Krypton) es LTS de mantenimiento hasta 2028-04-30. Node 26 es la LTS activa.

**Cambio (elegir una)**:
- **A (recomendada): Capacitor 9 y Node 24 LTS** instalado con un gestor por proyecto (`fnm`: `winget install Schniz.fnm`, y `.node-version` con `24` en la raíz) para no tocar otros proyectos. Wrangler funciona con Node 24. Hay que subir de Node antes de abril de todos modos. Comprobar que `yarn` (instalado en `%APPDATA%\npm`) sigue resolviéndose tras el cambio.
- B: Capacitor 8.7.1 con Node 22: cero cambios en la máquina, pero toca migrar a la 9 en unos meses.

En ambos casos:
- Instalar `cmdline-tools` (desde Android Studio actualizado o del zip oficial).
- `sdkmanager "platforms;android-<compileSdk de la plantilla>" "build-tools;<la que pida AGP>"`.
- Definir `JAVA_HOME` (JDK 17 o 21, según pida la versión de AGP de la plantilla) y `sdk.dir` en `android/local.properties`.

**Compilar solo con la línea de comandos sí es realista.** `gradlew assembleDebug` / `assembleRelease` es el flujo estándar («Build your app from the command line» en developer.android.com). La afirmación del plan de que «la documentación no lo dice» es incorrecta. AGP puede descargar solo las plataformas que falten si las licencias están aceptadas (la carpeta `licenses` existe) **(verificar)**. Android Studio solo hace falta para depurar el código nativo con comodidad. Para el WebView basta `chrome://inspect`.

Afirmaciones del §F4 que son suposiciones y deben quitarse o comprobarse al crear la plantilla:
- `compile/target 37`;
- la versión de AGP y Gradle;
- «Android Studio ≥ 2026.1.4» como requisito estricto (Gradle no lo necesita).

### H9 · alta (F3) · La sesión está sobrediseñada para la escala real. Basta con algo más pequeño

Tener access token y refresh token con rotación, detección de reutilización y ventana de gracia es la parte más delicada de todo el plan. Además es la que más interactúa con la cola offline: un refresh perdido o una reutilización falsa tras un corte de red revoca la familia de tokens y deja la cola sin poder enviarse. Con un usuario no compensa.

**Cambio mínimo seguro que da «semanas»**:
- Tabla `Sesiones(SesionId TEXT PK, UserId, Dispositivo, CreadaEn, UltimoUso, CaducaEn, RevocadaEn)`.
- El JWT actual lleva un claim `sid` y un `exp` deslizante de 30 días.
- El middleware verifica la firma y hace **una lectura indexada** en `Sesiones`. A esta escala el coste en D1 es despreciable.
- Si quedan menos de 15 días, la respuesta incluye un token nuevo (cabecera `X-Token-Renovado`) y se actualiza `UltimoUso`. Para no escribir en D1 en cada petición, solo se escribe si `UltimoUso` tiene más de 24 h.
- Tope absoluto de 180 días.
- Revocación: `/api/auth/logout` (esta sesión), `/api/auth/logoutAll` y revocar todas al cambiar la contraseña.
- Sin rotación: no hay ventana de gracia ni familias que gestionar.
- Un token robado vale hasta que se revoque, igual que una cookie de sesión. Es aceptable aquí.

Más detalles:
- **Web**: con el mismo dominio (H10), el token va en una cookie `HttpOnly; Secure; SameSite=Strict; Path=/api`. El middleware la acepta además de `Authorization`. CSRF queda cubierto por `SameSite=Strict` y porque las peticiones son JSON con `Content-Type: application/json`.
- **APK**: el token en `@capacitor/preferences` (almacenamiento privado de la app) y enviado en `Authorization`. **El almacenamiento con Keystore no aporta casi nada.** Cualquier JS del WebView puede leerlo igualmente por el puente del plugin, así que no protege frente a XSS, y en un Pixel sin root el almacenamiento privado ya está aislado. Lo que sí importa es **`android:allowBackup="false"`** (o reglas de `dataExtractionRules`) para que el token y la cola no viajen a la copia de seguridad de Google y se restauren en otro dispositivo. Esto elimina la dependencia de un plugin comunitario.
- **Cola y caducidad**: con 30 días deslizantes y uso semanal, el token prácticamente no caduca offline.
  - Si llega un 401, se pausa la cola (no se borra) y se pide login. Después se envía la cola **solo si el `UserId` es el mismo**.
  - Nunca se cierra sesión por un error de red (F05 de la auditoría).
  - El guard `requireAuth` no debe expulsar por el `exp` local si no hay red.
- **Límite de intentos en `/login`**: no hay ninguno (confirmado: `login`, l. 646-680). Usar el binding de Rate Limiting de Workers (`ratelimits` en `wrangler.jsonc`) por IP y por email, o un contador en D1.
- **PBKDF2**: Workers limita PBKDF2 a 100.000 iteraciones **(verificar el límite actual)**. El valor de OWASP (600.000) no se puede usar. Mantener 100k más el límite de intentos. Si algún día hace falta, usar el parámetro de iteraciones dentro del hash para poder migrar.
- **Rotación del secreto JWT**: añadir `kid` en la cabecera ahora es barato. Al rotar se aceptan dos secretos durante 30 días.
- **Transición**: el middleware acepta los JWT antiguos de 7 días sin `sid` hasta que caduquen. `register` debería llamar a `setSession` (F27).

### H10 · media · API en el mismo dominio: opciones con datos

Hoy la web está en `myprfr.pages.dev` y la API en un Worker `*.workers.dev`. Los dos son subdominios de sufijos públicos, así que son **sitios distintos**: las cookies entre ellos son de terceros.

| Opción | Qué es | A favor | En contra | Coste |
|---|---|---|---|---|
| **(a) Pages Function como proxy** (`functions/api/[[path]].ts` → `context.env.API.fetch(context.request)` por *service binding*) | La web llama a `/api/*` en su propio origen y la Function lo reenvía al Worker actual | Un archivo y un binding. D1, colas y el consumidor del coach se quedan en el Worker. El *service binding* no pasa por la red pública (latencia de milisegundos **(verificar)**). La web deja de necesitar CORS. Cookies de primera parte. El sondeo del chat funciona igual (son POST cortos). | Cada petición cuenta dos veces en el cupo de Workers (Function más Worker). Con 1 usuario no importa. `_routes.json` debe incluir **solo** `/api/*` (el actual tiene `include: ["/*"]` y una clave `routes` que no es del formato v1: arreglarlo o cada recurso invocaría la Function). **Colisión**: `/login` y `/signup` del API se pisan con las rutas SPA `/login` y `/register`, así que hay que moverlos a `/api/auth/*` (manteniendo los alias antiguos en el Worker) y excluirlos del middleware JWT. El desarrollo local necesita `wrangler pages dev --service`. | S (½-1 día) |
| (b) Dominio propio en una zona de Cloudflare, Pages con dominio personalizado y ruta del Worker `/api/*` | Mismo sitio por enrutado | Lo más limpio a largo plazo. URL estable e independiente de Cloudflare. | Hay que comprar y mantener un dominio (unos 10 €/año) y configurar DNS. Cambia el origen de la PWA (se pierde el `localStorage` del origen viejo: con 1 usuario, no importa). | S-M y dinero |
| (c) Migrar la API a Pages Functions | Todo en Pages | Un solo despliegue | **Descartada**: Pages Functions puede producir mensajes en una cola, pero **no consumirlos**, y el consumidor del coach (`queue()` en `index.ts:1077`) tendría que seguir siendo un Worker. Es reescribir para nada. | L |
| (d) *Extra*: la web dentro del Worker (Workers Static Assets, `assets` con `not_found_handling: "single-page-application"` y `run_worker_first: ["/api/*"]`) | Un solo Worker sirve la SPA y la API | Mismo origen sin proxy ni dominio. Un solo despliegue. Es la dirección actual de Cloudflare. | Cambia la URL de la web a `*.workers.dev`. Hay que mover `_headers` (se admite) y el despliegue del front. Con `compatibility_date` 2025-02-14, la preferencia de navegación por los recursos estáticos no está activa: usar `run_worker_first` explícito. | M |

**Recomendación: (a) ahora**, por ser el cambio más pequeño, no mover la URL de la web ni tocar el Worker más allá de `/api/auth/*`. (d) es la alternativa si en algún momento se quiere un solo despliegue.

**Qué cambia para el APK**: nada del mismo dominio le afecta. El WebView sirve desde `https://localhost` y siempre es de otro origen.
- El APK usa el modo cabecera de H9 y no usa cookies.
- El CORS del Worker queda con `http://localhost:5175` (desarrollo) y **`https://localhost`** (APK). `myprfr.pages.dev` ya no hace falta cuando la web pase por el proxy.
- `credentials: true` sigue siendo correcto. Sin `*`.
- Alternativa descartada: `CapacitorHttp` (fetch nativo que se salta CORS), porque cambia la semántica de `fetch` en la app y no hace falta.

### H11 · alta (F5) · Cronómetro en vivo: la hipótesis es correcta y conviene un plugin propio en lugar de `@capacitor/local-notifications`

He leído el código del plugin oficial 9.0.0:
- Usa `setExactAndAllowWhileIdle(RTC_WAKEUP)` si `canScheduleExactAlarms()` y, si no, `setAndAllowWhileIdle`.
- Declara `SCHEDULE_EXACT_ALARM`, `RECEIVE_BOOT_COMPLETED`, `WAKE_LOCK` y `POST_NOTIFICATIONS`.
- **No** ofrece cronómetro, ni acciones con lógica nativa, ni `setAlarmClock`.

Para el cronómetro en vivo no sirve, y con un plugin propio sobra.

**Validación de la hipótesis del coordinador** (que no hace falta un servicio en primer plano):
- **Correcta.** `setUsesChronometer(true)` (API 16) + `setChronometerCountDown(true)` (API 24) + `setWhen(finMs)` lo dibuja y actualiza **SystemUI**. No necesita proceso, ni servicio, ni *wake lock*. El coste de batería es despreciable: solo se redibuja con la notificación visible.
- **Al quitar la app de recientes** (Pixel con Android de fábrica), el proceso muere pero la notificación y la alarma **siguen**: pertenecen a `NotificationManager` y `AlarmManager`.
- **Al forzar la detención** desde Ajustes, se cancelan las alarmas y las notificaciones de la app. Ninguna arquitectura lo evita. En el Pixel no hay gestores de batería de fabricante, así que el riesgo de la F6 «Xiaomi/Samsung» desaparece.
- **Al llegar a 0**, el cronómetro sigue contando en negativo (`-0:05`) si nadie lo sustituye. Por eso se necesita la alarma de fin. Defensa extra: `setTimeoutAfter(duración + 30 s)` (API 26) retira la notificación aunque la alarma llegue tarde.
- **Doze**: la documentación todavía dice que las alarmas `…AllowWhileIdle` se limitan a una cada 9 minutos por app. En la práctica es poco relevante, porque el Doze profundo exige el móvil quieto, desenchufado y con la pantalla apagada durante bastante tiempo, cosa rara entre series. Si las pruebas muestran retrasos, `setAlarmClock()` es la vía exenta: el sistema sale de Doze antes de dispararla. Su coste es el icono de alarma en la barra de estado. Probar con `adb shell dumpsys deviceidle force-idle`.
- **Permiso**: como no hay tienda, la política de Play no aplica. **Usar `USE_EXACT_ALARM`**: se concede al instalar y el usuario no puede revocarlo. Con `SCHEDULE_EXACT_ALARM`, en instalaciones nuevas con target 33+ **no viene concedido** y habría que mandar al usuario a «Alarmas y recordatorios». `POST_NOTIFICATIONS` sigue siendo un permiso en tiempo de ejecución (Android 13+): pedirlo la primera vez que se activa el temporizador, no al arrancar la app.
- **Canales** (sus ajustes no se pueden cambiar después de crearlos: para cambiarlos hay que usar un id nuevo):
  1. `descanso_en_curso`: importancia baja, sin sonido, `VISIBILITY_PUBLIC` (se ve en la pantalla de bloqueo) y `setOnlyAlertOnce`.
  2. `descanso_fin`: importancia alta (aviso emergente), vibración, `CATEGORY_ALARM` y texto «¡A por la siguiente serie!».

  **Decisión pendiente**: ¿`AudioAttributes.USAGE_ALARM` (suena aunque el móvil esté en silencio o vibración, lo habitual en el gimnasio) o `USAGE_NOTIFICATION` (respeta el modo del timbre)? Recomiendo **alarma, con un interruptor** en Ajustes, que en la práctica son dos canales.
- **Pantalla completa (*full-screen intent*)**: no hace falta. Android 14+ lo restringe y el aviso emergente basta.
- **Reinicio y cambio de hora**: los descansos duran como máximo 15 min (`DURACION_MAX_SEG = 900`). Tras reiniciar se borra el estado, sin `BOOT_COMPLETED`. La alarma debe usar `ELAPSED_REALTIME_WAKEUP` (inmune a cambios de hora). El cronómetro usa la hora de pared (`setWhen`): un cambio de hora a mitad de un descanso es aceptable.
- **App en primer plano cuando termina**: el aviso nativo también salta. Para no duplicar el pitido web, la capa web desactiva su propio `pitar()` y vibración cuando está en nativo, y solo actualiza la UI.
- **Android 16 «Live Updates»**: en el Pixel 7 con Android 16 merecen la pena y cuestan poco con la misma notificación:
  - permiso `POST_PROMOTED_NOTIFICATIONS` (no es de tiempo de ejecución);
  - `setRequestPromotedOngoing(true)` (androidx.core ≥ 1.17);
  - estilo estándar, `contentTitle`, `ongoing`, sin vista personalizada y sin `colorized`.

  A cambio, el cronómetro aparece como **chip en la barra de estado** y arriba en la pantalla de bloqueo («el chip muestra el cronómetro mientras sea positivo», según la documentación). Se activa solo en API 36 o superior. En versiones anteriores la notificación es normal. El usuario puede desactivarlo en Ajustes (`canPostPromotedNotifications()`).

**Tamaño real del plugin** (Kotlin, dentro de `android/app`, registrado en `MainActivity`; no hace falta un paquete npm):
- `DescansoPlugin`: `iniciar(finMs, totalMs)`, `pausar(restanteMs)`, `reanudar(finMs)`, `ajustar(deltaMs)`, `cerrar()`, `estado()`, `permisos()` y el evento `cambio`.
- `DescansoReceiver`: alarma de fin, acciones «+15 s», «Pausa/Seguir» y «Cerrar». El estado se guarda en `SharedPreferences`.
- `Notificaciones`: canales y construcción de las notificaciones.
- `Alarma`: programar y cancelar.

Son unas 350-450 líneas. **Esfuerzo M (2-4 días)**, de los que más o menos la mitad son pruebas en el dispositivo.

**Mantenible y testable**:
- La lógica de estado se escribe en Kotlin **puro**, copiando las funciones ya probadas de `useRestTimer.ts` (`pausarEstado`, `ajustarEstado`, etc.), con pruebas JUnit en la JVM sin Android.
- La interfaz `AvisoDescanso` en TS se conecta con un único `watch(estado)` en `useRestTimer`, que ya es la fuente única.
- **Fuente de verdad en nativo mientras corre.** Al volver a primer plano (`App.addListener('resume')`), la web lee `estado()` y actualiza su `ref`. Así no se pierden los «+15 s» pulsados desde la notificación.
- Lista de pruebas manuales con comandos `adb`: `force-idle`, `am kill`, quitar de recientes, bloquear pantalla, denegar notificaciones, modo silencio.

**Se quitan del plan**: `@capacitor/local-notifications` y el «servicio en primer plano (opcional)».

### H12 · media (F4) · Dispositivo, firma y distribución con los datos nuevos

- **Pixel 7**: tiene actualizaciones garantizadas hasta octubre de 2027 **(verificar)**. Comprobar la versión real con `adb shell getprop ro.build.version.sdk`.
  - `minSdk`: el de la plantilla de Capacitor. No hace falta subirlo, solo hay un dispositivo.
  - `compileSdk`/`targetSdk`: los de la plantilla.
  - Con target 35+ la app ocupa toda la pantalla de borde a borde y, desde la API 36, ya no se puede desactivar. Por eso las zonas seguras importan: ver H14.
- **Firma**: no hace falta firma de release, pero **sí una clave fija**.
  - La clave de depuración (`~/.android/debug.keystore`) se genera por máquina. Si se borra o se compila en otro PC, el APK nuevo **no se instala encima**. Habría que desinstalar, y eso **borra IndexedDB y la cola pendiente**.
  - **Cambio**: crear un keystore propio (`mypr.jks`), guardarlo fuera del repositorio con copia (gestor de contraseñas o nube personal) y usarlo en debug y en release (`signingConfigs`).
- **R8 / build de release**: no compensa. La parte nativa es mínima y el JS ya va minificado por Vite. Usar `assembleDebug` firmado con la clave propia o `assembleRelease` sin `minifyEnabled`. Ventaja del debuggable: `chrome://inspect` en el WebView, que es la herramienta de diagnóstico. Inconveniente: cualquiera con el móvil y USB podría inspeccionarlo (aceptable).
- **Instalación**: `adb install -r app.apk` desde el PC, sin el aviso de «fuentes desconocidas». Si se instala desde un archivo en el móvil, Play Protect puede ofrecer escanear la app o avisar de «desarrollador no reconocido»: se acepta una vez. Riesgo a vigilar **(verificar)**: Google anunció la verificación obligatoria de desarrolladores para instalar APKs fuera de la tienda en dispositivos certificados, de forma gradual desde 2026. Según lo anunciado, la instalación por `adb` del propio desarrollador queda fuera.
- **`appId`**: es permanente (cambiarlo es otra app con datos vacíos). Propuesta: **`com.eloirebollo.mypr`** (dominio inverso con el nombre del propietario, único y sin depender de comprar dominio). Si se compra un dominio (opción H10 b), usar el suyo al revés **antes** del primer APK. Nombre visible: «MyPR».
- **Actualizaciones**: con un dispositivo y un usuario, «reinstalar el APK» basta (`versionCode` incremental, por ejemplo un número por compilación).
  - La política «backend acepta las últimas N versiones» se reduce a una regla: **los cambios de API son siempre aditivos** (el Worker y el APK no se despliegan a la vez).
  - El *live update* de terceros (`@capgo/capacitor-updater` existe para la 9) no se justifica.

### H13 · media · Faltan pruebas de integración del backend

Hay pruebas unitarias (`src/__tests__/*`), pero **ninguna ejecuta los endpoints contra D1**. La idempotencia (H1) no se puede probar con lo que hay. **Cambio**: añadir `@cloudflare/vitest-pool-workers` (o Miniflare) con D1 local y las migraciones, y pruebas de:
- reintento de `novaSerie` (mismo `clientId` → una sola fila y la misma `CargaTotal`);
- envíos simultáneos (`Orden`, PR);
- `setOrdenSeries`;
- `editSerie` y `toggle` sobre una serie borrada (404);
- `entrenoClientId`.

Para la cola del cliente: pruebas con `fake-indexeddb` y un `fetch` falso que falle, se corte a mitad o devuelva 404, 401 o 500.

### H14 · media (F4) · Integración con Android que el plan no detalla

- **Botón atrás**: `@capacitor/app` `backButton`. Si hay una hoja abierta (`hojasAbiertas() > 0`, en `utils/sheetStack.ts`), la cierra. Si el historial lo permite, `router.back()`. Si no, `App.minimizeApp()`. **No** salir de la app con un descanso en marcha.
- **Barras del sistema y zonas seguras**: target 35+ y borde a borde (H12). Pendiente C-04 de la auditoría de accesibilidad: cabeceras `sticky` sin `env(safe-area-inset-top)`. Decidir entre `insetsHandling` nativo y CSS, y probarlo en el Pixel.
- **Teclado**: D-05 de la auditoría de accesibilidad (`interactive-widget=resizes-content`) y `@capacitor/keyboard`. Probarlo en las hojas con formulario.
- **Enlaces profundos**: no hacen falta (no hay correo ni enlaces externos). Quitarlos del alcance.
- **CSP en el APK**: el `_headers` de Pages no se aplica. Poner un `<meta http-equiv="Content-Security-Policy">` en `index.html` con `connect-src` hacia la URL de la API.
- **Service worker dentro del APK**: los recursos ya van empaquetados. **Desactivar el registro del SW en nativo**: evita cachés dobles y recargas por `autoUpdate` (F11) a mitad de un entreno.
- **Migración de datos de `localStorage`**: el APK es una instalación nueva, no hay nada que migrar. En la web, al pasar a IndexedDB y a la cookie: leer `token` antiguo, `mypr_rest_timer_*` y `chatHistory` una vez y borrarlos.
- **Errores y crashes**: para un usuario basta con un registro local de errores de sincronización (exportable) y `chrome://inspect`. No añadir Sentry ni servicios parecidos.
- **Privacidad y copias**: `allowBackup=false` (H9). La única copia de seguridad es el propio servidor, así que la cola pendiente es el único dato en riesgo. Mostrar «N cambios sin subir» de forma visible.

### H15 · media (§2) · Arquitectura: alternativas que el plan no argumenta

Lo que puede hacer una PWA instalada en Android para cada objetivo:
- **Temporizador con la pantalla bloqueada: no.**
  - Las *Notification Triggers* se abandonaron.
  - Los temporizadores del SW mueren.
  - *Web Push* con una alarma de Durable Object en el servidor funcionaría, pero **necesita red justo en el gimnasio**, que es donde falla.
  - Wake Lock (mantener la pantalla encendida) sí funciona y es un remedio útil para la web (F07), pero no resuelve el caso «móvil en el bolsillo».
- **Cronómetro en la barra de notificaciones: imposible en la web.**
- **Offline: sí**, con el mismo código (F1 + F2 sirven para las dos).
- **Sesión larga: sí** (H9 no depende de nada nativo).

Conclusión: Capacitor se justifica **solo por el temporizador y el cronómetro**. El plan debería decirlo así y no vender «almacenamiento propio» u offline como ventajas: IndexedDB en el WebView es lo mismo. La TWA queda descartada con razón.

### H16 · baja · Afirmaciones que hay que corregir en el plan

- «`toggleSerieCompletada`, `editSerie` ya fijan valores absolutos»: es cierto, pero `editSerie` devuelve 500 si la serie no existe (H1).
- «`deleteSerie`/`deleteEntreno` con 404 se tratan como éxito»: `deleteSerie` nunca devuelve 404 (H1).
- «la UI ya es optimista»: no lo es (H6).
- «Doze: una vez cada 9 minutos»: es lo que dice la documentación general, pero el caso real está en H11, y la fuente citada era la del plugin, que ya no se va a usar.
- «Android Studio ≥ 2026.1.4 necesario» y «no se sabe si Gradle funciona sin Android Studio»: ver H8.
- «Plugin comunitario de almacenamiento seguro»: no hace falta (H9). Si se quisiera, `capacitor-secure-storage-plugin` 0.15.0 ya declara compatibilidad con la 9, y `@aparajita/capacitor-secure-storage` sigue en la 8.
- §7 «gestores de batería agresivos (Xiaomi/Samsung)»: no aplica, el dispositivo es un Pixel.

### H17 · baja · F0 mezcla trabajo urgente con trabajo que conviene aplazar

- `registerType: 'prompt'` y los iconos `maskable` son de la web.
- Con H14 el SW se desactiva en nativo, y el icono adaptativo de Android es otro recurso.
- Tienen sentido, pero **no bloquean** el APK.

Lo que sí es previo y pequeño:
- `apiFetch` con *timeout* y errores tipados (red / HTTP / 401);
- `useOnline`;
- concentrar las escrituras en un módulo (H6);
- la constante única del JWT.

---

## 2. Respuestas a las preguntas de la revisión (resumen)

1. **Arquitectura**: Capacitor sí, justificado por el temporizador y el cronómetro (H15). Cortes:
   - el plugin de almacenamiento seguro;
   - `local-notifications`;
   - el servicio en primer plano;
   - el *live update*;
   - R8;
   - la compatibilidad con N versiones.
2. **Offline**: instantánea más cola en serie con `clientId` y referencias por `clientId` (H2, H7). Antes hay que corregir la atomicidad de `novaSerie`, `reorderSerie` y `deleteEntreno` y los códigos de error (H1). También coordinar con el coach (H4) y con «deshacer» (H5).
3. **Sesión**: sesiones en D1 con un JWT `sid` deslizante de 30 días y tope de 180, sin rotación (H9). Cookie `HttpOnly` en la web gracias al proxy (H10 a) y cabecera en el APK. Límite de intentos con el binding de Rate Limiting. 401 → cola en pausa, nunca borrada.
4. **Temporizador nativo**: la hipótesis es válida. Plugin propio con `USE_EXACT_ALARM`, canal de alarma y Live Updates en API 36 (H11).
5. **Herramientas**: Node 24 con `fnm` y Capacitor 9, o Capacitor 8 con Node 22. `cmdline-tools` y plataformas nuevas. Gradle por línea de comandos sí (H8).
6. **Orden e hitos**: ver §4.

---

## 3. Recomendaciones para las decisiones abiertas (§6 del plan)

1. **¿Capacitor o PWA/TWA?** → **Capacitor** (H15). Es lo único que da el cronómetro en vivo y un aviso fiable con la pantalla bloqueada.
2. **¿API en el mismo dominio?** → **Sí, con una Pages Function como proxy y *service binding*** (H10 a). Los endpoints de auth pasan a `/api/auth/*`. El APK sigue siendo de otro origen y usa cabecera.
3. **`appId` y clave** → `com.eloirebollo.mypr` (o el dominio propio al revés, si se compra antes del primer APK). Keystore propio `mypr.jks` guardado por el usuario, fuera del repositorio, con una copia en otro sitio. Sin él no se puede actualizar sin perder los datos locales.
4. **Distribución** → solo APK por `adb install -r`. Sin Play.
5. **Actualizaciones** → reinstalar a mano. API siempre aditiva. Sin *live update*.
6. **Alcance offline** → entrenos, series (crear, editar, marcar, borrar, ordenar) y editar el nombre y los datos del entreno. **Crear ejercicios offline: sí, pero en la segunda tanda.** Arrastra `clientId` en `Exercici` y referencias `exerciciClientId` desde `novaSerie`. Es poco frecuente en el gimnasio: mientras tanto, «necesita conexión». Archivar o editar la medida de un ejercicio offline: no (recalcula carga y PR de todo el historial).
7. **Cronómetro** → **cronómetro en vivo** con una notificación normal (sin servicio en primer plano) más la alarma exacta de fin. Live Update en Android 16. Lo pide el usuario y cuesta poco más que la notificación sola.
8. **Dispositivos de prueba** → el Pixel 7 del usuario y el emulador para pruebas automáticas o de humo. Sin matriz de fabricantes.

---

## 4. Orden corregido

| # | Fase | Contenido | Depende de | Esfuerzo | Aceptación |
|---|---|---|---|---|---|
| 0 | **Base** | `apiFetch` con *timeout* y errores tipados; `useOnline`; escrituras concentradas en `services/datos.ts` (sin cambio de comportamiento); constante del JWT; Node 24 con `fnm` + `.node-version`; `cmdline-tools` y SDK | — | S-M (2-3 días) | `yarn test` y `yarn build` en verde con Node 24; `gradlew --version` y `sdkmanager --list` funcionan |
| 1 | **Mismo dominio y sesión** (H9, H10) | Proxy en Pages Function, `/api/auth/*`, `_routes.json` corregido; tabla `Sesiones` + `sid` + deslizante + logout/logoutAll + límite de intentos; cookie en la web; CORS con `https://localhost` | 0 | M (3-4 días) | Web sin CORS; logout revoca; 401 manda a login sin perder estado; JWT antiguos siguen valiendo hasta caducar |
| 2 | **APK en línea** (F4 reducida) | Capacitor 9, `appId`, keystore propio, icono y splash, botón atrás, zonas seguras y teclado, SW desactivado en nativo, `allowBackup=false`, token en `preferences` | 0 (y 1 para la sesión larga) | M (2-3 días) | APK instalado en el Pixel; todas las pantallas funcionan con red; actualizar por encima conserva la sesión |
| 3 | **Temporizador nativo** (F5) | Plugin `Descanso` (H11), permisos, canales, Live Update | 2 | M (2-4 días) | Con la pantalla bloqueada y la app quitada de recientes, el aviso llega con ±2 s en 20 descansos seguidos; «+15 s» desde la notificación queda reflejado al volver a la app; `force-idle` probado |
| — | **Hito 1 (primer entregable)** | APK de uso diario con red: cronómetro en vivo y sesión de semanas | 0-3 | ≈ 2 semanas | El usuario lo usa en 3 entrenos reales |
| 4 | **Backend apto para offline** (F1 + H1) | `clientId`/`entrenoClientId`, `novaSerie` atómica, `setOrdenSeries`, 404 tipados, `Data` del cliente, migración `0013`; pruebas de integración con D1 local (H13) | 1 | M-L (4-5 días) | Pruebas de reintento y de envíos simultáneos en verde; sin duplicados ni desfase de `CargaTotal` |
| 5 | **Capa offline** (F2 recortada, H2-H7) | Instantánea + cola en serie, ids negativos y rutas, entreno de hoy local, «deshacer» en la cola, coach con la cola vacía, indicador de pendientes | 4 | L (6-8 días) | Modo avión: abrir la app, crear el entreno de hoy, 15 series, marcar, reordenar, borrar y deshacer; matar la app; reabrir; reconectar → servidor idéntico, sin duplicados, `CargaTotal` = suma de las series, PR correctos. Pruebas automáticas de la cola |
| — | **Hito 2** | APK que funciona sin cobertura | 4-5 | ≈ 2-3 semanas más | Un entreno real completo en modo avión |
| 6 | Después | Ejercicios offline, iconos y `prompt` de la PWA, CSP endurecida, `kid` del JWT | — | S-M | — |

Por qué este orden:
- El temporizador y la sesión son los objetivos que **solo** se resuelven en nativo o son baratos, y no dependen del offline.
- Tener el APK pronto permite probar el offline en el dispositivo real.
- El riesgo de herramientas (H8) se ataca el primer día.
- F1 y F3 ya no van en paralelo: las dos tocan el middleware y las migraciones, y una persona sola las hace mejor en serie.

---

## 5. Notas de verificación

- **Producción** (solo `SELECT`):
  - usuarios, entrenos, series y ejercicios por usuario;
  - activos a 30 y 90 días;
  - esquema de `Entreno`, `Series`, `Exercici`, `Users` e índices: no hay ningún índice en `Series` y el único índice único con id del cliente es el de `ChatJobs (UserId, RequestId)`;
  - integridad: 0 `Orden` duplicados, 0 `Orden` nulos, 0 series en entrenos ajenos, **1 `CargaTotal` desfasada** y 4 entrenos vacíos.

  Las 175 coincidencias de (entreno, ejercicio, kg, reps, segundo) **no** prueban duplicados: pueden ser series idénticas que el coach añade a la vez.
- **Registro de npm**:
  - `@capacitor/cli` 9.2.0 → `node >= 24`;
  - 8.7.1 → `node >= 22`;
  - plugins oficiales 9.0.x;
  - `capacitor-secure-storage-plugin` 0.15.0 (core ≥ 9);
  - `@capacitor-community/keep-awake` 9.0.0.

  Node: v24 LTS hasta 2028-04-30; fin de vida de v22 el 2027-04-30.
- **Documentación consultada**:
  - Android: alarmas (`USE_EXACT_ALARM` frente a `SCHEDULE_EXACT_ALARM`, `setAlarmClock`), Doze (9 min, `force-idle`), Live Updates (requisitos, chip con cronómetro);
  - Cloudflare: *service bindings* en Pages Functions (y que Pages no consume colas), SPA en Workers Static Assets (`run_worker_first`).
- **Sin verificar**:
  - fin de soporte del Pixel 7;
  - límite actual de PBKDF2 en Workers;
  - descarga automática del SDK por AGP;
  - latencia del *service binding*;
  - calendario de la verificación de desarrolladores de Google.
- **No ejecutado**: ninguna instalación, ningún despliegue y ninguna escritura en producción.
