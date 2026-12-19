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
import android.net.Uri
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
    // Los ajustes de un canal no se pueden cambiar tras crearlo: un canal de fin por tipo de sonido (ids y nombres en SonidoDescanso)

    const val ID_EN_CURSO = 4101
    const val ID_FIN = 4102
    const val ID_COMPLETADO = 4103

    // Los canales sin vibración (intensidad «apagado») se crean solo cuando hacen falta: un canal no puede cambiar de vibración
    // tras crearse y el usuario no los ve mientras no apague la háptica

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

        nm.createNotificationChannels(
            listOf(enCurso) + TipoSonido.entries.map { construirCanalFin(ctx, SonidoDescanso.canal(it, sinVibracion = false)) },
        )
    }

    /** URI del sonido de cada origen: única fuente para los canales y para «Probar». Por nombre, no por id numérico (queda guardada en el canal). */
    fun uriSonido(ctx: Context, origen: OrigenSonido): Uri = when (origen) {
        OrigenSonido.ALARMA_SISTEMA ->
            Settings.System.DEFAULT_ALARM_ALERT_URI ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
        OrigenSonido.NOTIFICACION_SISTEMA -> RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
        OrigenSonido.RECURSO_TAP -> Uri.parse("android.resource://${ctx.packageName}/raw/${SonidoDescanso.RECURSO_TAP}")
    }

    /** Canal de fin a partir de su especificación pura (SonidoDescanso.canal). */
    private fun construirCanalFin(ctx: Context, c: CanalFin): NotificationChannel {
        val sonido = uriSonido(ctx, c.origen)
        return NotificationChannel(c.id, c.nombre, NotificationManager.IMPORTANCE_HIGH).apply {
            description = c.descripcion
            setSound(
                sonido,
                AudioAttributes.Builder()
                    .setUsage(if (c.uso == UsoAudio.ALARMA) AudioAttributes.USAGE_ALARM else AudioAttributes.USAGE_NOTIFICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build(),
            )
            enableVibration(c.vibra)
            if (c.vibra) vibrationPattern = VIBRACION_FIN
            lockscreenVisibility = androidx.core.app.NotificationCompat.VISIBILITY_PUBLIC
        }
    }

    /** Variante sin vibración de un canal de fin (se crea la primera vez que se necesita). */
    private fun crearCanalFinMudo(ctx: Context, nm: NotificationManager, sonido: TipoSonido) {
        val c = SonidoDescanso.canal(sonido, sinVibracion = true)
        if (nm.getNotificationChannel(c.id) != null) return
        nm.createNotificationChannel(construirCanalFin(ctx, c))
    }

    /** Canal de fin que toca según el sonido elegido y la intensidad háptica (apagado = sin vibración). */
    private fun idCanalFin(ctx: Context, sonido: TipoSonido): String =
        SonidoDescanso.canalPara(sonido, HapticoAlmacen.intensidad(ctx) == Intensidad.APAGADO).id

    /** POST_NOTIFICATIONS (Android 13+) concedido y notificaciones no bloqueadas. */
    fun puedeNotificar(ctx: Context): Boolean {
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return false
        return NotificationManagerCompat.from(ctx).areNotificationsEnabled()
    }

    /** El canal del aviso de fin (según el sonido elegido) no está silenciado por el usuario. */
    fun canalFinActivo(ctx: Context, sonido: TipoSonido): Boolean {
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val canal = nm.getNotificationChannel(idCanalFin(ctx, sonido)) ?: return true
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
     * Con una serie próxima conocida lleva «Hecha» (primera acción), «+15 s» (o «Seguir» en pausa) y «Saltar» (salta el descanso: cierra todo sin aviso de fin).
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
        b.addAction(0, TextosDescanso.ACCION_SALTAR, accion(ctx, DescansoReceiver.ACCION_CERRAR, 3))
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

    fun mostrarFin(ctx: Context, sonido: TipoSonido, ejercicio: String? = null, siguiente: String? = null, proxima: ProximaSerie? = null) {
        crearCanales(ctx)
        val (tituloFin, textoFin) = TextosDescanso.vistaFin(ejercicio, siguiente, proxima, WidgetAjustes.ocultarPesos(ctx))
        val vibrar = HapticoAlmacen.intensidad(ctx) != Intensidad.APAGADO
        if (!vibrar) crearCanalFinMudo(ctx, ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager, sonido)
        val b = NotificationCompat.Builder(ctx, idCanalFin(ctx, sonido))
            .setSmallIcon(R.drawable.ic_stat_descanso)
            .setContentTitle(tituloFin)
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
