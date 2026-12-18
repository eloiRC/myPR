package com.eloirebollo.mypr

import android.content.Context

/** Ajustes del widget en SharedPreferences: los lee el widget con la app cerrada y los escribe el plugin. */
object WidgetAjustes {
    private const val PREFS = "mypr_widget"
    private const val K_OCULTAR = "ocultarPesos"

    private fun prefs(ctx: Context) = ctx.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /** Por defecto desactivado: el widget enseña ejercicio y pesos. */
    fun ocultarPesos(ctx: Context): Boolean = prefs(ctx).getBoolean(K_OCULTAR, false)

    fun guardarOcultarPesos(ctx: Context, v: Boolean) {
        prefs(ctx).edit().putBoolean(K_OCULTAR, v).apply()
    }
}
