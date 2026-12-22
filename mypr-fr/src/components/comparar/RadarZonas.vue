<script setup lang="ts">
// Radar de ocho zonas (§4.8): SVG propio, sin canvas. Dos áreas translúcidas superpuestas sobre una escala común desde 0.
// Tú: círculo y trazo continuo. La otra persona: rombo, trazo discontinuo y trama. Sin interacción oculta: las cifras están en la tabla.
import { computed, useId } from 'vue';
import { RADAR, anillosRadar, escalaBonita, etiquetaEje, polilinea, puntoPolar, puntosValores, romboPuntos } from '../../utils/radar';
import { sumaZonas, textoCifra, type FilaZona } from '../../utils/comparar';

const props = defineProps<{ filas: FilaZona[]; resumen: string; sufijo?: string }>();
const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');

const hayYo = computed(() => sumaZonas(props.filas, 'yo') > 0);
const hayOtro = computed(() => sumaZonas(props.filas, 'otro') > 0);
const max = computed(() => escalaBonita(Math.max(...props.filas.map((f) => Math.max(f.yo, f.otro)), 0)));
const anillos = computed(() => anillosRadar(max.value));
const ptsYo = computed(() => puntosValores(props.filas.map((f) => f.yo), max.value));
const ptsOtro = computed(() => puntosValores(props.filas.map((f) => f.otro), max.value));
const ejes = computed(() => props.filas.map((_, i) => puntoPolar(i, RADAR.radio)));
const etiquetas = computed(() => props.filas.map((f, i) => ({ ...etiquetaEje(i), lineas: f.corto })));
const num = (v: number) => `${textoCifra(v)}${props.sufijo ?? ''}`;
</script>

<template>
  <svg class="radar" :viewBox="`0 0 ${RADAR.ancho} ${RADAR.alto}`" role="img" :aria-label="resumen" focusable="false">
    <defs>
      <pattern :id="`${uid}-trama`" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="6" height="6" fill="var(--cmp-otro-area)" />
        <rect width="2.2" height="6" fill="var(--cmp-otro)" fill-opacity="0.55" />
      </pattern>
    </defs>
    <g aria-hidden="true">
      <polygon v-for="(a, i) in anillos" :key="i" :points="a.puntos" class="anillo" />
      <line v-for="(p, i) in ejes" :key="i" :x1="RADAR.cx" :y1="RADAR.cy" :x2="p.x" :y2="p.y" class="eje" />
      <text :x="RADAR.cx + 4" :y="RADAR.cy - RADAR.radio / 2 + 4" class="escala">{{ num(max / 2) }}</text>
      <text :x="RADAR.cx + 4" :y="RADAR.cy - RADAR.radio + 12" class="escala">{{ num(max) }}</text>

      <template v-if="hayOtro">
        <polygon :points="polilinea(ptsOtro)" :fill="`url(#${uid}-trama)`" class="area-otro" />
      </template>
      <template v-if="hayYo">
        <polygon :points="polilinea(ptsYo)" class="area-yo" />
      </template>
      <template v-if="hayOtro"><polygon v-for="(p, i) in ptsOtro" :key="`o${i}`" :points="romboPuntos(p, 6.5)" class="marca-otro" /></template>
      <template v-if="hayYo"><circle v-for="(p, i) in ptsYo" :key="`y${i}`" :cx="p.x" :cy="p.y" r="4" class="marca-yo" /></template>

      <text v-for="(e, i) in etiquetas" :key="i" :x="e.x" :y="e.y" :text-anchor="e.ancla" class="etiqueta">
        <tspan v-for="(l, k) in e.lineas" :key="k" :x="e.x" :dy="k === 0 ? `${e.dy - (e.lineas.length - 1) * 0.5}em` : '1.1em'">{{ l }}</tspan>
      </text>
    </g>
  </svg>
</template>

<style scoped>
.radar { display: block; width: 100%; height: auto; max-width: 28rem; margin: 0 auto; overflow: visible; }
.anillo { fill: none; stroke: var(--n4); stroke-width: 1; }
.eje { stroke: var(--n4); stroke-width: 1; }
.escala { fill: var(--n6); font-size: 10px; paint-order: stroke; stroke: var(--n1); stroke-width: 3px; }
.etiqueta { fill: var(--n8); font-family: var(--font-sans); font-size: 12px; font-weight: 600; }
.area-yo { fill: var(--cmp-yo-area); stroke: var(--cmp-yo); stroke-width: 2.5; stroke-linejoin: round; }
.area-otro { stroke: var(--cmp-otro); stroke-width: 2.5; stroke-dasharray: 6 4; stroke-linejoin: round; }
.marca-yo { fill: var(--cmp-yo); stroke: var(--n1); stroke-width: 1; }
.marca-otro { fill: var(--cmp-otro); stroke: var(--n1); stroke-width: 1; }
@media (prefers-reduced-motion: no-preference) {
  .area-yo, .area-otro { animation: aparece 0.2s ease-out; }
  @keyframes aparece { from { opacity: 0; } to { opacity: 1; } }
}
@media (forced-colors: active) {
  .area-yo, .area-otro, .marca-yo, .marca-otro { stroke: CanvasText; }
  .marca-yo, .marca-otro { fill: CanvasText; }
  .etiqueta, .escala { fill: CanvasText; }
}
</style>
