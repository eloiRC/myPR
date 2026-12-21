<script setup lang="ts">
// «Esta semana»: sesiones hechas y pendientes (sin día fijo) y volumen por músculo frente al objetivo. Sin rojo: bajo = gris, en rango = acento,
// exceso = aviso con texto. El número siempre está visible y cada barra lleva su etiqueta completa.
import { useId } from 'vue';
import { RouterLink } from 'vue-router';
import { fechaConDia, estadoVolumen, etiquetaVolumen, geometriaBarra, textoRango, type EstaSemana } from '../../utils/bloque';

defineProps<{ semana: EstaSemana }>();
const idTitulo = `plan-sem-${useId()}`;
</script>

<template>
  <section class="panel semana" :aria-labelledby="idTitulo">
    <h2 :id="idTitulo">Esta semana</h2>
    <p class="cuenta">{{ semana.hechas }} de {{ semana.previstas }} {{ semana.previstas === 1 ? 'sesión' : 'sesiones' }}</p>

    <ul v-if="semana.senales.length" class="senales" aria-label="Avisos del entrenador">
      <li v-for="(x, i) in semana.senales" :key="i">{{ x }}</li>
    </ul>

    <ul v-if="semana.sesiones.length" class="sesiones" aria-label="Sesiones de la semana">
      <li v-for="(s, i) in semana.sesiones" :key="i" :class="{ hecha: s.hecha }">
        <span class="estado">{{ s.hecha ? 'Hecha' : 'Pendiente' }}</span>
        <span class="nom">
          <RouterLink v-if="s.hecha && s.entrenoId" :to="`/entreno/${s.entrenoId}`" class="enlace">{{ s.nombre }}<span v-if="s.fecha"> · {{ fechaConDia(s.fecha) }}</span></RouterLink>
          <template v-else>{{ s.nombre }}<span v-if="s.fecha"> · {{ fechaConDia(s.fecha) }}</span></template>
          <span v-if="s.ajuste" class="ajuste">adaptada: {{ s.ajuste }}</span>
        </span>
      </li>
    </ul>

    <template v-if="semana.volumen.length">
      <h3>Volumen por músculo (series hechas / objetivo)</h3>
      <ul class="volumen">
        <li v-for="v in semana.volumen" :key="v.grupoId || v.nombre">
          <div class="fila">
            <span class="g-nom">{{ v.nombre }}</span>
            <span class="g-num">{{ Math.round(v.hecho * 10) / 10 }} / {{ textoRango(v.min, v.max) }}</span>
          </div>
          <div class="barra" role="img" :aria-label="etiquetaVolumen(v)">
            <span class="zona" :style="{ left: geometriaBarra(v).desde + '%', width: Math.max(0, geometriaBarra(v).hasta - geometriaBarra(v).desde) + '%' }"></span>
            <span class="relleno" :class="`e-${estadoVolumen(v)}`" :style="{ width: geometriaBarra(v).hecho + '%' }"></span>
          </div>
          <p v-if="estadoVolumen(v) === 'exceso'" class="aviso-ex">Por encima del objetivo</p>
        </li>
      </ul>
    </template>
  </section>
</template>

<style scoped>
.semana { margin-bottom: 1rem; }
.semana h2 { margin: 0 0 0.25rem; font-family: var(--font-display); font-size: 0.85rem; font-weight: 700; color: var(--n6); text-transform: uppercase; letter-spacing: 0.12em; }
.semana h3 { margin: 0.9rem 0 0.4rem; font-size: 0.75rem; color: var(--n6); text-transform: uppercase; letter-spacing: 0.08em; }
.cuenta { margin: 0 0 0.5rem; font-family: var(--font-display); font-size: 1.4rem; font-weight: 700; color: var(--n8); font-variant-numeric: tabular-nums; }
.senales { margin: 0 0 0.6rem; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 0.3rem; }
.senales li { padding: 0.4rem 0.6rem; background: var(--n0); border: 1px solid var(--n4); border-radius: var(--radius-md); font-size: 0.85rem; color: var(--n8); }
.sesiones { margin: 0; padding: 0; list-style: none; }
.sesiones li { display: flex; gap: 0.75rem; align-items: baseline; padding: 0.4rem 0; border-bottom: 1px solid var(--n2); font-size: 0.9rem; color: var(--n7); }
.sesiones .estado { flex: 0 0 5.2rem; font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.08em; color: var(--n6); }
.sesiones .hecha .estado { color: var(--led-amber); }
.nom { min-width: 0; color: var(--n8); overflow-wrap: anywhere; }
.enlace { display: inline-flex; align-items: center; min-height: var(--touch-min); color: var(--n8); text-decoration: underline; text-underline-offset: 3px; }
.enlace:focus-visible { outline: 2px solid var(--judge-white); outline-offset: 2px; }
.ajuste { display: block; font-size: 0.8rem; color: var(--n6); }
.volumen { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 0.6rem; }
.fila { display: flex; justify-content: space-between; gap: 0.5rem; margin-bottom: 0.2rem; font-size: 0.85rem; }
.g-nom { color: var(--n7); }
.g-num { font-variant-numeric: tabular-nums; color: var(--n8); font-weight: 600; }
.barra { position: relative; height: 0.7rem; background: var(--seg-off); border-radius: 2px; overflow: hidden; }
.zona { position: absolute; top: 0; bottom: 0; background: repeating-linear-gradient(135deg, var(--n4) 0 3px, transparent 3px 6px); }
.relleno { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 2px; }
.e-bajo { background: var(--n5); }
.e-rango { background: var(--led-amber); }
.e-exceso { background: var(--n8); }
.aviso-ex { margin: 0.15rem 0 0; font-size: 0.75rem; color: var(--n7); }
</style>
