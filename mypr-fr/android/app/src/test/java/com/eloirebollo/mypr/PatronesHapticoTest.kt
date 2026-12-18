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
        assertEquals(Intensidad.MUY_FUERTE, Intensidad.desde("muyfuerte"))
        assertEquals(Intensidad.MAXIMA, Intensidad.desde(" MAXIMA "))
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

    @Test fun muyFuerteYMaximaSubenLasEscalasSinPasarDeUno() {
        for (p in PatronesHaptico.TODOS) {
            val f = PatronesHaptico.escalarPrimitivas(p, Intensidad.FUERTE)!!
            val m = PatronesHaptico.escalarPrimitivas(p, Intensidad.MUY_FUERTE)!!
            val x = PatronesHaptico.escalarPrimitivas(p, Intensidad.MAXIMA)!!
            for (i in f.indices) {
                assertTrue(f[i].escala <= m[i].escala && m[i].escala <= x[i].escala)
                assertTrue(x[i].escala <= 1f)
            }
        }
        // Un toque flojo del patrón suena claramente más en «Máxima»
        val tf = PatronesHaptico.escalarPrimitivas(PatronesHaptico.TICK, Intensidad.FUERTE)!![0].escala
        val tx = PatronesHaptico.escalarPrimitivas(PatronesHaptico.TICK, Intensidad.MAXIMA)!![0].escala
        assertTrue(tx > tf * 1.5f)
    }

    @Test fun elAlargueDeLosPulsosTieneTopeYNoTocaPausasNiAlarmas() {
        for (p in PatronesHaptico.TODOS) {
            val f = PatronesHaptico.escalarOnda(p, Intensidad.FUERTE)!!
            val m = PatronesHaptico.escalarOnda(p, Intensidad.MUY_FUERTE)!!
            val x = PatronesHaptico.escalarOnda(p, Intensidad.MAXIMA)!!
            assertEquals(p.onda.tiemposMs.size, x.tiemposMs.size)
            p.onda.tiemposMs.forEachIndexed { k, t ->
                if (p.onda.amplitudes[k] == 0 || p.esAlarma) {
                    assertEquals(t, m.tiemposMs[k]); assertEquals(t, x.tiemposMs[k])
                } else {
                    assertTrue(f.tiemposMs[k] == t)
                    assertTrue(t <= m.tiemposMs[k] && m.tiemposMs[k] <= x.tiemposMs[k])
                    assertTrue(x.tiemposMs[k] <= maxOf(t, PatronesHaptico.PULSO_MAX_MS))
                }
            }
        }
        assertEquals(PatronesHaptico.FIN_DESCANSO.onda.tiemposMs, PatronesHaptico.escalarOnda(PatronesHaptico.FIN_DESCANSO, Intensidad.MAXIMA)!!.tiemposMs)
        val hecha = PatronesHaptico.escalarOnda(PatronesHaptico.HECHA, Intensidad.MAXIMA)!!
        assertTrue(hecha.tiemposMs[1] > PatronesHaptico.HECHA.onda.tiemposMs[1])
        assertEquals(255, hecha.amplitudes.max())
    }

    @Test fun losTicksAltosSiguenSiendoBreves() {
        val t = PatronesHaptico.escalarOnda(PatronesHaptico.TICK, Intensidad.MAXIMA)!!
        assertTrue(t.duracionMs <= 20)
        assertTrue(t.amplitudes.max() > PatronesHaptico.TICK.onda.amplitudes.max())
    }

    @Test fun enNivelesAltosLosEfectosDelSistemaSeSustituyenPorElPatronPropio() {
        for (i in listOf(Intensidad.APAGADO, Intensidad.SUAVE, Intensidad.NORMAL, Intensidad.FUERTE)) {
            assertEquals(EfectoSistema.REJECT, PatronesHaptico.efectoSistema(PatronesHaptico.ERROR, 34, i))
        }
        for (i in listOf(Intensidad.MUY_FUERTE, Intensidad.MAXIMA)) {
            assertNull(PatronesHaptico.efectoSistema(PatronesHaptico.ERROR, 34, i))
            assertNull(PatronesHaptico.efectoSistema(PatronesHaptico.TICK, 34, i))
            assertNull(PatronesHaptico.efectoSistema(PatronesHaptico.DESHACER, 34, i))
        }
    }

    @Test fun maximaPrefiereLaOndaConAmplitudYMuyFuerteConservaLaComposicion() {
        assertEquals(Via.ONDA_AMPLITUD, PatronesHaptico.viaPara(PatronesHaptico.HECHA, 34, true, true, Intensidad.MAXIMA))
        assertEquals(Via.COMPOSICION, PatronesHaptico.viaPara(PatronesHaptico.HECHA, 34, true, true, Intensidad.MUY_FUERTE))
        assertEquals(Via.COMPOSICION, PatronesHaptico.viaPara(PatronesHaptico.HECHA, 34, true, true, Intensidad.FUERTE))
        // Sin control de amplitud no hay onda con amplitud: se queda con la vía general
        assertEquals(Via.COMPOSICION, PatronesHaptico.viaPara(PatronesHaptico.HECHA, 34, true, false, Intensidad.MAXIMA))
    }

    @Test fun fuerteConservaLaEscalaOriginal() {
        val f = PatronesHaptico.escalarPrimitivas(PatronesHaptico.RECORD, Intensidad.FUERTE)!!
        assertEquals(PatronesHaptico.RECORD.primitivas.map { it.escala }, f.map { it.escala })
    }

    @Test fun laOndaConservaPausasYTiemposYAcotaAmplitudes() {
        for (p in PatronesHaptico.TODOS) {
            for (i in listOf(Intensidad.SUAVE, Intensidad.NORMAL, Intensidad.FUERTE, Intensidad.MUY_FUERTE, Intensidad.MAXIMA)) {
                val o = PatronesHaptico.escalarOnda(p, i)!!
                assertEquals(p.onda.tiemposMs.size, o.tiemposMs.size)
                p.onda.tiemposMs.forEachIndexed { k, t -> if (p.onda.amplitudes[k] == 0) assertEquals(t, o.tiemposMs[k]) }
                if (i.alargue <= 1f) assertEquals(p.onda.tiemposMs, o.tiemposMs)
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
        // «Hecha» usa su patrón propio (más elaborado que el CONFIRM del sistema)
        assertNull(PatronesHaptico.efectoSistema(PatronesHaptico.HECHA, 34))
        assertEquals(EfectoSistema.REJECT, PatronesHaptico.efectoSistema(PatronesHaptico.ERROR, 30))
        assertNull(PatronesHaptico.efectoSistema(PatronesHaptico.TICK, 33))
        assertEquals(EfectoSistema.SEGMENT_TICK, PatronesHaptico.efectoSistema(PatronesHaptico.TICK, 34))
        assertNull(PatronesHaptico.efectoSistema(PatronesHaptico.FIN_DESCANSO, 36))
        assertNull(PatronesHaptico.efectoSistema(PatronesHaptico.RECORD, 36))
    }
}
