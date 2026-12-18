package com.eloirebollo.mypr

import android.content.Context
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Log

/** «Probar» del ajuste de sonido: suena el mismo sonido y por el mismo volumen (alarma o notificaciones) que el aviso de fin. */
object SonidoPrueba {
    private const val TAG = "Descanso"
    private const val MAX_MS = 2_500L // el tono de alarma del sistema es largo: se corta

    private val hilo = Handler(Looper.getMainLooper())
    private var reproductor: MediaPlayer? = null
    private val cortar = Runnable { parar() }

    /** true si el sistema aceptó reproducirlo. */
    fun reproducir(ctx: Context, sonido: TipoSonido): Boolean {
        val canal = SonidoDescanso.canal(sonido, sinVibracion = false)
        val uri: Uri = when (canal.origen) {
            OrigenSonido.ALARMA_SISTEMA ->
                Settings.System.DEFAULT_ALARM_ALERT_URI ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
            OrigenSonido.NOTIFICACION_SISTEMA -> RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
            OrigenSonido.RECURSO_TAP -> Uri.parse("android.resource://${ctx.packageName}/raw/${SonidoDescanso.RECURSO_TAP}")
        }
        val app = ctx.applicationContext
        return try {
            parar()
            val mp = MediaPlayer()
            mp.setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(if (canal.uso == UsoAudio.ALARMA) AudioAttributes.USAGE_ALARM else AudioAttributes.USAGE_NOTIFICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build(),
            )
            mp.setDataSource(app, uri)
            mp.setOnCompletionListener { parar() }
            mp.setOnErrorListener { _, _, _ -> parar(); true }
            mp.setOnPreparedListener { it.start() }
            mp.prepareAsync()
            reproductor = mp
            hilo.postDelayed(cortar, MAX_MS)
            true
        } catch (t: Throwable) {
            Log.w(TAG, "No se pudo reproducir el sonido de prueba", t)
            parar()
            false
        }
    }

    private fun parar() {
        hilo.removeCallbacks(cortar)
        val mp = reproductor ?: return
        reproductor = null
        try { mp.stop() } catch (_: Throwable) { /* aún sin preparar */ }
        try { mp.release() } catch (_: Throwable) { }
    }
}
