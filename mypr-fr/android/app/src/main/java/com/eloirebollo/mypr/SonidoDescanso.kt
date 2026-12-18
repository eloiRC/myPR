package com.eloirebollo.mypr

/** Sonido del aviso de fin del descanso. Lo guardado y lo que viaja por el plugin es `clave`. */
enum class TipoSonido(val clave: String) {
    /** Tono de alarma por defecto del sistema, por el volumen de alarma (suena aunque el móvil esté en silencio). */
    ALARMA("alarma"),
    /** Tono de notificación del sistema: respeta el modo silencio. */
    NOTIFICACION("notificacion"),
    /** Dos «taps» secos propios (res/raw/tap_fin), por el volumen de alarma. */
    TAP("tap");

    companion object {
        fun desde(clave: String?): TipoSonido? = entries.firstOrNull { it.clave == clave }
    }
}

/** Uso de audio del canal (sin android.*: DescansoNotificaciones.construirCanalFin y SonidoPrueba lo traducen a AudioAttributes.USAGE_*). */
enum class UsoAudio { ALARMA, NOTIFICACION }

/** De dónde sale el sonido del canal. */
enum class OrigenSonido { ALARMA_SISTEMA, NOTIFICACION_SISTEMA, RECURSO_TAP }

/** Todo lo que hace falta para crear un canal de fin de descanso. */
data class CanalFin(
    val id: String,
    val nombre: String,
    val descripcion: String,
    val uso: UsoAudio,
    val origen: OrigenSonido,
    val vibra: Boolean,
)

/** Lógica pura de elegir sonido y canal: los ajustes de un canal no se pueden cambiar tras crearlo, así que cada combinación tiene su id. */
object SonidoDescanso {
    /** Quien no cambia nada sigue con el sonido de siempre. */
    val POR_DEFECTO = TipoSonido.ALARMA

    /** Nombre (sin extensión) del recurso res/raw del tap. */
    const val RECURSO_TAP = "tap_fin"

    /** Sufijo de los canales sin vibración (intensidad háptica «apagado»). */
    const val SUFIJO_MUDO = "_sin_vib"

    /** Valor guardado antiguo (boolean `sonidoComoAlarma`): true → alarma, false → notificación. */
    fun desdeLegado(comoAlarma: Boolean?): TipoSonido? = when (comoAlarma) {
        null -> null
        true -> TipoSonido.ALARMA
        false -> TipoSonido.NOTIFICACION
    }

    /**
     * Lee lo guardado en las preferencias sin fiarse del tipo: `nuevo` (clave actual, texto) manda sobre `legado`
     * (boolean antiguo `sonidoComoAlarma`); un valor de otro tipo o desconocido se ignora; sin nada, el valor por defecto.
     */
    fun leerGuardado(nuevo: Any?, legado: Any?): TipoSonido =
        resolver(nuevo as? String, legado as? Boolean) ?: POR_DEFECTO

    /** `sonido` (nuevo) manda sobre `sonidoComoAlarma` (legado); null si no llega ninguno válido. */
    fun resolver(sonido: String?, comoAlarmaLegado: Boolean?): TipoSonido? =
        TipoSonido.desde(sonido) ?: desdeLegado(comoAlarmaLegado)

    private fun base(tipo: TipoSonido): String = when (tipo) {
        TipoSonido.ALARMA -> "descanso_fin_alarma"
        TipoSonido.NOTIFICACION -> "descanso_fin_notif"
        TipoSonido.TAP -> "descanso_fin_tap"
    }

    fun canal(tipo: TipoSonido, sinVibracion: Boolean): CanalFin {
        val nombre = when (tipo) {
            TipoSonido.ALARMA -> "Fin del descanso (como alarma"
            TipoSonido.NOTIFICACION -> "Fin del descanso (como notificación"
            TipoSonido.TAP -> "Fin del descanso (tap"
        }
        val descripcion = when {
            sinVibracion -> "Se usa cuando la vibración de la app está desactivada"
            tipo == TipoSonido.ALARMA -> "Suena aunque el móvil esté en silencio"
            tipo == TipoSonido.NOTIFICACION -> "Respeta el modo silencio del móvil"
            else -> "Pitido corto; suena aunque el móvil esté en silencio"
        }
        return CanalFin(
            id = base(tipo) + if (sinVibracion) SUFIJO_MUDO else "",
            nombre = nombre + if (sinVibracion) ", sin vibración)" else ")",
            descripcion = descripcion,
            uso = if (tipo == TipoSonido.NOTIFICACION) UsoAudio.NOTIFICACION else UsoAudio.ALARMA,
            origen = when (tipo) {
                TipoSonido.ALARMA -> OrigenSonido.ALARMA_SISTEMA
                TipoSonido.NOTIFICACION -> OrigenSonido.NOTIFICACION_SISTEMA
                TipoSonido.TAP -> OrigenSonido.RECURSO_TAP
            },
            vibra = !sinVibracion,
        )
    }

    /** Canal que toca según el sonido y si la háptica está apagada. */
    fun canalPara(tipo: TipoSonido, hapticaApagada: Boolean): CanalFin = canal(tipo, hapticaApagada)
}
