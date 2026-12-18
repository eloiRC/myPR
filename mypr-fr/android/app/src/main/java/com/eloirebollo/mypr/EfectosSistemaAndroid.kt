package com.eloirebollo.mypr

import android.view.HapticFeedbackConstants

/**
 * Traducción de EfectoSistema a las constantes reales de HapticFeedbackConstants (son static final: se incrustan al compilar,
 * así que también se pueden comprobar en un test JVM sin Android).
 */
fun EfectoSistema.constante(): Int = when (this) {
    EfectoSistema.CONFIRM -> HapticFeedbackConstants.CONFIRM
    EfectoSistema.REJECT -> HapticFeedbackConstants.REJECT
    EfectoSistema.SEGMENT_TICK -> HapticFeedbackConstants.SEGMENT_TICK
    EfectoSistema.TOGGLE_OFF -> HapticFeedbackConstants.TOGGLE_OFF
}
