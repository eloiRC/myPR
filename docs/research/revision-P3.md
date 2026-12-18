# Revisión de P3 (temporizador nativo con notificación en vivo)

Fecha: 2026-12-18. Alcance: cambios sin commit de P3 (Kotlin `Descanso*`, `EstadoDescanso`, `MainActivity`, manifiesto, gradle, `res/`, pruebas JUnit, `native/descanso.ts`, `useRestTimer.ts`, `RestTimer.vue`, `TemporizadorDescanso.vue`, `DetalleEntreno.vue`, `utils/entreno.ts`, `descansoNativo.test.ts`, `User.vue`). Contrastado con `PLAN-apk.md` §P3, `revision-plan-apk.md` H11, `APK-pruebas-P3.md` y `widget-pantalla-bloqueo.md`. Solo lectura: no se ha editado nada ni se ha usado ningún dispositivo ni emulador.

## Comprobaciones ejecutadas

| Comando | Resultado |
|---|---|
| `yarn vue-tsc -b` (mypr-fr, Node 24) | OK, sin errores |
| `yarn test` | 19 ficheros, 157 pruebas OK (12 de `descansoNativo.test.ts`). La traza de pila que aparece es el `console.warn` esperado de la prueba «el plugin falla al iniciar» |
| `yarn build` | OK |
| `gradlew testDebugUnitTest` (JDK 21) | `EstadoDescansoTest`: 12 pruebas, 0 fallos |
| `gradlew assembleDebug` | BUILD SUCCESSFUL (casi todo estaba al día), `app-debug.apk` generado |
| Manifiesto fusionado | `USE_EXACT_ALARM`, `SCHEDULE_EXACT_ALARM maxSdkVersion=32`, `POST_NOTIFICATIONS`, `POST_PROMOTED_NOTIFICATIONS`, `VIBRATE`; `DescansoReceiver exported=false`. Ninguna biblioteca añade permisos que choquen |
| Secretos o rutas de la máquina | Nada en el código ni en las pruebas. Las rutas de `APK-pruebas-P3.md` son genéricas (`%LOCALAPPDATA%`) |

## Veredicto: **GO-CON-CAMBIOS**

La arquitectura es la de H11 y está bien hecha. El estado está en Kotlin puro y replica la lógica TS. La alarma `ELAPSED_REALTIME_WAKEUP` se calcula bien desde `finMs`. Los permisos de alarma exacta están bien declarados, los `PendingIntent` son coherentes, el receptor no está exportado y la web queda igual. No hay nada bloqueante. Hay dos fallos **altos** de comportamiento, los dos en la capa TS: en situaciones plausibles el usuario se queda **sin aviso de fin** (1 y 2). Conviene corregirlos antes de las pruebas en el Pixel, porque esas pruebas no los detectarían de forma fiable.

## Hallazgos

### 1. ALTA · Fin del descanso en silencio si se deniegan las notificaciones o falla el plugin
- **Evidencia**: `useRestTimer.ts:367` `avisoNativoActivo = () => aviso !== null`. Basta con que el plugin exista. `RestTimer.vue:59-62` suprime el pitido y la vibración web siempre que esa función devuelva true. Sin embargo, `DescansoNotificaciones.kt:95-99` no publica nada si `puedeNotificar()` es false. La alarma salta, `fin()` llama a `mostrarFin()` y no se publica nada. `DescansoPlugin.kt:93-98` devuelve `estadoPermisos()` (con `notificacionesActivas`), pero `native/descanso.ts:72` lo descarta (`await plugin.iniciar(o)` devuelve `void`). Además, `nativoVivo=false` (`useRestTimer.ts:443`) no reactiva el pitido.
- **Efecto**: si el usuario deniega `POST_NOTIFICATIONS` en el diálogo, o desactiva más tarde las notificaciones o el canal de fin, el descanso termina sin sonido ni vibración, con la app abierta o cerrada. `APK-pruebas-P3.md` §0 dice «el temporizador de la app sigue funcionando», pero sigue funcionando sin avisar. Tras la primera denegación, el estado pasa a `PROMPT_WITH_RATIONALE`, `iniciar` ya no vuelve a preguntar y la UI no ofrece ninguna forma de pedirlo otra vez: `solicitarPermisos()` existe en Kotlin, pero no se usa en TS.
- **Arreglo**: que `iniciar` devuelva los permisos al envoltorio TS. Guardar `notificacionesOk = r.notificacionesActivas && finCanalActivo`. En Kotlin, añadir `finCanalActivo` a `estadoPermisos()` con `nm.getNotificationChannel(canal)?.importance != IMPORTANCE_NONE` para el canal elegido. Definir `avisoNativoActivo = () => aviso !== null && nativoVivo && notificacionesOk`. Refrescarlo en `alReanudar` con `permisos()`. En `TemporizadorDescanso.vue`, solo en nativo, mostrar «Notificaciones desactivadas: el aviso sonará solo con la app abierta» y un botón que llame a `solicitarPermisos()` o abra los ajustes de la app. Añadir pruebas TS de ese camino.

### 2. ALTA · El aviso de fin (y su sonido de alarma) se retira solo a los ~4 s, también con la app en segundo plano o el móvil bloqueado
- **Evidencia**: `RestTimer.vue:63` hace `setTimeout(() => cerrar(), 4000)` tras `finalizar()`. Cuando nativo avisa del fin (`DescansoControl.kt:115`, `avisar(null)`), `aplicarNativo` regresa sin tocar `ultimoNativo` (`useRestTimer.ts:403`). Al cerrarse la UI, `comandosNativos(ultimoNativo≠null, null)` envía `cerrar`, y `DescansoControl.cerrar()` (`DescansoControl.kt:96-100`) ejecuta `quitarFin()`. La prueba `descansoNativo.test.ts:185-197` da este comportamiento por bueno.
- **Por qué pasa también en segundo plano**: el `setInterval(250)` de `RestTimer.vue:76` sigue corriendo en la WebView oculta (Chromium lo limita a ~1/s y Capacitor no llama a `pauseTimers`). Si el proceso está congelado (*cached apps freezer*), la propia alarma lo descongela para entregar el broadcast al receptor. Ese receptor vive en el mismo proceso y además llama a `notifyListeners`. Durante los segundos que el proceso queda despierto, JS ejecuta `finalizar()` y, 4 s después, `cerrar()`. Cancelar la notificación corta su sonido. Resultado probable en el Pixel: la alarma suena unos 4 s y el aviso desaparece de la pantalla de bloqueo antes de que el usuario saque el móvil. Variante: si la alarma nativa llega más de 4 s tarde (alarma inexacta o Doze con la CPU despierta para otro motivo), el `cerrar` de JS **cancela la alarma** antes de que suene, y el pitido web también está suprimido.
- **Arreglo**: separar «cierre por el usuario» de «la UI se oculta tras el fin».
  - (a) En `aplicarNativo`, cuando nativo dice «nada activo» y el descanso local ya terminó, poner `ultimoNativo = null`. Así el cierre posterior de la UI no envía `cerrar`.
  - (b) Cuando JS termina antes de que llegue el aviso nativo, no enviar `cerrar` desde el autocierre de 4 s. Dejar que la alarma remate (`fin()` ya limpia el estado y la notificación). Basta con un `cerrar({ quitarAviso })` o un comando aparte `ocultar` que no cancele la alarma si `finMs` ya pasó.
  - (c) Quitar el aviso de fin desde JS solo con `document.visibilityState === 'visible'`.

  Cambiar la prueba 185-197 en consecuencia y añadir una para el caso «JS termina primero».

### 3. MEDIA · Estado nativo huérfano tras reiniciar el móvil o cuando caduca la notificación en pausa
- **Evidencia**: `DescansoAlmacen` guarda en `SharedPreferences`, que sobreviven al reinicio; las alarmas y las notificaciones no. `EstadoDescanso.caducado()` (`EstadoDescanso.kt:43-44`) solo descarta estados **en marcha** vencidos hace más de 60 s. Una pausa nunca caduca. La notificación en pausa desaparece por `setTimeoutAfter(20 min)` (`DescansoNotificaciones.kt:126`), pero el estado sigue ahí.
- **Efecto**:
  - Si se reinicia a mitad de un descanso largo y se abre la app antes de que venza, JS adopta un descanso en marcha **sin alarma** y, por el hallazgo 1, sin pitido web: final en silencio.
  - Una pausa de ayer reaparece al abrir la app (la web ya restauraba pausas indefinidamente, pero ahora tampoco hay notificación con la que cerrarla).
  - H11 decía «tras reiniciar se borra el estado», y eso no está implementado.
- **Arreglo**: guardar `Settings.Global.BOOT_COUNT` en `iniciar`/`aplicar` y descartar el estado en `leer()` si no coincide. Guardar también la marca de pared de la pausa y caducarla con `TIMEOUT_PAUSA_MS`, para que estado y notificación caduquen a la vez. Como alternativa barata: en `DescansoControl.estado()`, si el estado está en marcha, volver a llamar a `DescansoAlarma.programar()`, que es idempotente porque reemplaza el mismo `PendingIntent`.

### 4. MEDIA · `DescansoControl` sin sincronización entre el hilo de plugins y el hilo principal
- **Evidencia**: los `@PluginMethod` de Capacitor se ejecutan en su `HandlerThread` de plugins, y `DescansoReceiver.onReceive` en el hilo principal. `ajustar`/`pausar`/`reanudar`/`fin` hacen leer-modificar-escribir sobre las preferencias (`DescansoControl.kt:57-116`) sin cerrojo.
- **Efecto**: si se pulsa «+15 s» en la notificación mientras JS envía `ajustar`/`pausar` (o si coincide con `fin`), puede perderse una actualización, o quedar la alarma programada para un estado y las preferencias con otro. Es una ventana pequeña.
- **Arreglo**: añadir `@Synchronized` a las funciones públicas de `DescansoControl` (o un `private val lock = Any()`), o bien que el plugin haga `Handler(Looper.getMainLooper()).post { … }` para serializarlo todo en el hilo principal.

### 5. BAJA · Si el reloj de pared retrocede, la alarma de fin se descarta y no se reprograma
- **Evidencia**: `DescansoControl.kt:106-109` ignora el fin si `!haTerminado(ahora_pared)`. La alarma usa `ELAPSED_REALTIME` (correcto), pero la comprobación usa la hora de pared. Si la hora retrocede (corrección NTP o cambio manual), la alarma llega «antes de tiempo», se ignora y no queda ninguna alarma: el cronómetro llega a 0, sigue en negativo y desaparece por el `timeout`, sin aviso.
- **Arreglo**: en esa rama, `DescansoAlarma.programar(ctx, e.finMs!!)` en vez de solo registrarlo en el log (el caso «+15 s justo antes del fin» queda cubierto igual, porque se reemplaza la alarma).

### 6. BAJA · `handleOnDestroy` de un plugin viejo puede anular el oyente del nuevo
- **Evidencia**: `DescansoPlugin.kt:30,33-35`. `oyente` es global. Si la actividad se recrea, el `onDestroy` de la instancia anterior puede llegar **después** del `load()` de la nueva (pasa con `finish()` y relanzamiento rápido, o con «No conservar actividades»). Entonces los eventos `cambio` se pierden hasta el siguiente arranque. Queda mitigado porque `resume` vuelve a leer el estado.
- **Arreglo**: guardar la lambda en un campo y en `handleOnDestroy` hacer `if (DescansoControl.oyente === miOyente) DescansoControl.oyente = null`.

### 7. BAJA · Eventos `cambio` atrasados pueden pisar temporalmente el estado local
- **Evidencia**: `useRestTimer.ts:391-398`. Cada orden de JS (`ajustar`/`pausar`/`reanudar`) provoca un `avisar(e)` nativo de vuelta. Con dos toques rápidos (+15, +15), el eco del primero llega después del segundo cambio local y devuelve la UI al estado intermedio hasta que llega el segundo eco. Además, `totalMs` difiere en unos ms (`ajustar` se calcula con el `ahora` de cada lado), así que `igualEstado` casi nunca coincide y la UI se reescribe en cada eco. No hay bucle, porque `ultimoNativo` se fija antes, pero sí parpadeo.
- **Arreglo**: no avisar a JS de los cambios que ordenó el propio JS (un parámetro `avisarAJs=false` en `pausar`/`reanudar`/`ajustar` llamados desde el plugin), igual que ya se hace con `cerrar`. Solo el receptor avisaría.

### 8. BAJA · El canal «como alarma» reproduce el tono de alarma completo
- **Evidencia**: `DescansoNotificaciones.kt:46-47` usa `DEFAULT_ALARM_ALERT_URI`. Los tonos de alarma del Pixel duran decenas de segundos. La notificación los reproduce enteros una vez (sin `FLAG_INSISTENT`), salvo que se toque o se cancele. El `?: RingtoneManager…` es código muerto, porque la constante nunca es null.
- **Arreglo**: decidirlo en el Pixel. Una opción es un sonido corto (el de notificación por defecto o uno propio en `res/raw`) con `USAGE_ALARM`, que sigue sonando en modo silencio. Como los canales no se pueden cambiar, si se cambia hará falta un id nuevo (`descanso_fin_alarma2`).

### 9. BAJA · Notificación en curso descartable en Android 14+ sin `deleteIntent`
- **Evidencia**: `DescansoNotificaciones.kt:110-149`. Desde Android 14, el usuario puede deslizar las notificaciones `ongoing` con el móvil desbloqueado. Al hacerlo no hay `setDeleteIntent`: el estado y la alarma siguen y el aviso de fin suena igual. Puede ser lo deseado (ocultar sin cancelar), pero hay que decidirlo.
- **Arreglo**: elegir una de dos y dejarla escrita. (a) Dejarlo así. (b) `setDeleteIntent(accion(ACCION_CERRAR))` para que deslizar sea cerrar.

### 10. BAJA · `lockscreenVisibility = PUBLIC` en los canales no tiene efecto
- **Evidencia**: `DescansoNotificaciones.kt:41,55,69`. El sistema no deja que una app cree canales con visibilidad pública: la convierte en «sin preferencia». Lo que manda es `setVisibility(PUBLIC)` en cada notificación, que sí está. Es inofensivo, pero el comentario de H11 y la prueba `dumpsys` deben mirar `vis=PUBLIC` en la notificación, no en el canal.

### 11. BAJA · Lagunas en las pruebas
- **Kotlin** (12): cubren bien la lógica pura (pausa, reanudación, ajuste, recorte en 0, `caducado`, `disparoElapsed`, formato). No cubren lo más arriesgado: `DescansoControl.fin()` ignorando alarmas sobrantes, la limpieza por caducidad, la elección del canal ni la persistencia (`leer` con estado incoherente). Con Robolectric o con funciones puras extraídas se podría probar «qué hacer al recibir FIN» sin Android.
- **TS** (12): buena traducción de órdenes y de ecos. Faltan:
  - el camino con permiso denegado (hallazgo 1);
  - el caso «JS termina antes que nativo» (hallazgo 2);
  - `textoSerieSiguiente` con `s` («45 s», «1:30 min»), `m`, sin peso, sin siguiente (última serie del último ejercicio) y con ejercicios intercalados (A1 B1 A2);
  - los dos toques rápidos (hallazgo 7).

  La prueba 185-197 da por bueno el comportamiento del hallazgo 2.

### 12. BAJA · `textoSerieSiguiente`: «siguiente» es la primera pendiente, no la siguiente a la hecha
- **Evidencia**: `DetalleEntreno.vue:236-242` usa `pendiente.value` (`siguientePendiente` = primera no hecha en el orden del entreno). Si el usuario se salta una serie, la notificación anuncia la saltada, no la que realmente sigue. La numeración por ejercicio (`entreno.ts:132-139`) es correcta en todas las unidades (reutiliza `textoSerie`). Cuando no queda ninguna serie, el título usa el ejercicio recién hecho y el texto «Descansando», lo cual es correcto. El texto no se actualiza si se edita la serie siguiente durante el descanso (aceptable).
- **Arreglo** (opcional): buscar primero la siguiente pendiente después de `serieId` y, si no hay, la primera pendiente.

### 13. BAJA · Cambios ajenos a P3 en el mismo diff
- `ic_launcher_background.xml` (splash `#0E1014`), `styles.xml` (comentario de la paleta D) y `native/index.ts` (`Style.Dark`) son de la paleta D, no de P3. Los `.claude/` y `.impeccable/review/` sin seguimiento tampoco son de P3. Convienen commits separados y no incluir `.claude/`. La dependencia explícita `androidx.core:core:1.19.1` es redundante (capacitor-android ya la trae con la misma versión de `variables.gradle`), pero es inofensiva. El build confirma que es compatible con AGP 9.4.1 y compileSdk 37.

## Comprobado y correcto (sin hallazgo)

- **Cronómetro**: `setUsesChronometer(true)` + `setChronometerCountDown(true)` + `setWhen(finMs)` con `setShowWhen(true)`. SystemUI calcula la base desde `when` y la hora actual. Pasado el 0 mostraría `-0:0x`; lo cubren la alarma y `setTimeoutAfter(restante + 30 s)`, que va en **milisegundos** y se recalcula en cada nueva publicación. La pausa es una notificación estática «En pausa · m:ss». Las cuentas de pausa, reanudación y ajuste replican `useRestTimer.ts` y JS fija el restante y el fin para evitar deriva.
- **Alarma**: `disparoElapsed = elapsed + max(0, finMs − pared)` es correcto. `setExactAndAllowWhileIdle(ELAPSED_REALTIME_WAKEUP)` con alternativa inexacta y `try/catch SecurityException`. `USE_EXACT_ALARM` más `SCHEDULE_EXACT_ALARM maxSdkVersion=32` es la combinación que recomienda la documentación (de 26 a 30 no hace falta permiso, en 31-32 se concede por defecto y de 33 en adelante vale `USE_EXACT_ALARM`). El `PendingIntent` es el mismo (código 0, acción FIN, componente explícito, `UPDATE_CURRENT|IMMUTABLE`), así que `set` reemplaza y `cancel` coincide. Repetir `iniciar` es idempotente (reemplaza la notificación y la alarma y retira el aviso de fin anterior).
- **Receptor**: `exported=false` con `PendingIntent` explícitos funciona desde la notificación y desde `AlarmManager`. El trabajo es corto, así que `goAsync` no hace falta. `apply()` es seguro, porque `PendingResult.finish` espera a `QueuedWork`. Con el proceso muerto, `oyente` es null y no pasa nada.
- **Canales**: tres ids fijos (los ajustes no se pueden cambiar, de ahí uno por tipo de sonido). Importancia LOW o HIGH, `USAGE_ALARM` frente a `USAGE_NOTIFICATION`, `CATEGORY_ALARM` (atraviesa No molestar si se permiten alarmas) y patrón de vibración en el canal. El icono pequeño es un vector monocromo blanco, válido.
- **Live Updates**: comprobación `SDK_INT >= 36`. Se cumplen los requisitos (título, `ongoing`, BigTextStyle permitido, sin vista propia, sin `colorized`). Solo se promociona en marcha. `canPostPromotedNotifications()` está protegido. androidx.core 1.19.1 compila con Capacitor 9, AGP 9.4.1 y compileSdk 37.
- **Plugin**: `numero()` evita el problema de `getLong` con Integer. `registerPlugin` va antes de `super.onCreate`. `POST_NOTIFICATIONS` se pide en el primer `iniciar`, no al arrancar. R8 está desactivado, así que no hacen falta reglas.
- **TS**: un único `watch([estado, ciclo])`. `ultimoNativo` evita bucles de eco. `resume` y `cambio` reflejan la pausa y el «+15 s» de la notificación. En la web, `avisoDescansoWeb` no hace nada y el pitido es el de siempre. `User.vue` oculta la descarga del historial en nativo.

## Solo verificable en el Pixel 7

1. Sonido de `descanso_fin_alarma` en modo silencio y vibración, y con No molestar. Que `descanso_fin_notif` respete el silencio. Duración real del tono de alarma (hallazgo 8).
2. Con la app en segundo plano o la pantalla apagada: ¿desaparece el aviso de fin a los ~4 s? (hallazgo 2). `adb logcat -s Descanso Capacitor` debería mostrar `Receptor: …CERRAR` o la llamada `cerrar` del plugin justo después del fin.
3. Botones «+15 s / Pausa / Cerrar» desde la pantalla de bloqueo sin desbloquear (el sistema decide, porque no hay `setAuthenticationRequired`).
4. Chip de Live Update en Android 16/17 con un canal de importancia LOW (`dumpsys notification` → bandera de promoción) y que desaparezca en pausa.
5. Retraso de la alarma con `dumpsys deviceidle force-idle` (cupo de `allow-while-idle`); decidir si hace falta `setAlarmClock()`.
6. Diálogo de `POST_NOTIFICATIONS` en el primer descanso; denegar y comprobar el comportamiento tras el arreglo del hallazgo 1.
7. Deslizar la notificación en curso con el móvil desbloqueado (Android 14+, hallazgo 9).
8. Reiniciar a mitad de un descanso de 15 min y abrir la app (hallazgo 3).
9. Que el cronómetro no se vea en negativo más de un instante cuando la alarma llega a tiempo.
