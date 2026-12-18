package com.eloirebollo.mypr

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PatronesHapticoTest {
    @Test fun intensidadDesdeClave() {
        assertEquals(Intensidad.SUAVE, Intensidad.desde("suave"))
        assertEquals(Intensidad.FUERTE, Intensidad.desde(" Fuerte "))
        assertEquals(Intensidad.APAGADO, Intensidad.desde("apagado"))
        assertEquals(Intensidad.NORMAL, Intensidad.desde(null))
        assertEquals(Intensidad.NORMAL, Intensidad.desde("loquesea"))
    }

    @Test fun apagadoNoReproduceNada() {
        for (p in PatronesHaptico.TODOS) {
            assertNull(PatronesHaptico.escalarPrimitivas(p, Intensidad.APAGADO))
            assertNull(PatronesHaptico.escalarOnda(p, Intensidad.APAGADO))
            assertFalse(PatronesHaptico.debeVibrar(Intensidad.APAGADO, p, haptico = true, hayVibrador = true))
        }
    }

    @Test fun lasEscalasSeOrdenanConLaIntensidadYNoSalenDeRango() {
        for (p in PatronesHaptico.TODOS) {
            val s = PatronesHaptico.escalarPrimitivas(p, Intensidad.SUAVE)!!
            val n = PatronesHaptico.escalarPrimitivas(p, Intensidad.NORMAL)!!
            val f = PatronesHaptico.escalarPrimitivas(p, Intensidad.FUERTE)!!
            assertEquals(p.primitivas.size, f.size)
            for (i in f.indices) {
                assertTrue(s[i].escala < n[i].escala || s[i].escala == PatronesHaptico.ESCALA_MIN)
                assertTrue(n[i].escala <= f[i].escala)
                assertTrue(s[i].escala >= PatronesHaptico.ESCALA_MIN && f[i].escala <= 1f)
                assertEquals(p.primitivas[i].retrasoMs, f[i].retrasoMs)
            }
        }
    }

    @Test fun fuerteConservaLaEscalaOriginal() {
        val f = PatronesHaptico.escalarPrimitivas(PatronesHaptico.RECORD, Intensidad.FUERTE)!!
        assertEquals(PatronesHaptico.RECORD.primitivas.map { it.escala }, f.map { it.escala })
    }

    @Test fun laOndaConservaPausasYTiemposYAcotaAmplitudes() {
        for (p in PatronesHaptico.TODOS) {
            for (i in listOf(Intensidad.SUAVE, Intensidad.NORMAL, Intensidad.FUERTE)) {
                val o = PatronesHaptico.escalarOnda(p, i)!!
                assertEquals(p.onda.tiemposMs, o.tiemposMs)
                o.amplitudes.forEachIndexed { k, a ->
                    if (p.onda.amplitudes[k] == 0) assertEquals(0, a)
                    else assertTrue("amplitud $a fuera de rango en ${p.nombre}", a in PatronesHaptico.AMPLITUD_MIN..255)
                }
            }
        }
    }

    @Test fun suaveEsMasDebilQueFuerteEnLaOnda() {
        val s = PatronesHaptico.escalarOnda(PatronesHaptico.HECHA, Intensidad.SUAVE)!!.amplitudes.max()
        val f = PatronesHaptico.escalarOnda(PatronesHaptico.HECHA, Intensidad.FUERTE)!!.amplitudes.max()
        assertTrue(s < f)
        assertEquals(255, f)
    }

    @Test fun viaSegunDispositivo() {
        assertEquals(Via.COMPOSICION, PatronesHaptico.elegirVia(34, primitivasSoportadas = true, controlAmplitud = true))
        assertEquals(Via.ONDA_AMPLITUD, PatronesHaptico.elegirVia(34, primitivasSoportadas = false, controlAmplitud = true))
        assertEquals(Via.PREDEFINIDO, PatronesHaptico.elegirVia(30, primitivasSoportadas = false, controlAmplitud = false))
        assertEquals(Via.ONDA_SIMPLE, PatronesHaptico.elegirVia(26, primitivasSoportadas = false, controlAmplitud = false))
        // Con API menor de 30 las primitivas no existen aunque el dato diga lo contrario
        assertEquals(Via.ONDA_AMPLITUD, PatronesHaptico.elegirVia(28, primitivasSoportadas = true, controlAmplitud = true))
    }

    @Test fun laAlarmaUsaSiempreLaOndaLarga() {
        val f = PatronesHaptico.FIN_DESCANSO
        assertEquals(Via.ONDA_AMPLITUD, PatronesHaptico.viaPara(f, 34, primitivasSoportadas = true, controlAmplitud = true))
        assertEquals(Via.ONDA_SIMPLE, PatronesHaptico.viaPara(f, 29, primitivasSoportadas = false, controlAmplitud = false))
        assertEquals(Via.COMPOSICION, PatronesHaptico.viaPara(PatronesHaptico.HECHA, 34, true, true))
        assertEquals(Via.PREDEFINIDO, PatronesHaptico.viaPara(PatronesHaptico.HECHA, 29, false, false))
    }

    @Test fun elAjusteTactilDelSistemaCortaLoQueNoEsAlarma() {
        assertFalse(PatronesHaptico.debeVibrar(Intensidad.NORMAL, PatronesHaptico.TICK, haptico = false, hayVibrador = true))
        assertTrue(PatronesHaptico.debeVibrar(Intensidad.NORMAL, PatronesHaptico.TICK, haptico = true, hayVibrador = true))
        assertTrue(PatronesHaptico.debeVibrar(Intensidad.SUAVE, PatronesHaptico.FIN_DESCANSO, haptico = false, hayVibrador = true))
        assertFalse(PatronesHaptico.debeVibrar(Intensidad.FUERTE, PatronesHaptico.FIN_DESCANSO, haptico = true, hayVibrador = false))
    }

    @Test fun elFinDelDescansoUsaLosTiemposDelCanal() {
        assertEquals(PatronesHaptico.FIN_DESCANSO_TIEMPOS, PatronesHaptico.FIN_DESCANSO.onda.tiemposMs)
        assertTrue(PatronesHaptico.FIN_DESCANSO.esAlarma)
        // Es el patrón más largo y no se repite (la onda acaba: sin índice de repetición)
        val mayor = PatronesHaptico.TODOS.maxByOrNull { it.onda.duracionMs }!!
        assertEquals("finDescanso", mayor.nombre)
    }

    @Test fun elRecordSubeDeIntensidadEnTresPasos() {
        val e = PatronesHaptico.RECORD.primitivas.map { it.escala }
        assertEquals(3, e.size)
        assertTrue(e[0] < e[1] && e[1] < e[2])
    }

    @Test fun nombresUnicosYBusqueda() {
        val nombres = PatronesHaptico.TODOS.map { it.nombre }
        assertEquals(nombres.size, nombres.toSet().size)
        for (n in nombres) assertNotNull(PatronesHaptico.porNombre(n))
        assertNull(PatronesHaptico.porNombre("noExiste"))
        assertNull(PatronesHaptico.porNombre(null))
    }

    @Test fun ondaIncoherenteSeRechaza() {
        try {
            Onda(listOf(0, 10), listOf(0))
            throw AssertionError("debía lanzar")
        } catch (e: IllegalArgumentException) {
            // esperado
        }
    }
}

class NotificacionesCoachTest {
    @Test fun textoPublicoGenericoSinDatos() {
        assertEquals("El entrenador ha respondido", NotificacionesCoach.TEXTO_PUBLICO)
    }

    @Test fun rutaDelToque() {
        assertEquals("/entreno/12?chat=1", NotificacionesCoach.ruta(12L))
        assertEquals("/user?chat=1", NotificacionesCoach.ruta(null))
        assertEquals("/user?chat=1", NotificacionesCoach.ruta(0L))
    }

    @Test fun textoRecortadoYNoVacio() {
        assertEquals("Respuesta lista", NotificacionesCoach.recortar("  \n "))
        assertEquals("Respuesta lista", NotificacionesCoach.recortar(null))
        assertEquals("a b c", NotificacionesCoach.recortar("a   b\nc"))
        val largo = NotificacionesCoach.recortar("palabra ".repeat(100))
        assertTrue(largo.length <= NotificacionesCoach.MAX_TEXTO + 1)
        assertTrue(largo.endsWith("…"))
    }

    @Test fun losEfectosDelSistemaSoloDondeExistenYNuncaEnAlarmas() {
        assertEquals(EfectoSistema.CONFIRM, PatronesHaptico.efectoSistema(PatronesHaptico.HECHA, 34))
        assertEquals(EfectoSistema.CONFIRM, PatronesHaptico.efectoSistema(PatronesHaptico.HECHA, 30))
        assertNull(PatronesHaptico.efectoSistema(PatronesHaptico.HECHA, 29))
        assertNull(PatronesHaptico.efectoSistema(PatronesHaptico.TICK, 33))
        assertEquals(EfectoSistema.SEGMENT_TICK, PatronesHaptico.efectoSistema(PatronesHaptico.TICK, 34))
        assertNull(PatronesHaptico.efectoSistema(PatronesHaptico.FIN_DESCANSO, 36))
        assertNull(PatronesHaptico.efectoSistema(PatronesHaptico.RECORD, 36))
    }
}
