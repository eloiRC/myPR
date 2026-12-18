package com.eloirebollo.mypr

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class OrdenesHechaTest {
    private val t0 = 5_000_000L
    private fun orden(id: Long, ts: Long = t0, porJs: Boolean = true) = OrdenHecha(id, 77L, ts, porJs)

    @Test fun agregarEsIdempotente() {
        val (l1, nueva1) = OrdenesHecha.agregar(emptyList(), orden(10))
        assertTrue(nueva1)
        val (l2, nueva2) = OrdenesHecha.agregar(l1, orden(10, t0 + 500))
        assertFalse(nueva2)
        assertEquals(1, l2.size)
        assertEquals(t0, l2[0].ts) // se conserva la primera
    }

    @Test fun seriesDistintasSeAcumulan() {
        val (l, _) = OrdenesHecha.agregar(OrdenesHecha.agregar(emptyList(), orden(1)).first, orden(2))
        assertEquals(listOf(1L, 2L), l.map { it.serieId })
    }

    @Test fun laColaTieneTope() {
        var l = emptyList<OrdenHecha>()
        for (i in 1L..30L) l = OrdenesHecha.agregar(l, orden(i)).first
        assertEquals(OrdenesHecha.MAX_ORDENES, l.size)
        assertEquals(30L, l.last().serieId)
    }

    @Test fun quitarSoloQuitaEsaSerie() {
        val l = listOf(orden(1), orden(2))
        assertEquals(listOf(2L), OrdenesHecha.quitar(l, 1).map { it.serieId })
        assertEquals(2, OrdenesHecha.quitar(l, 99).size)
    }

    @Test fun estadoMarcandoLuegoEnColaTrasElPlazo() {
        val l = listOf(orden(10, t0, porJs = true))
        assertEquals(EstadoOrden.NINGUNA, OrdenesHecha.estado(l, 11, t0))
        assertEquals(EstadoOrden.MARCANDO, OrdenesHecha.estado(l, 10, t0 + 100))
        assertEquals(EstadoOrden.MARCANDO, OrdenesHecha.estado(l, 10, t0 + OrdenesHecha.PLAZO_JS_MS - 1))
        assertEquals(EstadoOrden.EN_COLA, OrdenesHecha.estado(l, 10, t0 + OrdenesHecha.PLAZO_JS_MS))
    }

    @Test fun sinPluginVivoVaDirectaALaCola() {
        val l = listOf(orden(10, t0, porJs = false))
        assertEquals(EstadoOrden.EN_COLA, OrdenesHecha.estado(l, 10, t0))
    }

    @Test fun depurarDescartaLasMuyViejas() {
        val l = listOf(orden(1, t0), orden(2, t0 + OrdenesHecha.MAX_EDAD_MS))
        val ahora = t0 + OrdenesHecha.MAX_EDAD_MS + 1
        assertEquals(listOf(2L), OrdenesHecha.depurar(l, ahora).map { it.serieId })
    }

    @Test fun aceptarSoloLaSerieQueSeVeia() {
        assertTrue(OrdenesHecha.aceptar(10, 10, 0, t0))
        assertFalse(OrdenesHecha.aceptar(11, 10, 0, t0)) // la notificación estaba obsoleta: la próxima ya es otra
        assertFalse(OrdenesHecha.aceptar(10, null, 0, t0)) // botón antiguo sin serie
        assertFalse(OrdenesHecha.aceptar(null, 10, 0, t0)) // ya no hay próxima
        assertTrue(OrdenesHecha.aceptar(-1_700_000_000_123L, -1_700_000_000_123L, 0, t0))
    }

    @Test fun aceptarIgnoraElRebote() {
        assertFalse(OrdenesHecha.aceptar(10, 10, t0, t0 + OrdenesHecha.DOBLE_TOQUE_MS - 1))
        assertTrue(OrdenesHecha.aceptar(10, 10, t0, t0 + OrdenesHecha.DOBLE_TOQUE_MS))
    }

    @Test fun serializarYLeerVanYVuelven() {
        val l = listOf(OrdenHecha(-1_700_000_000_123L, 5, t0, true), OrdenHecha(42, -9, t0 + 1, false))
        assertEquals(l, OrdenesHecha.leer(OrdenesHecha.serializar(l)))
    }

    @Test fun leerToleraBasuraYDuplicados() {
        assertEquals(emptyList<OrdenHecha>(), OrdenesHecha.leer(null))
        assertEquals(emptyList<OrdenHecha>(), OrdenesHecha.leer(""))
        val l = OrdenesHecha.leer("x,y;1,2,3,1;1,2,4,0;1,2;5,6,7,0")
        assertEquals(listOf(1L, 5L), l.map { it.serieId })
        assertEquals(3L, l[0].ts)
    }
}
