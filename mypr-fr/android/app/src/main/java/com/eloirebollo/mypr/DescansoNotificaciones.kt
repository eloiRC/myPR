package com.eloirebollo.mypr

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import android.provider.Settings
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat

/** Canales y notificaciones del descanso. */
object DescansoNotificaciones {
    private const val TAG = "Descanso"

    const val CANAL_EN_CURSO = "descanso_en_curso"
    // Los ajustes de un canal no se pueden cambiar tras crearlo: dos canales de fin, uno por tipo de sonido
    const val CANAL_FIN_ALARMA = "descanso_fin_alarma"
    const val CANAL_FIN_NOTIF = "descanso_fin_notif"

    const val ID_EN_CURSO = 4101
    const val ID_FIN = 4102
    const val ID_COMPLETADO = 4103

    // Sufijo de los canales de fin sin vibración (intensidad «apagado»): un canal no puede cambiar de vibración tras crearse,
    // así que se crean solo cuando hacen falta y el usuario no los ve mientras no apague la háptica
    private const val SUFIJO_MUDO = "_sin_vib"

    // Misma cadencia que el patrón háptico finDescanso (una sola fuente: PatronesHaptico)
    private val VIBRACION_FIN = PatronesHaptico.FIN_DESCANSO_TIEMPOS.toLongArray()

    fun crearCanales(ctx: Context) {
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

        val enCurso = NotificationChannel(CANAL_EN_CURSO, "Descanso en curso", NotificationManager.IMPORTANCE_LOW).apply {
            description = "Cuenta atrás del descanso entre series"
            setSound(null, null)
            enableVibration(false)
            setShowBadge(false)
            lockscreenVisibility = androidx.core.app.NotificationCompat.VISIBILITY_PRIVATE
        }

        val finAlarma = NotificationChannel(CANAL_FIN_ALARMA, "Fin del descanso (como alarma)", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "Suena aunque el móvil esté en silencio"
            setSound(
                Settings.System.DEFAULT_ALARM_ALERT_URI ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION),
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build(),
            )
            enableVibration(true)
            vibrationPattern = VIBRACION_FIN
            lockscreenVisibility = androidx.core.app.NotificationCompat.VISIBILITY_PUBLIC
        }

        val finNotif = NotificationChannel(CANAL_FIN_NOTIF, "Fin del descanso (como notificación)", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "Respeta el modo silencio del móvil"
            setSound(
                RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION),
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build(),
            )
            enableVibration(true)
            vibrationPattern = VIBRACION_FIN
            lockscreenVisibility = androidx.core.app.NotificationCompat.VISIBILITY_PUBLIC
        }

        nm.createNotificationChannels(listOf(enCurso, finAlarma, finNotif))
    }

    /** Variante sin vibración de un canal de fin (se crea la primera vez que se necesita). */
    private fun crearCanalFinMudo(nm: NotificationManager, comoAlarma: Boolean) {
        val base = if (comoAlarma) CANAL_FIN_ALARMA else CANAL_FIN_NOTIF
        if (nm.getNotificationChannel(base + SUFIJO_MUDO) != null) return
        val c = NotificationChannel(
            base + SUFIJO_MUDO,
            if (comoAlarma) "Fin del descanso (como alarma, sin vibración)" else "Fin del descanso (como notificación, sin vibración)",
            NotificationManager.IMPORTANCE_HIGH,
        ).apply {
            description = "Se usa cuando la vibración de la app está desactivada"
            setSound(
                if (comoAlarma) (Settings.System.DEFAULT_ALARM_ALERT_URI ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION))
                else RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION),
                AudioAttributes.Builder()
                    .setUsage(if (comoAlarma) AudioAttributes.USAGE_ALARM else AudioAttributes.USAGE_NOTIFICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build(),
            )
            enableVibration(false)
            lockscreenVisibility = androidx.core.app.NotificationCompat.VISIBILITY_PUBLIC
        }
        nm.createNotificationChannel(c)
    }

    /** Canal de fin que toca según el sonido elegido y la intensidad háptica (apagado = sin vibración). */
    private fun idCanalFin(ctx: Context, comoAlarma: Boolean): String {
        val base = if (comoAlarma) CANAL_FIN_ALARMA else CANAL_FIN_NOTIF
        return if (HapticoAlmacen.intensidad(ctx) == Intensidad.APAGADO) base + SUFIJO_MUDO else base
    }

    /** POST_NOTIFICATIONS (Android 13+) concedido y notificaciones no bloqueadas. */
    fun puedeNotificar(ctx: Context): Boolean {
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return false
        return NotificationManagerCompat.from(ctx).areNotificationsEnabled()
    }

    /** El canal del aviso de fin (según el sonido elegido) no está silenciado por el usuario. */
    fun canalFinActivo(ctx: Context, comoAlarma: Boolean): Boolean {
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val canal = nm.getNotificationChannel(idCanalFin(ctx, comoAlarma)) ?: return true
        return canal.importance != NotificationManager.IMPORTANCE_NONE
    }

    private fun abrirApp(ctx: Context): PendingIntent {
        val i = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)
            ?: Intent(ctx, MainActivity::class.java)
        i.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_NEW_TASK)
        return PendingIntent.getActivity(ctx, 10, i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    private fun accion(ctx: Context, accion: String, codigo: Int, datos: android.net.Uri? = null): PendingIntent {
        val i = Intent(ctx, DescansoReceiver::class.java).setAction(accion)
        if (datos != null) i.data = datos // la URI forma parte de la identidad del PendingIntent: un botón por serie
        return PendingIntent.getBroadcast(ctx, codigo, i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    private fun notificar(ctx: Context, id: Int, n: android.app.Notification) {
        if (!puedeNotificar(ctx)) {
            Log.w(TAG, "Sin permiso de notificaciones: no se muestra la notificación $id (la alarma sigue programada)")
            return
        }
        try {
            NotificationManagerCompat.from(ctx).notify(id, n)
        } catch (e: SecurityException) {
            Log.w(TAG, "Notificación rechazada por el sistema", e)
        }
    }

    /**
     * Notificación en curso: cronómetro en cuenta atrás (lo dibuja SystemUI, sin servicio) o «En pausa».
     * Con una serie próxima conocida lleva «Hecha» (primera acción), «+15 s» (o «Seguir» en pausa) y «Cerrar».
     *
     * Privacidad: VISIBILITY_PRIVATE + publicVersion. Con el móvil bloqueado solo se ve «Descanso» y el cronómetro,
     * sin ejercicio ni pesos y sin acciones (la versión pública no las lleva) SOLO si el usuario eligió «Ocultar contenido
     * sensible» en los ajustes del sistema; con «Mostrar todo el contenido» el sistema enseña la notificación completa.
     * En Android 12+ «Hecha» exige desbloquear (setAuthenticationRequired); en Android 8-11 no existe y se puede tocar
     * con la pantalla bloqueada (documentado en docs/APK-pruebas-P6.md).
     */
    fun mostrarEnCurso(
        ctx: Context, e: EstadoDescanso, ejercicio: String?, siguiente: String?,
        proxima: ProximaSerie? = null, orden: EstadoOrden = EstadoOrden.NINGUNA, ahora: Long = System.currentTimeMillis(),
    ) {
        crearCanales(ctx)
        val v = TextosDescanso.vistaEnCurso(e, ejercicio, siguiente, proxima, orden, ahora)
        val b = NotificationCompat.Builder(ctx, CANAL_EN_CURSO)
            .setSmallIcon(R.drawable.ic_stat_descanso)
            .setContentTitle(v.titulo)
            .setContentText(v.texto)
            .setStyle(NotificationCompat.BigTextStyle().bigText(v.grande))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setContentIntent(abrirApp(ctx))

        // Aviso público (pantalla de bloqueo): «Descanso · mm:ss», sin datos del entreno
        val publico = NotificationCompat.Builder(ctx, CANAL_EN_CURSO)
            .setSmallIcon(R.drawable.ic_stat_descanso)
            .setContentTitle(TextosDescanso.TITULO_PUBLICO)
            .setOngoing(true)
            .setSilent(true)
        TextosDescanso.textoPublico(e, ahora)?.let { publico.setContentText(it) }

        if (v.conHecha && proxima != null) {
            // Acción 1: «Hecha» (TalkBack lee el título de la acción junto al de la notificación, que ya nombra el ejercicio)
            b.addAction(accionHecha(ctx, proxima))
        }
        if (e.enPausa) {
            b.setShowWhen(false)
                .setTimeoutAfter(EstadoDescanso.TIMEOUT_PAUSA_MS)
                .addAction(0, "Seguir", accion(ctx, DescansoReceiver.ACCION_PAUSA, 2))
            publico.setShowWhen(false)
        } else {
            val fin = e.finMs ?: ahora
            b.setUsesChronometer(true)
                .setChronometerCountDown(true)
                .setShowWhen(true)
                .setWhen(fin)
                .setTimeoutAfter(EstadoDescanso.timeoutEnCursoMs(e.restanteMs(ahora)))
                .addAction(0, "+15 s", accion(ctx, DescansoReceiver.ACCION_MAS15, 1))
            // Sin «Hecha» (descanso manual, «Marcando…») sigue habiendo «Pausa» (máx. 3 acciones)
            if (!v.conHecha) b.addAction(0, "Pausa", accion(ctx, DescansoReceiver.ACCION_PAUSA, 2))
            publico.setUsesChronometer(true).setChronometerCountDown(true).setShowWhen(true).setWhen(fin)
            // Android 16 (API 36): Live Update, el cronómetro sale como chip en la barra de estado.
            // Requiere POST_PROMOTED_NOTIFICATIONS, estilo estándar, sin vista propia y sin colorized.
            if (Build.VERSION.SDK_INT >= 36) {
                try {
                    b.setRequestPromotedOngoing(true)
                } catch (t: Throwable) {
                    Log.w(TAG, "Live Updates no disponible", t)
                }
            }
        }
        b.addAction(0, "Cerrar", accion(ctx, DescansoReceiver.ACCION_CERRAR, 3))
        b.setPublicVersion(publico.build())
        notificar(ctx, ID_EN_CURSO, b.build())
    }

    /** «Hecha»: pide desbloqueo del dispositivo (API 31+) antes de enviar la orden. */
    private fun accionHecha(ctx: Context, p: ProximaSerie): NotificationCompat.Action {
        // Va ligada a la serie visible (en la URI): el receptor ignora el toque si la próxima ya es otra
        val datos = android.net.Uri.parse("mypr://hecha/${p.serieId}")
        val a = NotificationCompat.Action.Builder(0, "Hecha", accion(ctx, DescansoReceiver.ACCION_HECHA, 4, datos))
        if (Build.VERSION.SDK_INT >= 31) a.setAuthenticationRequired(true)
        return a.build()
    }

    /** Aviso breve al terminar la última serie desde la notificación (no es en curso: se cierra solo). */
    fun mostrarCompletado(ctx: Context) {
        crearCanales(ctx)
        val publico = NotificationCompat.Builder(ctx, CANAL_EN_CURSO)
            .setSmallIcon(R.drawable.ic_stat_descanso)
            .setContentTitle("MyPR")
            .build()
        val n = NotificationCompat.Builder(ctx, CANAL_EN_CURSO)
            .setSmallIcon(R.drawable.ic_stat_descanso)
            .setContentTitle(TextosDescanso.COMPLETADO_TITULO)
            .setContentText(TextosDescanso.COMPLETADO_TEXTO)
            .setSilent(true)
            .setAutoCancel(true)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPublicVersion(publico)
            .setContentIntent(abrirApp(ctx))
            .setTimeoutAfter(60_000L)
            .build()
        notificar(ctx, ID_COMPLETADO, n)
    }

    fun mostrarFin(ctx: Context, comoAlarma: Boolean, ejercicio: String? = null, siguiente: String? = null) {
        crearCanales(ctx)
        val textoFin = "¡A por la siguiente serie!" + (if (siguiente.isNullOrBlank()) "" else " · $siguiente")
        val vibrar = HapticoAlmacen.intensidad(ctx) != Intensidad.APAGADO
        if (!vibrar) crearCanalFinMudo(ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager, comoAlarma)
        val b = NotificationCompat.Builder(ctx, idCanalFin(ctx, comoAlarma))
            .setSmallIcon(R.drawable.ic_stat_descanso)
            .setContentTitle(if (ejercicio.isNullOrBlank()) "Descanso terminado" else "Descanso terminado · $ejercicio")
            .setContentText(textoFin)
            .setStyle(NotificationCompat.BigTextStyle().bigText(textoFin))
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .setContentIntent(abrirApp(ctx))
            .setTimeoutAfter(5 * 60_000L)
        // La vibración la manda el canal (minSdk 26), con la misma cadencia que el patrón finDescanso
        notificar(ctx, ID_FIN, b.build())
    }

    fun quitarEnCurso(ctx: Context) {
        NotificationManagerCompat.from(ctx).cancel(ID_EN_CURSO)
    }

    fun quitarCompletado(ctx: Context) {
        NotificationManagerCompat.from(ctx).cancel(ID_COMPLETADO)
    }

    fun quitarFin(ctx: Context) {
        NotificationManagerCompat.from(ctx).cancel(ID_FIN)
    }
}
