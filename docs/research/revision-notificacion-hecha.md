# Revisión: notificación del descanso con «Hecha», háptica «SISTEMA» e indicador «Sincronizando…» con retardo

Fecha: 2026-12-18 · Alcance: cambios sin commit sobre `02fc794` (versionCode 7 → 8) · Revisor: solo lectura.

Comprobado en local:
- `yarn vitest run`: 30 ficheros y 399 tests en verde, incluidos `hechaNotificacion.test.ts`, `descansoNativo.test.ts` y `offlineUi.test.ts`.
- `vue-tsc --noEmit -p tsconfig.app.json`: sin errores.
- Gradle y los tests Kotlin no se han ejecutado (no estaba permitido).
- Constantes háptica contrastadas con `javap -constants` sobre `android-37.0/android.jar`.

## Veredicto: **GO-CON-CAMBIOS**

No hay nada que rompa el flujo normal de marcar en la tarjeta o la lista: la refactorización a `infoTrasHecha` es equivalente salvo por el hallazgo 4. Tampoco veo corrupción de datos en el servidor: todo lo que se marca mal se puede desmarcar. Sin embargo, hay tres caminos realistas por los que la orden «Hecha» **se pierde sin avisar** o **marca una serie distinta de la que el usuario ve**. Son justo lo que el usuario pidió. Hay que corregirlos (hallazgos 1, 2 y 3) antes de instalar la APK 8 para pruebas de campo. El resto se puede hacer en la misma pasada o después.

| # | Gravedad | Tema |
|---|---|---|
| 1 | Alto | Orden descartada como «inexistente» mientras la pantalla del entreno está cargando (arranque en frío) |
| 2 | Alto | El botón «Hecha» no va ligado a una serie: marca lo que haya en las prefs al tocar, no lo que se ve |
| 3 | Alto | Abrir otro entreno (histórico) sustituye la serie próxima de la notificación |
| 4 | Medio-alto | Dos reglas distintas de «serie próxima» (`tras` y primera pendiente): la notificación salta a una serie saltada |
| 5 | Medio | Ids locales negativos ya resueltos: el ejecutor de la vista no los traduce y descarta la orden |
| 6 | Medio | `SEGMENT_TICK` usa el id 27, que es `SEGMENT_FREQUENT_TICK`; el bueno es 26 |
| 7 | Medio | La vía SISTEMA anula la intensidad elegida y el patrón «más fuerte» de HECHA en casi todos los móviles |
| 8 | Medio | `goAsync` de 5,3 s bloquea los siguientes broadcasts al receptor (+15 s, Cerrar, alarma FIN) |
| 9 | Medio | La doc dice que con «mostrar todo el contenido» no se ve nada en bloqueo: es al revés |
| 10 | Medio | Indicador: el temporizador se reinicia con cada cambio de estado y puede no aparecer nunca |
| 11 | Bajo | Un fallo al encolar en la vista se da por bueno y la orden se borra |
| 12 | Bajo | `confirmarHecha` con `proxima` null y sin completar deja la serie próxima obsoleta |
| 13 | Bajo | Con la app matada solo se puede marcar una serie; el botón «Pausa» desaparece aunque no haya «Hecha» |
| 14 | Bajo | El aviso de fin sigue siendo público con ejercicio y pesos; el «Hecha» no está donde más falta hace |
| 15 | Bajo | Háptica: SISTEMA no comprueba el vibrador, informa de «reproducido» sin saberlo y la pantalla de pruebas no lo refleja |
| 16 | Bajo | Detalles varios (evento retenido más vaciado, tope de 20 órdenes, textos en pausa) |

---

## A) Notificación del descanso con «Hecha»

### 1. ALTO: la orden se descarta como «inexistente» mientras la pantalla del entreno carga
**Dónde:** `mypr-fr/src/views/DetalleEntreno.vue:812-815` (`coincide` y `estaHecha`), en combinación con `cargarRuta` (`:480-501`: `resetearEstado()` deja `series=[]`, luego `entrenoId.value = id` y después `await loadEntreno()`, que en `:404` espera a `refrescarDelServidor()` **antes** de `cargarDesdeVista()`). La decisión se toma en `mypr-fr/src/composables/useHechaNativa.ts:53-55, 63`.

**Escenario:** se mata la app con el descanso en marcha y se toca «Hecha» (la orden queda en cola, bien). Al abrir MyPR, la ruta restaurada o la navegación lleva a `/entreno/123`. `onMounted` registra el ejecutor de la vista enseguida, pero `series` sigue vacía mientras dura la lectura del servidor, que con mala cobertura en el gimnasio puede tardar segundos. Mientras tanto, el `watch` de la cola de `activarHechaNativa` llama a `vaciar()`, y además llega el evento retenido. `ejecutorPara(123)` devuelve el ejecutor de la vista (`coincide` es true) y `estaHecha` devuelve `null`. El resultado es `'inexistente'`: la orden se confirma, se borra del nativo y **la serie no se marca nunca**, sin ningún aviso. Pasa lo mismo al cambiar de `/entreno/A` a `/entreno/B` dentro del mismo componente.

**Arreglo:** que la vista solo «coincida» cuando tiene datos de ese entreno:
`coincide: (id) => id === entrenoId.value && !isLoading.value && entreno.value?.EntrenoId === id`. Si no coincide, se usa `crearEjecutorCola`, que lee la vista de la cola y no depende de la pantalla. Además, conviene que `procesarOrden` no confirme nunca un `'inexistente'` si el ejecutor no está «listo»: se puede añadir `listo(): boolean` a `EjecutorHecha` y devolver `'aplazada'`. Test: un ejecutor cuyo `estaHecha` devuelve null con `listo()=false` no debe llamar a `confirmar`.

### 2. ALTO: el `PendingIntent` de «Hecha» no lleva la serie; se marca la de las prefs en el momento del toque
**Dónde:** `DescansoNotificaciones.kt:133-136` (`accion`: Intent sin datos, requestCode fijo 4) y `:217-221`; `DescansoControl.kt:153-166` (`hecha()` lee `DescansoAlmacen.proxima(ctx)` en el momento del toque).

**Escenarios:**
- **Doble toque con JS vivo** (prueba 2 de la doc). El primer toque crea la orden de A y JS la procesa en unos cientos de ms. `toggleCompletadoCard` llama a `iniciarAuto` y el `iniciar` nativo guarda como próxima la serie B y repinta **con «Hecha» visible para B**: la orden de A sigue en la lista, pero `estado(B)` es NINGUNA. Un segundo toque que llegue después de eso, sobre la vista vieja de SystemUI o porque el dedo repite, marca B. La deduplicación por `serieId` solo cubre el caso de que el segundo toque llegue antes de que JS empuje B.
- **Actualización de la notificación descartada o retrasada.** NotificationManager limita la frecuencia de `notify()` por app y descarta los excesos. Al marcar, en pocos ms se suceden `iniciar`, `actualizarProxima`, `confirmarHecha` y `repintar`. Si se descarta la última actualización, la notificación sigue mostrando A con «Hecha» mientras las prefs dicen B. Al tocar, se marca B.

**Arreglo:**
- Meter `serieId` en la **identidad** del Intent, no en un extra. Con requestCode fijo y `FLAG_UPDATE_CURRENT`, el extra se sobrescribiría también en el PendingIntent de la vista antigua. Por ejemplo: `Intent(ctx, DescansoReceiver::class.java).setAction(ACCION_HECHA).setData(Uri.parse("mypr://hecha/${p.serieId}"))`, sin cambiar los flags.
- En `alHecha` se lee `intent.data?.lastPathSegment?.toLongOrNull()` y se pasa a `DescansoControl.hecha(ctx, serieIdVisto)`.
- Si no coincide con `proxima.serieId`, se ignora el toque y solo se repinta.
- Como red de seguridad, ignorar un segundo «Hecha» en menos de unos 1,5 s desde la última orden u `iniciar`.
- Test Kotlin puro: extraer la decisión a `OrdenesHecha.aceptar(proxima, serieVista, ultimaOrdenTs, ahora)`.

### 3. ALTO: abrir otro entreno sustituye la serie próxima de la notificación
**Dónde:** `DetalleEntreno.vue:806-808` (`watch([series, completadasMap, entrenoId]) → empujarProxima(proximaActual())`) y `useRestTimer.ts` en `empujarProxima`.

**Escenario:** con el descanso del entreno de hoy en marcha, el usuario abre un entreno de la semana pasada para ver qué peso hizo. Si a ese entreno le quedaban series sin marcar (pasa a menudo), se empuja **su** primera pendiente. La notificación muestra ese ejercicio y peso, y «Hecha» marca una serie del entreno antiguo. Si el entreno antiguo está completo, se empuja `null` y desaparece el «Hecha» del entreno en curso. La prueba 8 de la doc («cambiar de entreno: la notificación debe reflejar la serie correcta») da por buena justamente esta conducta.

**Arreglo:** que solo pueda empujar el entreno que es dueño del descanso:
- Guardar `entrenoDelDescanso` en `useRestTimer` al `iniciar` (de `proxima.entrenoId` o del entreno que lo arranca).
- En `empujarProxima`, ignorar un `p` (o un `null`) que venga de otro `entrenoId` mientras haya descanso activo. Para el `null` hay que pasar `entrenoId` como segundo argumento.
- Otra opción: empujar solo si el entreno es el «actual» (la misma regla que `/entreno/actual`, según la utilidad de `utils/entreno.ts`).
- Test en `descansoNativo.test.ts`: con descanso iniciado con próxima del entreno 1, `empujarProxima({...entrenoId: 2})` no llama a `actualizarProxima`.

### 4. MEDIO-ALTO: dos definiciones de «serie próxima» que se pisan
**Dónde:**
- `utils/entreno.ts:1084` (`infoTrasHecha` usa `proximaSerie(..., tras = serieId)`).
- `DetalleEntreno.vue:179` (`proximaActual` sin `tras`, es decir, la primera pendiente de todas).
- `useHechaNativa.ts:135` (`proxima()` del ejecutor de cola, también sin `tras`).

**Escenario:** el usuario se ha saltado la serie 2 (máquina ocupada) y marca la 5. `iniciar` envía como próxima la 6. Justo después, el `watch` de la vista empuja la 2 porque cambió `completadasMap`. El watch del módulo `useRestTimer` se creó antes y se ejecuta primero en el mismo ciclo, así que **gana la 2**. La tarjeta avanza a la 6 y el aviso de fin dice «siguiente: serie 6», pero la notificación en curso muestra la 2 y «Hecha» marca la 2.

**Arreglo:** una sola regla. Lo más coherente con la tarjeta es «la primera pendiente después de la última marcada, y si no hay, la primera pendiente». Hay que guardar `ultimaMarcada` en la vista, usarla como `tras` en `proximaActual` y aplicar la misma regla en `crearEjecutorCola.proxima()` con el `serieId` recién marcado. Test: series [1..6], 2 pendiente y 5 recién marcada: `infoTrasHecha(...).proxima` y `proximaActual()` deben dar la misma serie.

### 5. MEDIO: ids locales negativos ya resueltos
**Dónde:** `DetalleEntreno.vue:813-815` (comparación directa `s.SerieId === id` y `id === entrenoId.value`) y `useHechaNativa.ts:131` (`entrenoId` de la orden sin canonizar).

**Escenario:** el entreno o la serie se crearon sin red (ids negativos) y se pulsa «Hecha» con la app cerrada. La orden guarda los ids negativos. Al abrir, la cola sincroniza y `alResolverIds` cambia los ids de la vista a los reales.
- Si la orden se procesa después, con la pantalla de ese entreno abierta: o `coincide` falla (entreno resuelto) y se marca por la cola sin refrescar la pantalla, que queda desincronizada y vuelve a empujar como próxima la serie ya hecha; o `coincide` acierta pero `estaHecha(-17)` da `null`, el resultado es `'inexistente'` y **la orden se pierde**.
- `crearEjecutorCola` sí canoniza la serie (`c.serie(id)`), pero encola con el `entrenoId` crudo.

**Arreglo:** canonizar la orden al principio de `procesarOrden` con el mapa de la cola (`canonDe(await cola.db.leerMapa())`) antes de `ejecutorPara` y `estaHecha`. En la cola, encolar con `det.entreno.EntrenoId`. Test: orden `{serieId:-5, entrenoId:-2}` con mapa `{series:{'-5':50}, entrenos:{'-2':20}}` y un ejecutor de vista del entreno 20 que tiene la serie 50: el resultado debe ser `'hecha'`, no `'inexistente'`.

### 8. MEDIO: `goAsync` de 5,3 s en el receptor
**Dónde:** `DescansoReceiver.kt:27-34`.

Para la ANR está bien: 5,3 s queda por debajo del límite de un broadcast en primer plano (10 s), y más del de segundo plano. Pero mientras no se llama a `finish()`, el sistema da por ocupado el receptor de manifiesto de este proceso, y los broadcasts siguientes al mismo proceso (otro toque en «+15 s» o «Cerrar», o la alarma `ACCION_FIN` si el descanso acaba en esa ventana) **esperan** hasta 5 s. Lo esperable es tocar «Hecha» y enseguida «+15 s» o «Cerrar» sobre la notificación nueva, y que no pase nada durante 5 s. No lo he probado en dispositivo: el comportamiento exacto depende de la cola de broadcasts de cada versión (la antigua serializa más que la de Android 14).

**Arreglo:** no hace falta mantener el receptor abierto. Si `oyenteHecha != null`, el proceso está vivo con la actividad, así que basta con un `Handler(Looper.getMainLooper()).postDelayed({ DescansoControl.repintar(ctx) }, PLAZO+300)` **sin** `goAsync`. Si el proceso se congela antes, el repintado se hará al descongelarse o en la siguiente interacción. Si se quiere garantía, se puede usar `AlarmManager.set` inexacto con una acción `REPINTAR`. También vale calcular «Marcando…» con `setTimeoutAfter` y no depender del repintado. Probarlo en dispositivo: «Hecha» y en menos de 1 s «+15 s».

### 9. MEDIO: privacidad en pantalla de bloqueo. La doc no se corresponde con la plataforma, y queda la duda del canal antiguo
**Dónde:** `docs/APK-pruebas-P6.md` §8, prueba 9; `DescansoNotificaciones.kt:47, 172, 212, 219`.

- **Hecho de plataforma:** `VISIBILITY_PRIVATE` y `publicVersion` solo ocultan el contenido si el usuario eligió **«Ocultar contenido sensible»** (o el perfil de trabajo lo impone). Con **«Mostrar todo el contenido»**, Android enseña la notificación completa en bloqueo, con ejercicio, pesos y **botones**. La prueba 9 espera lo contrario y fallará, o peor, se dará por buena por error.
- En Android 12 o superior, `setAuthenticationRequired(true)` obliga a desbloquear antes de enviar «Hecha». Bien. En **Android 8–11 (API 26–30, minSdk 26)** no existe: «Hecha» se puede pulsar en bloqueo sin desbloquear. Es poco probable que se marque en el bolsillo (hace falta encender la pantalla y tocar), pero el comentario del código («Hecha exige desbloquear») no es cierto en esas versiones.
- **Canal existente (versionCode ≤ 7):** `createNotificationChannel` sobre un canal que ya existe **no** actualiza `lockscreenVisibility`: solo cambia el nombre y la descripción, y puede bajar la importancia. Aun así no importa en la práctica. Al crear el canal en la v7, el sistema ya había convertido el `VISIBILITY_PUBLIC` pedido por la app en «sin anulación», porque una app no puede imponer PUBLIC en su canal. Así que en las instalaciones antiguas el canal no anula nada y manda la visibilidad de la notificación (PRIVATE). En las nuevas el canal es PRIVATE. En los dos casos el resultado es el mismo. Comprobarlo en un dispositivo actualizado desde la v7 (no instalación limpia) con «Ocultar contenido sensible».

**Arreglo:**
- Reescribir la prueba 9 en dos variantes («Ocultar contenido sensible» → solo «Descanso» y el cronómetro, sin botones; «Mostrar todo» → todo visible, y en Android 12+ «Hecha» pide desbloqueo).
- Corregir el comentario de `mostrarEnCurso`.
- Si se quiere garantizar en API < 31 que no se marca desde el bloqueo: en el receptor, comprobar `KeyguardManager.isKeyguardLocked` y, en ese caso, repintar con «Desbloquea para marcar» en lugar de crear la orden.

### 11. BAJO: un fallo al marcar desde la vista se da por bueno
`DetalleEntreno.vue:243-270`: `toggleCompletadoCard` captura el error de `encolar`, revierte y muestra el aviso, **sin relanzar**. `marcar` termina bien, `procesarOrden` devuelve `'hecha'` y confirma, y la orden desaparece del nativo. Con la app en segundo plano el usuario no ve el aviso. **Arreglo:** que `toggleCompletadoCard` devuelva `boolean` y que `marcar` lance si es `false`. Así `vaciar` la registra como fallida y la orden se conserva para el siguiente reintento.

### 12. BAJO: `confirmarHecha` no limpia la próxima cuando llega `null` sin «completado»
`DescansoControl.kt:186` (`if (proxima != null) guardarProxima`). En el caso `'inexistente'` o `'caducada'` con `proxima = null`, la serie borrada sigue como próxima, con su botón. Hoy lo tapa el `empujarProxima(c.proxima)` previo de `useHechaNativa.ts:151`, pero ese envío se salta por la deduplicación si `proximaEnviada` ya era `"null"`. **Arreglo:** en `confirmarHecha`, `DescansoAlmacen.guardarProxima(ctx, proxima)` siempre. JS siempre envía la próxima vigente.

### 13. BAJO: limitaciones de flujo
- Con la app matada, la primera orden deja la notificación en «Hecha · se guardará al abrir MyPR» sin botón. No se puede marcar la serie siguiente hasta abrir la app, y no arranca un descanso nuevo. Es razonable, pero no está en «Compromisos y límites».
- Mientras corre el descanso, el botón «Pausa» ha desaparecido en todos los casos (`DescansoNotificaciones.kt:199`), también cuando **no** hay «Hecha» (descanso manual sin próxima). Así que «Seguir» solo se puede alcanzar si se pausa desde la app. Propuesta: `if (!v.conHecha) addAction("Pausa")`.
- En los estados MARCANDO y EN_COLA, el texto pierde «En pausa · m:ss» (`TextosDescanso.kt:55-66`).

### 14. BAJO: aviso de fin y alcance de «Hecha»
- `mostrarFin` (`DescansoNotificaciones.kt:256`) sigue siendo `VISIBILITY_PUBLIC` con «Descanso terminado · Press banca · Serie 3 · 82,5 kg × 8 reps». No cuadra con el objetivo de privacidad de este cambio. Venía de antes.
- **Producto:** el momento natural de tocar «Hecha» es *después* de hacer la serie, que suele ser después de que acabe el descanso. Para entonces la notificación en curso ya no está y el aviso de fin no lleva «Hecha»: `fin()` llama a `limpiar()`, que borra la próxima. Está documentado como límite, pero conviene confirmar con el usuario que es lo que quiere. Si se añade a `mostrarFin`, habría que conservar la próxima en `fin()` y caducarla con el aviso.

### 16. BAJO: varios
- **Evento retenido y vaciado:** en arranque en frío con el plugin cargado antes que JS, la misma orden puede llegar por el evento retenido y por `vaciar()`. Si no coinciden en el tiempo, la segunda vuelta da `'ya-hecha'` y vuelve a confirmar con `completado` = (próxima null). Si entretanto se arrancó un descanso a mano, ese descanso se cierra y se avisa «Entreno completado». Es un caso muy raro. Se puede evitar recordando en JS los `serieId` confirmados en los últimos minutos.
- `OrdenesHecha.agregar` (`OrdenesHecha.kt:40`) descarta en silencio la orden más antigua si hay más de 20. Es aceptable; basta con un log.
- La sesión de Capacitor `retainedEventArguments` es un `HashMap` sin sincronizar, al que escriben el hilo principal (receptor) y el hilo del plugin (`addListener`). La carrera es teórica.
- Lo que está bien:
  - `commit()` síncrono para las órdenes y `apply()` para lo demás.
  - Receptor `exported=false`, mismo proceso (sin `android:process`), así que las SharedPreferences no son multiproceso.
  - `FLAG_IMMUTABLE` en todos los PendingIntent y requestCodes 1/2/3/4 distintos y separados de la alarma (0).
  - La caducidad de 12 h está tanto en el nativo (`depurar`) como en JS (`MAX_EDAD_ORDEN_MS`).
  - La idempotencia frente a la cola offline: `estaHecha` lee vista+cola, así que una orden repetida tras morir el proceso entre `encolar` y `confirmarHecha` termina en `'ya-hecha'`.
  - La serialización de órdenes en `crearControladorHecha`.
  - La última serie sin descanso y con «Entreno completado».

---

## B) Háptica

### 6. MEDIO: id incorrecto para `SEGMENT_TICK`
`PatronesHaptico.kt:36`: `SEGMENT_TICK(27, 34)`. Según `android.jar` (API 37): **`SEGMENT_TICK = 26`**, `SEGMENT_FREQUENT_TICK = 27`, `CONFIRM = 16`, `REJECT = 17`, `TOGGLE_OFF = 22`, `TOGGLE_ON = 21`. Las API mínimas son correctas: CONFIRM y REJECT desde 30, TOGGLE_* y SEGMENT_* desde 34. Hoy el tick de cambio de tarjeta usa el efecto «frecuente», más flojo, que el sistema puede incluso suprimir si se repite.

**Arreglo:** usar las constantes con nombre (compileSdk 37 las tiene): `CONFIRM(HapticFeedbackConstants.CONFIRM, 30)`, etc. Para que no vuelva a pasar, añadir un test JVM que compare contra `android.jar`. Las `static final int` se incrustan al compilar, así que funciona en un test unitario sin Robolectric: `assertEquals(HapticFeedbackConstants.SEGMENT_TICK, EfectoSistema.SEGMENT_TICK.id)`, y lo mismo para los otros tres.

### 7. MEDIO (producto): SISTEMA se salta la intensidad elegida y el patrón reforzado
`HapticoMotor.kt:74-82`, `PatronesHaptico.kt:129`. En API ≥ 30, que es casi cualquier móvil actual, HECHA, ERROR y (API 34+) TICK y DESHACER salen por `performHapticFeedback`. Esa vía no admite escala: suave, normal y fuerte se sienten igual, y el patrón THUD+CLICK a 255 que se acaba de reforzar **no se usa nunca**. En Pixel, `CONFIRM` es bastante suave. El usuario pidió patrones más fuertes y una intensidad ajustable (commit P6). Con este cambio, el ajuste solo afecta a récord, borrar, coach y fin del descanso.

**Arreglo** (una de dos):
- usar SISTEMA solo con intensidad NORMAL, y con SUAVE o FUERTE el patrón propio escalado; o
- añadir en Perfil una opción «Háptica del sistema» y dejarla desactivada por defecto.

En los dos casos hay que reflejarlo en la pantalla de pruebas. De paso, con NORMAL=0,9 y FUERTE=1,0 los dos niveles apenas se distinguen en los patrones propios. Propuesta: SUAVE 0,45, NORMAL 0,75, FUERTE 1,0, con todos los picos subidos.

### 15. BAJO: detalles de la vía SISTEMA
- **Hilo y webView nula:** correcto. `bridge?.webView` puede ser null y entonces se usa el vibrador. `View.post` es seguro desde el hilo del plugin. Si la vista no está adjunta, el runnable se encola hasta que se adjunte. En Capacitor la WebView sigue adjunta mientras vive la actividad, así que el riesgo de que se acumulen efectos viejos es bajo.
- **Ajuste del sistema:** `performHapticFeedback(id)` sin flags respeta «Vibración al tocar» y `isHapticFeedbackEnabled` de la vista. Bien. Con «apagado» no vibra nada: JS sale en `haptico.ts:93`, y el nativo excluye SISTEMA (`:75`) y la vía de vibrador (`debeVibrar`).
- Devuelve `Via.SISTEMA` y `reproducido: true` sin comprobar `hasVibrator()` y sin saber si `performHapticFeedback` devolvió `true` (se ejecuta en diferido). Es solo informativo, pero engaña en los registros. Además, con la app en segundo plano (orden «Hecha» desde la notificación), la ventana no está visible y lo normal es que no vibre nada. La prueba 1 de la doc dice que «hubo háptica hecha»: hay que matizarlo.
- `capacidades()` usa `elegirVia`, que nunca devuelve SISTEMA. La pantalla de pruebas dirá COMPOSICION aunque HECHA salga por SISTEMA. Propuesta: añadir `sistema: Build.VERSION.SDK_INT >= 30` a `capacidades`.
- `when` exhaustivo: `Via.SISTEMA, Via.PREDEFINIDO -> createPredefined(...)` compila, pero esa rama es inalcanzable para SISTEMA (`viaPara` nunca la devuelve). Si algún día se alcanzara en API 26–28, `createPredefined` (API 29) fallaría. Mejor `Via.SISTEMA -> error("no aplica")` o excluirla del `when`.
- En TS no se rompe nada: `reproducir` devuelve `unknown` y nadie lee `via`.
- **Tests Kotlin:** cubren `efectoSistema` para HECHA, TICK, FIN_DESCANSO y RECORD. Faltan DESHACER (TOGGLE_OFF en 33 y 34), ERROR (REJECT en 29 y 30) y el test de constantes del hallazgo 6.

---

## C) Indicador «Sincronizando…» con retardo (`useOffline.ts:197-208`)

### 10. MEDIO: el temporizador se reinicia en cada cambio de estado
`indicadorDe` devuelve un objeto nuevo cada vez que cambia `estado`, y lo cambia cada evento de la cola: `pendingCount`, `status`, intentos… Así que el `watch` salta siempre y **cancela y vuelve a armar** los 5 s (`:201` y `:207`). Si la cola emite cada menos de 5 s (lotes largos que confirman de uno en uno, o reintentos con espera corta que alternan `sending` e `idle`), el indicador **no aparece nunca** mientras haya cambios sin enviar. No se queda atascado en visible: el paso a `oculto` es inmediato. Tampoco se pierden el modo sin conexión, los conflictos, la pausa ni el aviso de base de datos, que salen al instante.

**Arreglo:** si ya hay un temporizador pendiente y el estado nuevo sigue siendo transitorio, no tocarlo: `if (transitorio && temporizadorIndicador) return;`. Al vencer ya se lee `indicadorBruto.value`, así que se mostrará el texto más reciente.

Otros puntos de C:
- **Sin red con el temporizador pendiente:** correcto. Si la cola pasa a `status: 'offline'`, `transitorio` es false y se muestra «Sin conexión · N» al momento. El hueco es cuando la red cae pero la cola sigue en `sending` con un `fetch` colgado: se ve a los 5 s, que es aceptable.
- **Avisos:** `IndicadorOffline.vue:53-59` lee `soloLinea` y `descartadas` del indicador **visible**. Durante el retardo usa los del objeto `oculto` anterior, así que un descarte nuevo que llegue junto con un «sincronizando» tarda 5 s en anunciarse. Eso contradice el comentario «avisos salen al instante». Propuesta: sacar `soloLinea` y `descartadas` de `indicadorBruto`, o fusionarlos en el visible.
- **`.con-indicador`** (`App.vue:31`): ya no salta con envíos rápidos, porque se calcula del indicador diferido.
- **Fugas:** hay un solo `watch` de módulo y un solo temporizador. `destruirOffline` pone `estado=null`, lo que da `oculto`, limpia el temporizador y oculta. No hay fugas.
- `indicador` se expone como `ref` mutable. Mejor `readonly(indicadorVisible)`.

**Test unitario propuesto** (`src/__tests__/indicadorDiferido.test.ts`). Lo más limpio es extraer la lógica a una función pura y probarla con temporizadores falsos:

```ts
// useOffline.ts
export function crearIndicadorDiferido(fuente: Ref<Indicador>, sinRed: () => boolean, esperaMs = ESPERA_INDICADOR_MS) { /* el watch actual */ return visible; }

// test
import { ref, nextTick } from 'vue';
import { vi, it, expect, beforeEach, afterEach } from 'vitest';
const ind = (tipo: Indicador['tipo'], extra: Partial<Indicador> = {}): Indicador =>
  ({ tipo, texto: tipo, conflictos: 0, reintentable: false, soloLinea: false, descartadas: 0, ...extra });
beforeEach(() => vi.useFakeTimers()); afterEach(() => vi.useRealTimers());

it('un envío rápido no asoma; uno lento aparece a los 5 s aunque la cola emita sin parar', async () => {
  const f = ref(ind('oculto')); let offline = false;
  const v = crearIndicadorDiferido(f, () => offline, 5000);
  f.value = ind('sincronizando'); await nextTick();
  vi.advanceTimersByTime(3000); f.value = ind('oculto'); await nextTick();
  expect(v.value.tipo).toBe('oculto');                 // rápido: nunca se vio
  vi.advanceTimersByTime(5000); expect(v.value.tipo).toBe('oculto');
  f.value = ind('sincronizando'); await nextTick();
  for (let i = 0; i < 4; i++) { vi.advanceTimersByTime(1500); f.value = ind('pendiente', { texto: `${i}` }); await nextTick(); }
  expect(v.value.tipo).toBe('pendiente');              // falla hoy (hallazgo 10): el temporizador se reinicia
});

it('sin red, conflicto o pausa durante el retardo: se ve al instante y se cancela el temporizador', async () => {
  const f = ref(ind('oculto')); let offline = false;
  const v = crearIndicadorDiferido(f, () => offline, 5000);
  f.value = ind('sincronizando'); await nextTick();
  offline = true; f.value = ind('pendiente', { texto: 'Sin conexión · 1 cambio sin enviar' }); await nextTick();
  expect(v.value.texto).toMatch(/Sin conexión/);
  offline = false; f.value = ind('conflicto', { conflictos: 1 }); await nextTick();
  expect(v.value.tipo).toBe('conflicto');
  f.value = ind('oculto'); await nextTick(); vi.advanceTimersByTime(10_000);
  expect(v.value.tipo).toBe('oculto');                 // ningún temporizador viejo lo resucita
});
```

Si no se quiere extraer la función, se puede probar igual con `asegurarOffline(1, { crear: async () => colaFalsa })`, una `colaFalsa.subscribe(cb)` que emita `EstadoCola`, `_reiniciarOffline()` en `afterEach` y `useOffline().indicador`.

---

## Prioridad recomendada antes de la APK 8
1. Hallazgos 1, 2 y 3, con sus tests. Son los que pierden la orden o marcan otra serie.
2. Hallazgos 4 y 5: una sola regla de próxima y canonizar los ids.
3. Hallazgo 6, con el test de constantes contra `android.jar`; decidir el 7 con el usuario.
4. Hallazgos 8, 9 (doc y comentario) y 10.
5. El resto, cuando se pueda.
