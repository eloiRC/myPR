package com.eloirebollo.mypr

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

/** Aviso local de que el entrenador IA ha terminado de responder (solo con la app en segundo plano). */
object NotificacionesCoach {
    private const val TAG = "Coach"
    const val CANAL = "coach_respuesta"
    private const val CANAL_MUDO = "coach_respuesta_sin_vib"
    const val ID = 4201

    /** Lo que se ve en la notificación se recorta: el texto completo está en el chat. */
    const val MAX_TEXTO = 180

    /** Lo único que se ve con el móvil bloqueado */
    const val TEXTO_PUBLICO = "El entrenador ha respondido"

    /** Ruta de la app a la que lleva el toque: el chat del entreno, o el perfil (entrevista) si no hay entreno. */
    fun ruta(entrenoId: Long?): String = if (entrenoId != null && entrenoId > 0) "/entreno/$entrenoId?chat=1" else "/user?chat=1"

    /** Esquema propio: Capacitor lo entrega a JS como `appUrlOpen`; el intent es explícito, no hace falta filtro en el manifiesto. */
    fun uri(entrenoId: Long?): Uri = Uri.parse("mypr://app" + ruta(entrenoId))

    fun recortar(texto: String?): String {
        val plano = (texto ?: "").replace(Regex("\\s+"), " ").trim()
        if (plano.isEmpty()) return "Respuesta lista"
        return if (plano.length <= MAX_TEXTO) plano else plano.take(MAX_TEXTO).replace(Regex("\\s+\\S*$"), "") + "…"
    }

    private fun crearCanales(ctx: Context) {
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        // Sin sonido por defecto (importancia media): el usuario puede activarlo en los ajustes del canal
        val con = NotificationChannel(CANAL, "Respuesta del entrenador", NotificationManager.IMPORTANCE_DEFAULT).apply {
            description = "Avisa cuando el entrenador IA termina de responder con la app en segundo plano"
            setSound(null, null)
            enableVibration(true)
            vibrationPattern = PatronesHaptico.COACH_TIEMPOS.toLongArray()
            lockscreenVisibility = NotificationCompat.VISIBILITY_PRIVATE
        }
        nm.createNotificationChannel(con)
    }

    private fun crearCanalMudo(ctx: Context) {
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (nm.getNotificationChannel(CANAL_MUDO) != null) return
        val c = NotificationChannel(CANAL_MUDO, "Respuesta del entrenador (sin vibración)", NotificationManager.IMPORTANCE_DEFAULT).apply {
            description = "Se usa cuando la vibración de la app está desactivada"
            setSound(null, null)
            enableVibration(false)
            lockscreenVisibility = NotificationCompat.VISIBILITY_PRIVATE
        }
        nm.createNotificationChannel(c)
    }

    fun mostrar(ctx: Context, titulo: String?, texto: String?, entrenoId: Long?): Boolean {
        if (!DescansoNotificaciones.puedeNotificar(ctx)) {
            Log.w(TAG, "Sin permiso de notificaciones: no se avisa de la respuesta")
            return false
        }
        val vibrar = HapticoAlmacen.intensidad(ctx) != Intensidad.APAGADO
        crearCanales(ctx)
        if (!vibrar) crearCanalMudo(ctx)
        // Intent explícito a la actividad con la URL de la ruta: Capacitor la entrega como appUrlOpen (en frío, vía getLaunchUrl)
        val i = Intent(Intent.ACTION_VIEW, uri(entrenoId), ctx, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_NEW_TASK)
        val toque = PendingIntent.getActivity(ctx, 11, i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val cuerpo = recortar(texto)
        val n = NotificationCompat.Builder(ctx, if (vibrar) CANAL else CANAL_MUDO)
            .setSmallIcon(R.drawable.ic_stat_descanso)
            .setContentTitle(if (titulo.isNullOrBlank()) "Entrenador" else titulo)
            .setContentText(cuerpo)
            .setStyle(NotificationCompat.BigTextStyle().bigText(cuerpo))
            // El texto puede hablar de lesiones o peso: en la pantalla de bloqueo solo se ve un aviso genérico
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPublicVersion(
                NotificationCompat.Builder(ctx, if (vibrar) CANAL else CANAL_MUDO)
                    .setSmallIcon(R.drawable.ic_stat_descanso)
                    .setContentTitle(TEXTO_PUBLICO)
                    .build(),
            )
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setAutoCancel(true)
            .setContentIntent(toque)
            .setTimeoutAfter(60 * 60_000L)
            .build()
        return try {
            NotificationManagerCompat.from(ctx).notify(ID, n)
            true
        } catch (e: SecurityException) {
            Log.w(TAG, "Notificación rechazada por el sistema", e)
            false
        }
    }

    fun quitar(ctx: Context) {
        NotificationManagerCompat.from(ctx).cancel(ID)
    }
}
