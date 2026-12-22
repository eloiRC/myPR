<script setup lang="ts">
// Tarjeta «Plan» de la portada (solo con acceso al entrenador IA): resume el bloque y abre la pantalla /plan.
// Con un bloque en curso: semana, tira de semanas, sesión que toca y sesiones de la semana. En el resto de estados, una línea.
// Lee del estado compartido (con la última respuesta guardada al instante) y se refresca en segundo plano. Sin ningún dato todavía
// enseña un esqueleto, y si la carga falla sin copia lo dice. Una copia de otro día no afirma qué toca hoy.
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { CalendarRange, Check, ChevronRight } from 'lucide-vue-next';
import { usePlan } from '../../composables/usePlan';
import { useRecargaPlan } from '../../composables/useRecargaPlan';
import { resumenPortada, nombreTipo, letraTipo, etiquetaSemana, rotuloSesionSugerida } from '../../utils/bloque';
import { fechaCorta, fechaLocal } from '../../utils/rango';

const props = defineProps<{
  /** Día local del dispositivo (YYYY-MM-DD) */
  hoyLocal: string;
}>();

const plan = usePlan();
const r = computed(() => resumenPortada(plan.estado.value));
/** Aún no hay ni copia ni respuesta del servidor */
const cargando = computed(() => !plan.sinAcceso.value && plan.estado.value === null && !plan.cargado.value);
/** Línea que sustituye a todo lo demás cuando no se puede afirmar nada del plan */
const aviso = computed(() => {
  if (plan.sinAcceso.value) return 'El entrenador no está activado en tu cuenta';
  return plan.estado.value === null && plan.cargado.value ? 'No se pudo cargar · Ábrelo para reintentar' : '';
});
/** Solo con bloque en curso hay detalle que enseñar */
const b = computed(() => (!aviso.value && r.value.estado === 'bloque' ? plan.estado.value?.bloque ?? null : null));
/** Día de la copia si no es de hoy ('' si está al día) */
const copiaDe = computed(() => {
  const t = plan.guardadoEn.value;
  if (t === null) return '';
  const dia = fechaLocal(new Date(t));
  return dia < props.hoyLocal ? dia : '';
});
const conAnio = (f: string) => f.slice(0, 4) !== props.hoyLocal.slice(0, 4);
const semana = computed(() => b.value?.semanas.find((s) => s.n === b.value?.semanaActual) ?? null);
const tipo = computed(() => b.value?.estaSemana?.tipo ?? semana.value?.tipo ?? null);
const rir = computed(() => b.value?.estaSemana?.rir ?? semana.value?.rir ?? null);
const fin = computed(() => {
  if (copiaDe.value) return `Datos del ${fechaCorta(copiaDe.value, conAnio(copiaDe.value))}`;
  const f = b.value?.fechaFin;
  return f ? `hasta el ${fechaCorta(f, conAnio(f))}` : '';
});
/** Hasta 12 semanas por fila; los bloques más largos se reparten en varias */
const columnas = computed(() => {
  const n = b.value?.semanas.length ?? 0;
  return Math.ceil(n / Math.max(1, Math.ceil(n / 12)));
});

/** La sesión sugerida; con una copia de otro día no se sabe cuál toca */
const hoy = computed(() => (copiaDe.value ? null : b.value?.hoy ?? null));
/** Ya se entrenó hoy, o la semana está completa y lo sugerido es una sesión extra: no es «Hoy toca» */
const yaHecho = computed(() => {
  const e = b.value?.estaSemana;
  return !!hoy.value?.yaEntrenadoHoy || (!!e && e.previstas > 0 && e.hechas >= e.previstas);
});
const rotulo = computed(() => rotuloSesionSugerida({ yaEntrenadoHoy: yaHecho.value }));
const ejercicios = computed(() => hoy.value?.ejes.map((e) => e.nombre).join(' · ') ?? '');

const esta = computed(() => {
  const e = b.value?.estaSemana;
  return e && (e.sesiones.length || e.previstas > 0) ? e : null;
});
const sesiones = computed(() => {
  // La que toca hoy: la primera pendiente con su clave (ninguna si ya no es «Hoy toca»)
  const h = hoy.value;
  const idx = !h || yaHecho.value ? -1 : (esta.value?.sesiones.findIndex((s) => !s.hecha && s.clave === h.clave) ?? -1);
  return (esta.value?.sesiones ?? []).map((s, i) => ({ ...s, toca: i === idx }));
});
const textoSesiones = computed(() =>
  esta.value ? `${esta.value.hechas} de ${esta.value.previstas} ${esta.value.previstas === 1 ? 'sesión' : 'sesiones'}` : '',
);

const nombreEnlace = computed(() => {
  if (cargando.value) return 'Plan: cargando';
  if (aviso.value) return `Plan: ${aviso.value.replace(' · ', '. ')}`;
  const x = b.value;
  if (!x) return `Plan: ${r.value.titulo}. ${r.value.detalle}`;
  const partes = [`Plan: ${x.nombre}, semana ${x.semanaActual} de ${x.totalSemanas}`];
  if (copiaDe.value) partes.push(fin.value);
  if (hoy.value) partes.push(`${rotulo.value} ${hoy.value.nombre}`);
  if (textoSesiones.value) partes.push(`${textoSesiones.value} esta semana`);
  return `${partes.join('. ')}. Abrir el plan`;
});

useRecargaPlan(() => props.hoyLocal, plan.cargar);
</script>

<template>
  <RouterLink v-if="cargando" to="/plan" class="tarjeta-plan esqueleto" :aria-label="nombreEnlace" />
  <RouterLink v-else to="/plan" class="tarjeta-plan" :aria-label="nombreEnlace">
    <span class="cab">
      <CalendarRange :size="22" aria-hidden="true" class="ico" />
      <span class="rotulo">Plan</span>
      <span v-if="fin" class="fin">{{ fin }}</span>
      <ChevronRight :size="20" aria-hidden="true" class="flecha" />
    </span>

    <span v-if="aviso" class="estado">{{ aviso }}</span>
    <span v-else-if="!b" class="estado"><strong>{{ r.titulo }}</strong> · {{ r.detalle }}</span>

    <template v-else>
      <span class="nombre">{{ b.nombre }}</span>
      <span class="estado">
        <strong>Semana {{ b.semanaActual }} de {{ b.totalSemanas }}</strong><template v-if="tipo"> · {{ nombreTipo(tipo) }}</template><template v-if="rir !== null"> · RIR {{ rir }}</template>
      </span>

      <span v-if="b.semanas.length" class="semanas" :style="{ gridTemplateColumns: `repeat(${columnas}, minmax(0, 1fr))` }">
        <span v-for="s in b.semanas" :key="s.n" class="sem" :class="{ pasada: s.n < b.semanaActual, actual: s.n === b.semanaActual }">
          <span class="sr-only">{{ etiquetaSemana(s, b.semanaActual) }}</span>
          <i aria-hidden="true"></i>
          <span aria-hidden="true">{{ letraTipo(s.tipo) }}</span>
        </span>
      </span>

      <span v-if="hoy" class="toca-caja">
        <span class="toca-rotulo" :class="{ apagado: yaHecho }">{{ rotulo }}</span>
        <span class="toca-nombre">{{ hoy.nombre }}</span>
        <span v-if="ejercicios" class="toca-ejes">{{ ejercicios }}</span>
      </span>

      <template v-if="esta">
        <span class="sesiones-cab">
          <span class="rotulo">Esta semana</span>
          <span class="cuenta"><strong>{{ esta.hechas }}</strong> de {{ esta.previstas }} {{ esta.previstas === 1 ? 'sesión' : 'sesiones' }}</span>
        </span>
        <span v-if="sesiones.length" class="sesiones">
          <span v-for="(s, i) in sesiones" :key="i" class="ses" :class="{ hecha: s.hecha, toca: s.toca }">
            <Check v-if="s.hecha" :size="14" :stroke-width="3" aria-hidden="true" />
            <span class="ses-nombre">{{ s.nombre }}</span>
            <span v-if="s.hecha" class="sr-only">, hecha</span>
            <span v-else-if="s.toca" class="sr-only">, hoy</span>
          </span>
        </span>
      </template>
    </template>
  </RouterLink>
</template>

<style scoped>
.tarjeta-plan { display: block; min-height: var(--touch-min); margin-bottom: 0.75rem; padding: 0.85rem; background: var(--n1); border: 1px solid var(--n3); border-radius: var(--radius-lg); box-shadow: var(--bevel); color: var(--n8); text-decoration: none; }
.tarjeta-plan:hover { border-color: var(--n5); }
.tarjeta-plan:focus-visible { outline: 2px solid var(--judge-white); outline-offset: 2px; }

/* Esqueleto: alto aproximado de la tarjeta con bloque en curso */
.esqueleto { height: 19rem; animation: pulso 1.4s ease-in-out infinite; }
@keyframes pulso { 50% { opacity: 0.5; } }
@media (prefers-reduced-motion: reduce) { .esqueleto { animation: none; } }

.cab { display: flex; align-items: center; gap: 0.5rem; }
.ico { flex-shrink: 0; color: var(--led-amber); }
.rotulo { flex: 1; font-family: var(--font-display); font-size: 0.9rem; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--n6); line-height: 1.2; }
.fin { font-size: 0.85rem; color: var(--n7); }
.flecha { flex-shrink: 0; color: var(--n6); }
.nombre { display: block; margin-top: 0.55rem; font-family: var(--font-display); font-size: 1.35rem; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; line-height: 1.1; overflow-wrap: anywhere; }
.estado { display: block; margin-top: 0.2rem; font-size: 0.9rem; color: var(--n7); overflow-wrap: anywhere; }
.estado strong, .cuenta strong { color: var(--n8); font-weight: 600; }

/* Tira de semanas: la actual es más alta, además de lima */
.semanas { display: grid; gap: 4px; margin-top: 0.6rem; }
.sem { position: relative; display: flex; flex-direction: column; justify-content: flex-end; gap: 0.25rem; text-align: center; font-family: var(--font-display); font-size: 0.85rem; font-weight: 700; line-height: 1; color: var(--n6); }
.sem i { height: 6px; border-radius: 1px; background: var(--n3); }
.sem.pasada i { background: var(--n7); }
.sem.actual { color: var(--led-amber); }
.sem.actual i { height: 10px; background: var(--led-amber); }

.toca-caja { display: block; margin-top: 0.8rem; padding: 0.6rem 0.75rem 0.65rem; background: var(--well-bg); border: 1px solid var(--n3); border-radius: var(--radius-md); box-shadow: var(--well-shadow); overflow-wrap: anywhere; }
.toca-rotulo { display: block; font-family: var(--font-display); font-size: 0.85rem; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--led-amber); line-height: 1.2; }
.toca-rotulo.apagado { color: var(--n6); }
.toca-nombre { display: block; font-family: var(--font-display); font-size: 1.5rem; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; line-height: 1.15; }
.toca-ejes { display: block; font-size: 0.85rem; line-height: 1.35; color: var(--n7); }

.sesiones-cab { display: flex; align-items: baseline; justify-content: space-between; gap: 0.5rem; margin-top: 0.8rem; }
.cuenta { font-size: 0.9rem; color: var(--n7); }
.sesiones { display: flex; flex-wrap: wrap; gap: 0.35rem; margin-top: 0.4rem; }
.ses { position: relative; flex: 1 1 auto; display: inline-flex; align-items: center; justify-content: center; gap: 0.25rem; min-width: 0; max-width: 100%; padding: 0.3rem 0.45rem; border: 1px solid var(--n4); border-radius: var(--radius-sm); font-family: var(--font-display); font-size: 0.85rem; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; line-height: 1.1; color: var(--n7); text-align: center; }
.ses svg { flex-shrink: 0; }
.ses-nombre { min-width: 0; overflow-wrap: anywhere; }
.ses.hecha { background: var(--judge-white); border-color: var(--judge-white); color: var(--n0); }
.ses.toca { border-color: var(--led-amber); color: var(--led-amber); }

.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }

@media (forced-colors: active) {
  .sem i { background: transparent; border: 1px solid CanvasText; }
  .sem.pasada i, .sem.actual i { background: CanvasText; }
  .ses.toca { border-width: 3px; }
}
</style>
