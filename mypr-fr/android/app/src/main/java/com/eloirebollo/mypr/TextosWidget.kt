package com.eloirebollo.mypr

enum class ModoWidget { SIN_ENTRENO, COMPLETADO, SERIE }

/** Botón secundario del descanso: «+15 s» (corriendo) o «Seguir» (en pausa); reutiliza las acciones ya existentes del receptor. */
enum class AccionDescansoWidget { MAS15, SEGUIR }

data class DescansoWidget(
    val enPausa: Boolean,
    /** Instante de fin (reloj de pared) si corre; 0 en pausa */
    val finMs: Long,
    /** «Pausa 1:23», corto para caber junto a dos chips (solo en pausa; corriendo lo dibuja el Chronometer) */
    val textoPausa: String?,
    val etiquetaAccion: String,
    val accion: AccionDescansoWidget,
)

/** Lo que enseña el widget ya resuelto (sin nada de Android). Un null en un texto = esa línea no se muestra. */
data class VistaWidget(
    val modo: ModoWidget,
    /** Línea pequeña superior (lima): «Serie 24/25», «Marcando…», «Hecha» */
    val kicker: String?,
    /** Línea principal: ejercicio, «Serie 24/25» con los pesos ocultos o el mensaje de estado */
    val titulo: String,
    /** «64 kg × 58 m» */
    val detalle: String?,
    /** «Hecha · se guardará al abrir MyPR» (sustituye al detalle) */
    val estado: String?,
    /** null = sin botón principal */
    val botonTexto: String?,
    val botonActivo: Boolean,
    /** Serie a la que va ligado el botón (identidad del PendingIntent y guarda anti-obsoleto del receptor) */
    val serieId: Long?,
    val descripcionBoton: String?,
    val descanso: DescansoWidget?,
    /** Entreno de la serie mostrada (a él lleva el toque en el cuerpo); null si no hay serie */
    val entrenoId: Long? = null,
)

/** Origen de una acción del receptor: el widget marca su intent para poder exigir desbloqueo (la notificación ya lo exige ella). */
object OrigenAccion {
    const val EXTRA = "origen"
    const val WIDGET = "widget"
    const val AVISO_DESBLOQUEA = "Desbloquea para marcar"

    /** false = ignorar la acción: viene del widget, el dispositivo está bloqueado y no se permite bloqueado. */
    fun permitir(origen: String?, bloqueado: Boolean, permitirBloqueado: Boolean): Boolean =
        origen != WIDGET || !bloqueado || permitirBloqueado
}

/** Textos y estados del widget del entreno: Kotlin puro y testeable. Reutiliza TextosDescanso y OrdenesHecha. */
object TextosWidget {
    const val SIN_ENTRENO = "Sin entreno en curso"
    const val TOCA_PARA_ABRIR = "Toca para abrir MyPR"
    const val BOTON_HECHA = "HECHA"
    const val BOTON_MARCANDO = "MARCANDO…"
    const val BOTON_EN_COLA = "EN COLA"
    const val ETIQUETA_MAS15 = "+15 s"
    const val ETIQUETA_SEGUIR = "Seguir"
    const val ETIQUETA_SALTAR = TextosDescanso.ACCION_SALTAR
    const val DESCRIPCION_SALTAR = "Saltar el descanso"

    /** Un «Entreno completado» se enseña como mucho este tiempo. */
    const val COMPLETADO_MAX_MS = 6 * 3_600_000L
    /** Una serie próxima más vieja que esto ya no es de un entreno en curso: ni se enseña ni HECHA la marca. */
    const val PROXIMA_MAX_MS = 3 * 3_600_000L // la misma ventana que PROXIMA_VIGENTE_MS de JS

    /** Por debajo de este ancho (dp) o alto cabe el layout compacto (2x2), no el de 4x2. */
    const val ANCHO_NORMAL_DP = 240
    const val ALTO_NORMAL_DP = 90

    fun esCompacto(anchoDp: Int, altoDp: Int): Boolean =
        (anchoDp in 1 until ANCHO_NORMAL_DP) || (altoDp in 1 until ALTO_NORMAL_DP)

    /** Por debajo de este alto (dp) el 4x2 no cabe con la franja del descanso y la línea secundaria a la vez. */
    const val ALTO_HOLGADO_DP = 130

    /** Por debajo de este alto el layout alto oculta el ejercicio mientras corre el descanso (si no, HECHA se sale). */
    const val ALTO_CON_DETALLE_DP = 250

    /** Poco espacio vertical: compacto, alto conocido por debajo de ALTO_HOLGADO_DP, o layout alto aún justo (< ALTO_CON_DETALLE_DP). */
    fun esBajo(compacto: Boolean, altoDp: Int): Boolean =
        compacto || (altoDp in 1 until ALTO_HOLGADO_DP) || (esAlto(compacto, altoDp) && altoDp < ALTO_CON_DETALLE_DP)

    /** Por debajo de este ancho (dp) el layout normal no tiene sitio para cronómetro + «+15 s» + «Saltar»: se omite «+15 s». */
    const val ANCHO_HOLGADO_DP = 340

    fun esEstrecho(anchoDp: Int): Boolean = anchoDp in 1 until ANCHO_HOLGADO_DP

    /** Desde este alto (dp) el widget usa el layout alto (datos grandes, descanso en panel y HECHA a ancho completo). */
    const val ALTO_ALTO_DP = 200

    /** Layout alto: no compacto y con alto conocido de ALTO_ALTO_DP o más (sin dato: layout normal). */
    fun esAlto(compacto: Boolean, altoDp: Int): Boolean = !compacto && altoDp >= ALTO_ALTO_DP

    /** Texto grande del widget: en una serie con pesos, el dato (peso × reps); en el resto, el título. */
    fun principal(v: VistaWidget): String = if (v.modo == ModoWidget.SERIE && v.detalle != null) v.detalle else v.titulo

    /** Texto secundario: el ejercicio (si el grande es el dato) o el detalle del resto de estados. */
    fun secundario(v: VistaWidget): String? = if (v.modo == ModoWidget.SERIE && v.detalle != null) v.titulo else v.detalle

    /** ts <= 0: serie guardada por una versión sin marca de tiempo; se acepta. */
    fun proximaVigente(ts: Long, ahora: Long): Boolean = ts <= 0L || ahora - ts <= PROXIMA_MAX_MS

    /** Toque en el cuerpo: el entreno de la serie mostrada, o la lista; nunca /entreno/actual (que crearía el de hoy). */
    fun uriCuerpo(entrenoId: Long?): String =
        if (entrenoId != null && entrenoId > 0) "mypr://app/entreno/$entrenoId" else "mypr://app/entrenos"

    /**
     * Cuándo hay que repintar solo (sin ninguna acción): el primer vencimiento entre la serie próxima, el «completado» y el
     * «Marcando…». null = nada que vigilar. Solo vencimientos futuros; uno ya vencido se repinta en el momento (devuelve ahora).
     */
    fun proximoVencimiento(hayProxima: Boolean, proximaTs: Long, completadoTs: Long, marcandoTs: Long?, ahora: Long): Long? {
        val c = mutableListOf<Long>()
        if (hayProxima && proximaTs > 0L) c += proximaTs + PROXIMA_MAX_MS + 1_000L
        if (completadoTs > 0L) c += completadoTs + COMPLETADO_MAX_MS + 1_000L
        if (marcandoTs != null) c += marcandoTs + OrdenesHecha.PLAZO_JS_MS + 500L
        return c.minOrNull()?.let { maxOf(it, ahora + 1_000L) }
    }

    fun completadoVigente(ts: Long, ahora: Long): Boolean = ts > 0L && ahora - ts in 0..COMPLETADO_MAX_MS

    fun descanso(e: EstadoDescanso?, ahora: Long): DescansoWidget? {
        if (e == null) return null
        if (e.enPausa) {
            return DescansoWidget(
                true, 0L, "Pausa ${EstadoDescanso.formatearMmSs(e.restanteMs(ahora))}", ETIQUETA_SEGUIR, AccionDescansoWidget.SEGUIR,
            )
        }
        val fin = e.finMs ?: return null
        if (e.haTerminado(ahora)) return null // la alarma de fin está a punto de retirarlo
        return DescansoWidget(false, fin, null, ETIQUETA_MAS15, AccionDescansoWidget.MAS15)
    }

    /**
     * Qué enseñar. `proxima`/`proximaTs` son la serie guardada (null si no hay), `completadoTs` la marca del último entreno
     * completado (0 = ninguna), `ocultarPesos` el ajuste de privacidad: solo «Serie 24/25» + botón, sin ejercicio ni pesos.
     */
    fun vista(
        proxima: ProximaSerie?,
        proximaTs: Long,
        orden: EstadoOrden,
        e: EstadoDescanso?,
        completadoTs: Long,
        ocultarPesos: Boolean,
        ahora: Long,
    ): VistaWidget {
        val d = descanso(e, ahora)
        val serie = proxima?.takeIf { proximaVigente(proximaTs, ahora) }
        if (serie == null) {
            if (completadoVigente(completadoTs, ahora)) {
                return VistaWidget(
                    ModoWidget.COMPLETADO, "MyPR", TextosDescanso.COMPLETADO_TITULO, TextosDescanso.COMPLETADO_TEXTO, null,
                    null, false, null, null, d,
                )
            }
            // Descanso manual sin serie conocida: solo cuenta atrás, sin «Hecha» (igual que la notificación)
            if (d != null) {
                return VistaWidget(ModoWidget.SIN_ENTRENO, "MyPR", TextosDescanso.TITULO_PUBLICO, null, null, null, false, null, null, d)
            }
            return VistaWidget(ModoWidget.SIN_ENTRENO, "MyPR", SIN_ENTRENO, TOCA_PARA_ABRIR, null, null, false, null, null, null)
        }
        val contador = serie.contador?.takeIf { it.isNotBlank() }?.let { "Serie $it" }
        val nombre = serie.ejercicio
        val titulo = if (ocultarPesos) (contador ?: "Próxima serie") else nombre
        val detalle = if (ocultarPesos) null else serie.texto
        // Con los pesos ocultos el contador ya es el título: no se repite arriba
        val kickerBase = if (ocultarPesos) null else contador
        val descripcion = if (ocultarPesos) "Marcar la serie como hecha" else "Marcar como hecha: $nombre, ${serie.texto}"
        return when (orden) {
            EstadoOrden.NINGUNA -> VistaWidget(
                ModoWidget.SERIE, kickerBase, titulo, detalle, null, BOTON_HECHA, true, serie.serieId, descripcion, d, serie.entrenoId,
            )
            EstadoOrden.MARCANDO -> VistaWidget(
                ModoWidget.SERIE, "Marcando…", titulo, detalle, null, BOTON_MARCANDO, false, serie.serieId, null, d, serie.entrenoId,
            )
            EstadoOrden.EN_COLA -> VistaWidget(
                ModoWidget.SERIE, "Hecha", titulo, null, TextosDescanso.COLA, BOTON_EN_COLA, false, serie.serieId, null, d, serie.entrenoId,
            )
        }
    }
}
