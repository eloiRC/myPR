package com.eloirebollo.mypr

import android.content.Context
import android.provider.Settings

/** Estado persistente del descanso en SharedPreferences: la parte nativa es la fuente de verdad mientras corre. */
object DescansoAlmacen {
    private const val PREFS = "mypr_descanso"
    private const val K_TOTAL = "totalMs"
    private const val K_FIN = "finMs"
    private const val K_PAUSA = "pausadoMs"
    private const val K_EJERCICIO = "ejercicio"
    private const val K_SIGUIENTE = "siguiente"
    private const val K_ALARMA = "sonidoComoAlarma"
    private const val K_ARRANQUE = "arranque"
    private const val K_PAUSA_DESDE = "pausadoDesde"

    private fun prefs(ctx: Context) = ctx.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /** Nº de arranques del sistema (cambia al reiniciar el móvil); -1 si no se puede leer. */
    private fun arranques(ctx: Context): Int = try {
        Settings.Global.getInt(ctx.applicationContext.contentResolver, Settings.Global.BOOT_COUNT, -1)
    } catch (t: Throwable) {
        -1
    }

    /** Devuelve el estado guardado; descarta (y borra) el de antes de un reinicio y una pausa que ya caducó. */
    fun leer(ctx: Context, ahora: Long = System.currentTimeMillis()): EstadoDescanso? {
        val p = prefs(ctx)
        if (!p.contains(K_TOTAL)) return null
        if (EstadoDescanso.esDeOtroArranque(p.getInt(K_ARRANQUE, -1), arranques(ctx))) {
            borrar(ctx)
            return null
        }
        if (p.contains(K_PAUSA) && EstadoDescanso.pausaCaducada(p.getLong(K_PAUSA_DESDE, 0L), ahora)) {
            borrar(ctx)
            return null
        }
        val fin = if (p.contains(K_FIN)) p.getLong(K_FIN, 0L) else null
        val pausa = if (p.contains(K_PAUSA)) p.getLong(K_PAUSA, 0L) else null
        if ((fin == null) == (pausa == null)) return null // estado incoherente
        return EstadoDescanso(p.getLong(K_TOTAL, 0L), fin, pausa)
    }

    fun guardar(ctx: Context, e: EstadoDescanso, ahora: Long = System.currentTimeMillis()) {
        val ed = prefs(ctx).edit().putLong(K_TOTAL, e.totalMs).putInt(K_ARRANQUE, arranques(ctx))
        if (e.finMs != null) ed.putLong(K_FIN, e.finMs) else ed.remove(K_FIN)
        if (e.pausadoMs != null) {
            ed.putLong(K_PAUSA, e.pausadoMs).putLong(K_PAUSA_DESDE, ahora) // cada cambio repinta la notificación: el plazo se renueva
        } else {
            ed.remove(K_PAUSA).remove(K_PAUSA_DESDE)
        }
        ed.apply()
    }

    fun borrar(ctx: Context) {
        prefs(ctx).edit().remove(K_TOTAL).remove(K_FIN).remove(K_PAUSA).remove(K_PAUSA_DESDE).remove(K_ARRANQUE)
            .remove(K_EJERCICIO).remove(K_SIGUIENTE).apply()
    }

    fun ejercicio(ctx: Context): String? = prefs(ctx).getString(K_EJERCICIO, null)
    fun guardarEjercicio(ctx: Context, nombre: String?) {
        val ed = prefs(ctx).edit()
        if (nombre.isNullOrBlank()) ed.remove(K_EJERCICIO) else ed.putString(K_EJERCICIO, nombre)
        ed.apply()
    }

    fun siguiente(ctx: Context): String? = prefs(ctx).getString(K_SIGUIENTE, null)
    fun guardarSiguiente(ctx: Context, texto: String?) {
        val ed = prefs(ctx).edit()
        if (texto.isNullOrBlank()) ed.remove(K_SIGUIENTE) else ed.putString(K_SIGUIENTE, texto)
        ed.apply()
    }

    fun sonidoComoAlarma(ctx: Context): Boolean = prefs(ctx).getBoolean(K_ALARMA, true)
    fun guardarSonidoComoAlarma(ctx: Context, v: Boolean) {
        prefs(ctx).edit().putBoolean(K_ALARMA, v).apply()
    }
}
