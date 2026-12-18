package com.eloirebollo.mypr

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class TextosDescansoTest {
    private val t0 = 1_000_000L
    private val corriendo = EstadoDescanso.iniciar(t0 + 90_000, 90_000)!!
    private val prox = ProximaSerie(10, 77, "Peso muerto", "64 kg × 58 m", "24/25")

    @Test fun detalleConYSinContador() {
        assertEquals("64 kg × 58 m · serie 24/25", TextosDescanso.detalle(prox))
        assertEquals("64 kg × 58 m", TextosDescanso.detalle(prox.copy(contador = null)))
        assertEquals("64 kg × 58 m", TextosDescanso.detalle(prox.copy(contador = " ")))
    }

    @Test fun conSerieProximaMuestraEjercicioPesoYContador() {
        val v = TextosDescanso.vistaEnCurso(corriendo, "x", "y", prox, EstadoOrden.NINGUNA, t0)
        assertEquals("Descanso · Peso muerto", v.titulo)
        assertEquals("64 kg × 58 m · serie 24/25", v.texto)
        assertEquals("Peso muerto\n64 kg × 58 m\nSerie 24/25", v.grande)
        assertTrue(v.conHecha)
    }

    @Test fun marcandoQuitaElBotonYLoDice() {
        val v = TextosDescanso.vistaEnCurso(corriendo, null, null, prox, EstadoOrden.MARCANDO, t0)
        assertFalse(v.conHecha)
        assertTrue(v.titulo.startsWith("Marcando…"))
        assertTrue(v.grande.startsWith("Marcando como hecha…"))
    }

    @Test fun enColaDiceQueSeGuardaraAlAbrir() {
        val v = TextosDescanso.vistaEnCurso(corriendo, null, null, prox, EstadoOrden.EN_COLA, t0)
        assertFalse(v.conHecha)
        assertEquals("Hecha · se guardará al abrir MyPR", v.texto)
        assertTrue(v.titulo.startsWith("Hecha"))
    }

    @Test fun enPausaIncluyeElRestante() {
        val p = corriendo.pausar(t0 + 30_000) // quedan 60 s
        val v = TextosDescanso.vistaEnCurso(p, null, null, prox, EstadoOrden.NINGUNA, t0 + 99_999)
        assertEquals("En pausa · 1:00 · 64 kg × 58 m · serie 24/25", v.texto)
        assertTrue(v.grande.startsWith("En pausa · 1:00\n"))
    }

    @Test fun sinSerieProximaNoHayHechaYConservaElTextoAntiguo() {
        val v = TextosDescanso.vistaEnCurso(corriendo, "Press banca", "Serie 3 · 80 kg × 8 reps", null, EstadoOrden.NINGUNA, t0)
        assertFalse(v.conHecha)
        assertEquals("Descanso · Press banca", v.titulo)
        assertEquals("Serie 3 · 80 kg × 8 reps", v.texto)
        val vacio = TextosDescanso.vistaEnCurso(corriendo, null, null, null, EstadoOrden.NINGUNA, t0)
        assertEquals("Descanso", vacio.titulo)
        assertEquals("Descansando", vacio.texto)
    }

    @Test fun elAvisoPublicoNoLlevaDatosDelEntreno() {
        assertEquals("Descanso", TextosDescanso.TITULO_PUBLICO)
        assertNull(TextosDescanso.textoPublico(corriendo, t0))
        assertEquals("En pausa · 1:30", TextosDescanso.textoPublico(corriendo.pausar(t0), t0))
    }
}
