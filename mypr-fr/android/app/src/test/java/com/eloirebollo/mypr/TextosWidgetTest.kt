package com.eloirebollo.mypr

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class TextosWidgetTest {
    private val t0 = 100_000_000L
    private val prox = ProximaSerie(10, 77, "Peso muerto", "64 kg × 58 m", "24/25")
    private val corriendo = EstadoDescanso.iniciar(t0 + 90_000, 90_000)!!

    private fun vista(
        p: ProximaSerie? = prox, ts: Long = t0, orden: EstadoOrden = EstadoOrden.NINGUNA, e: EstadoDescanso? = null,
        completado: Long = 0L, ocultar: Boolean = false, ahora: Long = t0,
    ) = TextosWidget.vista(p, ts, orden, e, completado, ocultar, ahora)

    @Test fun conSerieMuestraEjercicioPesoContadorYHecha() {
        val v = vista()
        assertEquals(ModoWidget.SERIE, v.modo)
        assertEquals("Serie 24/25", v.kicker)
        assertEquals("Peso muerto", v.titulo)
        assertEquals("64 kg × 58 m", v.detalle)
        assertEquals("HECHA", v.botonTexto)
        assertTrue(v.botonActivo)
        assertEquals(10L, v.serieId)
        assertNull(v.descanso)
    }

    @Test fun sinContadorNoHayKicker() {
        val v = vista(p = prox.copy(contador = null))
        assertNull(v.kicker)
    }

    @Test fun ocultarPesosSoloDejaSerieYBoton() {
        val v = vista(ocultar = true)
        assertNull(v.kicker)
        assertEquals("Serie 24/25", v.titulo)
        assertNull(v.detalle)
        assertEquals("HECHA", v.botonTexto)
        assertFalse(v.descripcionBoton!!.contains("Peso muerto"))
        assertFalse(v.descripcionBoton!!.contains("64"))
    }

    @Test fun ocultarPesosSinContadorDiceProximaSerie() {
        assertEquals("Próxima serie", vista(p = prox.copy(contador = null), ocultar = true).titulo)
    }

    @Test fun ocultarPesosNoFiltraNadaEnNingunEstado() {
        for (o in EstadoOrden.values()) {
            val v = vista(orden = o, ocultar = true, e = corriendo)
            val todo = listOfNotNull(v.kicker, v.titulo, v.detalle, v.estado, v.botonTexto, v.descripcionBoton).joinToString("|")
            assertFalse(todo, todo.contains("Peso muerto") || todo.contains("64 kg"))
        }
    }

    @Test fun marcandoQuitaElBotonActivo() {
        val v = vista(orden = EstadoOrden.MARCANDO)
        assertEquals("Marcando…", v.kicker)
        assertEquals("MARCANDO…", v.botonTexto)
        assertFalse(v.botonActivo)
        assertNull(v.estado)
    }

    @Test fun enColaDiceQueSeGuardaraAlAbrir() {
        val v = vista(orden = EstadoOrden.EN_COLA)
        assertEquals("Hecha", v.kicker)
        assertEquals("Hecha · se guardará al abrir MyPR", v.estado)
        assertNull(v.detalle)
        assertFalse(v.botonActivo)
    }

    @Test fun sinSerieNiCompletadoDiceSinEntreno() {
        val v = vista(p = null)
        assertEquals(ModoWidget.SIN_ENTRENO, v.modo)
        assertEquals("Sin entreno en curso", v.titulo)
        assertNull(v.botonTexto)
        assertNull(v.serieId)
    }

    @Test fun completadoVigenteYCaducado() {
        val v = vista(p = null, completado = t0 - 1000)
        assertEquals(ModoWidget.COMPLETADO, v.modo)
        assertEquals("Entreno completado", v.titulo)
        assertNull(v.botonTexto)
        val viejo = vista(p = null, completado = t0 - TextosWidget.COMPLETADO_MAX_MS - 1)
        assertEquals(ModoWidget.SIN_ENTRENO, viejo.modo)
    }

    @Test fun serieProximaCaducadaSeIgnora() {
        val v = vista(ts = t0 - TextosWidget.PROXIMA_MAX_MS - 1)
        assertEquals(ModoWidget.SIN_ENTRENO, v.modo)
        assertEquals(ModoWidget.SERIE, vista(ts = 0L).modo) // guardada por una versión sin marca de tiempo
    }

    @Test fun descansoCorriendoLlevaMas15YElFin() {
        val d = vista(e = corriendo).descanso!!
        assertFalse(d.enPausa)
        assertEquals(t0 + 90_000, d.finMs)
        assertEquals("+15 s", d.etiquetaAccion)
        assertEquals(AccionDescansoWidget.MAS15, d.accion)
        assertNull(d.textoPausa)
    }

    @Test fun descansoEnPausaDiceTiempoYOfreceSeguir() {
        val d = vista(e = corriendo.pausar(t0)).descanso!!
        assertTrue(d.enPausa)
        assertEquals("Pausa 1:30", d.textoPausa)
        assertEquals(AccionDescansoWidget.SEGUIR, d.accion)
        assertEquals("Seguir", d.etiquetaAccion)
    }

    @Test fun chipSaltarTieneEtiquetaYDescripcion() {
        assertEquals("Saltar", TextosWidget.ETIQUETA_SALTAR)
        assertEquals("Saltar el descanso", TextosWidget.DESCRIPCION_SALTAR)
        assertEquals(TextosDescanso.ACCION_SALTAR, TextosWidget.ETIQUETA_SALTAR)
        // Saltar no depende de la acción principal: está en descanso corriendo y en pausa
        assertFalse(vista(e = corriendo).descanso!!.enPausa)
        assertTrue(vista(e = corriendo.pausar(t0)).descanso!!.enPausa)
    }

    @Test fun descansoYaVencidoNoSeEnsena() {
        assertNull(vista(e = corriendo, ahora = t0 + 90_001).descanso)
        assertNull(TextosWidget.descanso(null, t0))
    }

    @Test fun descansoManualSinSerieSoloMuestraCuentaAtras() {
        val v = vista(p = null, e = corriendo)
        assertEquals("Descanso", v.titulo)
        assertNotNull(v.descanso)
        assertNull(v.botonTexto)
    }

    @Test fun compactoSegunTamano() {
        assertTrue(TextosWidget.esCompacto(110, 110))
        assertTrue(TextosWidget.esCompacto(250, 70))
        assertFalse(TextosWidget.esCompacto(250, 110))
        assertFalse(TextosWidget.esCompacto(0, 0)) // sin dato: layout normal
    }

    @Test fun alturaBajaSegunTamano() {
        assertTrue(TextosWidget.esBajo(true, 300))
        assertTrue(TextosWidget.esBajo(false, 110))
        assertFalse(TextosWidget.esBajo(false, 150))
        assertFalse(TextosWidget.esBajo(false, 0))
        assertTrue(TextosWidget.esBajo(false, 210)) // layout alto justo: sin ejercicio mientras hay descanso
        assertFalse(TextosWidget.esBajo(false, 250))
    }

    @Test fun anchoEstrechoSoloConAnchoConocidoPorDebajoDelUmbral() {
        assertTrue(TextosWidget.esEstrecho(265))
        assertFalse(TextosWidget.esEstrecho(340))
        assertFalse(TextosWidget.esEstrecho(0))
    }

    @Test fun elLayoutAltoSoloConAltoHolgadoYNoCompacto() {
        assertTrue(TextosWidget.esAlto(false, 200))
        assertTrue(TextosWidget.esAlto(false, 260))
        assertFalse(TextosWidget.esAlto(false, 199))
        assertFalse(TextosWidget.esAlto(false, 0)) // sin dato: layout normal
        assertFalse(TextosWidget.esAlto(true, 300)) // compacto manda
    }

    @Test fun enUnaSerieElDatoEsElTextoGrande() {
        val v = vista()
        assertEquals(v.detalle, TextosWidget.principal(v))
        assertEquals(v.titulo, TextosWidget.secundario(v))
    }

    @Test fun sinEntrenoElTituloEsElTextoGrande() {
        val v = vista(p = null)
        assertEquals(v.titulo, TextosWidget.principal(v))
        assertEquals(v.detalle, TextosWidget.secundario(v))
    }

    @Test fun cuerpoAbreElEntrenoDeLaSerieONuncaActual() {
        assertEquals("mypr://app/entreno/77", TextosWidget.uriCuerpo(vista().entrenoId))
        assertEquals("mypr://app/entrenos", TextosWidget.uriCuerpo(null))
        assertEquals("mypr://app/entrenos", TextosWidget.uriCuerpo(-3L)) // entreno local sin id real: la lista
        assertNull(vista(p = null).entrenoId)
        assertNull(vista(p = null, completado = t0 - 1000).entrenoId)
        for (e in listOf(77L, -1L, 0L)) assertFalse(TextosWidget.uriCuerpo(e).contains("actual"))
    }

    @Test fun ventanaDeSerieProximaEsDeTresHoras() {
        assertEquals(3 * 3_600_000L, TextosWidget.PROXIMA_MAX_MS)
        assertTrue(TextosWidget.proximaVigente(t0 - TextosWidget.PROXIMA_MAX_MS, t0))
        assertFalse(TextosWidget.proximaVigente(t0 - TextosWidget.PROXIMA_MAX_MS - 1, t0)) // HECHA se niega a marcarla
    }

    @Test fun completadoExpiraALasSeisHoras() {
        assertTrue(TextosWidget.completadoVigente(t0 - TextosWidget.COMPLETADO_MAX_MS, t0))
        assertFalse(TextosWidget.completadoVigente(t0 - TextosWidget.COMPLETADO_MAX_MS - 1, t0))
        assertFalse(TextosWidget.completadoVigente(0L, t0)) // sin marca = nunca completado
    }

    @Test fun proximoVencimientoEligeElPrimeroYNuncaEnElPasado() {
        assertNull(TextosWidget.proximoVencimiento(false, 0L, 0L, null, t0))
        val prox = TextosWidget.proximoVencimiento(true, t0, 0L, null, t0)!!
        assertEquals(t0 + TextosWidget.PROXIMA_MAX_MS + 1_000L, prox)
        val comp = TextosWidget.proximoVencimiento(false, 0L, t0, null, t0)!!
        assertEquals(t0 + TextosWidget.COMPLETADO_MAX_MS + 1_000L, comp)
        val marcando = TextosWidget.proximoVencimiento(true, t0, 0L, t0, t0)!!
        assertEquals(t0 + OrdenesHecha.PLAZO_JS_MS + 500L, marcando) // «Marcando…» no se queda atascado
        val vencido = TextosWidget.proximoVencimiento(true, t0 - TextosWidget.PROXIMA_MAX_MS * 2, 0L, null, t0)!!
        assertEquals(t0 + 1_000L, vencido)
    }

    @Test fun accionesDelWidgetConMovilBloqueado() {
        assertFalse(OrigenAccion.permitir(OrigenAccion.WIDGET, bloqueado = true, permitirBloqueado = false))
        assertTrue(OrigenAccion.permitir(OrigenAccion.WIDGET, bloqueado = true, permitirBloqueado = true))
        assertTrue(OrigenAccion.permitir(OrigenAccion.WIDGET, bloqueado = false, permitirBloqueado = false))
        assertTrue(OrigenAccion.permitir(null, bloqueado = true, permitirBloqueado = false)) // notificación y alarma: no las toca
        assertTrue(DescansoReceiver.PERMITIR_HECHA_BLOQUEADO) // decisión del usuario: el widget marca también con el móvil bloqueado
    }
}
