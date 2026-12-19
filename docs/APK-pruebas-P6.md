# Pruebas en dispositivo de la háptica y los avisos (P6)

Requisito: Pixel 7 (o cualquier móvil con vibrador) con el APK `versionCode 9`. **El emulador no vibra**: nada de esto se ha sentido todavía en un dispositivo real; esta lista es la primera pasada.
Ajustes del móvil: «Vibración al tocar» activada (Ajustes > Sonido y vibración > Intensidad de vibración y respuesta háptica), modo normal.

## 1. Pantalla de calibración (Perfil > Vibración)
1. Aparece la sección «Vibración» con un **slider** de 6 posiciones (Desactivada · Suave · Normal · Fuerte · Muy fuerte · Máxima; por defecto Normal) y el botón «Probar».
2. «Probar» reproduce en orden, con pausas: tick, hecha, récord, borrar, error, fin del descanso. Cada uno debe notarse **distinto**: tick casi imperceptible, hecha seca y nítida, récord tres pasos que suben, borrar doble suave, error dos golpes secos, fin del descanso largo y fuerte.
3. Repetir en Suave, Normal y Fuerte: de Suave a Fuerte cada patrón debe notarse más intenso, y Suave debe seguir notándose. En Desactivada, «Probar» está deshabilitado y la app no vibra en ninguna parte.
4. Cerrar y reabrir la app: la intensidad elegida se conserva (también en el lado nativo: abrir el descanso con la app cerrada, ver 3).
5. Accesibilidad: con TalkBack el slider se anuncia como «Vibración» con el valor en texto («Fuerte», «Máxima»...); deslizar arriba/abajo o las flechas del teclado cambian de nivel.
6. Slider: arrastrar no vibra; **al soltar** suena «hecha» con el nivel elegido (con el teclado, en cada pulsación); en Desactivada no vibra. Comparar Fuerte, Muy fuerte y Máxima: cada uno debe notarse claramente más que el anterior. Muy fuerte y Máxima suben la amplitud de los toques flojos y alargan los pulsos (tope 120 ms; Máxima usa la onda con amplitud en vez de las primitivas).
7. Efectos del sistema: hasta Fuerte, tick de tarjetas, deshacer y error usan la vibración del sistema (no cambian con el nivel). En Muy fuerte y Máxima usan el patrón propio escalado: comprobar que el tick de navegación sigue siendo breve (no un zumbido) y que error y deshacer suenan más que en Fuerte. El fin del descanso (notificación) no cambia de fuerza: solo se apaga con Desactivada.

## 2. Cada háptica por sensación
| Dónde | Qué hacer | Debe sentirse |
|---|---|---|
| Entreno, lista | Tocar una serie para marcarla hecha | «hecha»: un clic seco |
| Entreno, lista | Tocar de nuevo para desmarcar | tick muy ligero |
| Entreno, tarjetas | Botón «Hecha» o triple toque | «hecha»; unos 450 ms después, al pasar sola a la siguiente tarjeta, un tick |
| Entreno, tarjetas | Deslizar entre tarjetas, flechas del teclado | un tick por cambio de tarjeta, nunca una ráfaga |
| Entreno | Añadir/editar una serie que bate un récord y esperar a la confirmación del servidor (con red) | «récord» (3 pasos) al aparecer «Nuevo récord». El aviso provisional «¿PR?» (sin red o antes de confirmar) **no** vibra |
| Entreno, lista | Mantener pulsada una serie para reordenar | tick al levantarla |
| Entreno / Entrenos | Borrar una serie o un entreno | «borrar» (doble suave) |
| Toast «Deshacer» | Pulsar «Deshacer» | tick |
| Toast «Deshacer» | Pulsar tras vencer el plazo («Ya no se puede deshacer») | «error» (dos golpes) |
| Cualquier aviso rojo (guardar serie falla, crear/eliminar entreno falla) | Provocarlo sin red / con error | «error» |
| Cola offline | Provocar un rechazo del servidor (conflicto o descarte) | «error», una sola vez por conflicto nuevo |
| Entrenador | Respuesta terminada con la app a la vista | vibración corta doble muy suave («coach») |
| Entrenador | Mensaje que falla | «error» |

## 3. Fin del descanso (sin vibración doble)
1. Descanso activado, notificaciones permitidas, 15 s mínimo. Marcar una serie y **dejar la app en primer plano**: al acabar vibra **una sola vez** (la notificación nativa, patrón largo de 3 pulsos 400-150-400-150-700 ms), con el sonido elegido.
2. Lo mismo con la app en segundo plano y con la pantalla bloqueada: una sola vibración larga.
3. Denegar las notificaciones y repetir en primer plano: vibra la app (patrón «fin del descanso» con la intensidad elegida) y suena el pitido web; no hay vibración duplicada.
4. Intensidad en «Desactivada»: el aviso de fin sigue sonando pero **sin vibrar** (usa el canal «sin vibración»; aparece en los ajustes de notificaciones solo después de la primera vez). Volver a Normal: vuelve a vibrar.
5. Nota: la vibración de la notificación la fija el canal del sistema y no escala con Suave/Normal/Fuerte (solo con «Desactivada»).

## 4. No molestar, ahorro de batería y ajustes del sistema
- **No molestar** (sin excepciones): las respuestas al toque (tick, hecha, borrar...) deben seguir su ajuste táctil; el fin del descanso como alarma debe sonar y vibrar si «Alarmas» está permitido. Probar con el canal en «como notificación»: se silencia con No molestar.
- **Ahorro de batería**: la háptica de la app debe seguir funcionando; el aviso de fin del descanso debe llegar (alarma exacta). Anotar si el sistema retrasa la notificación del entrenador.
- **«Vibración al tocar» desactivada** en Ajustes del sistema: tick, hecha, récord, borrar, deshacer y error **no** vibran (el sistema las trata como toques). El fin del descanso en primer plano (sin notificaciones) sí vibra (es alarma).
- **Modo silencio/vibración** del móvil: la háptica de la app no depende del modo de timbre.
- Quitar el permiso de notificaciones: sin crash, sin vibración de notificación.

## 5. Aviso de respuesta del entrenador
1. Con la app instalada por primera vez, enviar el primer mensaje al entrenador: Android pide el permiso de notificaciones (solo Android 13+, solo la primera vez). Aceptar.
2. Enviar un mensaje largo («Propón el entreno de hoy») y **pasar la app a segundo plano** (botón de inicio) antes de que acabe: al terminar aparece la notificación «Tu entrenador ha respondido» con el comienzo de la respuesta, vibración corta doble y sin sonido (importancia media). Comprobar el canal «Respuesta del entrenador» en los ajustes de la app.
3. Tocar la notificación: abre la app directamente en `/entreno/<id>` con el chat abierto y la respuesta completa. Repetir con la app cerrada del todo (matada): ver si abre el entreno al arrancar en frío.
4. Con la app a la vista (chat abierto o cerrado) NO debe haber notificación; solo la vibración «coach». Al volver a la app, la notificación pendiente desaparece.
5. Entrevista (Perfil > Memoria > entrevista): mismo aviso, y el toque abre `/user?chat=1`.
6. **Límite conocido y aceptado (F2)**: sin FCM ni servicio, en Android 14+ el sistema congela la app en segundo plano a los ~10 s, así que el aviso solo llegará si la respuesta termina antes. Perfil lo dice junto a «Vibración». El sondeo oculto se corta a los 3 min. **A anotar**: con la app en segundo plano el WebView puede congelarse tras un rato (Android congela apps en caché) y el sondeo se detiene; entonces no hay notificación hasta volver a abrir la app. Cronometrar cuánto aguanta: 10 s, 1 min, 5 min en segundo plano, y con pantalla bloqueada. Con la app cerrada del todo no hay aviso (haría falta FCM, fuera de alcance).
7. Intensidad «Desactivada»: la notificación llega sin vibrar (canal «sin vibración»).

## 6. Web (navegador de móvil con vibración)
- Perfil muestra «Vibración» solo si el navegador soporta `navigator.vibrate` (Chrome Android sí; iOS/Safari y escritorio no: la sección no aparece). Los niveles solo cambian la duración de los pulsos (Suave los acorta; Fuerte, Muy fuerte y Máxima los alargan hasta 120 ms).
- No hay notificación del entrenador en la web.

## 7. Cambios de la revisión (comprobar también)
- Arranque con descartes/conflictos guardados: no debe vibrar «error» al abrir la app (F1). Varios conflictos de un mismo envío: un solo «error».
- Pantalla de bloqueo con «mostrar todo el contenido»: la notificación del entrenador solo dice «El entrenador ha respondido», sin texto (F3).
- Toque en el aviso en caliente y en frío; matar el proceso y volver desde Recientes: no debe reabrir el chat viejo (F4). Enlaces fuera de la lista blanca se ignoran.
- Fin del descanso con notificaciones denegadas: la reserva debe ser la onda larga de ~1,8 s, no unos toques cortos (F5).

## 8. Notificación del descanso con «Hecha» (versionCode 8)
Requisito: descanso activado en Perfil, notificaciones permitidas, un entreno con varias series pendientes.

**Qué debe mostrar** (al marcar una serie y arrancar el descanso): título «Descanso · <ejercicio de la próxima serie>», texto «64 kg × 58 m · serie 24/25» (mismo formato que la tarjeta: kg × reps, o solo tiempo/metros según el ejercicio; coma decimal) y, desplegada, tres líneas: ejercicio, peso × cantidad y «Serie 24/25». Cronómetro en cuenta atrás. Acciones, por este orden: **Hecha · +15 s · Cerrar** (en pausa: Hecha · Seguir · Cerrar). «Pausa» ya no está en la notificación (se pausa desde la app).

1. **Hecha con la app en primer plano / segundo plano**: tocar «Hecha». La notificación pasa al instante a «Marcando… · <ejercicio>» (sin botón Hecha) y, en un par de segundos, vuelve a «Descanso · …» con la serie siguiente y un descanso nuevo en marcha. Al abrir la app, la serie aparece hecha y, si era récord, el aviso de PR (solo si la pantalla de ese entreno está abierta).
2. **Doble toque**: tocar «Hecha» muy rápido dos veces: la serie se marca una sola vez (no hay doble marca ni dos descansos).
3. **App cerrada del todo (matada)**: con el descanso en marcha, matar la app desde Recientes y tocar «Hecha». Debe mostrar «Hecha · se guardará al abrir MyPR» (no «Marcando…»). Abrir MyPR: la serie queda marcada en pocos segundos y, si el descanso sigue, la notificación pasa a la siguiente.
4. **WebView congelada** (app en segundo plano un buen rato, pantalla apagada): tocar «Hecha»; «Marcando…» debe pasar a «Hecha · se guardará al abrir MyPR» a los ~5 s si JS no responde. Al volver a la app, la orden se ejecuta una sola vez. Anotar cuánto tarda en confirmarse con la app en segundo plano a 10 s, 1 min y 5 min.
5. **Sin red**: con modo avión, «Hecha» marca por la cola offline (la serie aparece hecha y «N sin enviar»); al volver la red se sincroniza una sola vez.
6. **Última serie**: marcar «Hecha» en la última pendiente. La notificación en curso desaparece, no arranca descanso y aparece «Entreno completado» (se cierra sola al minuto).
7. **Serie ya hecha desde la app**: con el descanso en marcha, marcar la próxima serie desde la tarjeta y luego tocar «Hecha» de una notificación antigua (o tocarla justo a la vez): no debe marcar la siguiente ni desmarcar nada.
8. **Cambios en la app**: desmarcar la serie anterior, editar peso/reps de la próxima o cambiar de entreno: la notificación debe reflejar la serie correcta (puede tardar un instante). Un descanso arrancado a mano (botón del temporizador) también lleva «Hecha» si hay un entreno abierto en las últimas 3 h.
9. **Pantalla de bloqueo, dos variantes** (Ajustes > Pantalla de bloqueo > Notificaciones):
   - «Ocultar contenido sensible» (o «No mostrar notificaciones» en la parte privada): con el móvil bloqueado solo se ve «Descanso» + cronómetro (o «En pausa · m:ss»), sin ejercicio, pesos ni botones. Es VISIBILITY_PRIVATE con versión pública, igual que el aviso del entrenador. Probar también con la pantalla siempre activa (AOD).
   - «Mostrar todo el contenido»: Android enseña la notificación completa en el bloqueo (ejercicio, pesos y botones). Es decisión del usuario del sistema, no de la app. Comprobar también en un móvil actualizado desde la versión 7 (no instalación limpia), con «Ocultar contenido sensible».
10. **Desbloqueo**: con el móvil bloqueado y «Mostrar todo el contenido», tocar «Hecha»: en Android 12 o superior debe pedir desbloquear antes de marcar (setAuthenticationRequired). **En Android 8-11 esa protección no existe** y «Hecha» se puede tocar con la pantalla bloqueada (minSdk 26; el Pixel 7 no se ve afectado).
10b. **Botón obsoleto / rebote**: con una notificación de la serie A que sigue en pantalla, marcar A desde la app y tocar enseguida el «Hecha» antiguo: no debe marcar la serie B (el botón va ligado a la serie que se veía). Dos toques en menos de 1,5 s: una sola marca.
10c. **Otro entreno**: con el descanso en marcha, abrir un entreno antiguo con series sin marcar: la notificación sigue mostrando la serie del entreno en curso.
10d. **Arranque en frío**: matar la app con el descanso en marcha, tocar «Hecha» y abrir MyPR directamente en la pantalla de ese entreno con mala cobertura: la serie debe quedar marcada (la orden no se pierde mientras carga).
10e. **«+15 s» justo tras «Hecha»**: tocar «Hecha» y a continuación «+15 s» o «Saltar» en menos de 1 s: deben responder sin esperar.
10f. **Saltar descanso (versionCode 16)**: la acción «Cerrar» de la notificación se llama ahora «Saltar» (misma acción). Con el descanso en marcha o en pausa: (a) en la app, botón «Saltar» (icono + texto, ≥ 44 px) en la celda de Descanso, también con las tarjetas sin scroll y a ~360 px de ancho; al tocarlo el descanso desaparece, vibra un tick y TalkBack dice «Descanso saltado»; (b) en la notificación, «Saltar» (Hecha / +15 s / Saltar; en pausa Hecha / Seguir / Saltar); (c) en el widget 4x2, chip «Saltar» junto a «+15 s» / «Seguir» (en el 2x2 no hay chips). En los tres casos NO debe sonar ni vibrar el aviso de fin, y la notificación, la alarma y el widget quedan limpios. Comprobar que cronómetro + «+15 s» + «Saltar» caben en la fila del widget 4x2 del Pixel 7 sin cortarse (y «En pausa · m:ss» + «Seguir» + «Saltar» se abrevia con «…» sin tapar los chips).
10g. **Rediseño del widget (versionCode 16)**: tres layouts según el alto útil (logcat `WidgetEntreno`, etiqueta `layout=`): compacto (2x2), normal (alto < 200 dp: HECHA a toda la altura de la fila, columna de 84 dp) y alto (≥ 200 dp, p. ej. 4x3: etiqueta lima, dato de hasta 40 sp que absorbe la altura sobrante, ejercicio (oculto mientras hay descanso por debajo de 250 dp), panel del descanso de 56 dp con cronómetro de 30 sp y chips «+15 s»/«Saltar», y HECHA a ancho completo de 52 dp anclado abajo). En pausa el widget dice «Pausa m:ss». Comprobar en 4x2, 4x3 y 4x4, con y sin descanso, en pausa, «Sin entreno», «Entreno completado», «Ocultar pesos», MARCANDO… y EN COLA (con un ejercicio largo y luego HECHA en la serie siguiente: el dato debe recuperar su tamaño), y con anchos de 330 a 420 dp: nada cortado ni descolocado. En la app, con celda de descanso estrecha (360 px o texto del sistema grande) «Saltar» muestra solo el icono.
11. **TalkBack**: la notificación se lee con ejercicio, peso y «Serie 24/25»; los botones se anuncian «Hecha», «+15 s», «Saltar».
12. **Fin del descanso**: el aviso «Descanso terminado» sigue como antes (sin botón Hecha: ver límites).

**Compromisos y límites conocidos**
- Con el móvil bloqueado no se ve nada del entreno ni se puede marcar: hace falta desbloquear. Es deliberado (privacidad y evitar marcados accidentales en el bolsillo).
- La orden se guarda siempre primero en el lado nativo (SharedPreferences, sin duplicados por serie, caduca a las 12 h); si el proceso muere no se pierde. JS la ejecuta y la confirma; si JS no puede (WebView congelada, sin sesión), queda pendiente hasta abrir/reanudar la app. Sin sesión iniciada la orden no se ejecuta (se conserva).
- Con la pantalla del entreno abierta, la orden usa exactamente la función del botón de la tarjeta (incluido el aviso de PR). Sin ella se marca directamente en la cola offline: sin aviso de PR en el momento, el récord se confirma al sincronizar.
- Con la app matada solo cabe una orden «Hecha» (la notificación pasa a «se guardará al abrir MyPR» y no se puede marcar la siguiente ni arranca descanso nuevo hasta abrir la app).
- Tras una orden desde la notificación la háptica «hecha» solo se nota si la app está a la vista; con la app en segundo plano normalmente no vibra.
- «Hecha» solo existe en la notificación en curso del descanso; el aviso de fin («¡A por la siguiente serie!») no lo lleva.
- No probado en dispositivo real (solo compilación y tests unitarios): todo lo anterior es la primera pasada.

## 9. Widget del entreno (versionCode 9)
Requisito: APK `versionCode 9` instalado encima del anterior, sesión iniciada y un entreno con varias series pendientes abierto al menos una vez en la pantalla del entreno (es lo que le da al widget la «serie próxima»).

**Qué es.** Un widget de Android (RemoteViews, sin Glance) «Entreno en curso»: ejercicio, peso × reps (mismo formato que la notificación), «Serie 24/25», cuenta atrás del descanso si hay uno en marcha (Chronometer, sin actualizaciones periódicas), botón grande **HECHA** y, con descanso activo, **+15 s** (en pausa, **Seguir**). Tamaño mínimo 4x2; se puede encoger hasta 2x2, donde pasa a un diseño compacto (sin el botón +15 s). HECHA lanza la misma orden nativa que el botón de la notificación (mismo receptor, cola nativa y guarda anti-rebote), con o sin descanso en marcha. Tocar el cuerpo abre el entreno de la serie mostrada (`mypr://app/entreno/<id>`) o, sin serie o con «Entreno completado», la lista (`mypr://app/entrenos`); nunca `/entreno/actual`, que crearía el entreno de hoy.

**Añadirlo**
1. Pantalla de inicio: mantener pulsado un hueco > Widgets > MyPR > «Entreno en curso». Comprobar la vista previa del selector y que se puede redimensionar.
2. Pantalla de bloqueo (Android 16 QPR2 o superior, Pixel 7 incluido): Ajustes > Pantalla y tacto > Pantalla de bloqueo > activar «Widgets en pantalla de bloqueo». En el móvil bloqueado, deslizar desde el borde derecho hasta la página de widgets, entrar en modo edición (pide huella o PIN) y añadir «Entreno en curso». Los nombres de los menús pueden variar según la versión: anotar los reales. El widget no declara `not_keyguard`, así que el sistema lo permite.

**Pruebas (con el móvil desbloqueado, widget en la home)**
1. **Con entreno y serie próxima**: ejercicio, «64 kg × 58 m», «Serie 24/25» y HECHA. Marcar una serie en la app: el widget pasa a la siguiente en un par de segundos.
2. **HECHA con la app abierta o en segundo plano**: pasa a «Marcando…» (botón gris) y luego a la serie siguiente; la serie queda marcada y arranca el descanso. Dos toques seguidos: una sola marca.
3. **Cuenta atrás**: con descanso en marcha aparece el cronómetro en coral que baja solo. «+15 s» suma 15 s (también en la notificación). Pausar desde la app: el widget dice «En pausa · m:ss» con «Seguir». Al acabar el descanso, la cuenta desaparece y la serie sigue con HECHA. Anotar si la cuenta llega a mostrar valores negativos (-0:05) antes de desaparecer: un Chronometer de RemoteViews no se para en 0 y la alarma de fin que lo retira puede retrasarse (Doze, sin permiso de alarma exacta).
4. **HECHA sin descanso en marcha** (tras el fin del descanso): debe marcar igual.
5. **App matada**: matar MyPR desde Recientes y tocar HECHA: «Hecha · se guardará al abrir MyPR». Al abrir la app la serie queda marcada y el widget avanza.
6. **WebView congelada**: igual que 8.4; «Marcando…» pasa a «Hecha · se guardará al abrir MyPR» a los ~5 s si JS no confirma.
7. **Última serie**: el widget dice «Entreno completado» solo si la completas tú (HECHA o marcando la última en la app); expira de verdad a las 6 h (una alarma inexacta lo repinta; si el móvil duerme, al despertar). Borrar la última serie pendiente, una orden caducada o abrir un entreno antiguo completo NO deben mostrarlo. Sin serie reciente: «Sin entreno en curso».
8. **Tocar el cuerpo**: con serie, abre ESE entreno; sin serie o «completado», la lista de entrenos (no crea el entreno de hoy). Probar con la app abierta, cerrada y matada.
9. **Redimensionar** entre 4x2 y 2x2 (y 3x2): el diseño cambia a compacto por debajo de ~240 dp de ancho y no se corta el texto. Con letra grande del sistema, comprobar que HECHA sigue visible. (El launcher del Pixel no gira por defecto; solo se prueba si activas «Permitir rotación de pantalla de inicio».)
10. **Reinicio del móvil y actualización del APK**: el widget debe repintarse solo (el sistema reenvía el aviso de actualización).
11. **Cierre de sesión**: con una serie en el widget, Perfil > Cerrar sesión (también «cerrar en todos» y una sesión caducada): el widget pasa a «Sin entreno en curso» al instante, la notificación del descanso desaparece y HECHA ya no existe. Iniciar sesión con otra cuenta: no debe verse nada de la anterior.
12. **Serie vieja**: con el móvil apagado o el widget sin repintar, dejar pasar más de 3 h con la serie sin marcar: el widget pasa a «Sin entreno en curso» (alarma inexacta, puede tardar al despertar) y, si aún se ve HECHA, tocarla NO marca nada.
13. **Entreno antiguo**: entre series (sin descanso), abrir un entreno de otro día con series sin marcar o ya completo: el widget NO cambia de serie ni dice «Entreno completado». Solo el entreno de hoy (o el dueño actual de la serie próxima) la cambia.
14. **«Marcando…» atascado**: tocar HECHA y matar la app enseguida: a los ~5 s el widget debe pasar a «Hecha · se guardará al abrir MyPR» (repintado por alarma inexacta).

**Privacidad (importante)**
- En la página de widgets de la pantalla de bloqueo el widget **se ve sin desbloquear** y enseña ejercicio y pesos. Android no ofrece una forma fiable de saber si el widget se está pintando ahí, así que la app no puede ocultarlo sola: decide el usuario al añadirlo.
- **Por defecto el widget enseña ejercicio y pesos, también en la página de widgets del bloqueo.** Ajuste **Perfil > Widget del entreno > «Ocultar pesos en el widget»** (desactivado por defecto, con un aviso en la propia pantalla; solo en el APK): el widget muestra solo «Serie 24/25» y HECHA, sin ejercicio ni pesos (la cuenta atrás y los estados «Marcando…» / «Hecha · se guardará…» sí se ven). Comprobar que el cambio se ve en el widget al instante y que se conserva al reiniciar. La descripción accesible del botón tampoco nombra el ejercicio con el ajuste activo.

**Interruptor para el experimento del bloqueo.** HECHA, +15 s y Seguir del widget llevan `origen=widget`, y `DescansoReceiver.PERMITIR_HECHA_BLOQUEADO` (constante, **true** desde el versionCode 10 por decisión del usuario; antes false) decide qué pasa con el móvil bloqueado según `KeyguardManager.isDeviceLocked`: con false no se ejecuta nada, sale el aviso «Desbloquea para marcar» y se repinta (coherente con la notificación, que exige desbloqueo); con true se ejecuta igual. Para averiguar si Android deja pulsar bloqueado, cambiar la constante a `true` y recompilar (otro `versionCode`). Con false, si el móvil NO está bloqueado según `isDeviceLocked` pero sí en la página del bloqueo (p. ej. sin PIN), se ejecuta. La notificación no depende de la constante.

**NO VERIFICADO: HECHA con el móvil bloqueado.** No sabemos si, en la página de widgets del bloqueo, un toque en HECHA (o en +15 s) se ejecuta sin desbloquear o si Android pide desbloquear primero (la documentación solo describe esto para lanzar actividades; la prensa dice que tocar un widget en el bloqueo pide desbloquear; ninguna fuente habla de botones de broadcast). Es justo lo que queremos averiguar. Probar con el widget en el bloqueo:
- Tocar HECHA: ¿marca la serie directamente, pide huella/PIN antes, o no hace nada? Anotar el resultado en cada caso (con «Mostrar todo el contenido» y con «Ocultar contenido sensible» en Ajustes > Pantalla de bloqueo > Notificaciones) y tras reiniciar sin haber desbloqueado todavía (Direct Boot: lo esperable es que no funcione hasta el primer desbloqueo).
- Si marca sin desbloquear, valorar si es deseable (marcados accidentales en el bolsillo); la notificación sí exige desbloqueo en Android 12+ (`setAuthenticationRequired`), el widget no tiene ese control.
- Tocar el cuerpo: se espera que pida desbloquear antes de abrir MyPR.
- Comprobar también si el widget aparece en la página del bloqueo sin cargar el móvil o solo en dock/carga (las fuentes difieren).

**Límites conocidos**
- El widget enseña la última serie próxima que le dio la app. Una de más de 3 h (la ventana de JS) caduca de verdad: HECHA se niega a marcarla y una alarma inexacta (`AlarmManager.set`, sin despertar el móvil) repinta el widget; si el móvil duerme, el repintado llega al despertar. Un entreno de otro día abierto sin descanso ya no la sustituye (solo el de hoy o su dueño actual). Cerrar sesión o cambiar de usuario lo borra todo (serie próxima, órdenes pendientes, «completado», descanso).
- La serie próxima se actualiza cuando la app la empuja (al abrir/editar/marcar en la pantalla del entreno); si se marcan series desde otro dispositivo, el widget no se entera hasta abrir ese entreno en este móvil.
- Con la app matada solo cabe una orden HECHA pendiente (igual que la notificación).
- Sin actualizaciones periódicas (`updatePeriodMillis=0`): solo se repinta con acciones de la app, el sistema y los botones.
- No probado en dispositivo real (solo compilación y tests unitarios): todo lo anterior es la primera pasada.

### 9.x Rediseño visual del widget (versionCode 14)

Solo cambia el aspecto, no la lógica. El dato de la serie (**64 kg × 50 m**) pasa a ser el texto grande en blanco (26-28sp, se reduce solo si no cabe); el ejercicio queda debajo como línea secundaria y «SERIE 24/25» como etiqueta lima en mayúsculas. El descanso va en una píldora gris con el cronómetro coral grande y el chip «+15 s» (40dp de alto). HECHA es ahora un botón lima redondeado de 88x72dp con un check, en vez de la losa de alto completo; en el 2x2 ocupa la franja inferior a ancho completo (48dp). Fondo con degradado suave, esquinas de 28dp y borde sutil.

Qué probar: 4x2 y 2x2 (y redimensionar a más alto/ancho), serie normal, con descanso (con poco alto la línea del ejercicio se oculta mientras corre la cuenta atrás), en pausa («Seguir»), «Marcando…» y «En cola» (botón apagado y sin check), «Ocultar pesos», «Sin entreno» y «Entreno completado»; nombres de ejercicio largos y pesos largos (no deben desbordar); fuente grande del sistema; vista previa en el selector de widgets.

## 10. Sonido de fin de descanso: Tap (versionCode 13)

Perfil > Temporizador de descanso > «Sonido del aviso de fin» (solo en el APK): **Alarma** (como hasta ahora, por defecto), **Notificación** y **Tap (pitido corto)**, más un botón **Probar**. El «Tap» son dos pitidos secos propios (`res/raw/tap_fin.wav`, generado con `mypr-fr/scripts/generar-sonido-tap.py`) que suenan por el **volumen de alarma** (`USAGE_ALARM`), igual que la alarma. El ajuste es solo local (no va al servidor). Quien tenía el ajuste antiguo «Aviso de fin como alarma» lo conserva (activado = Alarma, desactivado = Notificación).

Qué probar en el Pixel 7:
1. **Probar**: cada opción suena al tocar «Probar» (la alarma se corta a los ~2,5 s; el botón pone «Sonando…» ese tiempo y la música de fondo baja mientras tanto). Con el volumen de alarma a cero (o el de notificaciones, si eliges Notificación) debe salir el aviso «está a cero: no se oirá». El tap debe ser dos pitidos muy cortos y secos, claramente distintos del tono largo de la alarma.
2. **Volumen de alarma vs notificaciones**: con el volumen de notificaciones al mínimo y el de alarma alto, Tap y Alarma se oyen y Notificación no (o muy bajo). Con el de alarma al mínimo, Tap y Alarma no suenan. Comprobarlo con «Probar» y con un descanso real de 15 s.
3. **Modo silencio y No molestar**: con el móvil en silencio, Tap y Alarma suenan (volumen de alarma) y Notificación no. Con No molestar activo, anotar si cada uno suena (las alarmas suelen pasar si «Alarmas» está permitido en No molestar; es un ajuste del sistema).
4. **Con y sin vibración**: con la intensidad en Normal/Fuerte el aviso vibra con el patrón de fin; en Perfil > Vibración > Desactivada no vibra y el sonido se mantiene. Cambiar de uno a otro entre descansos (usan canales distintos: «Fin del descanso (tap)» y «(tap, sin vibración)»).
5. **Pantalla apagada y app cerrada**: iniciar un descanso de 15 s con Tap, apagar la pantalla (y otra vez con la app matada desde Recientes): al terminar suena el tap y sale el aviso de fin.
6. **Canal silenciado**: en Ajustes del sistema > Notificaciones > MyPR, silenciar «Fin del descanso (tap)» y volver a MyPR: al elegir Tap en el selector (el sonido se guarda en el momento, sin esperar a un descanso) la app debe ofrecer «Activar avisos» (el aviso comprueba el canal del sonido elegido). Con Alarma o Notificación elegidos, silenciar el canal del Tap no debe molestar.
7. **Cambiar el sonido con un descanso en curso**: iniciar un descanso de 30 s con Alarma, ir a Perfil, elegir Tap: al terminar debe sonar el tap.
8. **Actualización encima de la versión 11 o 12**: sin tocar nada el sonido sigue siendo la alarma, o la notificación si se había desactivado el interruptor antiguo.

Límite: los canales del Tap se crean nuevos (los de alarma y notificación conservan sus ids); como todo canal de Android, si el usuario cambia su sonido o importancia en los ajustes del sistema, la app ya no puede forzarlo.
