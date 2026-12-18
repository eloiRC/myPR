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
    private const val K_ALARMA = "sonidoComoAlarma" // legado (boolean): se migra a K_SONIDO al leer/guardar
    private const val K_SONIDO = "sonidoDescanso"
    private const val K_ARRANQUE = "arranque"
    private const val K_PAUSA_DESDE = "pausadoDesde"
    private const val K_P_SERIE = "proxSerieId"
    private const val K_P_ENTRENO = "proxEntrenoId"
    private const val K_P_EJERCICIO = "proxEjercicio"
    private const val K_P_TEXTO = "proxTexto"
    private const val K_P_CONTADOR = "proxContador"
    private const val K_P_TS = "proxTs"
    private const val K_COMPLETADO = "completadoTs"
    private const val K_ORDENES = "ordenesHecha"
    private const val K_ULTIMA_ACCION = "ultimaAccionHecha"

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
            .remove(K_EJERCICIO).remove(K_SIGUIENTE)
            .apply() // NO se borran aquí ni las órdenes «Hecha» (siguen pendientes de que JS las ejecute) ni la serie próxima (la usa el widget entre descansos)
    }

    /** Serie que toca a continuación (la que marca el botón «Hecha» de la notificación). */
    fun proxima(ctx: Context): ProximaSerie? {
        val p = prefs(ctx)
        if (!p.contains(K_P_SERIE)) return null
        val ejercicio = p.getString(K_P_EJERCICIO, null) ?: return null
        val texto = p.getString(K_P_TEXTO, null) ?: return null
        return ProximaSerie(p.getLong(K_P_SERIE, 0L), p.getLong(K_P_ENTRENO, 0L), ejercicio, texto, p.getString(K_P_CONTADOR, null))
    }

    /** Marca de tiempo (ms) de cuándo se guardó la serie próxima; 0 si no hay o es de una versión sin marca. */
    fun proximaTs(ctx: Context): Long = prefs(ctx).getLong(K_P_TS, 0L)

    /** Marca del último entreno completado (0 = ninguna): la usa el widget para decir «Entreno completado». */
    fun completadoTs(ctx: Context): Long = prefs(ctx).getLong(K_COMPLETADO, 0L)
    fun marcarCompletado(ctx: Context, ts: Long) { prefs(ctx).edit().putLong(K_COMPLETADO, ts).apply() }
    fun borrarCompletado(ctx: Context) { prefs(ctx).edit().remove(K_COMPLETADO).apply() }

    fun guardarProxima(ctx: Context, s: ProximaSerie?, ahora: Long = System.currentTimeMillis()) {
        val ed = prefs(ctx).edit()
        if (s == null) {
            ed.remove(K_P_SERIE).remove(K_P_ENTRENO).remove(K_P_EJERCICIO).remove(K_P_TEXTO).remove(K_P_CONTADOR).remove(K_P_TS)
        } else {
            ed.remove(K_COMPLETADO).putLong(K_P_TS, ahora) // hay una serie: ya no está «completado»
            ed.putLong(K_P_SERIE, s.serieId).putLong(K_P_ENTRENO, s.entrenoId).putString(K_P_EJERCICIO, s.ejercicio).putString(K_P_TEXTO, s.texto)
            if (s.contador.isNullOrBlank()) ed.remove(K_P_CONTADOR) else ed.putString(K_P_CONTADOR, s.contador)
        }
        ed.apply()
    }

    /** Marca de la última orden «Hecha» aceptada o del último descanso iniciado (anti-rebote del botón). */
    fun ultimaAccion(ctx: Context): Long = prefs(ctx).getLong(K_ULTIMA_ACCION, 0L)
    fun marcarAccion(ctx: Context, ts: Long) { prefs(ctx).edit().putLong(K_ULTIMA_ACCION, ts).apply() }

    /** Órdenes «Hecha» pendientes (sin las caducadas). */
    fun ordenes(ctx: Context, ahora: Long = System.currentTimeMillis()): List<OrdenHecha> =
        OrdenesHecha.depurar(OrdenesHecha.leer(prefs(ctx).getString(K_ORDENES, null)), ahora)

    /** commit() síncrono: la orden no se puede perder si el proceso muere justo después de tocar el botón. */
    fun guardarOrdenes(ctx: Context, lista: List<OrdenHecha>) {
        val ed = prefs(ctx).edit()
        if (lista.isEmpty()) ed.remove(K_ORDENES) else ed.putString(K_ORDENES, OrdenesHecha.serializar(lista))
        ed.commit()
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

    /** Sonido del aviso de fin. Migra el boolean antiguo (true → alarma, false → notificación); sin nada guardado, alarma como siempre. */
    fun sonido(ctx: Context): TipoSonido {
        val p = prefs(ctx)
        val nuevo = try { p.getString(K_SONIDO, null) } catch (e: ClassCastException) { null }
        val legado = if (p.contains(K_ALARMA)) try { p.getBoolean(K_ALARMA, true) } catch (e: ClassCastException) { null } else null
        return SonidoDescanso.resolver(nuevo, legado) ?: SonidoDescanso.POR_DEFECTO
    }
    fun guardarSonido(ctx: Context, v: TipoSonido) {
        prefs(ctx).edit().putString(K_SONIDO, v.clave).remove(K_ALARMA).apply()
    }
}
