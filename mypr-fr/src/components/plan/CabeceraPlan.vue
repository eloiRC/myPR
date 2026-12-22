<script setup lang="ts">
// Cabecera del bloque: nombre, objetivo, fecha de competición y barra de semanas (cada celda con su tipo escrito).
import { computed, useId } from 'vue';
import { fechaLocal, textoPeriodo } from '../../utils/rango';
import { etiquetaSemana, letraTipo, nombreTipo, textoHyrox, fechaConDia, type Bloque } from '../../utils/bloque';

const props = defineProps<{ bloque: Bloque }>();
const idTitulo = `plan-cab-${useId()}`;
const OBJETIVOS: Record<string, string> = { hipertrofia: 'Hipertrofia', fuerza: 'Fuerza', hyrox: 'Hyrox', mixto: 'Mixto', mantenimiento: 'Mantenimiento', reentrada: 'Reentrada' };
const objetivo = computed(() => OBJETIVOS[props.bloque.objetivo] ?? props.bloque.objetivo);
const fechas = computed(() => (props.bloque.fechaInicio && props.bloque.fechaFin ? textoPeriodo(props.bloque.fechaInicio, props.bloque.fechaFin, fechaLocal()) : ''));
const subtitulo = computed(() => {
  const b = props.bloque;
  const p: string[] = [];
  if (objetivo.value) p.push(objetivo.value);
  if (b.diasSemana) p.push(`${b.diasSemana} ${b.diasSemana === 1 ? 'día' : 'días'} por semana`);
  if (fechas.value) p.push(fechas.value);
  return p.join(' · ');
});
const estado = computed(() => {
  const b = props.bloque;
  if (b.fase === 'proximo') return `Empieza el ${fechaConDia(b.fechaInicio)}`;
  if (b.fase === 'terminado') return 'Bloque terminado';
  return `Semana ${b.semanaActual} de ${b.totalSemanas}`;
});
</script>

<template>
  <section class="cabecera" :aria-labelledby="idTitulo">
    <h2 :id="idTitulo" class="nombre">{{ bloque.nombre }}</h2>
    <p class="sub">{{ subtitulo }}</p>
    <p class="estado">{{ estado }}<template v-if="bloque.fase === 'en_curso' && bloque.estaSemana?.tipo"> · {{ nombreTipo(bloque.estaSemana.tipo) }}<template v-if="bloque.estaSemana.rir !== null"> · RIR {{ bloque.estaSemana.rir }}</template></template></p>
    <p v-if="bloque.hyrox" class="hyrox">{{ textoHyrox(bloque.hyrox) }}</p>
    <ol v-if="bloque.semanas.length" class="semanas" aria-label="Semanas del bloque">
      <li
        v-for="s in bloque.semanas"
        :key="s.n"
        class="sem"
        :class="{ actual: s.n === bloque.semanaActual, pasada: s.n < bloque.semanaActual }"
        :aria-current="s.n === bloque.semanaActual ? 'step' : undefined"
      >
        <span class="sr-only">{{ etiquetaSemana(s, bloque.semanaActual) }}</span>
        <span class="sem-n" aria-hidden="true">{{ s.n }}</span>
        <span class="sem-l" aria-hidden="true">{{ letraTipo(s.tipo) }}</span>
        <span v-if="s.n < bloque.semanaActual && s.sesionesPrevistas" class="sem-c" aria-hidden="true">{{ s.sesionesHechas ?? 0 }}/{{ s.sesionesPrevistas }}</span>
      </li>
    </ol>
    <p v-if="bloque.semanas.length" class="leyenda" aria-hidden="true">A acumulación · I intensificación · D descarga · P puesta a punto · C competición</p>
  </section>
</template>

<style scoped>
.cabecera { margin-bottom: 1rem; padding: 0.85rem; background: var(--n1); border: 1px solid var(--n3); border-radius: var(--radius-lg); box-shadow: var(--bevel); }
.nombre { margin: 0; font-family: var(--font-display); font-size: 1.35rem; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: var(--n8); overflow-wrap: anywhere; }
.sub { margin: 0.15rem 0 0; font-size: 0.85rem; color: var(--n7); }
.estado { margin: 0.4rem 0 0; font-family: var(--font-display); font-size: 1rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--led-amber); }
.hyrox { margin: 0.25rem 0 0; font-size: 0.85rem; color: var(--n7); }
.semanas { display: flex; gap: 4px; margin: 0.8rem 0 0; padding: 0; list-style: none; }
.sem { position: relative; flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 1px; padding: 0.3rem 0.1rem; background: var(--n0); border: 1px solid var(--n3); border-radius: var(--radius-sm); color: var(--n6); font-variant-numeric: tabular-nums; }
.sem.actual { border: 2px solid var(--led-amber); color: var(--n8); background: var(--led-amber-dim); }
.sem.pasada { color: var(--n7); }
.sem-n { font-size: 0.7rem; }
.sem-l { font-family: var(--font-display); font-size: 1.1rem; font-weight: 700; line-height: 1; }
.sem-c { font-size: 0.65rem; }
.leyenda { margin: 0.5rem 0 0; font-size: 0.7rem; color: var(--n6); }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
</style>
