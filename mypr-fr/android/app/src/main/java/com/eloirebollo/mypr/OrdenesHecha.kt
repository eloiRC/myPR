package com.eloirebollo.mypr

/** La serie que toca hacer a continuación, tal y como la empuja JS (todo el texto ya viene formateado). */
data class ProximaSerie(
    val serieId: Long,
    val entrenoId: Long,
    val ejercicio: String,
    /** «64 kg × 58 m», «80 kg × 8 reps»: el mismo formato que la tarjeta */
    val texto: String,
    /** «24/25»; null si no se conoce */
    val contador: String?,
)

/** Orden «Hecha» pulsada en la notificación y aún sin confirmar por JS. */
data class OrdenHecha(
    val serieId: Long,
    val entrenoId: Long,
    val ts: Long,
    /** true: había un plugin vivo al que avisar (JS la ejecutará enseguida); false: espera a que se abra la app */
    val porJs: Boolean,
)

enum class EstadoOrden { NINGUNA, MARCANDO, EN_COLA }

/**
 * Cola nativa de órdenes «Hecha»: Kotlin puro, sin Android. Persistida como texto
 * («serieId,entrenoId,ts,porJs» separado por «;») en SharedPreferences por DescansoAlmacen.
 * Idempotente: una serie solo puede estar una vez en la cola, por muchas veces que se toque el botón.
 */
object OrdenesHecha {
    /** Si JS no confirma en este plazo, la notificación pasa de «Marcando…» a «se guardará al abrir MyPR». */
    const val PLAZO_JS_MS = 5_000L
    /** Una orden tan vieja ya no se ejecuta (el entreno es otro): se descarta. */
    const val MAX_EDAD_MS = 12 * 3_600_000L
    const val MAX_ORDENES = 20
    /** Dos «Hecha» (o «Hecha» tras iniciar un descanso) con menos de esto entre sí: el segundo es un rebote y se ignora. */
    const val DOBLE_TOQUE_MS = 1_500L

    /**
     * ¿Se acepta el toque en «Hecha»? El botón lleva la serie que se veía al pintarlo (`serieVista`): solo vale si sigue siendo
     * la próxima actual (si no, la notificación estaba obsoleta: se ignora y se repinta) y no es un rebote del toque anterior.
     */
    fun aceptar(proximaSerieId: Long?, serieVista: Long?, ultimaAccionTs: Long, ahora: Long): Boolean =
        proximaSerieId != null && serieVista == proximaSerieId && (ultimaAccionTs <= 0L || ahora - ultimaAccionTs >= DOBLE_TOQUE_MS)

    /** Devuelve la lista nueva y si la orden es nueva (false = ya estaba: no se duplica ni se vuelve a avisar). */
    fun agregar(lista: List<OrdenHecha>, orden: OrdenHecha): Pair<List<OrdenHecha>, Boolean> {
        if (lista.any { it.serieId == orden.serieId }) return Pair(lista, false)
        return Pair((lista + orden).takeLast(MAX_ORDENES), true)
    }

    fun quitar(lista: List<OrdenHecha>, serieId: Long): List<OrdenHecha> = lista.filter { it.serieId != serieId }

    fun depurar(lista: List<OrdenHecha>, ahora: Long): List<OrdenHecha> = lista.filter { ahora - it.ts <= MAX_EDAD_MS }

    fun estado(lista: List<OrdenHecha>, serieId: Long, ahora: Long): EstadoOrden {
        val o = lista.firstOrNull { it.serieId == serieId } ?: return EstadoOrden.NINGUNA
        return if (o.porJs && ahora - o.ts < PLAZO_JS_MS) EstadoOrden.MARCANDO else EstadoOrden.EN_COLA
    }

    fun serializar(lista: List<OrdenHecha>): String =
        lista.joinToString(";") { "${it.serieId},${it.entrenoId},${it.ts},${if (it.porJs) 1 else 0}" }

    /** Tolerante: una entrada corrupta se ignora, nunca lanza. */
    fun leer(texto: String?): List<OrdenHecha> {
        if (texto.isNullOrBlank()) return emptyList()
        return texto.split(";").mapNotNull { trozo ->
            val p = trozo.split(",")
            if (p.size != 4) return@mapNotNull null
            val serie = p[0].toLongOrNull() ?: return@mapNotNull null
            val entreno = p[1].toLongOrNull() ?: return@mapNotNull null
            val ts = p[2].toLongOrNull() ?: return@mapNotNull null
            OrdenHecha(serie, entreno, ts, p[3] == "1")
        }.distinctBy { it.serieId }
    }
}
