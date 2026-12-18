package com.eloirebollo.mypr

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log

/** Fin del descanso (alarma) y botones de la notificación. Funciona con la app cerrada. */
class DescansoReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        Log.i("Descanso", "Receptor: ${intent.action}")
        when (intent.action) {
            ACCION_FIN -> DescansoControl.fin(context)
            ACCION_MAS15 -> DescansoControl.ajustar(context, EstadoDescanso.PASO_MS)
            ACCION_PAUSA -> DescansoControl.alternarPausa(context)
            ACCION_CERRAR -> DescansoControl.cerrar(context, avisarAJs = true)
        }
    }

    companion object {
        const val ACCION_FIN = "com.eloirebollo.mypr.descanso.FIN"
        const val ACCION_MAS15 = "com.eloirebollo.mypr.descanso.MAS15"
        const val ACCION_PAUSA = "com.eloirebollo.mypr.descanso.PAUSA"
        const val ACCION_CERRAR = "com.eloirebollo.mypr.descanso.CERRAR"
    }
}
