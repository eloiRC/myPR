# Revisión: widget de Android «Entreno en curso» (cambios sin commit, versionCode 9)

Fecha: 2026-12-18. Revisor en solo lectura: leí el diff y los archivos nuevos y pasé los tests JS con yarn (`vitest run`: 32 archivos, 415 tests en verde; `widget.test.ts` 7/7). **No** he ejecutado gradle, así que `TextosWidgetTest.kt` no está ejecutado por mí y el APK no está compilado ni probado en dispositivo.

## Veredicto: **GO-CON-CAMBIOS**

La parte de RemoteViews es correcta y no veo nada que tire el widget («Problem loading widget») ni ANR. Los PendingIntents están bien. Los problemas están en el **ciclo de vida de la «serie próxima»**, ahora visible y accionable fuera del descanso: con el cambio en `DescansoAlmacen.borrar`, la serie próxima sobrevive al cierre de sesión, se queda pintada pasada su caducidad (el widget nunca se repinta solo) y la sustituye cualquier entreno que se consulte. Hay tres hallazgos **altos** que conviene cerrar antes de instalar el APK como uso diario: A1, A2 y A3. No hay bloqueantes.

## Lo que está bien (comprobado)

- **Vistas**: solo `LinearLayout`, `TextView` y `Chronometer`, todas admitidas en RemoteViews. Los 10 ids que toca el código (`w_raiz`, `w_kicker`, `w_titulo`, `w_detalle`, `w_estado`, `w_fila_descanso`, `w_crono`, `w_pausa`, `w_accion_descanso`, `w_hecha`) existen en **los dos** layouts, así que un `partiallyUpdateAppWidget` o un cambio de layout no apunta nunca a una vista que falte. `previewLayout` no lleva ids ni Chronometer: correcto.
- **Métodos remotos**: `setChronometerCountDown` (API 24, minSdk 26), `setInt(..., "setBackgroundResource", ...)`, `setTextColor` y `setContentDescription` son todos remotables.
- **Drawables**: `<shape>` y `<layer-list>` sencillos, válidos en RemoteViews y en `previewImage`.
- **appwidget-provider**: `minWidth=250dp`/`minHeight=110dp` (4x2 con la fórmula clásica), `minResize` 110x110 (2x2), `targetCellWidth/Height` (API 31+, se ignoran por debajo), `resizeMode` y `previewLayout` correctos, `updatePeriodMillis=0`. Que no lleve `not_keyguard` cuadra con `docs/research/widget-pantalla-bloqueo.md`.
- **PendingIntents**: todos `FLAG_IMMUTABLE` y explícitos (componente fijado). Los requestCodes 20-23 no chocan con los de la alarma (0), la notificación (1-4) ni su actividad (10). Además, el `HECHA` del widget lleva `mypr://hecha/<serieId>` como data, así que `FLAG_UPDATE_CURRENT` no mezcla series. `DescansoReceiver` sigue `exported=false` (los PendingIntents corren con la identidad de la app). Solo el provider va exportado, como exige `APPWIDGET_UPDATE`; un broadcast ajeno solo provoca un repintado.
- **ANR**: `onUpdate` y `onAppWidgetOptionsChanged` solo leen SharedPreferences y hacen IPC a `AppWidgetManager`. Nada bloqueante, sin `goAsync`. El `commit()` de las órdenes es pequeño.
- **«Ocultar pesos»**: oculta el ejercicio y el texto de peso × reps en todos los estados (`NINGUNA`/`MARCANDO`/`EN_COLA`), también en la `contentDescription` del botón (`TextosWidget.kt:105-122`). Hay un test que lo recorre (`ocultarPesosNoFiltraNadaEnNingunEstado`). Manda el valor nativo y localStorage solo sirve para el primer pintado. La carrera lectura/escritura está cubierta (`widget.ts:32-43`).

## Hallazgos

### Altos

**A1. Al cerrar sesión (o al caducar el token) el widget sigue mostrando datos del usuario anterior y ofrece HECHA hasta 12 h.**
- Dónde: `DescansoAlmacen.kt:65-69` (`borrar` ya no quita la serie próxima). `stores/auth.ts:65-92` y `views/User.vue:31-35` no avisan al nativo. `main.ts:33` hace logout por caducidad del token.
- Fallo: el usuario A cierra sesión a mitad de entreno, o le caduca el token. En la home y **en la página de bloqueo sin desbloquear**, el widget sigue mostrando «Press banca · 80 kg × 8 · Serie 3/20» durante 12 h (o «Entreno completado» durante 6 h). Antes del cambio esa serie desaparecía al acabar el descanso. Si alguien toca HECHA, la orden queda guardada (la cola de órdenes tampoco se limpia al salir) y se ejecuta cuando vuelva a haber sesión. Con el mismo usuario marca la serie. Con otro usuario lo normal es que dé `inexistente`. Pero `canonizar` (`useHechaNativa.ts:155-160`) traduce los ids con el **mapa del usuario nuevo**: si la serie era local (id negativo, creada sin red) y el mapa nuevo tiene ese mismo negativo, podría marcar una serie del otro usuario. No lo he comprobado, pero no lo veo imposible.
- Arreglo: añadir un método nativo (p. ej. `Descanso.limpiarUsuario()`) que cierre el descanso, borre la serie próxima, `completadoTs`, las órdenes y `ultimaAccion`, y llame a `WidgetEntreno.actualizar`. Llamarlo desde `auth.logout()` en todas sus rutas (manual, «cerrar en todos» y caducidad) y al cambiar de usuario en `asegurarOffline`. Test JS que compruebe que logout lo llama.

**A2. Una serie próxima obsoleta sigue accionable: el widget no se repinta al caducar y `hecha()` no mira la antigüedad. Además, abrir otro entreno la sustituye.**
- Dónde: `TextosWidget.kt:61,91` (la caducidad de 12 h solo se aplica **al pintar**), `widget_entreno_info.xml:16` (`updatePeriodMillis=0`, no hay alarma de repintado), `DescansoControl.kt:171-176` (`hecha` acepta cualquier serie guardada, sea cual sea su `proximaTs`), `DetalleEntreno.vue:812-814` con `useRestTimer.ts:446` (la guarda de «entreno dueño» solo actúa **con descanso en marcha**).
- Fallo 1 (caducidad): entrenas a las 20:00, cierras la app sin marcar la última serie y el widget sigue con HECHA. A la mañana siguiente (más de 12 h) el widget sigue pintado igual porque nada lo repinta. Tocas HECHA: `hecha()` acepta, la orden nace con `ts` de ahora (no caduca en JS) y marca la serie del entreno de ayer. La doc dice «Una serie próxima de más de 12 h se ignora», pero eso solo es verdad en el siguiente repintado. Lo mismo pasa con «Entreno completado», que se queda indefinidamente y no 6 h.
- Fallo 2 (otro entreno): entre series, sin descanso corriendo (el caso típico: miras el entreno de la semana pasada para copiar pesos), `empujarProxima` manda la serie pendiente de **ese** entreno antiguo. El widget pasa a ofrecer HECHA de una serie de otro entreno. Con «Ocultar pesos» solo se ve «Serie 3/20», así que es fácil marcar la serie equivocada. Si el entreno antiguo está completo, manda `null` y el widget dice «Entreno completado» a mitad del entreno de hoy (ver M1). Antes era inocuo porque `iniciar` reescribía la serie próxima y la notificación solo existía con descanso. La doc lo menciona como límite, pero no dice que HECHA marca ese entreno antiguo.
- Arreglo: (a) en `DescansoControl.hecha`, rechazar y repintar si `!TextosWidget.proximaVigente(DescansoAlmacen.proximaTs(ctx), ahora)`. (b) programar un repintado inexacto (`AlarmManager.set`, sin wake-up) a `proximaTs + PROXIMA_MAX_MS` y a `completadoTs + COMPLETADO_MAX_MS`, o como mínimo `updatePeriodMillis` de 1 h. (c) bajar `PROXIMA_MAX_MS` a las 3 h que usa JS (`PROXIMA_VIGENTE_MS`, `useRestTimer.ts:368`): 12 h cubre una noche entera. (d) en `DetalleEntreno.vue`, empujar la serie próxima solo si el entreno abierto es el de hoy o el último con series marcadas hoy, o extender la guarda de `entrenoDuenio` aunque no haya descanso (dueño = entreno de la última serie marcada).

**A3. Tocar el cuerpo del widget crea el entreno de hoy y puede abrir un entreno distinto del que se muestra.**
- Dónde: `WidgetEntreno.kt:27,146-150` (`mypr://app/entreno/actual`) lleva a `DetalleEntreno.vue:447-464`, que hace `asegurarEntrenoDeHoy()` y da de alta un entreno si hoy no hay ninguno (`offline/hoy.ts:49-52`).
- Fallo: el widget dice «Sin entreno en curso · Toca para abrir MyPR» o «Entreno completado» (de ayer, por A2). El usuario toca para abrir la app y se encola un entreno vacío de hoy, que se sube al servidor. Si el widget muestra una serie de un entreno de ayer, el toque abre o crea el de hoy, no el de la serie. La notificación usa la actividad de arranque normal, no esta ruta.
- Arreglo: con serie, abrir `mypr://app/entreno/<entrenoId de la serie>` (ya lo admite `rutaDesdeUrl`). Sin serie o en «completado», abrir `mypr://app/entrenos` o la portada. Para evitar que el PendingIntent `PI_ABRIR` (código fijo) se quede con la URI anterior, basta con `FLAG_UPDATE_CURRENT`, que ya está.

### Medios

**M1. «Entreno completado» aparece sin que se haya completado nada.**
- Dónde: `DescansoControl.kt:156-160,219`. `guardarProximaMarcandoFin` marca completado siempre que se pasa de «había serie» a `null`, sin mirar el flag `completado` que JS manda a propósito (`useHechaNativa.ts:70-71`).
- Fallo: una orden `caducada` (`useHechaNativa.ts:52` confirma con `proxima: null, completado: false`), una serie `inexistente` (entreno borrado), borrar la última serie pendiente o abrir un entreno antiguo ya completo (A2): en todos estos casos el widget dice «Entreno completado · Has hecho todas las series». Ya existía antes del cambio y se mantiene: la confirmación de una orden caducada también **borra** una serie próxima válida.
- Arreglo: marcar completado solo en la rama `completado == true` de `confirmarHecha` y, si se quiere, cuando JS lo diga explícitamente en `actualizarProxima` (añadir el flag). En `caducada`, confirmar sin tocar la serie próxima (p. ej. `proxima: undefined` = no cambiar).

**M2. HECHA y +15 s del widget probablemente funcionan con el móvil bloqueado, a diferencia de la notificación.**
- Dónde: `WidgetEntreno.kt:153-162`. En cambio, `DescansoNotificaciones.kt:226` exige desbloqueo (`setAuthenticationRequired(true)`).
- Fallo: si el hub ejecuta los broadcast sin autenticar (no está verificado, y la doc lo dice bien), cualquiera con el móvil, o el bolsillo, marca series o suma tiempo. El receptor no puede distinguir si el toque viene del widget o de la notificación, porque el intent es idéntico salvo el requestCode.
- Arreglo: añadir al intent del widget un extra inmutable `origen=widget` y, en `DescansoReceiver.alHecha`, si `KeyguardManager.isDeviceLocked` es verdadero, ignorar el toque y repintar, o abrir la app (el sistema pedirá desbloquear). Decidirlo según lo que dé la prueba de la sección 9 y documentarlo.

**M3. La elección de layout compacto por `OPTION_APPWIDGET_MIN_*` es frágil.**
- Dónde: `WidgetEntreno.kt:48-53` y `TextosWidget.kt:54-58`.
- Fallo: en móvil, `MIN_HEIGHT` es la altura en apaisado, menor que la real. Un 4x2 podría caer por debajo de 90 dp y pintar el diseño vertical compacto en un hueco ancho y bajo, con el botón de 44 dp recortando el texto. En el extremo contrario, un 3x2 (unos 190 dp de ancho) usa el layout normal: tras el padding y el botón fijo de 104 dp + 12 dp, a la columna de texto le quedan unos 50-60 dp. En la página de bloqueo los tamaños también son otros. Nada de esto está medido.
- Arreglo: en API 31+ (el Pixel 7 lo es), usar `RemoteViews(mapOf(SizeF(110f,110f) to compacto, SizeF(250f,110f) to normal))` y dejar que el sistema elija. Mantener lo manual solo para API < 31. Subir el umbral de ancho a unos 240 dp.

**M4. La privacidad en el bloqueo está desactivada por defecto.**
- Dónde: `WidgetAjustes.kt:13`.
- Fallo: quien añade el widget a la página de bloqueo sin pasar por Perfil enseña ejercicio y pesos sin desbloquear. El aviso solo está en Perfil (`AjustesWidget.vue`). Es una decisión de producto aceptable si se documenta, pero junto con A1 es la vía de fuga.
- Arreglo: valorar activarlo por defecto, o enseñar el aviso la primera vez que hay un widget instalado (`getAppWidgetIds` > 0 expuesto por el plugin).

### Bajos

- **B1. Cuenta atrás en negativo.** `WidgetEntreno.kt:127-131`: el Chronometer en cuenta atrás sigue por debajo de 0 («−00:12») hasta que llega la alarma de fin. Sin permiso de alarma exacta (`DescansoAlarma.kt:25-34`), con Doze, puede ser bastante rato. No se puede parar en 0 con RemoteViews. Documentarlo en la prueba 3, o repintar desde `fin()`, que ya lo hace vía `limpiar()`; el problema es solo el retraso de la alarma.
- **B2. Formato distinto del cronómetro.** El Chronometer pinta «01:30» y la pausa «1:30» (`TextosWidget.kt:69`). Es cosmético.
- **B3. «Marcando…» puede quedarse fijo.** Si el proceso muere en los 5 s entre `hecha()` y el `postDelayed` (`DescansoReceiver.kt:35`), el widget se queda en «MARCANDO…» hasta la siguiente acción. El botón sigue abriendo la app, y al abrirla se procesa y se repinta. Comparte causa con la notificación (revisión anterior).
- **B4. IPC dentro de un bloqueo.** `WidgetEntreno.actualizar` hace IPC (`getAppWidgetIds`, `updateAppWidget`) dentro de métodos `@Synchronized` de `DescansoControl`, y `WidgetPlugin.configurar` lo llama sin ese bloqueo. Puede haber dos repintados cruzados, pero el último gana con datos frescos. Sin impacto real.
- **B5. Detalles de Android 12+.** La raíz no lleva `android:id="@android:id/background"` y el radio está fijo en 24 dp (`widget_fondo.xml`): se pierde la animación de lanzamiento y el radio del sistema. Es cosmético.
- **B6. Reinicio con un toque pendiente.** Tras un reinicio, si llega un `partiallyUpdateAppWidget` antes del `onUpdate` del sistema, se descarta y queda el `initialLayout`, con HECHA sin PendingIntent. Es muy improbable, porque el sistema manda `APPWIDGET_UPDATE` al arrancar.

## Tests

- **Cubren bien**: los textos y estados de `TextosWidget` (los tres estados de la orden, ocultar pesos en todos ellos, completado y su caducidad, serie caducada, pausa/+15, umbral compacto) y el ajuste JS (`widget.test.ts`: por defecto, web, prioridad del nativo, respuesta inválida, fallo del plugin).
- **Faltan**:
  1. Test (JS) de que el logout limpia el nativo (A1).
  2. Que `hecha()` rechace una serie próxima caducada (A2a). Exige sacar la decisión a una función pura, como `OrdenesHecha.aceptar`, con `proximaTs`.
  3. Cuándo se marca completado: `caducada` e `inexistente` no deben hacerlo (M1). Se puede probar en JS (`procesarOrden`) y en una función pura nativa.
  4. Que abrir otro entreno sin descanso no pise la serie próxima (A2d), en `useRestTimer`.
  5. La ruta de apertura según el modo (A3).
- `TextosWidgetTest.kt` no lo he ejecutado (gradle fuera de alcance): hay que pasarlo con `gradlew testDebugUnitTest` antes de compilar el APK.

## Documentación (`docs/APK-pruebas-P6.md` §9)

Es honesta en lo importante: deja claro que nada está probado en dispositivo, que la interacción con el móvil bloqueado no está verificada (con sus subcasos) y que el widget se ve en el bloqueo sin desbloquear. Hay que corregir o añadir:
- Línea 128: «Una serie próxima de más de 12 h se ignora» es inexacto. Solo se ignora en el siguiente repintado y HECHA sigue funcionando (A2). Lo mismo con «Entreno completado (durante 6 h como máximo)» en la prueba 7.
- Línea 128: añadir que abrir un entreno antiguo hace que HECHA marque **ese** entreno, y que si está completo el widget dice «Entreno completado».
- Pruebas 7 y 8: avisar de que tocar el cuerpo **crea** el entreno de hoy si no existe (A3).
- Añadir una prueba de cierre de sesión: tras salir, el widget debe pasar a «Sin entreno en curso». Hoy fallará (A1).
- Prueba 3: anotar si la cuenta llega a negativo antes de desaparecer (B1).
- Prueba 9: el launcher del Pixel no gira por defecto; «girar el móvil» solo aplica si se activa «Permitir rotación de pantalla de inicio».

## Resumen de cambios pedidos antes de instalar

1. A1: limpiar la serie próxima, completado, órdenes y descanso, y repintar el widget en logout y cambio de usuario.
2. A2: `hecha()` comprueba la vigencia, repintado al caducar, ventana de 3 h y no pisar la serie próxima al consultar otro entreno.
3. A3: URI del cuerpo según la serie (`/entreno/<id>`) o `/entrenos`, nunca `/entreno/actual`.
4. M1: completado solo cuando JS lo confirma.
5. Actualizar §9 de la doc y pasar `TextosWidgetTest`.
