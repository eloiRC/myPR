package com.eloirebollo.mypr

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.SystemClock
import android.util.Log

/** Alarma de fin del descanso: ELAPSED_REALTIME_WAKEUP, inmune a cambios de hora. */
object DescansoAlarma {
    private const val TAG = "Descanso"

    private fun intentFin(ctx: Context): PendingIntent {
        val i = Intent(ctx, DescansoReceiver::class.java).setAction(DescansoReceiver.ACCION_FIN)
        return PendingIntent.getBroadcast(ctx, 0, i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    fun programar(ctx: Context, finMs: Long) {
        val am = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val disparo = EstadoDescanso.disparoElapsed(finMs, System.currentTimeMillis(), SystemClock.elapsedRealtime())
        val pi = intentFin(ctx)
        try {
            val exacta = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms()
            if (exacta) {
                am.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, disparo, pi)
            } else {
                Log.w(TAG, "Sin permiso de alarma exacta: se usa una alarma inexacta")
                am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, disparo, pi)
            }
        } catch (e: SecurityException) {
            Log.w(TAG, "Alarma exacta rechazada, se usa inexacta", e)
            am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, disparo, pi)
        }
    }

    fun cancelar(ctx: Context) {
        val am = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        am.cancel(intentFin(ctx))
    }
}
