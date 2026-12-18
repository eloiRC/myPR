package com.eloirebollo.mypr

/**
 * Lógica pura de la háptica (sin android.*): patrones, escalado por intensidad y elección de vía de reproducción.
 * Todo lo que toca el vibrador está en HapticoMotor; aquí solo hay datos y funciones comprobables con JUnit.
 */
/**
 * `factor` multiplica escalas de primitivas y amplitudes de onda (con tope en 1 / 255): hasta FUERTE (1) solo baja;
 * por encima de 1 (MUY_FUERTE, MAXIMA) sube los toques flojos del patrón, que es lo único que se puede reforzar cuando lo fuerte ya está al máximo.
 * `alargue` multiplica la duración de los pulsos de las ondas (más masa en movimiento = más fuerza percibida), con tope PULSO_MAX_MS.
 * `propio` = en estos niveles los efectos del sistema (tick, deshacer, error), que no admiten escala, se sustituyen por el patrón propio escalado.
 */
enum class Intensidad(val clave: String, val factor: Float, val alargue: Float = 1f, val propio: Boolean = false) {
    APAGADO("apagado", 0f),
    SUAVE("suave", 0.5f),
    NORMAL("normal", 0.9f),
    FUERTE("fuerte", 1f),
    MUY_FUERTE("muyfuerte", 1.35f, alargue = 1.25f, propio = true),
    MAXIMA("maxima", 1.8f, alargue = 1.5f, propio = true);

    companion object {
        val DEFECTO = NORMAL

        /** Clave desconocida o ausente = intensidad por defecto (nunca lanza). */
        fun desde(clave: String?): Intensidad = values().firstOrNull { it.clave == clave?.trim()?.lowercase() } ?: DEFECTO
    }
}

/** Primitivas de VibrationEffect.Composition (CLICK, TICK, QUICK_RISE... son de API 30; THUD y LOW_TICK, de API 31). El id coincide con las constantes PRIMITIVE_* de Android. */
enum class Primitiva(val id: Int) {
    CLICK(1), THUD(2), QUICK_RISE(4), SLOW_RISE(5), QUICK_FALL(6), TICK(7), LOW_TICK(8)
}

/** Efectos predefinidos (API 29). El id coincide con VibrationEffect.EFFECT_*. */
enum class Predefinido(val id: Int) {
    CLICK(0), DOUBLE_CLICK(1), TICK(2), HEAVY_CLICK(5)
}

/**
 * Efectos afinados por el propio sistema (View.performHapticFeedback), los que usan las apps con mejor tacto en Pixel.
 * Se traducen a HapticFeedbackConstants en EfectosSistemaAndroid (nunca por número a mano); sdkMin es la API desde la que existe.
 * No admiten escala de intensidad: hasta «Fuerte» solo se apagan con «Desactivada»; en «Muy fuerte» y «Máxima» se
 * sustituyen por el patrón propio escalado (ver Intensidad.propio y efectoSistema), para que el ajuste llegue a todo.
 */
enum class EfectoSistema(val sdkMin: Int) {
    CONFIRM(30), REJECT(30), SEGMENT_TICK(34), TOGGLE_OFF(34)
}

data class PasoPrimitiva(val primitiva: Primitiva, val escala: Float, val retrasoMs: Int)

/** Forma de onda con amplitud (reserva sin primitivas). tiempos[0] es la espera inicial; las amplitudes van de 0 a 255. */
data class Onda(val tiemposMs: List<Long>, val amplitudes: List<Int>) {
    init {
        require(tiemposMs.size == amplitudes.size) { "tiempos y amplitudes deben tener el mismo tamaño" }
    }

    val duracionMs: Long get() = tiemposMs.sum()
}

data class Patron(
    val nombre: String,
    val primitivas: List<PasoPrimitiva>,
    val onda: Onda,
    val predefinido: Predefinido,
    /** Aviso que no depende del ajuste táctil del sistema (fin del descanso: es una alarma, no una respuesta al toque) */
    val esAlarma: Boolean = false,
    /** Efecto del sistema preferido cuando el dispositivo lo soporta (null = siempre el patrón propio) */
    val sistema: EfectoSistema? = null,
)

enum class Via { SISTEMA, COMPOSICION, ONDA_AMPLITUD, PREDEFINIDO, ONDA_SIMPLE }

object PatronesHaptico {
    /** Mismos tiempos que la vibración del canal de notificación del fin del descanso: una sola fuente. */
    val FIN_DESCANSO_TIEMPOS: List<Long> = listOf(0, 400, 150, 400, 150, 700)
    val COACH_TIEMPOS: List<Long> = listOf(0, 60, 80, 90)

    private fun p(prim: Primitiva, escala: Float, retraso: Int = 0) = PasoPrimitiva(prim, escala, retraso)

    val TICK = Patron(
        "tick",
        listOf(p(Primitiva.TICK, 0.5f)),
        Onda(listOf(0, 8), listOf(0, 70)),
        Predefinido.TICK,
        sistema = EfectoSistema.SEGMENT_TICK,
    )
    val HECHA = Patron(
        "hecha",
        // «Ta-dum» con remate: subida rápida, golpe seco, clic y un último tic que da la sensación de encajar
        listOf(p(Primitiva.QUICK_RISE, 0.5f), p(Primitiva.THUD, 1f, 30), p(Primitiva.CLICK, 0.9f, 80), p(Primitiva.TICK, 0.6f, 70)),
        Onda(listOf(0, 25, 30, 40, 50, 30, 50, 15), listOf(0, 110, 0, 255, 0, 220, 0, 130)),
        Predefinido.HEAVY_CLICK,
    )
    val RECORD = Patron(
        "record",
        listOf(p(Primitiva.LOW_TICK, 0.45f), p(Primitiva.CLICK, 0.7f, 80), p(Primitiva.CLICK, 1f, 80)),
        Onda(listOf(0, 14, 70, 18, 70, 30), listOf(0, 90, 0, 170, 0, 255)),
        Predefinido.HEAVY_CLICK,
    )
    val FIN_DESCANSO = Patron(
        "finDescanso",
        listOf(p(Primitiva.SLOW_RISE, 1f), p(Primitiva.THUD, 1f, 120), p(Primitiva.CLICK, 1f, 90), p(Primitiva.THUD, 1f, 90), p(Primitiva.CLICK, 1f, 90)),
        Onda(FIN_DESCANSO_TIEMPOS, listOf(0, 255, 0, 255, 0, 255)),
        Predefinido.HEAVY_CLICK,
        esAlarma = true,
    )
    val BORRAR = Patron(
        "borrar",
        listOf(p(Primitiva.CLICK, 0.9f), p(Primitiva.LOW_TICK, 0.7f, 90)),
        Onda(listOf(0, 30, 80, 25), listOf(0, 220, 0, 150)),
        Predefinido.DOUBLE_CLICK,
    )
    val DESHACER = Patron(
        "deshacer",
        listOf(p(Primitiva.CLICK, 0.7f)),
        Onda(listOf(0, 20), listOf(0, 170)),
        Predefinido.CLICK,
        sistema = EfectoSistema.TOGGLE_OFF,
    )
    val ERROR = Patron(
        "error",
        listOf(p(Primitiva.THUD, 1f), p(Primitiva.THUD, 1f, 90)),
        Onda(listOf(0, 45, 70, 45), listOf(0, 255, 0, 255)),
        Predefinido.HEAVY_CLICK,
        sistema = EfectoSistema.REJECT,
    )
    val COACH = Patron(
        "coach",
        listOf(p(Primitiva.LOW_TICK, 0.5f), p(Primitiva.TICK, 0.7f, 100)),
        Onda(listOf(0, 15, 90, 15), listOf(0, 90, 0, 140)),
        Predefinido.TICK,
    )

    val TODOS: List<Patron> = listOf(TICK, HECHA, RECORD, FIN_DESCANSO, BORRAR, DESHACER, ERROR, COACH)

    fun porNombre(nombre: String?): Patron? = TODOS.firstOrNull { it.nombre == nombre }

    /**
     * Efecto del sistema a usar, o null si hay que reproducir el patrón propio (sin efecto, API insuficiente, alarma o
     * intensidad alta). Porqué: el efecto del sistema tiene una fuerza fija que no se puede subir; a «Muy fuerte» y «Máxima»
     * el usuario pide más y solo el patrón propio (amplitud reforzada y pulsos más largos) puede dársela.
     */
    fun efectoSistema(p: Patron, sdk: Int, i: Intensidad = Intensidad.NORMAL): EfectoSistema? =
        p.sistema?.takeIf { !p.esAlarma && !i.propio && sdk >= it.sdkMin }

    /** Amplitud mínima que se nota: por debajo el motor no llega a mover la masa. */
    const val AMPLITUD_MIN = 12
    const val ESCALA_MIN = 0.1f

    /** Un pulso de un toque (no alarma) nunca pasa de aquí al alargarlo; los que ya son más largos no se tocan. */
    const val PULSO_MAX_MS = 120L

    /** null = intensidad apagada (no se reproduce nada). */
    fun escalarPrimitivas(p: Patron, i: Intensidad): List<PasoPrimitiva>? {
        if (i == Intensidad.APAGADO) return null
        return p.primitivas.map { it.copy(escala = (it.escala * i.factor).coerceIn(ESCALA_MIN, 1f)) }
    }

    /**
     * Las pausas (amplitud 0) y sus tiempos se conservan; los pulsos se escalan sin bajar de AMPLITUD_MIN ni pasar de 255 y,
     * con alargue > 1, duran más (hasta PULSO_MAX_MS, sin acortar nunca un pulso ya más largo ni alargar una alarma).
     */
    fun escalarOnda(p: Patron, i: Intensidad): Onda? {
        if (i == Intensidad.APAGADO) return null
        val amps = p.onda.amplitudes.map { a -> if (a <= 0) 0 else Math.round(a * i.factor).coerceIn(AMPLITUD_MIN, 255) }
        val tiempos = p.onda.tiemposMs.mapIndexed { k, t ->
            if (p.esAlarma || p.onda.amplitudes[k] <= 0 || i.alargue <= 1f) t
            else maxOf(t, minOf(Math.round(t * i.alargue).toLong(), PULSO_MAX_MS))
        }
        return Onda(tiempos, amps)
    }

    /**
     * Cómo se reproduce según el dispositivo: composición con primitivas (API 30+ y todas soportadas), onda con amplitud
     * (permite escalar), efecto predefinido (API 29+, sin control de amplitud) o onda simple (todo o nada).
     */
    fun elegirVia(sdk: Int, primitivasSoportadas: Boolean, controlAmplitud: Boolean): Via = viaGeneral(sdk, primitivasSoportadas, controlAmplitud)

    /**
     * Vía para un patrón concreto: una alarma (fin del descanso) usa siempre la onda larga, que es lo que se nota en el
     * bolsillo; ni la composición (unos 600 ms) ni un único efecto predefinido bastan.
     */
    fun viaPara(p: Patron, sdk: Int, primitivasSoportadas: Boolean, controlAmplitud: Boolean, i: Intensidad = Intensidad.NORMAL): Via = when {
        p.esAlarma -> if (controlAmplitud) Via.ONDA_AMPLITUD else Via.ONDA_SIMPLE
        // «Máxima»: las primitivas ya están al tope de escala y no se pueden alargar; la onda con amplitud 255 y pulsos más largos mueve más masa
        i == Intensidad.MAXIMA && controlAmplitud -> Via.ONDA_AMPLITUD
        else -> viaGeneral(sdk, primitivasSoportadas, controlAmplitud)
    }

    private fun viaGeneral(sdk: Int, primitivasSoportadas: Boolean, controlAmplitud: Boolean): Via = when {
        sdk >= 30 && primitivasSoportadas -> Via.COMPOSICION
        controlAmplitud -> Via.ONDA_AMPLITUD
        sdk >= 29 -> Via.PREDEFINIDO
        else -> Via.ONDA_SIMPLE
    }

    /**
     * ¿Se reproduce? Con la intensidad apagada nunca; el ajuste táctil del sistema (Ajustes > Sonido y vibración) corta las
     * respuestas al toque, pero no las alarmas (fin del descanso); sin vibrador, nada.
     */
    fun debeVibrar(i: Intensidad, p: Patron, haptico: Boolean, hayVibrador: Boolean): Boolean {
        if (!hayVibrador || i == Intensidad.APAGADO) return false
        return p.esAlarma || haptico
    }
}
