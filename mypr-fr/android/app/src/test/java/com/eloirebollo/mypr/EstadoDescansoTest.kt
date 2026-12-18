package com.eloirebollo.mypr

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

class EstadoDescansoTest {
    private val t0 = 1_000_000L

    private fun nuevo(seg: Long = 90) = EstadoDescanso.iniciar(t0 + seg * 1000, seg * 1000)!!

    @Test fun restanteDesdeElTimestampObjetivo() {
        val e = nuevo(90)
        assertEquals(90_000L, e.restanteMs(t0))
        assertEquals(30_000L, e.restanteMs(t0 + 60_000))
    }

    @Test fun restanteNuncaBajaDeCero() {
        val e = nuevo(60)
        assertEquals(0L, e.restanteMs(t0 + 60_000))
        assertEquals(0L, e.restanteMs(t0 + 999_999))
    }

    @Test fun pausaCongelaYReanudarContinua() {
        val p = nuevo(60).pausar(t0 + 20_000)
        assertEquals(40_000L, p.pausadoMs)
        assertNull(p.finMs)
        assertEquals(40_000L, p.restanteMs(t0 + 500_000))
        val r = p.reanudar(t0 + 100_000)
        assertNull(r.pausadoMs)
        assertEquals(30_000L, r.restanteMs(t0 + 110_000))
    }

    @Test fun pausarYReanudarSonIdempotentes() {
        val e = nuevo(60)
        assertSame(e, e.reanudar(t0))
        val p = e.pausar(t0)
        assertSame(p, p.pausar(t0 + 5000))
    }

    @Test fun ajustarSumaYRestaCorriendo() {
        val e = nuevo(60)
        val mas = e.ajustar(15_000, t0 + 10_000)
        assertEquals(65_000L, mas.restanteMs(t0 + 10_000))
        assertEquals(65_000L, mas.totalMs)
        val menos = e.ajustar(-15_000, t0)
        assertEquals(45_000L, menos.restanteMs(t0))
        assertEquals(60_000L, menos.totalMs)
    }

    @Test fun ajustarNoBajaDeCeroNiCambiaElModo() {
        val e = nuevo(10).ajustar(-15_000, t0)
        assertEquals(0L, e.restanteMs(t0))
        assertFalse(e.enPausa)
        val p = nuevo(60).pausar(t0).ajustar(15_000, t0 + 5000)
        assertTrue(p.enPausa)
        assertEquals(75_000L, p.pausadoMs)
        assertEquals(75_000L, p.totalMs)
    }

    @Test fun iniciarExigeTotalPositivo() {
        assertNull(EstadoDescanso.iniciar(t0, 0))
        assertNull(EstadoDescanso.iniciar(t0, -5))
    }

    @Test fun haTerminadoConTolerancia() {
        val e = nuevo(60)
        assertFalse(e.haTerminado(t0 + 59_000))
        assertTrue(e.haTerminado(t0 + 59_000, 1_500))
        assertTrue(e.haTerminado(t0 + 60_000))
        assertFalse(e.pausar(t0).haTerminado(t0 + 999_999))
    }

    @Test fun caducadoSoloSiVencioHaceMucho() {
        val e = nuevo(60)
        assertFalse(e.caducado(t0 + 60_000))
        assertFalse(e.caducado(t0 + 60_000 + 60_000))
        assertTrue(e.caducado(t0 + 60_000 + 60_001))
        assertFalse(e.pausar(t0).caducado(t0 + 9_999_999))
    }

    @Test fun disparoElapsedEsInmuneAlRelojDePared() {
        assertEquals(5_000L + 30_000L, EstadoDescanso.disparoElapsed(t0 + 30_000, t0, 5_000))
        assertEquals(5_000L, EstadoDescanso.disparoElapsed(t0 - 10, t0, 5_000))
    }

    @Test fun timeoutDeRespaldo() {
        assertEquals(60_000L, EstadoDescanso.timeoutEnCursoMs(30_000))
        assertEquals(30_000L, EstadoDescanso.timeoutEnCursoMs(-1))
    }

    @Test fun accionFinSegunElEstado() {
        val tol = 2_000L
        val e = nuevo(60)
        assertEquals(EstadoDescanso.AccionFin.IGNORAR, EstadoDescanso.accionFin(null, t0, tol))
        assertEquals(EstadoDescanso.AccionFin.IGNORAR, EstadoDescanso.accionFin(e.pausar(t0), t0 + 999_999, tol))
        assertEquals(EstadoDescanso.AccionFin.AVISAR, EstadoDescanso.accionFin(e, t0 + 60_000, tol))
        assertEquals(EstadoDescanso.AccionFin.AVISAR, EstadoDescanso.accionFin(e, t0 + 58_500, tol))
    }

    @Test fun accionFinReprogramaSiElRelojDeParedRetrocedio() {
        val tol = 2_000L
        // La alarma salta pero la hora de pared va 10 s por detrás: aún no ha terminado
        assertEquals(EstadoDescanso.AccionFin.REPROGRAMAR, EstadoDescanso.accionFin(nuevo(60), t0 + 50_000, tol))
        // «+15 s» justo antes del fin: la alarma sobrante llega con el fin ya movido
        val ajustado = nuevo(60).ajustar(15_000, t0 + 59_000)
        assertEquals(EstadoDescanso.AccionFin.REPROGRAMAR, EstadoDescanso.accionFin(ajustado, t0 + 60_000, tol))
    }

    @Test fun estadoDeOtroArranque() {
        assertTrue(EstadoDescanso.esDeOtroArranque(4, 5))
        assertFalse(EstadoDescanso.esDeOtroArranque(5, 5))
        assertFalse(EstadoDescanso.esDeOtroArranque(-1, 5))
        assertFalse(EstadoDescanso.esDeOtroArranque(4, -1))
    }

    @Test fun pausaCaducaALos20Minutos() {
        val m = EstadoDescanso.TIMEOUT_PAUSA_MS
        assertFalse(EstadoDescanso.pausaCaducada(t0, t0 + m))
        assertTrue(EstadoDescanso.pausaCaducada(t0, t0 + m + 1))
        assertFalse(EstadoDescanso.pausaCaducada(0L, t0 + 99 * m)) // sin marca (versión antigua): no se descarta
        assertFalse(EstadoDescanso.pausaCaducada(t0, t0 - 5_000)) // el reloj retrocedió
    }

    @Test fun formatoMinutosSegundosRedondeaHaciaArriba() {
        assertEquals("1:30", EstadoDescanso.formatearMmSs(90_000))
        assertEquals("0:01", EstadoDescanso.formatearMmSs(1))
        assertEquals("0:00", EstadoDescanso.formatearMmSs(-5))
        assertEquals("15:00", EstadoDescanso.formatearMmSs(900_000))
    }
}
