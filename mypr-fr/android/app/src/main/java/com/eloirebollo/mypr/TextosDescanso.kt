package com.eloirebollo.mypr

/** Lo que dice la notificación en curso (ya resuelto, sin nada de Android). */
data class VistaEnCurso(
    val titulo: String,
    val texto: String,
    val grande: String,
    /** Si lleva el botón «Hecha» */
    val conHecha: Boolean,
)

/** Textos de la notificación del descanso: Kotlin puro y testeable. */
object TextosDescanso {
    /** Con el móvil bloqueado solo se ve esto (más el cronómetro): nada de ejercicio ni pesos. */
    const val TITULO_PUBLICO = "Descanso"
    /** Acción de la notificación en curso (y del chip del widget): salta el descanso sin aviso de fin */
    const val ACCION_SALTAR = "Saltar"
    const val COMPLETADO_TITULO = "Entreno completado"
    const val COMPLETADO_TEXTO = "Has hecho todas las series"
    const val COLA = "Hecha · se guardará al abrir MyPR"

    /** «64 kg × 58 m · serie 24/25» */
    fun detalle(p: ProximaSerie): String =
        if (p.contador.isNullOrBlank()) p.texto else "${p.texto} · serie ${p.contador}"

    /** En pausa se ve en el aviso público: «En pausa · 1:23» (corriendo lo dibuja el cronómetro). */
    fun textoPublico(e: EstadoDescanso, ahora: Long): String? =
        if (e.enPausa) "En pausa · ${EstadoDescanso.formatearMmSs(e.restanteMs(ahora))}" else null

    /** La próxima serie solo se anuncia en el aviso de fin si aún no tiene una orden «Hecha» pendiente (si no, ya está hecha). */
    fun proximaParaFin(proxima: ProximaSerie?, orden: EstadoOrden): ProximaSerie? = proxima?.takeIf { orden == EstadoOrden.NINGUNA }

    /** Aviso de fin: con la serie próxima conocida dice ejercicio, peso y reps; si no, el texto libre que mandó JS. */
    fun vistaFin(ejercicio: String?, siguiente: String?, proxima: ProximaSerie?, ocultarPesos: Boolean = false): Pair<String, String> {
        // «Ocultar pesos»: el aviso se ve en la pantalla de bloqueo, así que ni ejercicio ni pesos
        if (ocultarPesos) return "Descanso terminado" to "¡A por la siguiente serie!"
        if (proxima != null) {
            val ejProx = proxima.ejercicio.takeIf { it.isNotBlank() }
            return (if (ejProx == null) "Descanso terminado" else "Descanso terminado · $ejProx") to detalle(proxima)
        }
        val ej = ejercicio?.takeIf { it.isNotBlank() }
        val sig = siguiente?.takeIf { it.isNotBlank() }
        return (if (ej == null) "Descanso terminado" else "Descanso terminado · $ej") to
            ("¡A por la siguiente serie!" + (if (sig == null) "" else " · $sig"))
    }

    fun vistaEnCurso(
        e: EstadoDescanso,
        ejercicio: String?,
        siguiente: String?,
        proxima: ProximaSerie?,
        orden: EstadoOrden,
        ahora: Long,
    ): VistaEnCurso {
        val pausa = if (e.enPausa) "En pausa · ${EstadoDescanso.formatearMmSs(e.restanteMs(ahora))}" else null
        if (proxima == null) {
            // Sin serie conocida (descanso manual o app antigua): solo ejercicio y texto de siguiente, sin «Hecha»
            val ej = ejercicio?.takeIf { it.isNotBlank() }
            val sig = siguiente?.takeIf { it.isNotBlank() }
            val titulo = if (ej == null) "Descanso" else "Descanso · $ej"
            val texto = pausa ?: sig ?: "Descansando"
            val grande = listOfNotNull(pausa, ej, sig).joinToString("\n").ifEmpty { "Descansando" }
            return VistaEnCurso(titulo, texto, grande, conHecha = false)
        }
        val det = detalle(proxima)
        val contador = proxima.contador?.takeIf { it.isNotBlank() }?.let { "Serie $it" }
        return when (orden) {
            EstadoOrden.NINGUNA -> VistaEnCurso(
                titulo = "Descanso · ${proxima.ejercicio}",
                texto = if (pausa != null) "$pausa · $det" else det,
                grande = listOfNotNull(pausa, proxima.ejercicio, proxima.texto, contador).joinToString("\n"),
                conHecha = true,
            )
            EstadoOrden.MARCANDO -> VistaEnCurso(
                titulo = "Marcando… · ${proxima.ejercicio}",
                texto = det,
                grande = listOfNotNull("Marcando como hecha…", proxima.ejercicio, proxima.texto, contador).joinToString("\n"),
                conHecha = false,
            )
            EstadoOrden.EN_COLA -> VistaEnCurso(
                titulo = "Hecha · ${proxima.ejercicio}",
                texto = COLA,
                grande = listOfNotNull(COLA, proxima.ejercicio, proxima.texto, contador).joinToString("\n"),
                conHecha = false,
            )
        }
    }
}
