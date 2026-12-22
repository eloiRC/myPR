<script setup lang="ts">
// Modo tarjetas: una serie por pantalla, dígitos ámbar enormes, deslizar para cambiar de serie.
// El estado (índice actual, posición recordada) vive en el padre; aquí solo el gesto y el dibujo.
import { ref, computed, watch, onMounted, onUnmounted } from 'vue';
import { Check, ChevronRight, Pencil, Timer, Undo2 } from 'lucide-vue-next';
import SegDisplay from '../SegDisplay.vue';
import RirRapido from './RirRapido.vue';
import { textoDescanso } from '../../composables/useRestTimer';
import { kgDisplay } from '../../utils/segmentos';
import { hojasAbiertas } from '../../utils/sheetStack';
import { haptico } from '../../native/haptico';
import { textoRir } from '../../composables/useRir';
import { medidaDe, cantidadDisplay, etiquetaCorta, textoCantidad, textoSerie, cargaSerie, type Medida } from '../../utils/medidas';

interface Props {
  series: any[];
  indice: number;
  hechas: Record<number, boolean>;
  nombreDe: (serie: any) => string;
  gruposDe: (serie: any) => string[];
  /** Cómo se mide el ejercicio de la serie (reps/segundos/metros, con o sin peso); por defecto reps con peso */
  medidaDe?: (serie: any) => Medida;
  /** Serie a la que se ofrece el RIR (null = ninguna) */
  rirSerieId?: number | null;
  /** Serie que el usuario acaba de marcar (dibuja el check) */
  recienId?: number | null;
}
const props = withDefaults(defineProps<Props>(), { medidaDe: undefined, rirSerieId: null, recienId: null });
const emit = defineEmits<{
  (e: 'elegirRir', rir: number): void;
  (e: 'omitirRir'): void;
  (e: 'update:indice', i: number): void;
  (e: 'toggle', serieId: number): void;
  (e: 'editar', serie: any): void;
  (e: 'irEjercicio', ejercicioId: number): void;
}>();

const serie = computed(() => props.series[props.indice] ?? null);
const hecha = (id: number) => props.hechas[id] ?? false;
const total = computed(() => props.series.length);
const medida = computed<Medida>(() => (serie.value && props.medidaDe ? props.medidaDe(serie.value) : medidaDe(null)));
const cantidad = computed(() => (serie.value ? cantidadDisplay(serie.value.Reps, medida.value.unitat) : ''));
const cargaTotal = computed(() => (serie.value ? cargaSerie(serie.value, medida.value) : 0));

// Las cifras ocupan todo el ancho que dejan sus caracteres: más grandes cuando son pocos (45 × 8),
// más ajustadas con decimales (82,5 × 12). Un dígito mide ~0,72 em; el punto decimal y los dos puntos (1:30), ~0,35.
const anchoEm = computed(() => {
  if (!serie.value) return 3;
  const texto = `${medida.value.usaPes ? kgDisplay(serie.value.Kg) : ''}${cantidad.value}`;
  return [...texto].reduce((a, c) => a + (c === '.' || c === ':' ? 0.35 : 0.72), 0);
});

/** Número de la serie dentro de su ejercicio (para la etiqueta accesible del RIR) */
const numeroEnEjercicio = (s: any): number => props.series.filter(x => x.ExerciciId === s.ExerciciId).findIndex(x => x.SerieId === s.SerieId) + 1;

const direccion = ref<'next' | 'prev'>('next');
// Un tick muy ligero cada vez que cambia la tarjeta activa (deslizar, flechas o avance tras marcar hecha); haptico.tick() ya limita la frecuencia
watch(() => props.indice, (n, o) => { direccion.value = n >= o ? 'next' : 'prev'; haptico.tick(); });

const ir = (i: number) => {
  if (i < 0 || i >= total.value || i === props.indice) return;
  emit('update:indice', i);
};
const avanza = () => ir(props.indice + 1);
const retrocede = () => ir(props.indice - 1);

// Triple toque sobre la tarjeta = marcar hecha (se mantiene el gesto; ahora hay además botón)
const TAP_WINDOW_MS = 800;
let tapCount = 0;
let lastTap = 0;
const onCardTap = () => {
  const now = Date.now();
  if (now - lastTap > TAP_WINDOW_MS) tapCount = 0;
  tapCount++;
  lastTap = now;
  if (tapCount >= 3 && serie.value) {
    emit('toggle', serie.value.SerieId);
    tapCount = 0;
  }
};

// Deslizar
let x0 = 0, y0 = 0;
let movido = false;
const onTouchStart = (e: TouchEvent) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; movido = false; };
const onTouchMove = (e: TouchEvent) => {
  if (Math.abs(e.touches[0].clientX - x0) > 10 || Math.abs(e.touches[0].clientY - y0) > 10) movido = true;
};
const onTouchEnd = (e: TouchEvent) => {
  if (!movido) return;
  const dx = e.changedTouches[0].clientX - x0;
  const dy = e.changedTouches[0].clientY - y0;
  if (Math.abs(dx) >= 80 && Math.abs(dx) > Math.abs(dy) * 1.5) (dx > 0 ? retrocede : avanza)();
};

// Controles donde las flechas ya significan otra cosa (deslizador, radios, campos de texto, diálogos)
const SELECTOR_PROPIO = 'input, textarea, select, [contenteditable="true"], [role="slider"], [role="radio"], [role="radiogroup"], [role="dialog"], dialog';
const onKey = (e: KeyboardEvent) => {
  if (e.defaultPrevented || hojasAbiertas() > 0) return;
  const el = document.activeElement as HTMLElement | null;
  if (el?.closest(SELECTOR_PROPIO)) return;
  if ((e.target as HTMLElement | null)?.closest?.(SELECTOR_PROPIO)) return;
  if (e.key === 'ArrowLeft') { retrocede(); e.preventDefault(); }
  if (e.key === 'ArrowRight') { avanza(); e.preventDefault(); }
};
onMounted(() => window.addEventListener('keydown', onKey));
onUnmounted(() => window.removeEventListener('keydown', onKey));

</script>

<template>
  <div v-if="serie" class="modo-tarjetas">
    <div class="area" @touchstart.passive="onTouchStart" @touchmove.passive="onTouchMove" @touchend="onTouchEnd">
      <Transition :name="direccion === 'next' ? 'slide-next' : 'slide-prev'" mode="out-in">
        <div :key="serie.SerieId" class="tarjeta" :class="{ 'tarjeta--hecha': hecha(serie.SerieId), 'tarjeta--recien': recienId === serie.SerieId && hecha(serie.SerieId) }" @click="onCardTap">
          <div class="cuerpo">
          <button type="button" class="ejercicio" @click.stop="emit('irEjercicio', serie.ExerciciId)">{{ nombreDe(serie) }}</button>
          <ul v-if="gruposDe(serie).length" class="chips" aria-label="Músculos">
            <li v-for="g in gruposDe(serie)" :key="g" class="chip-m">{{ g }}</li>
          </ul>

          <div class="cifras" :style="{ '--ancho-em': anchoEm }" role="group" :aria-label="textoSerie(serie.Kg, serie.Reps, medida)">
            <template v-if="medida.usaPes">
              <div class="cifra">
                <SegDisplay :value="kgDisplay(serie.Kg)" :tone="hecha(serie.SerieId) ? 'white' : 'amber'" :label="`${kgDisplay(serie.Kg).replace('.', ',')} kilos`" class="seg-enorme" />
                <span class="unidad">kg</span>
              </div>
              <span class="por" aria-hidden="true">×</span>
            </template>
            <div class="cifra">
              <SegDisplay :value="cantidad" :tone="hecha(serie.SerieId) ? 'white' : 'amber'" :label="textoCantidad(serie.Reps, medida.unitat)" class="seg-enorme" />
              <span class="unidad">{{ etiquetaCorta(medida.unitat) }}</span>
            </div>
          </div>

          <!-- RIR opcional de la serie recién marcada: en flujo bajo las cifras, dentro de la tarjeta (las cifras ceden el alto) -->
          <RirRapido v-if="rirSerieId === serie.SerieId" class="rir-en-tarjeta" :n="numeroEnEjercicio(serie)" @elegir="(r: number) => emit('elegirRir', r)" @cerrar="emit('omitirRir')" />

          <p class="carga">
            <span v-if="hecha(serie.SerieId)" class="hecha-tag"><Check :size="14" :stroke-width="3.25" aria-hidden="true" />HECHA</span>
            <span v-if="serie.PR" class="pr-tag">PR</span>
            <span v-else-if="serie.PosibleRecord" class="pr-tag pr-tag--posible">¿PR?<span class="sr-only"> posible récord</span></span>
            <span v-if="textoRir(serie.Rir)" class="rir-tag">{{ textoRir(serie.Rir) }}</span>
            <span v-if="serie.Pendiente" class="pend-tag">Pendiente</span>
            <template v-if="medida.usaPes">{{ String(cargaTotal).replace('.', ',') }} kg en total</template>
            <span v-if="serie.DescansoSeg != null" class="descanso" title="Descanso propio de esta serie"><Timer :size="15" :stroke-width="2" />{{ textoDescanso(serie.DescansoSeg) }}</span>
          </p>
          </div>

          <div class="acciones">
            <!-- Mientras se ofrece el RIR el botón es «Siguiente» (omite el RIR y avanza), no «Desmarcar» -->
            <button v-if="rirSerieId === serie.SerieId" type="button" class="btn hecha btn-primary" @click.stop="emit('omitirRir')">
              <ChevronRight :size="24" :stroke-width="2.75" aria-hidden="true" />
              Siguiente
            </button>
            <button v-else type="button" class="btn hecha" :class="hecha(serie.SerieId) ? 'btn-secondary' : 'btn-primary'" @click.stop="emit('toggle', serie.SerieId)">
              <component :is="hecha(serie.SerieId) ? Undo2 : Check" :size="24" :stroke-width="2.75" aria-hidden="true" />
              {{ hecha(serie.SerieId) ? 'Desmarcar' : 'Hecha' }}
            </button>
            <button type="button" class="btn btn-secondary editar" aria-label="Editar serie" @click.stop="emit('editar', serie)"><Pencil :size="22" :stroke-width="2" aria-hidden="true" /></button>
          </div>
        </div>
      </Transition>
    </div>

  </div>
</template>

<style scoped>
.modo-tarjetas { display: flex; flex-direction: column; padding: 0.5rem 0.75rem 0.5rem; max-width: 40rem; width: 100%; margin: 0 auto; box-sizing: border-box; }
.area { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; touch-action: pan-y; user-select: none; -webkit-user-select: none; }
.tarjeta {
  display: flex;
  flex-direction: column;
  align-items: center;
  flex: 1 1 0;
  min-height: 0;
  padding: clamp(0.5rem, 2dvh, 1.25rem) 1rem clamp(0.5rem, 1.6dvh, 1.1rem);
  text-align: center;
  background: var(--n1);
  border: 1px solid var(--n3);
  border-radius: var(--radius-lg);
  box-shadow: var(--bevel);
  cursor: pointer;
}
.tarjeta--hecha { border-color: var(--n5); }
/* Solo este interior hace scroll si no cabe (muchos músculos, nombre largo, texto grande del sistema); HECHA y editar quedan siempre debajo */
.cuerpo { flex: 1 1 0; min-height: 0; width: 100%; display: flex; flex-direction: column; align-items: center; overflow-y: auto; overscroll-behavior: contain; }
.pr-tag--posible { border-style: dashed; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
.pend-tag {
  padding: 0 0.4rem;
  border: 1px dashed var(--n6);
  border-radius: var(--radius-sm);
  font-family: var(--font-display);
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--n7);
}
.rir-tag {
  padding: 0 0.4rem;
  border: 1px solid var(--n5);
  border-radius: var(--radius-sm);
  font-family: var(--font-display);
  font-weight: 700;
  letter-spacing: 0.08em;
  color: var(--n8);
}
.pr-tag {
  padding: 0 0.4rem;
  border: 1px solid var(--judge-white);
  border-radius: var(--radius-sm);
  font-family: var(--font-display);
  font-weight: 700;
  letter-spacing: 0.1em;
  color: var(--judge-white);
}
/* Hecha: relleno blanco de jueces + check (forma y texto, no solo el tono de las cifras) */
.hecha-tag {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0 0.4rem;
  border-radius: var(--radius-sm);
  background: var(--judge-white);
  font-family: var(--font-display);
  font-weight: 700;
  letter-spacing: 0.1em;
  color: var(--n0);
  line-height: 1.5;
}
.ejercicio {
  max-width: 100%;
  padding: 0;
  background: none;
  border: none;
  color: var(--n8);
  font-family: var(--font-display);
  font-size: clamp(1.35rem, min(7vw, 4.4dvh), 2.4rem);
  font-weight: 700;
  letter-spacing: 0.03em;
  line-height: 1.05;
  text-transform: uppercase;
  cursor: pointer;
  overflow-wrap: anywhere;
}
.chips { display: flex; flex-wrap: wrap; justify-content: center; gap: 0.35rem; list-style: none; margin: 0.35rem 0 0; padding: 0; }
.chip-m {
  padding: 0 0.5rem;
  border: 1px solid var(--n4);
  border-radius: var(--radius-sm);
  font-family: var(--font-display);
  font-size: 0.8rem;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--n7);
  line-height: 1.6;
}
.cifras {
  container-type: size;
  flex: 1 0 7rem;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: clamp(0.5rem, 3vw, 1.25rem);
  width: 100%;
  margin: clamp(0.4rem, 1.4dvh, 0.9rem) 0 clamp(0.3rem, 1dvh, 0.5rem);
  padding: 0.5rem 0.25rem;
  background: var(--n0);
  border: 1px solid var(--n3);
  border-radius: var(--radius-md);
}
.cifra { display: flex; flex-direction: column; align-items: center; gap: 0.4rem; min-width: 0; }
/* La cifra manda por ancho y por alto: 1 em = su altura; al alto del cuadro se le restan unidad y huecos (~2,2 rem) */
.seg-enorme { font-size: max(2.5rem, min(10rem, calc((100cqw - 4.5rem) / var(--ancho-em, 3)), calc(100cqh - 2.2rem))); }
.unidad { font-family: var(--font-display); font-size: 1.15rem; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; color: var(--n7); }
.por { font-family: var(--font-display); font-size: clamp(1.6rem, 7vw, 2.4rem); font-weight: 600; color: var(--n6); margin-bottom: 1.4rem; }
.rir-en-tarjeta { max-width: 26rem; margin: 0 0 0.4rem; }
.carga { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 0.2rem 0.9rem; margin: 0 0 0.4rem; flex: 0 0 auto; color: var(--n7); font-variant-numeric: tabular-nums; }
.descanso { display: inline-flex; align-items: center; gap: 0.3rem; }
.acciones { flex: 0 0 auto; display: grid; grid-template-columns: 1fr var(--touch-min); gap: 0.6rem; width: 100%; max-width: 24rem; margin-top: 0.4rem; }
.acciones .btn { min-height: clamp(3rem, 8dvh, 3.75rem); }
.hecha { font-size: 1.3rem; }
.editar { padding: 0; }


@media (prefers-reduced-motion: no-preference) {
  .tarjeta--recien .seg-enorme { animation: atenuar-seg var(--mov-largo) var(--mov-curva); }
  .tarjeta--recien .hecha-tag :deep(path) { animation: mov-check var(--mov-largo) var(--mov-curva); }
}
@keyframes atenuar-seg { from { color: var(--led-amber); } }

.slide-next-enter-active, .slide-next-leave-active, .slide-prev-enter-active, .slide-prev-leave-active { transition: transform 0.24s ease, opacity 0.24s ease; }
.slide-next-enter-from { transform: translateX(40%); opacity: 0; }
.slide-next-leave-to { transform: translateX(-40%); opacity: 0; }
.slide-prev-enter-from { transform: translateX(-40%); opacity: 0; }
.slide-prev-leave-to { transform: translateX(40%); opacity: 0; }
@media (prefers-reduced-motion: reduce) {
  .slide-next-enter-from, .slide-next-leave-to, .slide-prev-enter-from, .slide-prev-leave-to { transform: none; }
}
</style>
