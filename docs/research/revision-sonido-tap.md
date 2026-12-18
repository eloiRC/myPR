# Revisión: sonido «Tap» de fin de descanso (commit 6b44f2e, versionCode 12)

Revisión de solo lectura. No se ha tocado código ni se ha ejecutado gradle. Verificaciones hechas:
- `git show HEAD` completo (16 archivos).
- `yarn vitest run src/__tests__/sonidoDescanso.test.ts src/__tests__/descansoNativo.test.ts`: 39/39 en verde. La traza de Vue que sale en `descansoNativo.test.ts:373` es ruido de un watcher.
- Análisis del wav con Python y lectura del APK de debug ya compilado (`app-debug.apk`, 15:48, posterior al commit).

## Veredicto: **GO-CON-CAMBIOS**

El diseño está bien. Toda la lógica pura vive en `SonidoDescanso`. Los ids de los canales de siempre no cambian. La migración funciona en los dos almacenes y el sonido por defecto sigue siendo la alarma. No hay nada que rompa a los usuarios actuales. Antes del próximo APK conviene arreglar dos fallos pequeños en «Probar» (M1, M2). También conviene decidir qué hacer con el desfase del ajuste nativo (M3), que hoy hace fallar la prueba 6 de la sección 10.

---

## Hallazgos

### Gravedad media

**M1. Fuga de `MediaPlayer` si `setDataSource` lanza una excepción.** `SonidoPrueba.kt:34-52`
`reproductor = mp` solo se asigna en la línea 46, después de `setDataSource` y `prepareAsync`. Si `setDataSource` (l. 41) lanza `IOException`, `SecurityException` o `IllegalStateException` (por ejemplo, con un tono de alarma del sistema puesto a «Ninguno» o en una tarjeta SD desmontada), el `catch` llama a `parar()`. Pero `reproductor` sigue en null, así que `mp` nunca se libera y el reproductor nativo queda vivo hasta que pase el finalizador.
*Arreglo:* asignar `reproductor = mp` justo después de `MediaPlayer()`, o hacer `mp.release()` dentro del `catch` con el `mp` local.

**M2. `SonidoPrueba` se usa desde dos hilos sin sincronizar.** `SonidoPrueba.kt:18-20, 42-47, 56-62`
Capacitor ejecuta los `@PluginMethod` en su hilo «CapacitorPlugins», que tiene Looper. El `MediaPlayer` se crea en ese hilo y sus callbacks (`onCompletion` y `onError`, que llaman a `parar()`) llegan también ahí. En cambio, `cortar` se ejecuta en el hilo principal (`Handler(Looper.getMainLooper())`). `reproductor` no es `@Volatile` ni está protegido, así que un corte a los 2,5 s puede coincidir con un `onCompletion` o con un `reproducir()` nuevo. Los `try/catch` evitan que la app se caiga, pero puede quedar un reproductor sin parar o parar el nuevo. La probabilidad es baja; el arreglo es barato.
*Arreglo:* hacer todo en un solo hilo, envolviendo el cuerpo de `reproducir` en `hilo.post { ... }` (el plugin puede devolver el resultado antes de que suene o usar `call.resolve` dentro del post). Otra opción es marcar `reproducir` y `parar` con `@Synchronized`.

**M3. El ajuste nativo solo se actualiza al iniciar un descanso.** `useRestTimer.ts:615-622`, `DescansoControl.kt:94`, `DescansoPlugin.kt:120, 258`
`setSonido` solo escribe en localStorage. El almacén nativo (`K_SONIDO`) no se entera hasta el siguiente `iniciar`. Consecuencias:
1. Si se cambia de sonido con un descanso en marcha, el aviso de fin suena con el sonido anterior.
2. `permisos()` y `solicitarPermisos()` comprueban `canalFinActivo` con el sonido nativo antiguo. Si el usuario elige Tap y silencia «Fin del descanso (tap)», la app no ofrece «Activar avisos» hasta que haya empezado un descanso con Tap. Esto es justo lo que la **prueba 6 de `docs/APK-pruebas-P6.md` §10** espera que ocurra, así que la prueba fallará si se hace antes de un descanso.
3. Lo mismo ocurre con los descansos que se inician desde el widget o desde la notificación sin pasar por JS.

Ya pasaba con el boolean, pero con tres opciones y un botón «Probar» se nota más.
*Arreglo:* un método `guardarSonido({ sonido })` en el plugin (o que `probarSonido` también guarde) llamado desde `setSonido` cuando hay plugin, y volver a pedir `permisos()` después. Si el descanso está en curso no hace falta hacer nada más, porque `finalizar` ya lee el almacén al terminar (`DescansoControl.kt:276`).

### Gravedad baja

**B1. «Probar» puede decir que funcionó sin haber sonado, y la UI no lo usa.** `SonidoPrueba.kt:48`, `TemporizadorDescanso.vue:50-58`
`reproducir` devuelve `true` en cuanto se llama a `prepareAsync`. Un fallo asíncrono (`onError`) o un **volumen de alarma a 0** dan `true` y no suena nada. Además, el componente ignora el booleano. Con Tap y Alarma, la causa más probable de «no suena» es justo el volumen de alarma a 0.
*Arreglo:* comprobar `AudioManager.getStreamVolume(STREAM_ALARM o STREAM_NOTIFICATION)` y devolver `{ reproducido, volumenCero }`. La UI mostraría «El volumen de alarma está a cero» en `.tmp-aviso-texto`.

**B2. «Probar» no pide foco de audio.** `SonidoPrueba.kt:34-45`
Con música sonando, la prueba se mezcla sin bajar la música. El aviso real sí lo gestiona el sistema. Para 0,4–2,5 s es aceptable.
*Arreglo (opcional):* `AudioManager.requestAudioFocus(AudioFocusRequest(AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)…)` y `abandonAudioFocusRequest` dentro de `parar()`.

**B3. El botón «Probar» pierde el foco al deshabilitarse.** `TemporizadorDescanso.vue:106`
`:disabled="probando"` deshabilita el botón que tiene el foco. Con TalkBack o el teclado, el foco salta a `body`, y el cambio a «Sonando…» no se anuncia.
*Arreglo:* usar `aria-disabled="true"` (la guarda `if (probando.value) return` ya existe) y, si se quiere anunciar el estado, `aria-live="polite"` en el texto.

**B4. El bloqueo de la UI dura 1,5 s y el corte nativo 2,5 s.** `TemporizadorDescanso.vue:57`, `SonidoPrueba.kt:16`
Pulsar otra vez entre 1,5 y 2,5 s reinicia el sonido. No hay fuga, porque `reproducir` llama antes a `parar()`, pero el texto «Sonando…» desaparece mientras la alarma sigue sonando. El `setTimeout` tampoco se limpia al desmontar el componente (inocuo).
*Arreglo:* igualar a 2500 ms, o devolver la duración real desde el plugin.

**B5. No hay tests de la migración en `DescansoAlmacen.sonido()`.** `DescansoAlmacen.kt:131-139`
Los tests de `SonidoDescanso.resolver` cubren el mapeo. No cubren las ramas con SharedPreferences: clave antigua con otro tipo (`ClassCastException`), que `guardarSonido` borre `K_ALARMA` y que gane la clave nueva si existen las dos. El código parece correcto, pero no está probado.
*Arreglo:* un test con Robolectric, o extraer la lectura a una función pura `(String?, Any?) -> TipoSonido` y probarla.

### Detalles menores

- **N1.** `sonidoComoAlarmaLegado` (`native/descanso.ts:42`) solo se usa en los tests: es código muerto. Se puede borrar, o usar si se quiere enviar el boolean a un nativo antiguo, cosa que no pasa porque el bundle va dentro del APK.
- **N2.** El KDoc de `UsoAudio` (`SonidoDescanso.kt:17`) cita una clase `PlataformaSonido` que no existe. La traducción la hacen `DescansoNotificaciones.construirCanalFin` y `SonidoPrueba`.
- **N3.** La URI del Tap se construye igual en dos sitios (`DescansoNotificaciones.kt` en `construirCanalFin` y `SonidoPrueba.kt:25-30`). Conviene un único `fun uriSonido(ctx, origen)`.
- **N4.** Con el móvil bajado de versión (instalar la 11 encima de la 12 tras desinstalar), `K_ALARMA` ya no existe y se volvería a la alarma. Android no permite bajar de versión sin desinstalar, así que no aplica.

---

## Revisión de los puntos críticos

1. **¿Es válido `android.resource://paquete/raw/tap_fin` como sonido de canal con USAGE_ALARM y SONIFICATION?** Sí. `ContentResolver` acepta las dos formas, `android.resource://pkg/<id>` y `android.resource://pkg/<tipo>/<nombre>`. La forma por nombre es **mejor** para un canal: la URI queda guardada en el canal para siempre, y un id numérico de `R.raw` podría cambiar entre compilaciones, mientras que el nombre no. El sistema lee recursos `android.resource` de la propia app sin permisos de URI. USAGE_ALARM con CONTENT_TYPE_SONIFICATION es la misma combinación que ya usaba el canal de alarma, así que el comportamiento con silencio y No molestar será el mismo. La notificación además lleva `CATEGORY_ALARM` (`DescansoNotificaciones.kt:237`). No hay R8 ni `shrinkResources` (`app/build.gradle:44, 49`), así que nada puede eliminar el recurso por estar referenciado solo como texto.
2. **¿Pierden algo los usuarios con canales de la versión 11 o anterior?** No. `descanso_fin_alarma`, `descanso_fin_notif` y sus `_sin_vib` conservan id, nombre (la concatenación da exactamente los textos anteriores) y descripción, y hay un test de que los ids no cambian. `createNotificationChannels` sobre canales existentes solo actualiza nombre y descripción: los ajustes que el usuario haya cambiado (sonido, importancia) se mantienen. Los dos canales nuevos del Tap se crean siempre en `crearCanales` (el `_sin_vib` solo si hace falta). Quien no toca nada sigue con la alarma en JS (`sonidoDesdeAlmacen` trata como alarma cualquier valor distinto de '0', igual que antes con `!== '0'`) y en el almacén nativo.
3. **¿Funciona la migración en los dos sentidos?** En localStorage, `mypr_rest_timer_alarma` '0' pasa a notificación y '1', nada o cualquier otro valor pasa a alarma. Guardar escribe `mypr_rest_timer_sonido` y borra la clave antigua. Un valor desconocido en la clave nueva cae a la antigua y, si no hay, a la alarma. En el almacén nativo, `sonidoComoAlarma` (boolean) se lee con protección ante `ClassCastException`, `sonidoDescanso` (string) manda sobre él, y `guardarSonido` borra el antiguo. El plugin sigue aceptando `sonidoComoAlarma` además de `sonido`. Todo es correcto; solo falta el test nativo de B5 y el desfase de M3.
4. **¿Está bien el `MediaPlayer` de «Probar»?** El volumen es el correcto: `setAudioAttributes(USAGE_ALARM)` va por STREAM_ALARM y `USAGE_NOTIFICATION` por el de notificaciones. Se libera al terminar, en caso de error, en el corte de 2,5 s y antes de cada llamada nueva. Usa `applicationContext` y `prepareAsync`, así que no bloquea. Fallan dos cosas: la fuga en el `catch` (M1) y los dos hilos (M2). No hay foco de audio (B2) y el resultado no es fiable con el volumen a 0 (B1).
5. **¿Elige bien el canal el aviso de fin con la app cerrada?** Sí. `DescansoControl.kt:276` lee `DescansoAlmacen.sonido(ctx)` al finalizar (es el camino de la alarma programada y del receiver), y `mostrarFin` elige `canalPara(sonido, hápticaApagada)` y crea el `_sin_vib` si falta. No queda ningún uso de `sonidoComoAlarma` fuera de la lectura del legado. El único matiz es M3: se usa el sonido del último `iniciar`, no el último elegido en la UI.
6. **¿Es accesible el radiogroup?** Sí. Tiene `role=radiogroup` y `role=radio` con `aria-checked`, un solo tabulador (tabindex móvil), flechas circulares que mueven el foco y la selección, Espacio y Enter seleccionan (son botones), `aria-labelledby` y `aria-describedby` con una descripción que cambia según la opción, y altura mínima de `--touch-min` heredada de `.tmp-preset`. Solo falla B3 en el botón «Probar».
7. **¿Hay tests suficientes?** Para la lógica pura sí: Kotlin cubre resolver, legado, ids, uso de audio, unicidad y claves; TS cubre mapeo, migración en localStorage, teclas, `probarSonido` en web y nativo, y el payload de `iniciar`. Faltan el almacén nativo (B5) y `SonidoPrueba`, que necesitaría un test instrumentado y se puede dejar a la prueba manual.
8. **¿Entra el wav en el APK? ¿Tiene recorte?** Entra: `res/raw/tap_fin.wav` está en `app-debug.apk` con 37 088 bytes, **sin comprimir** (Stored), como corresponde a un wav. Es PCM mono de 16 bits a 44,1 kHz con 18 522 muestras (0,42 s). El pico es 29 163 / −28 888, es decir, **−1,01 dBFS**, sin ninguna muestra a ±32767, así que **no hay recorte**. Empieza en 0 y termina en 0 con un fundido de 4 ms. El ataque es instantáneo, que es lo que se busca en un «tap». El script normaliza tras sumar los dos taps, que coinciden en fase porque 0,12 s son 144 ciclos exactos de 1200 Hz, así que tampoco se puede recortar si se vuelve a generar.

## Orden recomendado de arreglos

1. M1 y M2 en `SonidoPrueba.kt`: son unas pocas líneas.
2. M3: método nativo para guardar el sonido al cambiarlo y refrescar los permisos. Si no, documentar en §10 que la prueba 6 exige iniciar antes un descanso con Tap.
3. B1 y B3 si se quiere avisar del volumen a cero y mejorar la accesibilidad de «Probar».
4. B5, B2, B4 y los detalles menores cuando se pueda.
