package com.eloirebollo.mypr

import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.widget.Toast

/** Fin del descanso (alarma) y botones de la notificación. Funciona con la app cerrada. */
class DescansoReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        Log.i("Descanso", "Receptor: ${intent.action}")
        if (intent.action == ACCION_WIDGET_CADUCA) {
            DescansoControl.caducarWidget(context.applicationContext)
            return
        }
        // Desde el widget (extra «origen») con el móvil bloqueado: según PERMITIR_HECHA_BLOQUEADO se ejecuta o se pide desbloquear
        val bloqueado = try {
            (context.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager).isDeviceLocked
        } catch (t: Throwable) {
            false
        }
        if (!OrigenAccion.permitir(intent.getStringExtra(OrigenAccion.EXTRA), bloqueado, PERMITIR_HECHA_BLOQUEADO)) {
            Log.i("Descanso", "Acción del widget ignorada: el móvil está bloqueado")
            Toast.makeText(context.applicationContext, OrigenAccion.AVISO_DESBLOQUEA, Toast.LENGTH_SHORT).show()
            WidgetEntreno.actualizar(context.applicationContext)
            return
        }
        when (intent.action) {
            ACCION_FIN -> DescansoControl.fin(context)
            ACCION_MAS15 -> DescansoControl.ajustar(context, EstadoDescanso.PASO_MS)
            ACCION_PAUSA -> DescansoControl.alternarPausa(context)
            ACCION_HECHA -> alHecha(context, intent)
            ACCION_CERRAR -> DescansoControl.cerrar(context, avisarAJs = true)
        }
    }

    /**
     * «Hecha»: guarda la orden y repinta ya. Si JS está vivo se programa un repintado diferido para cuando expire el plazo
     * de «Marcando…»: si JS no la ha confirmado para entonces, la notificación pasa a «se guardará al abrir MyPR».
     */
    private fun alHecha(context: Context, intent: Intent) {
        // La serie que se veía al pintar el botón va en la URI del intent (identidad del PendingIntent)
        val serieVista = intent.data?.lastPathSegment?.toLongOrNull()
        val avisada = DescansoControl.hecha(context.applicationContext, serieVista)
        if (!avisada) return
        // Sin goAsync: el receptor no se queda ocupado y no frena «+15 s», «Saltar» ni la alarma de fin. Si el proceso sigue vivo
        // (hay plugin al que avisar), el repintado diferido pasa «Marcando…» a «se guardará al abrir MyPR» si JS no confirmó.
        val app = context.applicationContext
        Handler(Looper.getMainLooper()).postDelayed({ DescansoControl.repintar(app) }, OrdenesHecha.PLAZO_JS_MS + 300L)
    }

    companion object {
        /**
         * Interruptor para el experimento del Pixel 7: false = HECHA, +15 s, Seguir y Saltar del WIDGET exigen el móvil desbloqueado
         * (como el «Hecha» de la notificación, que usa setAuthenticationRequired); true = se ejecutan aunque esté bloqueado.
         * La notificación no depende de esto. Cambiar la constante y recompilar.
         */
        const val PERMITIR_HECHA_BLOQUEADO = true
        const val ACCION_WIDGET_CADUCA = "com.eloirebollo.mypr.widget.CADUCA"
        const val ACCION_HECHA = "com.eloirebollo.mypr.descanso.HECHA"
        const val ACCION_FIN = "com.eloirebollo.mypr.descanso.FIN"
        const val ACCION_MAS15 = "com.eloirebollo.mypr.descanso.MAS15"
        const val ACCION_PAUSA = "com.eloirebollo.mypr.descanso.PAUSA"
        const val ACCION_CERRAR = "com.eloirebollo.mypr.descanso.CERRAR"
    }
}
