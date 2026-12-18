package com.eloirebollo.mypr

import android.content.Context

/** Intensidad elegida por el usuario, en SharedPreferences: la leen el plugin y los receptores (con la app cerrada). */
object HapticoAlmacen {
    private const val PREFS = "mypr_haptico"
    private const val K_INTENSIDAD = "intensidad"

    private fun prefs(ctx: Context) = ctx.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun intensidad(ctx: Context): Intensidad = Intensidad.desde(prefs(ctx).getString(K_INTENSIDAD, null))

    fun guardarIntensidad(ctx: Context, i: Intensidad) {
        prefs(ctx).edit().putString(K_INTENSIDAD, i.clave).apply()
    }
}
