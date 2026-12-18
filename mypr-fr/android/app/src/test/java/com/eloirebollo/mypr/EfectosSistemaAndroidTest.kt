package com.eloirebollo.mypr

import android.view.HapticFeedbackConstants
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test

class EfectosSistemaAndroidTest {
    @Test fun cadaEfectoUsaSuConstanteReal() {
        assertEquals(HapticFeedbackConstants.CONFIRM, EfectoSistema.CONFIRM.constante())
        assertEquals(HapticFeedbackConstants.REJECT, EfectoSistema.REJECT.constante())
        assertEquals(HapticFeedbackConstants.SEGMENT_TICK, EfectoSistema.SEGMENT_TICK.constante())
        assertEquals(HapticFeedbackConstants.TOGGLE_OFF, EfectoSistema.TOGGLE_OFF.constante())
    }

    @Test fun segmentTickNoEsElFrecuente() {
        // El id 27 es SEGMENT_FREQUENT_TICK (más flojo): no debe usarse para el tick de tarjetas
        assertNotEquals(HapticFeedbackConstants.SEGMENT_FREQUENT_TICK, EfectoSistema.SEGMENT_TICK.constante())
    }

    @Test fun deshacerYErrorUsanSistemaDesdeSuApi() {
        assertEquals(EfectoSistema.TOGGLE_OFF, PatronesHaptico.efectoSistema(PatronesHaptico.DESHACER, 34))
        assertEquals(null, PatronesHaptico.efectoSistema(PatronesHaptico.DESHACER, 33))
        assertEquals(EfectoSistema.REJECT, PatronesHaptico.efectoSistema(PatronesHaptico.ERROR, 30))
        assertEquals(null, PatronesHaptico.efectoSistema(PatronesHaptico.ERROR, 29))
    }

    @Test fun muyFuerteYMaximaDejanDeUsarElSistema() {
        assertEquals(EfectoSistema.REJECT, PatronesHaptico.efectoSistema(PatronesHaptico.ERROR, 34, Intensidad.FUERTE))
        assertEquals(null, PatronesHaptico.efectoSistema(PatronesHaptico.ERROR, 34, Intensidad.MUY_FUERTE))
        assertEquals(null, PatronesHaptico.efectoSistema(PatronesHaptico.DESHACER, 34, Intensidad.MAXIMA))
    }
}
