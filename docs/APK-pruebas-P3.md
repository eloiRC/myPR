# Pruebas manuales del temporizador nativo (P3) en el Pixel 7

Qué se prueba: notificación con cuenta atrás en vivo (la dibuja SystemUI, sin servicio), alarma exacta de fin, botones «+15 s / Pausa / Cerrar» y reflejo en la app. APK: `mypr-fr/android/app/build/outputs/apk/debug/app-debug.apk` (`appVersionCode` 2). Compilar según `docs/APK-build.md`.

`adb` en `%LOCALAPPDATA%\Android\Sdk\platform-tools`. Paquete: `com.eloirebollo.mypr`.

## 0. Instalar y permisos

```bash
adb install -r mypr-fr/android/app/build/outputs/apk/debug/app-debug.apk
adb shell pm grant com.eloirebollo.mypr android.permission.POST_NOTIFICATIONS   # opcional: si no, el aviso sale al iniciar el primer descanso
adb shell dumpsys package com.eloirebollo.mypr | grep -E "USE_EXACT_ALARM|POST_NOTIFICATIONS|POST_PROMOTED|VIBRATE"
adb shell cmd appops get com.eloirebollo.mypr SCHEDULE_EXACT_ALARM
```
Esperado: `USE_EXACT_ALARM` concedido al instalar. Para probar la petición de permiso: `adb shell pm revoke com.eloirebollo.mypr android.permission.POST_NOTIFICATIONS`, abrir la app y empezar un descanso: debe aparecer el diálogo del sistema **en ese momento** (no al abrir la app). Si se deniega, el temporizador de la app sigue funcionando y en logcat sale `Notificaciones denegadas`.

Activar el temporizador en Perfil > Temporizador de descanso (y, solo en el APK, el interruptor «Aviso de fin como alarma», activado por defecto).

## 1. Cuenta atrás en la notificación y pantalla de bloqueo

1. En un entreno, marcar una serie como hecha (el descanso arranca solo).
2. Bajar la barra: notificación «Descanso · {ejercicio}», texto «Serie N · 82,5 kg × 8 reps» (la serie siguiente) y el reloj contando hacia atrás. Tres botones: **+15 s**, **Pausa**, **Cerrar**.
3. Apagar la pantalla y encenderla sin desbloquear: en la **pantalla de bloqueo** debe verse la notificación completa (título, serie siguiente y cuenta atrás) y los tres botones deben funcionar sin desbloquear (el sistema puede pedir desbloqueo si el usuario lo configuró en «Notificaciones sensibles»; no hay `setAuthenticationRequired`).
4. Android 16: el cronómetro debe aparecer además como chip en la barra de estado (Live Update). Se puede desactivar en Ajustes > Notificaciones > Live Updates; `Capacitor.Plugins.Descanso.permisos()` devuelve `liveUpdates`.
5. En la notificación: `adb shell dumpsys notification --noredact | grep -A60 "pkg=com.eloirebollo.mypr"`. Buscar `channel=descanso_en_curso`, `vis=PUBLIC`, `android.chronometerCountDown=true`, `when=` (hora de fin), `timeout=` (duración + 30 s), `actions=3`, `android.title`, `android.text` y `android.bigText`.

## 2. Alarma de fin (±2 s)

1. Empezar un descanso corto (15 s en Perfil), bloquear el móvil y dejarlo.
2. Al llegar a 0: la notificación de cuenta atrás desaparece y aparece «Descanso terminado · {ejercicio}» con «¡A por la siguiente serie! · Serie N · …», con sonido de alarma y vibración. Cronometrar contra un reloj: error esperado menor de 2 s.
3. `adb shell dumpsys alarm | grep -B1 -A4 mypr` durante el descanso: debe verse `ELAPSED_WAKEUP`, tag `…descanso.FIN` y `exactAllowReason=permission`. Tras pausar o cerrar debe desaparecer (solo quedan líneas `alarm_cancelled` del historial).
4. Canales: `adb shell dumpsys notification --noredact | grep -E "descanso_"`. Esperado `descanso_en_curso` (importancia 2), `descanso_fin_alarma` y `descanso_fin_notif` (importancia 4).
5. Interruptor de alarma: con el móvil en **silencio**, `descanso_fin_alarma` debe sonar y `descanso_fin_notif` no. (El interruptor aplica al siguiente descanso; el canal puede ajustarse a mano en Ajustes > Notificaciones > MyPR.)

## 3. +15 s, pausa y cierre desde la notificación

1. Con la app abierta, pulsar **+15 s** en la notificación: el temporizador de la app debe pasar a +15 s al instante (evento `cambio`).
2. Con la app en segundo plano o la pantalla apagada, pulsar **+15 s**, luego **Pausa**: la notificación pasa a «En pausa · m:ss» (estática) y la alarma se cancela. Abrir la app: debe mostrar el descanso pausado con el mismo tiempo. **Seguir** reanuda y reprograma la alarma.
3. **Cerrar**: desaparece todo y, al volver a la app, el temporizador está cerrado.
4. Repetir con la app quitada de recientes (deslizar hacia arriba): los botones y la alarma siguen funcionando (los gestiona el sistema; el proceso se recrea solo para el receptor). Al abrir la app, `estado()` se lee y se refleja.

## 4. Doze y proceso muerto

```bash
# durante un descanso de 60 s, con el móvil desenchufado o simulando:
adb shell dumpsys deviceidle force-idle        # fuerza el modo Doze profundo
adb shell dumpsys deviceidle get deep           # debe decir IDLE
# esperar al fin: la alarma exacta (AllowWhileIdle) debe sonar; anotar el retraso
adb shell dumpsys deviceidle unforce
adb shell am kill com.eloirebollo.mypr          # mata el proceso en segundo plano: notificación y alarma siguen
adb shell am force-stop com.eloirebollo.mypr    # esto SÍ las cancela (límite de Android, no se puede evitar)
```
Si en Doze el retraso supera unos segundos de forma repetida, el plan prevé pasar a `setAlarmClock()` (icono de alarma en la barra de estado).

## 5. Qué mirar y qué es un fallo

- App en primer plano al terminar: suena **solo** el aviso nativo; la app no debe pitar ni vibrar aparte (doble sonido = fallo). La tarjeta muestra «A por la siguiente» unos 4 s y se cierra, retirando también el aviso de fin.
- Reiniciar el descanso (marcar otra serie) mientras hay uno en marcha: sustituye la notificación y la alarma; no debe sonar la del anterior.
- Sin permiso de notificaciones: no hay notificación, la app sigue con su temporizador y en `adb logcat -s Descanso` aparece el aviso.
- Logs: `adb logcat -s Descanso Capacitor`.
- Web (navegador): sin cambios; pita y vibra como antes.

## Estado de verificación (P3)

Verificado en emulador (AVD Pixel_3a_API_34): instalación, notificación en curso con cuenta atrás, título/serie siguiente/BigText, alarma exacta programada (`exactAllowReason=permission`), aviso de fin en el canal de alarma, pausa («En pausa · 1:10», alarma cancelada), cierre y `estado()`. **No verificado**: Pixel 7 real (sonido y vibración, pantalla de bloqueo, chip de Live Updates en Android 16, Doze con `force-idle`, botones desde la notificación). Esos puntos son los de las secciones 1 a 4.
