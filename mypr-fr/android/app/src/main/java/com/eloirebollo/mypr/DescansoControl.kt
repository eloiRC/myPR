package com.eloirebollo.mypr

import android.content.Context
import android.util.Log

/**
 * Orquesta estado + notificación + alarma. Lo usan el plugin (órdenes de JS) y el receptor (botones de la
 * notificación y fin del descanso), de modo que la lógica es la misma con la app viva o con el proceso muerto.
 */
object DescansoControl {
    private const val TAG = "Descanso"
    /** Un fin que llega con la alarma inexacta o con Doze puede adelantarse un poco: se acepta. */
    private const val TOLERANCIA_FIN_MS = 2_000L

    /** El plugin se registra aquí mientras la app está viva para recibir el evento `cambio`. */
    @Volatile
    var oyente: ((EstadoDescanso?) -> Unit)? = null

    /** El plugin se registra aquí para recibir las órdenes «Hecha» (evento `hecha`); null = app/plugin no cargado. */
    @Volatile
    var oyenteHecha: ((OrdenHecha) -> Unit)? = null

    private fun avisar(e: EstadoDescanso?) {
        try { oyente?.invoke(e) } catch (t: Throwable) { Log.w(TAG, "Fallo avisando a JS", t) }
    }

    /** Estado vigente; descarta (y limpia) uno que lleva vencido demasiado sin que sonara la alarma. */
    @Synchronized
    fun estado(ctx: Context, ahora: Long = System.currentTimeMillis()): EstadoDescanso? {
        val e = DescansoAlmacen.leer(ctx, ahora) ?: return null
        if (e.caducado(ahora)) {
            limpiar(ctx)
            return null
        }
        return e
    }

    /** Lectura para JS: igual que estado(), y si corre y aún no ha vencido, vuelve a armar la alarma (idempotente). */
    @Synchronized
    fun consultar(ctx: Context): EstadoDescanso? {
        val ahora = System.currentTimeMillis()
        val e = estado(ctx, ahora) ?: return null
        val fin = e.finMs
        if (!e.enPausa && fin != null && fin > ahora) DescansoAlarma.programar(ctx, fin)
        return e
    }

    /** Retira solo el aviso de fin de la bandeja: no toca el estado ni la alarma. */
    @Synchronized
    fun quitarAvisoFin(ctx: Context) {
        DescansoNotificaciones.quitarFin(ctx)
    }

    private fun limpiar(ctx: Context) {
        DescansoAlarma.cancelar(ctx)
        DescansoNotificaciones.quitarEnCurso(ctx)
        DescansoAlmacen.borrar(ctx)
    }

    /** Guarda, reprograma la alarma (si corre) y repinta la notificación. */
    private fun aplicar(ctx: Context, e: EstadoDescanso, ahora: Long) {
        DescansoAlmacen.guardar(ctx, e)
        if (e.enPausa) DescansoAlarma.cancelar(ctx) else DescansoAlarma.programar(ctx, e.finMs ?: ahora)
        pintar(ctx, e, ahora)
    }

    /** Pinta la notificación en curso con el estado de la orden «Hecha» de la serie próxima (Marcando… / en cola). */
    private fun pintar(ctx: Context, e: EstadoDescanso, ahora: Long) {
        val proxima = DescansoAlmacen.proxima(ctx)
        val orden = if (proxima == null) EstadoOrden.NINGUNA else OrdenesHecha.estado(DescansoAlmacen.ordenes(ctx, ahora), proxima.serieId, ahora)
        DescansoNotificaciones.mostrarEnCurso(ctx, e, DescansoAlmacen.ejercicio(ctx), DescansoAlmacen.siguiente(ctx), proxima, orden, ahora)
    }

    /** Repinta la notificación en curso si hay descanso (p. ej. tras cambiar la serie próxima o expirar el «Marcando…»). */
    @Synchronized
    fun repintar(ctx: Context) {
        val ahora = System.currentTimeMillis()
        val e = estado(ctx, ahora) ?: return
        pintar(ctx, e, ahora)
    }

    @Synchronized
    fun iniciar(ctx: Context, finMs: Long, totalMs: Long, ejercicio: String?, siguiente: String?, proxima: ProximaSerie?, sonidoComoAlarma: Boolean?): EstadoDescanso? {
        val e = EstadoDescanso.iniciar(finMs, totalMs) ?: return null
        if (sonidoComoAlarma != null) DescansoAlmacen.guardarSonidoComoAlarma(ctx, sonidoComoAlarma)
        DescansoAlmacen.guardarEjercicio(ctx, ejercicio)
        DescansoAlmacen.guardarSiguiente(ctx, siguiente)
        DescansoAlmacen.guardarProxima(ctx, proxima)
        DescansoAlmacen.marcarAccion(ctx, System.currentTimeMillis())
        DescansoNotificaciones.quitarFin(ctx)
        DescansoNotificaciones.quitarCompletado(ctx)
        aplicar(ctx, e, System.currentTimeMillis())
        return e
    }

    /** Pausa fijando el restante que dice JS (evita deriva entre relojes). */
    @Synchronized
    fun pausar(ctx: Context, restanteMs: Long?): EstadoDescanso? {
        val ahora = System.currentTimeMillis()
        val actual = estado(ctx, ahora) ?: return null
        val e = if (restanteMs != null && !actual.enPausa) {
            actual.copy(finMs = null, pausadoMs = maxOf(0L, restanteMs))
        } else {
            actual.pausar(ahora)
        }
        aplicar(ctx, e, ahora)
        avisar(e)
        return e
    }

    @Synchronized
    fun reanudar(ctx: Context, finMs: Long?): EstadoDescanso? {
        val ahora = System.currentTimeMillis()
        val actual = estado(ctx, ahora) ?: return null
        val e = if (finMs != null && actual.enPausa) actual.copy(finMs = finMs, pausadoMs = null) else actual.reanudar(ahora)
        aplicar(ctx, e, ahora)
        avisar(e)
        return e
    }

    @Synchronized
    fun ajustar(ctx: Context, deltaMs: Long): EstadoDescanso? {
        val ahora = System.currentTimeMillis()
        val actual = estado(ctx, ahora) ?: return null
        val e = actual.ajustar(deltaMs, ahora)
        aplicar(ctx, e, ahora)
        avisar(e)
        return e
    }

    /** Botón «Pausa/Seguir» de la notificación. */
    @Synchronized
    fun alternarPausa(ctx: Context) {
        val ahora = System.currentTimeMillis()
        val actual = estado(ctx, ahora) ?: return
        if (actual.enPausa) reanudar(ctx, null) else pausar(ctx, null)
    }

    /** JS empuja la serie que toca a continuación (cambió al marcar, desmarcar, editar o cambiar de entreno). */
    @Synchronized
    fun actualizarProxima(ctx: Context, proxima: ProximaSerie?) {
        DescansoAlmacen.guardarProxima(ctx, proxima)
        repintar(ctx)
    }

    /** Órdenes «Hecha» que JS aún no ha confirmado. */
    @Synchronized
    fun ordenes(ctx: Context): List<OrdenHecha> = DescansoAlmacen.ordenes(ctx)

    /**
     * Botón «Hecha» de la notificación: guarda la orden (idempotente) y repinta al instante («Marcando…» o
     * «se guardará al abrir MyPR»). Devuelve true si JS está vivo y se le ha avisado (hay que revisar el plazo).
     */
    @Synchronized
    fun hecha(ctx: Context, serieVista: Long?): Boolean {
        val ahora = System.currentTimeMillis()
        val e = estado(ctx, ahora) ?: return false
        val p = DescansoAlmacen.proxima(ctx) ?: return false
        // El botón va ligado a la serie que se veía: si ya no es la próxima, o es un rebote, no se marca nada
        if (!OrdenesHecha.aceptar(p.serieId, serieVista, DescansoAlmacen.ultimaAccion(ctx), ahora)) {
            Log.i(TAG, "«Hecha» ignorada (serie vista $serieVista, próxima ${p.serieId})")
            pintar(ctx, e, ahora)
            return false
        }
        DescansoAlmacen.marcarAccion(ctx, ahora)
        val viva = oyenteHecha
        val (lista, nueva) = OrdenesHecha.agregar(DescansoAlmacen.ordenes(ctx, ahora), OrdenHecha(p.serieId, p.entrenoId, ahora, viva != null))
        if (!nueva) { pintar(ctx, e, ahora); return false } // ya estaba: no se duplica ni se vuelve a avisar
        DescansoAlmacen.guardarOrdenes(ctx, lista)
        pintar(ctx, e, ahora)
        if (viva == null) return false
        try { viva(lista.last { it.serieId == p.serieId }) } catch (t: Throwable) { Log.w(TAG, "Fallo avisando de la orden Hecha a JS", t) }
        return true
    }

    /**
     * JS ha ejecutado (o descartado) la orden: se borra y la notificación pasa a la siguiente serie. Si era la última
     * (`completado`) se quita el descanso y se avisa «Entreno completado».
     */
    @Synchronized
    fun confirmarHecha(ctx: Context, serieId: Long, proxima: ProximaSerie?, completado: Boolean) {
        val ahora = System.currentTimeMillis()
        DescansoAlmacen.guardarOrdenes(ctx, OrdenesHecha.quitar(DescansoAlmacen.ordenes(ctx, ahora), serieId))
        if (completado) {
            val habiaDescanso = estado(ctx, ahora) != null
            limpiar(ctx)
            DescansoNotificaciones.quitarFin(ctx)
            if (habiaDescanso) {
                DescansoNotificaciones.mostrarCompletado(ctx)
                avisar(null)
            }
            return
        }
        DescansoAlmacen.guardarProxima(ctx, proxima) // JS manda siempre la próxima vigente: null = ya no hay (serie borrada o caducada)
        repintar(ctx)
    }

    /** Cierra el descanso (botón «Cerrar» o cierre desde JS): quita todo, incluido el aviso de fin. */
    @Synchronized
    fun cerrar(ctx: Context, avisarAJs: Boolean) {
        limpiar(ctx)
        DescansoNotificaciones.quitarFin(ctx)
        if (avisarAJs) avisar(null)
    }

    /** Alarma de fin: retira el cronómetro y avisa. Ignora alarmas sobrantes de un descanso ya ajustado. */
    @Synchronized
    fun fin(ctx: Context) {
        val ahora = System.currentTimeMillis()
        val e = DescansoAlmacen.leer(ctx, ahora)
        when (EstadoDescanso.accionFin(e, ahora, TOLERANCIA_FIN_MS)) {
            EstadoDescanso.AccionFin.IGNORAR -> return
            EstadoDescanso.AccionFin.REPROGRAMAR -> {
                // Llegó antes de tiempo (el reloj de pared retrocedió): se vuelve a armar, no se pierde el aviso
                Log.i(TAG, "Alarma de fin adelantada: se reprograma")
                DescansoAlarma.programar(ctx, e!!.finMs!!)
                return
            }
            EstadoDescanso.AccionFin.AVISAR -> Unit
        }
        val alarma = DescansoAlmacen.sonidoComoAlarma(ctx)
        val ejercicio = DescansoAlmacen.ejercicio(ctx)
        val siguiente = DescansoAlmacen.siguiente(ctx)
        limpiar(ctx)
        DescansoNotificaciones.mostrarFin(ctx, alarma, ejercicio, siguiente)
        avisar(null)
    }
}
