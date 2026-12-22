<script setup lang="ts">
// Comparar (B3): constancia, ritmo, zonas y ejercicios en común frente a otra persona, con consentimiento de las dos (§4).
// Solo semanas cerradas. Nada de la otra persona se guarda: todo vive en memoria (composables/useComparar.ts) y se vacía al salir.
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { ArrowLeft, ArrowLeftRight, Settings } from 'lucide-vue-next';
import SelectorRango from '../components/estadisticas/SelectorRango.vue';
import MarcaPersona from '../components/comparar/MarcaPersona.vue';
import InicioComparar from '../components/comparar/InicioComparar.vue';
import HojaInvitar from '../components/comparar/HojaInvitar.vue';
import HojaCodigo from '../components/comparar/HojaCodigo.vue';
import HojaGestion from '../components/comparar/HojaGestion.vue';
import TarjetaConstancia from '../components/comparar/TarjetaConstancia.vue';
import TarjetaRitmo from '../components/comparar/TarjetaRitmo.vue';
import TarjetaExtras from '../components/comparar/TarjetaExtras.vue';
import TarjetaZonas from '../components/comparar/TarjetaZonas.vue';
import { useComparar, errorDeAccion, esperaTexto } from '../composables/useComparar';
import { useOnline } from '../composables/useOnline';
import { formatoNumero } from '../utils/comparar';
import {
  OPCIONES_COMPARAR, MAX_SEMANAS_COMPARAR, type AjusteRango, ampliarASemanas, diaSemanaLunes, fechaCorta, fechaLocal,
  semanasDeValor, textoPeriodo, ultimoDomingoCerrado,
} from '../utils/rango';
import '../styles/comparar.css';

const router = useRouter();
const cmp = useComparar();
const { online } = useOnline();
const raiz = ref<HTMLElement | null>(null);

// «Hoy» reactivo: si la app vuelve del segundo plano otro día, el último domingo cerrado y el calendario se actualizan
const hoy = ref(fechaLocal());
const valor = ref('12s');
const manual = ref<{ desde: string; hasta: string } | null>(null);
const hoja = ref<'invitar' | 'codigo' | 'gestion' | null>(null);
const ocupado = ref<string | null>(null);
const errorConfirmar = ref('');

const domingo = computed(() => fechaCorta(ultimoDomingoCerrado(hoy.value), ultimoDomingoCerrado(hoy.value).slice(0, 4) !== hoy.value.slice(0, 4)));
const rel = cmp.relacionActual;
const otro = computed(() => rel.value?.apodo ?? cmp.datos.value?.otroApodo ?? 'La otra persona');
const datos = cmp.datos;
const periodo = computed(() => datos.value?.periodo ?? null);

const ajustar = (desde: string, hasta: string): AjusteRango | null => {
  const r = ampliarASemanas(desde, hasta, hoy.value);
  if (!r) return null;
  const rango = textoPeriodo(r.desde, r.hasta, hoy.value).replace(' – ', ' al ');
  return { desde: r.desde, hasta: r.hasta, texto: `Se comparará del ${rango}${r.topeAplicado ? `. Máximo ${MAX_SEMANAS_COMPARAR} semanas: se compara el tramo más reciente` : ''}` };
};
const elegir = (v: string) => { valor.value = v; manual.value = null; };
const personalizar = (r: { desde: string; hasta: string }) => { manual.value = r; valor.value = 'personalizado'; };

const peticion = () => (valor.value === 'personalizado' && manual.value ? { desde: manual.value.desde, hasta: manual.value.hasta } : { semanas: semanasDeValor(valor.value) });
const recargar = () => { void cmp.cargarDatos(peticion()); };

const textoPeriodoVista = computed(() => {
  const p = periodo.value;
  if (!p) return '';
  return `${textoPeriodo(p.desde, p.hasta, hoy.value)} · ${p.semanas} ${p.semanas === 1 ? 'semana cerrada' : 'semanas cerradas'}`;
});
const textoRecorte = computed(() => {
  const p = periodo.value;
  if (!p || !p.recortado) return '';
  if (p.recorte === 'maximo') return `Máximo ${MAX_SEMANAS_COMPARAR} semanas: se compara el tramo más reciente.`;
  return `Desde el ${fechaCorta(p.desde, p.desde.slice(0, 4) !== hoy.value.slice(0, 4))}, cuando los dos ya registrabais entrenos.`;
});
const textoSinSemana = computed(() => {
  const d = datos.value?.disponibleDesde;
  // Sin fecha de disponibilidad: o no hay entrenos en común, o las fechas pedidas quedan fuera de las semanas en común
  if (!d) return valor.value === 'personalizado' ? 'No hay semanas en común en esas fechas. Prueba con otras.' : 'Aún no hay una semana completa en común.';
  return `Aún no hay una semana completa en común. Vuelve el ${diaSemanaLunes(d) === 0 ? 'lunes ' : ''}${fechaCorta(d, d.slice(0, 4) !== hoy.value.slice(0, 4))}.`;
});

// Se carga el estado al entrar; los datos, al haber una relación activa y cada vez que cambia el período o las marcas
watch([() => rel.value?.id, () => rel.value?.marcasActivas, () => rel.value?.misMarcas, valor, manual], () => { if (rel.value) recargar(); });
// Al recuperar la red solo se pide de nuevo lo que falta (los cambios de relación o de período ya recargan por su cuenta)
watch(online, async (v) => { if (v) { await cmp.cargarEstado(); if (rel.value && (!datos.value || cmp.falloDatos.value)) recargar(); } });
// Si la app vuelve otro día, cambia el último domingo cerrado: las cifras se piden de nuevo
watch(() => ultimoDomingoCerrado(hoy.value), () => { if (rel.value) recargar(); });

const alVolver = () => {
  if (document.visibilityState !== 'visible') return;
  hoy.value = fechaLocal();
  void cmp.cargarEstado();
};
onMounted(async () => {
  document.addEventListener('visibilitychange', alVolver);
  raiz.value?.querySelector<HTMLElement>('h1')?.focus();
  await cmp.cargarEstado(); // los datos se piden solos cuando aparece la relación activa
});
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', alVolver);
  cmp.limpiar(); // nada de la otra persona queda en memoria al salir
});

// El aviso de «ya no disponible» se muestra una vez: al empezar otra acción desaparece
watch(hoja, (h) => { if (h) cmp.avisoDesaparecida.value = false; });

const volver = () => { void router.push('/entrenos'); };
const abrirDesdeGestion = (h: 'invitar' | 'codigo') => { hoja.value = null; setTimeout(() => { hoja.value = h; }, 0); };

const confirmar = async (id: string) => {
  if (ocupado.value) return;
  ocupado.value = id; errorConfirmar.value = '';
  try { await cmp.confirmar(id); } catch (e) { errorConfirmar.value = errorDeAccion(e, 'relacion').mensaje; } finally { ocupado.value = null; }
};
const terminar = async (id: string) => {
  if (ocupado.value) return;
  ocupado.value = id; errorConfirmar.value = '';
  try { await cmp.terminar(id); } catch (e) { errorConfirmar.value = errorDeAccion(e, 'relacion').mensaje; } finally { ocupado.value = null; }
};

const hayActiva = computed(() => cmp.activas.value.length > 0);
const cargandoInicial = computed(() => cmp.cargandoEstado.value && !cmp.estado.value);
/** Las fichas «Tú frente a…» del encabezado: solo cuando se enseña la comparación */
const conQuien = computed(() => !!cmp.estado.value && cmp.falloEstado.value !== 'pronto' && hayActiva.value);
const sinConexion = computed(() => cmp.falloEstado.value === 'red' || cmp.falloDatos.value === 'red' || (!online.value && !datos.value && !cmp.estado.value));
</script>

<template>
  <div ref="raiz">
    <header class="cmp-banda">
      <div class="cmp-banda-in">
        <div class="cab">
          <button type="button" class="cmp-icono" aria-label="Volver a entrenos" @click="volver"><ArrowLeft :size="22" aria-hidden="true" /></button>
          <h1 class="cab-titulo" tabindex="-1"><ArrowLeftRight :size="24" aria-hidden="true" class="cab-ico" />Comparar</h1>
          <button v-if="cmp.estado.value" type="button" class="cmp-icono" aria-label="Gestionar conexiones" aria-haspopup="dialog" @click="hoja = 'gestion'"><Settings :size="22" aria-hidden="true" /></button>
        </div>
        <div v-if="conQuien" class="quienes">
          <MarcaPersona quien="yo" nombre="Tú" class="chip" />
          <span class="frente">frente a</span>
          <label v-if="cmp.activas.value.length > 1" class="chip chip-select">
            <MarcaPersona quien="otro" solo-marca nombre="Persona con la que comparar" />
            <select :value="rel?.id" aria-label="Persona con la que comparar" @change="cmp.seleccionar(($event.target as HTMLSelectElement).value)">
              <option v-for="r in cmp.activas.value" :key="r.id" :value="r.id">{{ r.apodo }}</option>
            </select>
          </label>
          <MarcaPersona v-else quien="otro" :nombre="otro" class="chip" />
        </div>
      </div>
    </header>

    <div class="page comparar">
      <p v-if="cmp.avisoDesaparecida.value" class="cmp-card aviso-desaparecida" role="status">Esta comparación ya no está disponible.</p>

      <!-- Estados globales -->
      <div v-if="cargandoInicial" class="cmp-card" aria-busy="true" role="status"><p class="cmp-texto cero">Cargando…</p></div>
      <section v-else-if="sinConexion && !cmp.estado.value" class="cmp-card cmp-hero" role="status">
        <p class="cmp-grande">Comparar necesita conexión</p>
        <p class="cmp-texto">Por privacidad no se guarda nada de la otra persona en tu móvil, así que sin red no hay nada que enseñar.</p>
        <div class="cmp-columna-botones"><button type="button" class="cmp-btn principal ancho" @click="cmp.cargarEstado()">Reintentar</button></div>
      </section>
      <section v-else-if="cmp.falloEstado.value === 'pronto'" class="cmp-card cmp-hero" role="status">
        <p class="cmp-grande">Comparar estará disponible en breve</p>
        <p class="cmp-texto">Todavía no está activado en el servidor.</p>
      </section>
      <section v-else-if="cmp.falloEstado.value && !cmp.estado.value" class="cmp-card cmp-hero" role="alert">
        <p class="cmp-grande">No se pudo cargar Comparar</p>
        <div class="cmp-columna-botones"><button type="button" class="cmp-btn principal ancho" @click="cmp.cargarEstado()">Reintentar</button></div>
      </section>

      <template v-else-if="cmp.estado.value">
        <p v-if="errorConfirmar" class="cmp-error" role="alert">{{ errorConfirmar }}</p>

        <!-- Sin ninguna comparación activa: invitar, usar un código y pendientes -->
        <InicioComparar
          v-if="!hayActiva" :pendientes="cmp.pendientes.value" :ocupado="ocupado"
          @invitar="hoja = 'invitar'" @codigo="hoja = 'codigo'" @confirmar="confirmar" @terminar="terminar" @actualizar="cmp.cargarEstado()"
        />

        <template v-else>
          <SelectorRango
            class="selector" :opciones="OPCIONES_COMPARAR" :model-value="valor" tono="tinta" etiqueta="Período de la comparación"
            :personalizado="manual" :ajustar="ajustar" :hoy="hoy" @update:model-value="elegir" @personalizar="personalizar"
          />
          <p class="rango-texto">Semanas cerradas, hasta el domingo {{ domingo }}</p>
          <p v-if="textoPeriodoVista" class="rango-sub">{{ textoPeriodoVista }}</p>
          <p v-if="textoRecorte" class="rango-sub">{{ textoRecorte }}</p>

          <InicioComparar v-if="cmp.pendientes.value.length" :hero="false" :pendientes="cmp.pendientes.value" :ocupado="ocupado" @invitar="hoja = 'invitar'" @codigo="hoja = 'codigo'" @confirmar="confirmar" @terminar="terminar" @actualizar="cmp.cargarEstado()" />

          <!-- Datos -->
          <div v-if="cmp.cargandoDatos.value && !datos" class="cmp-card" aria-busy="true" role="status"><p class="cmp-texto cero">Cargando la comparación…</p></div>
          <section v-else-if="cmp.falloDatos.value === 'red'" class="cmp-card cmp-hero" role="status">
            <p class="cmp-grande">Comparar necesita conexión</p>
            <p class="cmp-texto">Por privacidad no se guarda nada de la otra persona en tu móvil.</p>
            <div class="cmp-columna-botones"><button type="button" class="cmp-btn principal ancho" @click="recargar">Reintentar</button></div>
          </section>
          <section v-else-if="cmp.falloDatos.value === 'uso'" class="cmp-card cmp-hero" role="status">
            <p class="cmp-grande">Demasiadas consultas seguidas</p>
            <p class="cmp-texto">Prueba dentro de {{ esperaTexto(cmp.esperaDatosSeg.value) }}.</p>
          </section>
          <section v-else-if="cmp.falloDatos.value === 'pronto'" class="cmp-card cmp-hero" role="status">
            <p class="cmp-grande">Comparar estará disponible en breve</p>
          </section>
          <section v-else-if="cmp.falloDatos.value" class="cmp-card cmp-hero" role="alert">
            <p class="cmp-grande">No se pudo cargar la comparación</p>
            <div class="cmp-columna-botones"><button type="button" class="cmp-btn principal ancho" @click="recargar">Reintentar</button></div>
          </section>
          <section v-else-if="datos && !periodo" class="cmp-card cmp-hero" role="status">
            <p class="cmp-grande">Todavía no hay semana en común</p>
            <p class="cmp-texto">{{ textoSinSemana }}</p>
          </section>

          <div v-else-if="datos && periodo" :aria-busy="cmp.cargandoDatos.value" :class="{ recargando: cmp.cargandoDatos.value }">
            <TarjetaConstancia v-if="datos.constancia" :constancia="datos.constancia" :apodo-otro="otro" :periodo="periodo" :hoy="hoy" />
            <TarjetaRitmo v-if="datos.ritmo" :ritmo="datos.ritmo" :apodo-otro="otro" :periodo="periodo" />
            <TarjetaExtras v-if="datos.extras" :extras="datos.extras" :constancia="datos.constancia" :apodo-otro="otro" />
            <TarjetaZonas :zonas="datos.zonas" :semanas="periodo.semanas" :apodo-otro="otro" />
            <section v-if="datos.juntos" class="cmp-card" aria-labelledby="cmp-juntos-t">
              <h2 id="cmp-juntos-t" class="cmp-titulo">Entre los dos</h2>
              <p class="cmp-grande">{{ formatoNumero(datos.juntos.sesiones, 0) }} sesiones · {{ formatoNumero(datos.juntos.series, 0) }} series</p>
              <p class="cmp-texto">{{ datos.juntos.semanasALaVez }} {{ datos.juntos.semanasALaVez === 1 ? 'semana cumplida' : 'semanas cumplidas' }} a la vez</p>
            </section>
          </div>
        </template>
      </template>
    </div>

    <HojaInvitar :open="hoja === 'invitar'" :apodo="cmp.estado.value?.apodo ?? null" @close="hoja = null" />
    <HojaCodigo :open="hoja === 'codigo'" :apodo="cmp.estado.value?.apodo ?? null" @close="hoja = null" />
    <HojaGestion :open="hoja === 'gestion'" @close="hoja = null" @invitar="abrirDesdeGestion('invitar')" @codigo="abrirDesdeGestion('codigo')" />
  </div>
</template>

<style scoped>
/* Encabezado azul (excepción documentada en DESIGN.md): a todo el ancho, con el contenido en la columna de la página */
.cmp-banda { background: var(--cmp-chapa); border-bottom: 1px solid var(--cmp-borde); }
.cmp-banda-in { max-width: var(--max-content); margin: 0 auto; padding: 1rem var(--space-page-x) 0.9rem; }
.cmp-banda .cmp-icono { background: transparent; border-color: var(--cmp-borde); color: var(--cmp-tinta); }
.cmp-banda .cmp-icono:hover { background: var(--cmp-chapa-hover); color: var(--n8); }
.comparar { padding-top: 1rem; }
.cab { display: flex; align-items: center; gap: 0.5rem; }
.cab-ico { flex-shrink: 0; color: var(--cmp-otro); }
.cab-titulo { flex: 1; min-width: 0; display: flex; align-items: center; gap: 0.5rem; margin: 0; font-family: var(--font-display); font-size: clamp(1.25rem, 6vw, 1.55rem); font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; line-height: 1; outline: none; overflow-wrap: anywhere; }
.quienes { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; margin-top: 0.9rem; }
.chip { min-height: var(--touch-min); padding: 0.4rem 0.9rem; background: var(--n1); border: 1px solid var(--cmp-borde); border-radius: var(--radius-md); font-family: var(--font-display); font-size: 1.05rem; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--n8); max-width: 100%; }
.chip-select { display: inline-flex; align-items: center; gap: 0.4rem; }
.chip-select select { min-width: 0; max-width: 12rem; background: transparent; border: none; color: var(--n8); font: inherit; letter-spacing: inherit; text-transform: inherit; cursor: pointer; }
.chip-select select:focus-visible { outline: 2px solid var(--judge-white); outline-offset: 2px; }
.chip-select select option { color: var(--n0); text-transform: none; }
.frente { font-size: 0.9rem; color: var(--cmp-tinta); }
.rango-texto { margin: 0.6rem 0 0; text-align: center; font-family: var(--font-display); font-size: 0.9rem; letter-spacing: 0.1em; text-transform: uppercase; color: var(--n7); }
.rango-sub { margin: 0.2rem 0 0; text-align: center; font-size: 0.9rem; color: var(--n7); overflow-wrap: anywhere; }
.cero { margin: 0; }
.aviso-desaparecida { margin: 0 0 0.75rem; color: var(--n8); }
.recargando { opacity: 0.6; transition: opacity 0.15s; }
@media (prefers-reduced-motion: reduce) { .recargando { transition: none; } }
</style>
