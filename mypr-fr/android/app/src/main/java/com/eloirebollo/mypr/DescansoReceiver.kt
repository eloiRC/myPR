package com.eloirebollo.mypr

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.util.Log

/** Fin del descanso (alarma) y botones de la notificación. Funciona con la app cerrada. */
class DescansoReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        Log.i("Descanso", "Receptor: ${intent.action}")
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
        // Sin goAsync: el receptor no se queda ocupado y no frena «+15 s», «Cerrar» ni la alarma de fin. Si el proceso sigue vivo
        // (hay plugin al que avisar), el repintado diferido pasa «Marcando…» a «se guardará al abrir MyPR» si JS no confirmó.
        val app = context.applicationContext
        Handler(Looper.getMainLooper()).postDelayed({ DescansoControl.repintar(app) }, OrdenesHecha.PLAZO_JS_MS + 300L)
    }

    companion object {
        const val ACCION_HECHA = "com.eloirebollo.mypr.descanso.HECHA"
        const val ACCION_FIN = "com.eloirebollo.mypr.descanso.FIN"
        const val ACCION_MAS15 = "com.eloirebollo.mypr.descanso.MAS15"
        const val ACCION_PAUSA = "com.eloirebollo.mypr.descanso.PAUSA"
        const val ACCION_CERRAR = "com.eloirebollo.mypr.descanso.CERRAR"
    }
}
