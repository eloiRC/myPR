# Revisión P6: háptica y aviso de respuesta del entrenador (APK)

Fecha: 2026-12-18 · Alcance: cambios sin confirmar en `main` (Kotlin, TS/Vue, docs) · Revisión de solo lectura.

## Veredicto: **GO-CON-CAMBIOS**

Nada rompe la compilación ni los tests, y el diseño es sólido: lógica pura separada del motor, vías de reserva por API, canal `_sin_vib` para «apagado», y nunca lanza. Hay **un fallo real que se nota en cada arranque** (F1: vibración de error falsa), y el aviso del entrenador en segundo plano **probablemente no llegue** en Android 14+ pasados unos segundos (F2). Ninguno es bloqueante para instalar el APK de pruebas, pero F1 conviene arreglarlo antes. F3 a F6 deberían cerrarse antes de dar P6 por terminado.

### Comprobaciones ejecutadas
| Comando | Resultado |
|---|---|
| `yarn vue-tsc -b` (Node 24) | OK, sin errores |
| `yarn test` | 28 ficheros, **379 tests OK** |
| `yarn build` | OK (PWA: 32 entradas en precache) |
| `gradlew testDebugUnitTest` | OK: `PatronesHapticoTest` 12, `NotificacionesCoachTest` 2, `EstadoDescansoTest` 16 (todo al día) |

No se ha ejecutado `lint` de Android (habría avisos NewApi por las constantes de API 30/31; están protegidas en tiempo de ejecución).

---

## Hallazgos

### F1 · ALTA · Vibración de «error» falsa en cada arranque si hubo algún descarte o conflicto
- **Evidencia:** `mypr-fr/src/composables/useOffline.ts:72` toma `erroresAntes` de `c.getEstado()` justo al conectar. En ese momento el estado es el inicial (`src/offline/sync.ts:222`, `conflicts: [], descartadas: 0`); el estado real (conflictos persistidos y el contador `descartadas`) llega después, con `iniciar()` → `refrescar()` (`sync.ts:550-552`). La primera publicación tiene `errores > 0`, así que `useOffline.ts:78-79` dispara `haptico.error()`.
- **Agravante:** `descartadas` es **acumulativo desde que se creó la base** (`tipos.ts:167`, `sync.ts:384`) y nunca baja. Quien tuvo un descarte una sola vez recibirá dos golpes de «error» **en cada arranque y cada inicio de sesión**, sin ningún aviso rojo en pantalla. Lo mismo pasa con los conflictos sin resolver.
- **Arreglo:** ignorar la primera publicación tras `conectar` (bandera `sincronizado = false` que se pone a `true` en el primer `subscribe` sin vibrar), o tomar la base después de `await c.iniciar()`. Mejor todavía: vibrar solo si aumenta `conflicts.length`, o si aumenta `descartadas` respecto al último valor *publicado*, nunca respecto al inicial. Añadir un test en `useOffline` con una cola falsa que publique `descartadas: 3` al iniciar y comprobar que no vibra.

### F2 · ALTA (riesgo de producto) · Con la app en segundo plano el aviso del entrenador casi nunca llegará en Android 14+
- **Evidencia:** `Chatbot.vue:201-207` sigue sondeando cada 3 s con `document.hidden` en el APK. Pero sin servicio en primer plano, el proceso pasa a «en caché» al salir o bloquear la pantalla, y el *cached apps freezer* (activo por defecto desde Android 14; el Pixel 7 lleva 15/16) lo congela unos ~10 s después. A partir de ahí no corren timers ni `fetch`. Las respuestas del coach tardan de 20 a 60 s, así que lo normal será que la notificación no aparezca hasta volver a abrir la app, y entonces ya está visible y solo hay háptica. `docs/APK-pruebas-P6.md` §5.6 lo reconoce, pero la nota del PLAN (§4) da la función por implementada.
- **Arreglo (por orden de coste):** (a) aceptarlo y decirlo claro en el PLAN («solo si la respuesta llega en los primeros segundos»); (b) un servicio en primer plano corto (`foregroundServiceType="dataSync"` o `shortService` en API 34+, que permite unos 3 min) mientras haya un job pendiente y la app esté oculta, con el sondeo hecho en Kotlin; para eso hace falta pasar el token al lado nativo; (c) FCM. Medir primero en el dispositivo (prioridad 2).

### F3 · MEDIA · La respuesta del coach se lee entera en la pantalla de bloqueo
- **Evidencia:** `NotificacionesCoach.kt:71-81` pone el texto de la respuesta (`BigTextStyle`, hasta 180 caracteres) sin `setVisibility` ni `setPublicVersion`. El canal no fija `lockscreenVisibility`. Con el ajuste por defecto de Android («mostrar todo el contenido») se ve en la pantalla bloqueada. La entrevista habla de lesiones, peso y objetivos: son datos personales y de salud.
- **Arreglo:** `.setVisibility(NotificationCompat.VISIBILITY_PRIVATE)` y `.setPublicVersion(...)` con una versión genérica («Tu entrenador ha respondido», sin texto). Para la entrevista, no mandar nunca el texto (`textoAviso` → «Respuesta lista»).

### F4 · MEDIA · Enlace `mypr://app/...`: sin lista blanca, se repite desde Recientes y sin filtro en el manifiesto con targetSdk 37
- **Evidencia:** `native/index.ts:79-87` y `notificaciones.ts:199-203`: `rutaDesdeUrl` acepta cualquier ruta tras `mypr://app`. `MainActivity` es `exported="true"` (`AndroidManifest.xml:22`), así que **cualquier app instalada** puede lanzarla con un intent explícito `ACTION_VIEW mypr://app/<lo que sea>` y forzar un `router.push` interno. Desde la web no se puede (no hay filtro `BROWSABLE`). El impacto es bajo hoy (no hay rutas que actúen por query), pero es una superficie abierta.
- **Repetición del enlace:** si la tarea se creó en frío desde la notificación, su intent raíz es el `ACTION_VIEW`. Si Android mata el proceso y el usuario vuelve desde Recientes, la actividad se recrea con ese mismo intent: `Bridge.intentUri` (Capacitor `Bridge.java:193`) → `getLaunchUrl` → vuelve a abrir el chat de aquel entreno.
- **Manifiesto:** el intent explícito con `ACTION_VIEW` + datos va a una actividad cuyo único filtro es `MAIN/LAUNCHER`. Con targetSdk 37, revisar el endurecimiento de *intent matching* (Android 15/16, `intentMatchingFlags`). Si el sistema lo exige, el toque podría no entregarse o llegar sin datos. A probar en el dispositivo (prioridad 1).
- **Arreglo:** lista blanca en `rutaDesdeUrl`: `^/entreno/\d+\?chat=1$` y `^/user\?chat=1$`, y si no encaja, `null`. En `MainActivity.onCreate`, si `(intent.flags & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0`, quitar los datos (`intent.data = null`) antes de `super.onCreate`. Opcional: filtro `VIEW`+`DEFAULT` con `scheme="mypr" host="app"` **sin** `BROWSABLE`, o pasar la ruta como *extra* con acción propia en vez de datos.

### F5 · MEDIA · El aviso de reserva de fin de descanso pierde fuerza con composición o efecto predefinido
- **Evidencia:** `PatronesHaptico.kt:78-84, 135-140`. Cuando no hay aviso nativo (notificaciones denegadas, `RestTimer.vue:62`), `finDescanso` es la única alarma. En un dispositivo con todas las primitivas (Pixel) sale por `COMPOSICION`: SLOW_RISE+THUD+CLICK… en unos 600 ms de toques, mucho más flojo que la onda de 1,8 s del canal. En API 29 sin control de amplitud sale por `PREDEFINIDO`: **un solo** `HEAVY_CLICK`. Para una alarma que se debe notar en el bolsillo es poco. Además, la prueba del doc §3.3 espera «patrón largo».
- **Arreglo:** si `patron.esAlarma`, usar siempre la onda (`ONDA_AMPLITUD` si hay control de amplitud, si no `ONDA_SIMPLE`) y nunca composición ni predefinido. Añadir un test de `elegirVia` (o de una función nueva `viaPara(patron, …)`) que lo fije.

### F6 · MEDIA · Sondeo oculto sin límite de tiempo
- **Evidencia:** `Chatbot.vue:200-250`. En el APK, oculto, el bucle sigue cada 3 s mientras el job siga en `running`. Si el backend se queda colgado, se sondea hasta 24 h (TTL del pendiente) cada vez que el sistema deja correr el WebView. Antes, oculto costaba cero.
- **Arreglo:** plazo máximo para el sondeo oculto (p. ej. 10 min desde `startedAt`). Pasado ese plazo, se espera a `waitUntilVisible()` como en la web.

### F7 · BAJA · Notificación que aparece justo al volver a la app (carrera)
- **Evidencia:** `decidirAvisoCoach` se basa en `document.hidden` (`Chatbot.vue:261-271`). Al descongelarse el proceso, el timer pendiente puede ejecutarse antes de `visibilitychange`: se publica la notificación con la app ya delante. `quitarCoach` (`:303`) puede llegar antes que `mostrarCoach`, porque las dos van por el puente de forma asíncrona, y la notificación se queda.
- **Arreglo:** comprobar en el lado nativo que la actividad no esté en `RESUMED` (bandera en `MainActivity.onResume/onPause`, o `ProcessLifecycleOwner`) y no notificar si lo está.

### F8 · BAJA · Doble «error» al fallar el borrado de un entreno
- **Evidencia:** `Entrenos.vue:231-233` llama a `avisar()` (que vibra, `:108`) y vuelve a lanzar el error. Después, `useDeshacer.ts:24` vibra otra vez. La segunda vibración corta la primera y se nota un tartamudeo.
- **Arreglo:** que vibre solo uno de los dos. Por ejemplo, `ejecutar()` no vibra si `confirmar` ya avisó, o `avisar` acepta `{ vibrar: false }`.

### F9 · BAJA · El tick de tarjetas salta también en cambios de índice programáticos
- **Evidencia:** `ModoTarjetas.vue:47` vibra en *cualquier* cambio de `indice`. Eso incluye el avance automático (`DetalleEntreno.vue:226-230`, 450 ms después de «hecha»: es intencionado y el doc lo espera) y también el ajuste tras borrar (`DetalleEntreno.vue:312`), que puede cortar el segundo pulso de «borrar» porque un `vibrate()` nuevo cancela el que está en curso. El limitador de 40 ms no ayuda con eso.
- **Arreglo:** vibrar solo cuando el cambio lo pide el usuario: en `ir()`, al deslizar o con las flechas. Para el avance automático, decidir en el dispositivo si el «hecha → tick» se siente doble; si es así, quitar el tick del avance.

### F10 · BAJA · Ráfaga de «error» con varios conflictos en un mismo envío
- **Evidencia:** `useOffline.ts:78-79`. Cada publicación con un conflicto más vibra. Un envío que devuelve 4 conflictos seguidos da 4 «error» encadenados.
- **Arreglo:** limitar `error()` en `haptico.ts`, igual que `tick` (p. ej. uno por segundo), o agrupar por ciclo de envío (`status` deja de ser `sending`).

### F11 · BAJA · Canales `_sin_vib`: funcionan, pero con efectos secundarios
- **Correcto:** los canales `descanso_fin_*` de las versiones ≤5 ya tenían el mismo patrón (`0,400,150,400,150,700`), así que quitar `.setVibrate` del builder no cambia nada (en API 26+ ya se ignoraba). El canal mudo se crea al vuelo con un id nuevo, que es la única forma de cambiar la vibración de un canal.
- **Efectos secundarios:** (a) lo que el usuario cambió a mano en el canal base (sonido, importancia, o incluso tenerlo bloqueado) no pasa al mudo: si tenía el aviso bloqueado y pone «Desactivada», `canalFinActivo` (`DescansoNotificaciones.kt:~119`) devuelve `true` y vuelve a sonar. (b) Los canales mudos se quedan para siempre en Ajustes. (c) Suave/Normal/Fuerte no cambian la vibración de la notificación (el doc §3.5 ya lo dice).
- **Arreglo:** al crear el mudo, copiar `importance` y `sound` del canal base si existe. Si el base está en `IMPORTANCE_NONE`, crear el mudo también en NONE o no notificar.

### F12 · BAJA · Detalles menores
- `PatronesHaptico.kt:21`: el comentario dice «primitivas API 30», pero `THUD` y `LOW_TICK` son de API 31. En API 30, `areAllPrimitivesSupported` devuelve falso o lanza (está protegido) y se cae a la onda. El funcionamiento es correcto; solo el comentario engaña.
- `haptico.ts:17`: el comentario dice que `PATRONES_WEB` está a intensidad «fuerte», pero `FACTOR_WEB.normal = 1` (está a «normal»).
- Con «Vibración al tocar» desactivada en el sistema también se cortan `record`, `error` y `coach` (`USAGE_TOUCH` + `HAPTIC_FEEDBACK_ENABLED`). Es defendible, pero no son respuestas a un toque. Con el ahorro de batería, varias versiones de Android descartan las vibraciones que no son de alarma: el doc §4 espera que «la háptica siga funcionando», y eso puede no cumplirse.
- `NotificacionesCoach.kt`: usa el icono del cronómetro (`ic_stat_descanso`) para el entrenador.
- `Chatbot.vue:348`: el permiso se pide al enviar. Bien: solo en estado `PROMPT`, y tras una negativa Capacitor devuelve `PROMPT_WITH_RATIONALE` y no vuelve a preguntar. En cambio, el fallo al lanzar el job (catch de `sendText`) no vibra «error», y el de sondeo sí. Es una incoherencia menor.
- `Vibracion.vue`: el `radiogroup` está bien resuelto (un solo `tabindex`, flechas que pasan de un extremo al otro, `aria-checked`). Una mejora: al elegir una intensidad, reproducir un `hecha` de muestra. `prefers-reduced-motion` no aplica a la háptica, y está bien no atarla.

### Lo que está bien (comprobado)
- `VibratorManager` en API 31+ y `VIBRATOR_SERVICE` antes; `VibrationAttributes` solo en API 33+ y `AudioAttributes` antes. `createPredefined` está protegido para API 29+ y la composición para 30+, comprobando que el dispositivo soporte cada patrón (`areAllPrimitivesSupported` con sus primitivas). Además hay `try/catch` en todo. Permiso `VIBRATE` presente.
- Sin vibración doble en el fin del descanso: `RestTimer.vue:59-63` solo vibra en la web o en la reserva si `!avisoNativoActivo()`.
- La intensidad se guarda en `localStorage` y en `SharedPreferences` (se sincroniza al cargar el módulo y en cada cambio), así que los receptores la leen con la app cerrada. En la web y sin Capacitor no hay riesgo: `typeof navigator`, `try` sobre `localStorage` y plugin `null`.
- `celebrarPr`: solo vibra el récord confirmado (`alConfirmar` con `newPr`). El provisional no vibra.
- Se han quitado todos los `navigator.vibrate` sueltos (no queda ninguno fuera de `haptico.ts`).
- Chatbot: `onUnmounted` cancela el bucle (`mounted=false`, `pollGuard.cancel()`) y quita el listener. Con un único id de notificación (4201) no hay duplicados.

### Qué queda sin probar
- `useOffline` + háptica (F1 se habría detectado); `avisarRespuesta` en Chatbot; `configurarEnlaces` y `rutaDesdeUrl` con rutas hostiles; `idCanalFin` y `crearCanalFinMudo`; `HapticoMotor` (solo se puede probar en dispositivo). Los tests de `haptico.test.ts` son buenos para la lógica pura (limitador, escalado, secuencia, envolturas del plugin).

---

## Prioridades de prueba en dispositivo (Pixel 7, versionCode 6)
1. **Toque en la notificación del coach**, en caliente y en frío: ¿llega `appUrlOpen` / `getLaunchUrl` con targetSdk 37? Después, matar el proceso (`adb shell am kill`) y volver desde Recientes: ¿reabre el chat viejo? (F4)
2. **Cuánto aguanta el sondeo oculto:** bloquear la pantalla a los 0 s con una pregunta larga y cronometrar si llega la notificación a 10 s, 30 s, 1 min y 5 min. Ver con `adb shell dumpsys activity processes | grep -i frozen`. (F2)
3. **Arranque con descartes:** con `descartadas > 0` en IndexedDB (provocar un 404 de la cola), cerrar y abrir la app: ¿vibra «error» al arrancar? (F1)
4. Pantalla de bloqueo con «mostrar todo el contenido»: ¿se lee la respuesta? (F3)
5. Fin del descanso con notificaciones denegadas, en primer plano: ¿se nota la reserva? Comparar con la notificación nativa. (F5)
6. «Probar» en Suave, Normal y Fuerte; tarjetas: hecha y avance automático (¿doble?); borrar la última tarjeta (¿se corta «borrar»?). (F9)
7. «Desactivada» → fin del descanso y coach sin vibrar; volver a Normal; comprobar en Ajustes los canales `_sin_vib`. (F11)
8. «Vibración al tocar» del sistema desactivada, No molestar y ahorro de batería: anotar qué patrones sobreviven.
