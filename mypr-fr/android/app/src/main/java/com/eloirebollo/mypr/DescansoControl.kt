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
        WidgetEntreno.actualizar(ctx)
    }

    /**
     * Guarda, reprograma la alarma (si corre) y repinta la notificación y el widget. `soloDescanso`: cambia solo la cuenta
     * atrás (pausa, seguir, +15 s), así que el widget recibe una actualización parcial.
     */
    private fun aplicar(ctx: Context, e: EstadoDescanso, ahora: Long, soloDescanso: Boolean = false) {
        DescansoAlmacen.guardar(ctx, e)
        if (e.enPausa) DescansoAlarma.cancelar(ctx) else DescansoAlarma.programar(ctx, e.finMs ?: ahora)
        pintar(ctx, e, ahora, soloDescanso)
    }

    /** Pinta la notificación en curso con el estado de la orden «Hecha» de la serie próxima (Marcando… / en cola). */
    private fun pintar(ctx: Context, e: EstadoDescanso, ahora: Long, widgetParcial: Boolean = false) {
        val proxima = DescansoAlmacen.proxima(ctx)
        val orden = if (proxima == null) EstadoOrden.NINGUNA else OrdenesHecha.estado(DescansoAlmacen.ordenes(ctx, ahora), proxima.serieId, ahora)
        DescansoNotificaciones.mostrarEnCurso(ctx, e, DescansoAlmacen.ejercicio(ctx), DescansoAlmacen.siguiente(ctx), proxima, orden, ahora)
        WidgetEntreno.actualizar(ctx, parcial = widgetParcial)
    }

    /**
     * Repinta la notificación en curso si hay descanso, y siempre el widget (p. ej. tras cambiar la serie próxima o expirar
     * el «Marcando…»): el widget también vive sin descanso.
     */
    @Synchronized
    fun repintar(ctx: Context) {
        val ahora = System.currentTimeMillis()
        val e = estado(ctx, ahora)
        if (e == null) { WidgetEntreno.actualizar(ctx); return }
        pintar(ctx, e, ahora)
    }

    @Synchronized
    fun iniciar(ctx: Context, finMs: Long, totalMs: Long, ejercicio: String?, siguiente: String?, proxima: ProximaSerie?, sonido: TipoSonido?): EstadoDescanso? {
        val e = EstadoDescanso.iniciar(finMs, totalMs) ?: return null
        if (sonido != null) DescansoAlmacen.guardarSonido(ctx, sonido)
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
        aplicar(ctx, e, ahora, soloDescanso = true)
        avisar(e)
        return e
    }

    @Synchronized
    fun reanudar(ctx: Context, finMs: Long?): EstadoDescanso? {
        val ahora = System.currentTimeMillis()
        val actual = estado(ctx, ahora) ?: return null
        val e = if (finMs != null && actual.enPausa) actual.copy(finMs = finMs, pausadoMs = null) else actual.reanudar(ahora)
        aplicar(ctx, e, ahora, soloDescanso = true)
        avisar(e)
        return e
    }

    @Synchronized
    fun ajustar(ctx: Context, deltaMs: Long): EstadoDescanso? {
        val ahora = System.currentTimeMillis()
        val actual = estado(ctx, ahora) ?: return null
        val e = actual.ajustar(deltaMs, ahora)
        aplicar(ctx, e, ahora, soloDescanso = true)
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
    fun actualizarProxima(ctx: Context, proxima: ProximaSerie?, completado: Boolean = false) {
        DescansoAlmacen.guardarProxima(ctx, proxima)
        // «Entreno completado» solo si JS lo dice (no por borrar la última serie, una orden caducada ni un entreno antiguo)
        if (proxima == null && completado) DescansoAlmacen.marcarCompletado(ctx, System.currentTimeMillis())
        repintar(ctx)
    }

    /**
     * Cierre de sesión o cambio de usuario: no puede quedar nada del anterior (serie próxima, órdenes pendientes,
     * «completado», descanso). Repinta widget y notificación. No avisa a JS (es JS quien lo pide).
     */
    @Synchronized
    fun limpiarUsuario(ctx: Context) {
        limpiar(ctx) // alarma, notificación en curso y estado del descanso (repinta el widget)
        DescansoNotificaciones.quitarFin(ctx)
        DescansoNotificaciones.quitarCompletado(ctx)
        DescansoAlmacen.guardarProxima(ctx, null)
        DescansoAlmacen.borrarCompletado(ctx)
        DescansoAlmacen.guardarOrdenes(ctx, emptyList())
        DescansoAlmacen.marcarAccion(ctx, 0L)
        WidgetEntreno.actualizar(ctx)
    }

    /** Alarma inexacta del widget: caducó la serie próxima, el «completado» o el «Marcando…». Limpia lo vencido y repinta. */
    @Synchronized
    fun caducarWidget(ctx: Context) {
        val ahora = System.currentTimeMillis()
        if (DescansoAlmacen.proxima(ctx) != null && !TextosWidget.proximaVigente(DescansoAlmacen.proximaTs(ctx), ahora)) {
            DescansoAlmacen.guardarProxima(ctx, null)
        }
        if (!TextosWidget.completadoVigente(DescansoAlmacen.completadoTs(ctx), ahora)) DescansoAlmacen.borrarCompletado(ctx)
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
        // Sin descanso (e == null) también vale: el botón del widget no depende de que haya una notificación en curso
        val e = estado(ctx, ahora)
        val p = DescansoAlmacen.proxima(ctx) ?: return false
        // Una serie próxima vieja (otro día, entreno abandonado) no se marca aunque el widget no se haya repintado todavía
        if (!TextosWidget.proximaVigente(DescansoAlmacen.proximaTs(ctx), ahora)) {
            Log.i(TAG, "«Hecha» ignorada: la serie próxima caducó")
            DescansoAlmacen.guardarProxima(ctx, null)
            repintarCon(ctx, e, ahora)
            return false
        }
        // El botón va ligado a la serie que se veía: si ya no es la próxima, o es un rebote, no se marca nada
        if (!OrdenesHecha.aceptar(p.serieId, serieVista, DescansoAlmacen.ultimaAccion(ctx), ahora)) {
            Log.i(TAG, "«Hecha» ignorada (serie vista $serieVista, próxima ${p.serieId})")
            repintarCon(ctx, e, ahora)
            return false
        }
        DescansoAlmacen.marcarAccion(ctx, ahora)
        val viva = oyenteHecha
        val (lista, nueva) = OrdenesHecha.agregar(DescansoAlmacen.ordenes(ctx, ahora), OrdenHecha(p.serieId, p.entrenoId, ahora, viva != null))
        if (!nueva) { repintarCon(ctx, e, ahora); return false } // ya estaba: no se duplica ni se vuelve a avisar
        DescansoAlmacen.guardarOrdenes(ctx, lista)
        repintarCon(ctx, e, ahora)
        if (viva == null) return false
        try { viva(lista.last { it.serieId == p.serieId }) } catch (t: Throwable) { Log.w(TAG, "Fallo avisando de la orden Hecha a JS", t) }
        return true
    }

    /** Notificación (si hay descanso) y widget con el estado actual. */
    private fun repintarCon(ctx: Context, e: EstadoDescanso?, ahora: Long) {
        if (e != null) pintar(ctx, e, ahora) else WidgetEntreno.actualizar(ctx)
    }

    /**
     * JS ha ejecutado (o descartado) la orden: se borra y la notificación pasa a la siguiente serie. Si era la última
     * (`completado`) se quita el descanso y se avisa «Entreno completado».
     */
    @Synchronized
    fun confirmarHecha(ctx: Context, serieId: Long, proxima: ProximaSerie?, completado: Boolean, cambiarProxima: Boolean = true) {
        val ahora = System.currentTimeMillis()
        DescansoAlmacen.guardarOrdenes(ctx, OrdenesHecha.quitar(DescansoAlmacen.ordenes(ctx, ahora), serieId))
        if (completado) {
            val habiaDescanso = estado(ctx, ahora) != null
            limpiar(ctx)
            DescansoNotificaciones.quitarFin(ctx)
            DescansoAlmacen.guardarProxima(ctx, null)
            DescansoAlmacen.marcarCompletado(ctx, ahora)
            WidgetEntreno.actualizar(ctx) // «Entreno completado», haya habido descanso o no
            if (habiaDescanso) {
                DescansoNotificaciones.mostrarCompletado(ctx)
                avisar(null)
            }
            return
        }
        // JS manda la próxima vigente: null = ya no hay (serie borrada). Si no manda nada (orden caducada) no se toca la que hay
        if (cambiarProxima) DescansoAlmacen.guardarProxima(ctx, proxima)
        repintar(ctx)
    }

    /** Cierra el descanso (botón «Saltar» o cierre desde JS): quita todo, incluido el aviso de fin. */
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
        val sonido = DescansoAlmacen.sonido(ctx)
        val ejercicio = DescansoAlmacen.ejercicio(ctx)
        val siguiente = DescansoAlmacen.siguiente(ctx)
        val proxima = DescansoAlmacen.proxima(ctx)?.takeIf { TextosWidget.proximaVigente(DescansoAlmacen.proximaTs(ctx), ahora) }
            ?.let { p -> TextosDescanso.proximaParaFin(p, OrdenesHecha.estado(DescansoAlmacen.ordenes(ctx, ahora), p.serieId, ahora)) }
        limpiar(ctx)
        DescansoNotificaciones.mostrarFin(ctx, sonido, ejercicio, siguiente, proxima)
        avisar(null)
    }
}
