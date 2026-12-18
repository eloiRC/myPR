package com.eloirebollo.mypr

import android.content.Context
import android.os.Build
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.media.AudioAttributes
import android.provider.Settings
import android.util.Log
import android.view.View

/**
 * Reproduce los patrones en el vibrador. La lógica (qué patrón, qué escala, qué vía) está en PatronesHaptico;
 * aquí solo se traduce a llamadas de Android. Nunca lanza: un fallo de háptica no debe romper nada.
 */
object HapticoMotor {
    private const val TAG = "Haptico"

    private fun vibrador(ctx: Context): Vibrator? = try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            (ctx.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)?.defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            ctx.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
        }
    } catch (t: Throwable) {
        null
    }

    /** «Vibración al tocar» de Ajustes > Sonido y vibración; si no se puede leer se asume activada. */
    private fun hapticoSistema(ctx: Context): Boolean = try {
        Settings.System.getInt(ctx.applicationContext.contentResolver, Settings.System.HAPTIC_FEEDBACK_ENABLED, 1) != 0
    } catch (t: Throwable) {
        true
    }

    private fun primitiva(p: Primitiva): Int = when (p) {
        Primitiva.CLICK -> VibrationEffect.Composition.PRIMITIVE_CLICK
        Primitiva.THUD -> VibrationEffect.Composition.PRIMITIVE_THUD
        Primitiva.QUICK_RISE -> VibrationEffect.Composition.PRIMITIVE_QUICK_RISE
        Primitiva.SLOW_RISE -> VibrationEffect.Composition.PRIMITIVE_SLOW_RISE
        Primitiva.QUICK_FALL -> VibrationEffect.Composition.PRIMITIVE_QUICK_FALL
        Primitiva.TICK -> VibrationEffect.Composition.PRIMITIVE_TICK
        Primitiva.LOW_TICK -> VibrationEffect.Composition.PRIMITIVE_LOW_TICK
    }

    private fun predefinido(p: Predefinido): Int = when (p) {
        Predefinido.CLICK -> VibrationEffect.EFFECT_CLICK
        Predefinido.DOUBLE_CLICK -> VibrationEffect.EFFECT_DOUBLE_CLICK
        Predefinido.TICK -> VibrationEffect.EFFECT_TICK
        Predefinido.HEAVY_CLICK -> VibrationEffect.EFFECT_HEAVY_CLICK
    }

    private fun primitivasSoportadas(v: Vibrator, pasos: List<PasoPrimitiva>): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return false
        return try {
            v.areAllPrimitivesSupported(*pasos.map { primitiva(it.primitiva) }.toIntArray())
        } catch (t: Throwable) {
            false
        }
    }

    /** Capacidades para mostrarlas en la pantalla de pruebas y en los registros. */
    fun via(ctx: Context): Via? {
        val v = vibrador(ctx)?.takeIf { it.hasVibrator() } ?: return null
        return PatronesHaptico.elegirVia(Build.VERSION.SDK_INT, primitivasSoportadas(v, PatronesHaptico.TODOS.flatMap { it.primitivas }), v.hasAmplitudeControl())
    }

    /** Devuelve la vía usada, o null si no se reprodujo (apagado, sin vibrador, ajuste del sistema o error). */
    fun reproducir(ctx: Context, patron: Patron, intensidad: Intensidad = HapticoAlmacen.intensidad(ctx), vista: View? = null): Via? {
        // Efecto del sistema (afinado por el fabricante): respeta el ajuste táctil del sistema; hasta «Fuerte» solo se apaga con «Desactivada», y en «Muy fuerte»/«Máxima» se usa el patrón propio escalado
        val sistema = PatronesHaptico.efectoSistema(patron, Build.VERSION.SDK_INT, intensidad)
        if (vista != null && sistema != null && intensidad != Intensidad.APAGADO) {
            try {
                vista.post { try { vista.performHapticFeedback(sistema.constante()) } catch (t: Throwable) { Log.w(TAG, "performHapticFeedback", t) } }
                return Via.SISTEMA
            } catch (t: Throwable) {
                Log.w(TAG, "No se pudo lanzar el efecto del sistema", t)
            }
        }
        val v = vibrador(ctx)
        val hay = v?.hasVibrator() == true
        if (v == null || !PatronesHaptico.debeVibrar(intensidad, patron, hapticoSistema(ctx), hay)) return null
        return try {
            val via = PatronesHaptico.viaPara(patron, Build.VERSION.SDK_INT, primitivasSoportadas(v, patron.primitivas), v.hasAmplitudeControl(), intensidad)
            val efecto = when (via) {
                Via.COMPOSICION -> {
                    val c = VibrationEffect.startComposition()
                    for (p in PatronesHaptico.escalarPrimitivas(patron, intensidad)!!) c.addPrimitive(primitiva(p.primitiva), p.escala, p.retrasoMs)
                    c.compose()
                }
                Via.ONDA_AMPLITUD -> {
                    val o = PatronesHaptico.escalarOnda(patron, intensidad)!!
                    VibrationEffect.createWaveform(o.tiemposMs.toLongArray(), o.amplitudes.toIntArray(), -1)
                }
                Via.PREDEFINIDO -> VibrationEffect.createPredefined(predefinido(patron.predefinido))
                Via.SISTEMA -> error("La vía SISTEMA no pasa por el vibrador") // viaPara nunca la devuelve
                Via.ONDA_SIMPLE -> VibrationEffect.createWaveform(patron.onda.tiemposMs.toLongArray(), -1)
            }
            lanzar(v, efecto, patron.esAlarma)
            via
        } catch (t: Throwable) {
            Log.w(TAG, "No se pudo reproducir ${patron.nombre}", t)
            null
        }
    }

    /** Las respuestas al toque van como «touch» (el sistema las apaga si el usuario quitó la vibración al tocar); el fin del descanso, como alarma. */
    private fun lanzar(v: Vibrator, e: VibrationEffect, alarma: Boolean) {
        if (Build.VERSION.SDK_INT >= 33) {
            val usos = if (alarma) VibrationAttributes.USAGE_ALARM else VibrationAttributes.USAGE_TOUCH
            v.vibrate(e, VibrationAttributes.createForUsage(usos))
        } else {
            val a = AudioAttributes.Builder()
                .setUsage(if (alarma) AudioAttributes.USAGE_ALARM else AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
            @Suppress("DEPRECATION")
            v.vibrate(e, a)
        }
    }

    fun cancelar(ctx: Context) {
        try { vibrador(ctx)?.cancel() } catch (t: Throwable) { Log.w(TAG, "No se pudo cancelar", t) }
    }
}
