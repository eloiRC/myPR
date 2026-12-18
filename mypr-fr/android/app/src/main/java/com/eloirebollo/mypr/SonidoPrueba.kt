package com.eloirebollo.mypr

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.os.Handler
import android.os.Looper
import android.util.Log

/** Resultado de «Probar»: si se pidió la reproducción y si el volumen del canal de audio usado está a cero (no se oirá). */
data class ResultadoPrueba(val reproducido: Boolean, val volumenCero: Boolean)

/** «Probar» del ajuste de sonido: suena el mismo sonido y por el mismo volumen (alarma o notificaciones) que el aviso de fin. */
object SonidoPrueba {
    private const val TAG = "Descanso"
    /** El tono de alarma del sistema es largo: se corta. La interfaz espera lo mismo (DURACION_PRUEBA_MS en TemporizadorDescanso.vue). */
    const val MAX_MS = 2_500L

    private val hilo = Handler(Looper.getMainLooper())
    private var reproductor: MediaPlayer? = null
    private var foco: AudioFocusRequest? = null
    private var audio: AudioManager? = null
    private val cortar = Runnable { parar() }

    /**
     * Todo el estado se toca solo bajo este cerrojo: el plugin llama desde su hilo, los callbacks del MediaPlayer
     * llegan a ese hilo o al principal y el corte por tiempo se ejecuta en el principal.
     */
    @Synchronized
    fun reproducir(ctx: Context, sonido: TipoSonido): ResultadoPrueba {
        val canal = SonidoDescanso.canal(sonido, sinVibracion = false)
        val app = ctx.applicationContext
        val am = app.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val flujo = if (canal.uso == UsoAudio.ALARMA) AudioManager.STREAM_ALARM else AudioManager.STREAM_NOTIFICATION
        val volumenCero = try { am.getStreamVolume(flujo) == 0 } catch (t: Throwable) { false }
        parar()
        val mp = MediaPlayer()
        reproductor = mp // desde ya: si algo falla, parar() lo libera
        return try {
            val atributos = AudioAttributes.Builder()
                .setUsage(if (canal.uso == UsoAudio.ALARMA) AudioAttributes.USAGE_ALARM else AudioAttributes.USAGE_NOTIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
            mp.setAudioAttributes(atributos)
            mp.setDataSource(app, DescansoNotificaciones.uriSonido(app, canal.origen))
            mp.setOnCompletionListener { parar() }
            mp.setOnErrorListener { _, _, _ -> parar(); true }
            mp.setOnPreparedListener { it.start() }
            // Foco transitorio: la música baja mientras suena la prueba
            val f = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK).setAudioAttributes(atributos).build()
            try { am.requestAudioFocus(f); foco = f; audio = am } catch (t: Throwable) { Log.w(TAG, "Sin foco de audio para la prueba", t) }
            mp.prepareAsync()
            hilo.postDelayed(cortar, MAX_MS)
            ResultadoPrueba(true, volumenCero)
        } catch (t: Throwable) {
            Log.w(TAG, "No se pudo reproducir el sonido de prueba", t)
            parar()
            ResultadoPrueba(false, volumenCero)
        }
    }

    @Synchronized
    private fun parar() {
        hilo.removeCallbacks(cortar)
        val mp = reproductor
        reproductor = null
        if (mp != null) {
            try { mp.stop() } catch (_: Throwable) { /* aún sin preparar */ }
            try { mp.release() } catch (_: Throwable) { }
        }
        val f = foco
        foco = null
        if (f != null) try { audio?.abandonAudioFocusRequest(f) } catch (_: Throwable) { }
        audio = null
    }
}
