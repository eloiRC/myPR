package com.eloirebollo.mypr

/**
 * Estado del descanso en Kotlin puro (sin imports de Android): espejo de pausarEstado / reanudarEstado /
 * ajustarEstado de useRestTimer.ts. Todo se calcula sobre marcas de tiempo en milisegundos de reloj de pared
 * (la misma base que Date.now() en JS y que setWhen() del cronómetro de la notificación).
 *
 * - corriendo: finMs != null y pausadoMs == null
 * - en pausa:  finMs == null y pausadoMs != null
 */
data class EstadoDescanso(
    val totalMs: Long,
    val finMs: Long?,
    val pausadoMs: Long?,
) {
    /** Qué hacer al recibir la alarma de fin. */
    enum class AccionFin { IGNORAR, REPROGRAMAR, AVISAR }

    val enPausa: Boolean get() = pausadoMs != null

    fun restanteMs(ahora: Long): Long {
        if (pausadoMs != null) return maxOf(0L, pausadoMs)
        if (finMs == null) return 0L
        return maxOf(0L, finMs - ahora)
    }

    fun pausar(ahora: Long): EstadoDescanso =
        if (enPausa) this else copy(finMs = null, pausadoMs = restanteMs(ahora))

    fun reanudar(ahora: Long): EstadoDescanso =
        if (!enPausa) this else copy(finMs = ahora + (pausadoMs ?: 0L), pausadoMs = null)

    /** Suma (o resta) milisegundos al tiempo restante; se recorta en 0 y el total nunca baja del restante. */
    fun ajustar(deltaMs: Long, ahora: Long): EstadoDescanso {
        val nuevo = maxOf(0L, restanteMs(ahora) + deltaMs)
        val nuevoTotal = maxOf(totalMs, nuevo)
        return if (enPausa) EstadoDescanso(nuevoTotal, null, nuevo)
        else EstadoDescanso(nuevoTotal, ahora + nuevo, null)
    }

    /** Corriendo y ya llegó (con tolerancia) a su hora de fin. */
    fun haTerminado(ahora: Long, toleranciaMs: Long = 0L): Boolean =
        !enPausa && finMs != null && ahora + toleranciaMs >= finMs

    /** Un estado que lleva demasiado tiempo vencido (la alarma no llegó a avisar): se descarta. */
    fun caducado(ahora: Long, graciaMs: Long = GRACIA_CADUCIDAD_MS): Boolean =
        !enPausa && finMs != null && ahora - finMs > graciaMs

    companion object {
        const val PASO_MS = 15_000L
        /** Mismo respaldo que setTimeoutAfter(duración + 30 s) de la notificación. */
        const val MARGEN_TIMEOUT_MS = 30_000L
        const val GRACIA_CADUCIDAD_MS = 60_000L
        /** Una notificación en pausa no debe quedarse para siempre. */
        const val TIMEOUT_PAUSA_MS = 20 * 60_000L

        /**
         * IGNORAR: no hay estado o está en pausa (alarma sobrante). AVISAR: ya llegó la hora (con tolerancia).
         * REPROGRAMAR: la alarma llegó antes de tiempo (el reloj de pared retrocedió): se vuelve a armar.
         */
        fun accionFin(e: EstadoDescanso?, ahora: Long, toleranciaMs: Long): AccionFin = when {
            e == null || e.enPausa || e.finMs == null -> AccionFin.IGNORAR
            e.haTerminado(ahora, toleranciaMs) -> AccionFin.AVISAR
            else -> AccionFin.REPROGRAMAR
        }

        /** El estado guardado es de antes de un reinicio del móvil (se pierden alarmas y notificaciones). -1 = desconocido. */
        fun esDeOtroArranque(guardado: Int, actual: Int): Boolean = guardado != -1 && actual != -1 && guardado != actual

        /** La pausa lleva más que la notificación en pausa (mismo plazo): el estado se descarta con ella. */
        fun pausaCaducada(pausadoDesde: Long, ahora: Long, timeoutMs: Long = TIMEOUT_PAUSA_MS): Boolean =
            pausadoDesde > 0L && ahora - pausadoDesde > timeoutMs

        /** Un total <= 0 o un fin ya pasado se aceptan (JS decide); solo se exige totalMs positivo. */
        fun iniciar(finMs: Long, totalMs: Long): EstadoDescanso? =
            if (totalMs <= 0L) null else EstadoDescanso(totalMs, finMs, null)

        /** Milisegundos hasta que caduque la notificación en curso (restante + margen). */
        fun timeoutEnCursoMs(restanteMs: Long): Long = maxOf(0L, restanteMs) + MARGEN_TIMEOUT_MS

        /** Instante de disparo en el reloj ELAPSED_REALTIME, inmune a cambios de hora. */
        fun disparoElapsed(finMs: Long, ahoraPared: Long, ahoraElapsed: Long): Long =
            ahoraElapsed + maxOf(0L, finMs - ahoraPared)

        /** m:ss con redondeo hacia arriba, como formatearMmSs de TS pero sin cero a la izquierda en minutos. */
        fun formatearMmSs(ms: Long): String {
            val total = (maxOf(0L, ms) + 999L) / 1000L
            val m = total / 60
            val s = total % 60
            return "$m:${s.toString().padStart(2, '0')}"
        }
    }
}
