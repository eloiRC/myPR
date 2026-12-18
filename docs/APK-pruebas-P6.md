# Pruebas en dispositivo de la háptica y los avisos (P6)

Requisito: Pixel 7 (o cualquier móvil con vibrador) con el APK `versionCode 6`. **El emulador no vibra**: nada de esto se ha sentido todavía en un dispositivo real; esta lista es la primera pasada.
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
