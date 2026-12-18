package com.eloirebollo.mypr

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SonidoDescansoTest {
    @Test fun elValorPorDefectoEsLaAlarmaDeSiempre() {
        assertEquals(TipoSonido.ALARMA, SonidoDescanso.POR_DEFECTO)
    }

    @Test fun migraElBooleanAntiguo() {
        assertEquals(TipoSonido.ALARMA, SonidoDescanso.desdeLegado(true))
        assertEquals(TipoSonido.NOTIFICACION, SonidoDescanso.desdeLegado(false))
        assertNull(SonidoDescanso.desdeLegado(null))
    }

    @Test fun leerGuardadoMigraYToleraTiposRaros() {
        assertEquals(TipoSonido.ALARMA, SonidoDescanso.leerGuardado(null, null)) // sin nada: como siempre
        assertEquals(TipoSonido.ALARMA, SonidoDescanso.leerGuardado(null, true))
        assertEquals(TipoSonido.NOTIFICACION, SonidoDescanso.leerGuardado(null, false))
        assertEquals(TipoSonido.TAP, SonidoDescanso.leerGuardado("tap", false)) // la clave nueva gana si existen las dos
        assertEquals(TipoSonido.NOTIFICACION, SonidoDescanso.leerGuardado("raro", false))
        assertEquals(TipoSonido.ALARMA, SonidoDescanso.leerGuardado(42, "no es boolean")) // tipos cambiados: no revienta
        assertEquals(TipoSonido.NOTIFICACION, SonidoDescanso.leerGuardado(true, false))
    }

    @Test fun elNuevoCampoMandaSobreElLegado() {
        assertEquals(TipoSonido.TAP, SonidoDescanso.resolver("tap", false))
        assertEquals(TipoSonido.NOTIFICACION, SonidoDescanso.resolver("notificacion", true))
        assertEquals(TipoSonido.NOTIFICACION, SonidoDescanso.resolver(null, false))
        assertEquals(TipoSonido.ALARMA, SonidoDescanso.resolver("raro", true)) // valor desconocido: cae al legado
        assertNull(SonidoDescanso.resolver(null, null))
        assertNull(SonidoDescanso.resolver("raro", null))
    }

    @Test fun losCanalesDeSiempreConservanSuId() {
        assertEquals("descanso_fin_alarma", SonidoDescanso.canal(TipoSonido.ALARMA, false).id)
        assertEquals("descanso_fin_alarma_sin_vib", SonidoDescanso.canal(TipoSonido.ALARMA, true).id)
        assertEquals("descanso_fin_notif", SonidoDescanso.canal(TipoSonido.NOTIFICACION, false).id)
        assertEquals("descanso_fin_notif_sin_vib", SonidoDescanso.canal(TipoSonido.NOTIFICACION, true).id)
    }

    @Test fun elTapTieneCanalesPropiosPorElVolumenDeAlarma() {
        val c = SonidoDescanso.canalPara(TipoSonido.TAP, hapticaApagada = false)
        assertEquals("descanso_fin_tap", c.id)
        assertEquals(UsoAudio.ALARMA, c.uso)
        assertEquals(OrigenSonido.RECURSO_TAP, c.origen)
        assertTrue(c.vibra)
        val m = SonidoDescanso.canalPara(TipoSonido.TAP, hapticaApagada = true)
        assertEquals("descanso_fin_tap_sin_vib", m.id)
        assertFalse(m.vibra)
        assertEquals(UsoAudio.ALARMA, m.uso)
    }

    @Test fun notificacionUsaElVolumenDeNotificaciones() {
        assertEquals(UsoAudio.NOTIFICACION, SonidoDescanso.canal(TipoSonido.NOTIFICACION, false).uso)
        assertEquals(OrigenSonido.ALARMA_SISTEMA, SonidoDescanso.canal(TipoSonido.ALARMA, false).origen)
    }

    @Test fun todosLosCanalesTienenIdUnico() {
        val ids = TipoSonido.entries.flatMap { t -> listOf(false, true).map { SonidoDescanso.canal(t, it).id } }
        assertEquals(ids.size, ids.toSet().size)
    }

    @Test fun lasClavesSonLasDelPlugin() {
        assertEquals(listOf("alarma", "notificacion", "tap"), TipoSonido.entries.map { it.clave })
    }
}
