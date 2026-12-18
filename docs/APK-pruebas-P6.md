# Pruebas en dispositivo de la háptica y los avisos (P6)

Requisito: Pixel 7 (o cualquier móvil con vibrador) con el APK `versionCode 8`. **El emulador no vibra**: nada de esto se ha sentido todavía en un dispositivo real; esta lista es la primera pasada.
Ajustes del móvil: «Vibración al tocar» activada (Ajustes > Sonido y vibración > Intensidad de vibración y respuesta háptica), modo normal.

## 1. Pantalla de calibración (Perfil > Vibración)
1. Aparece la sección «Vibración» con Desactivada / Suave / Normal / Fuerte (por defecto Normal) y el botón «Probar».
2. «Probar» reproduce en orden, con pausas: tick, hecha, récord, borrar, error, fin del descanso. Cada uno debe notarse **distinto**: tick casi imperceptible, hecha seca y nítida, récord tres pasos que suben, borrar doble suave, error dos golpes secos, fin del descanso largo y fuerte.
3. Repetir en Suave, Normal y Fuerte: de Suave a Fuerte cada patrón debe notarse más intenso, y Suave debe seguir notándose. En Desactivada, «Probar» está deshabilitado y la app no vibra en ninguna parte.
4. Cerrar y reabrir la app: la intensidad elegida se conserva (también en el lado nativo: abrir el descanso con la app cerrada, ver 3).
5. Accesibilidad: con TalkBack los cuatro botones se anuncian como opciones de un grupo («Vibración»), con la seleccionada marcada; las flechas cambian de opción.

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
- Perfil muestra «Vibración» solo si el navegador soporta `navigator.vibrate` (Chrome Android sí; iOS/Safari y escritorio no: la sección no aparece). Suave/Normal/Fuerte solo cambian la duración de los pulsos.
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
10e. **«+15 s» justo tras «Hecha»**: tocar «Hecha» y a continuación «+15 s» o «Cerrar» en menos de 1 s: deben responder sin esperar.
11. **TalkBack**: la notificación se lee con ejercicio, peso y «Serie 24/25»; los botones se anuncian «Hecha», «+15 s», «Cerrar».
12. **Fin del descanso**: el aviso «Descanso terminado» sigue como antes (sin botón Hecha: ver límites).

**Compromisos y límites conocidos**
- Con el móvil bloqueado no se ve nada del entreno ni se puede marcar: hace falta desbloquear. Es deliberado (privacidad y evitar marcados accidentales en el bolsillo).
- La orden se guarda siempre primero en el lado nativo (SharedPreferences, sin duplicados por serie, caduca a las 12 h); si el proceso muere no se pierde. JS la ejecuta y la confirma; si JS no puede (WebView congelada, sin sesión), queda pendiente hasta abrir/reanudar la app. Sin sesión iniciada la orden no se ejecuta (se conserva).
- Con la pantalla del entreno abierta, la orden usa exactamente la función del botón de la tarjeta (incluido el aviso de PR). Sin ella se marca directamente en la cola offline: sin aviso de PR en el momento, el récord se confirma al sincronizar.
- Con la app matada solo cabe una orden «Hecha» (la notificación pasa a «se guardará al abrir MyPR» y no se puede marcar la siguiente ni arranca descanso nuevo hasta abrir la app).
- Tras una orden desde la notificación la háptica «hecha» solo se nota si la app está a la vista; con la app en segundo plano normalmente no vibra.
- «Hecha» solo existe en la notificación en curso del descanso; el aviso de fin («¡A por la siguiente serie!») no lo lleva.
- No probado en dispositivo real (solo compilación y tests unitarios): todo lo anterior es la primera pasada.
