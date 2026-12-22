// Bloque de entrenamiento del entrenador IA (pantalla Plan). Las cifras las calcula el servidor (GET /api/block);
// aquí solo se piden, se normalizan de forma tolerante y se les da formato. Nada de lo que llega se interpreta como HTML.
//
// Contrato real: docs/DISENO-coach-bloques.md §10.1 (GET /api/block, confirm y discard). Los campos que falten o vengan con otra forma
// se sustituyen por valores neutros: una respuesta rara nunca rompe la pantalla.
import { apiFetch, ApiError } from '../services/api';
import { desplazamientoLocalMin, fechaLista } from './constancia';
import { fechaCorta } from './rango';

// ---------- Tipos ----------

export type TipoSemana = 'acumulacion' | 'intensificacion' | 'descarga' | 'puesta_a_punto' | 'competicion';
export type FaseBloque = 'proximo' | 'en_curso' | 'terminado';
export type TipoPropuesta = 'crear' | 'cambiar' | 'cerrar';

export interface SemanaBloque {
  n: number;
  lunes: string;
  tipo: TipoSemana | null;
  rir: number | null;
  factorVolumen: number | null;
  nota: string;
  sesionesHechas: number | null;
  sesionesPrevistas: number | null;
}
export interface VolumenGrupo { grupoId: number; nombre: string; hecho: number; min: number; max: number }
export interface SesionSemana { clave: string; nombre: string; hecha: boolean; fecha: string; entrenoId: number | null; ajuste: string }
export interface EstaSemana {
  n: number | null;
  tipo: TipoSemana | null;
  rir: number | null;
  hechas: number;
  previstas: number;
  sesiones: SesionSemana[];
  volumen: VolumenGrupo[];
  /** Avisos calculados por el servidor (fatiga, semana saltada, parón...) */
  senales: string[];
}
export interface EjeHoy { nombre: string; objetivo: string }
export interface HoyToca {
  clave: string;
  nombre: string;
  motivo: string;
  alternativa: { clave: string; nombre: string } | null;
  ejes: EjeHoy[];
  /** Ya se entrenó hoy: la sesión sugerida es «Siguiente entreno», no «Hoy toca» */
  yaEntrenadoHoy: boolean;
}
export interface Cumplimiento {
  /** Porcentajes 0-100 (null = sin dato todavía) */
  sesiones: number | null;
  volumen: number | null;
  ejes: { suben: number; total: number; /** Ausente si el Worker es anterior a este campo */ detalle?: EjeMejora[] } | null;
}
/** kg = 1RM estimado · carga = carga equivalente (tiempo o distancia con peso) · reps/s/m = cantidad sin peso */
export type UnidadMarca = 'kg' | 'carga' | 'reps' | 's' | 'm';
/** Marca de un ejercicio principal al inicio del bloque y ahora (sube: null = sin datos suficientes para comparar) */
export interface EjeMejora { exerciseId: number; nombre: string; inicio: number | null; ahora: number | null; sube: boolean | null; unidad: UnidadMarca }
export interface CambioPlan { fecha: string; resumen: string; motivo: string }
export interface Propuesta {
  proposalId: number;
  tipo: TipoPropuesta;
  resumen: string;
  avisos: string[];
  motivo: string;
  jobId: string | null;
  creadaEn: number | null;
}
export interface Bloque {
  /** null en copias guardadas sin él: entonces no se puede borrar hasta recargar */
  id: number | null;
  nombre: string;
  objetivo: string;
  fechaInicio: string;
  fechaFin: string;
  diasSemana: number;
  fase: FaseBloque;
  semanaActual: number;
  totalSemanas: number;
  hyrox: { fecha: string; categoria: string; semanasRestantes: number | null } | null;
  semanas: SemanaBloque[];
  estaSemana: EstaSemana | null;
  hoy: HoyToca | null;
  cumplimiento: Cumplimiento | null;
  cambios: CambioPlan[];
}
export interface EstadoPlan {
  /** false = el servidor aún no tiene la función (o la migración): la interfaz se comporta como «sin plan» */
  disponible: boolean;
  bloque: Bloque | null;
  propuesta: Propuesta | null;
}

export const ESTADO_PLAN_VACIO: EstadoPlan = { disponible: false, bloque: null, propuesta: null };

// ---------- Normalización tolerante ----------

type Obj = Record<string, unknown>;
const esObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const texto = (v: unknown, max = 600): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const numero = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const entero = (v: unknown, defecto = 0): number => { const n = numero(v); return n === null ? defecto : Math.round(n); };
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const fechaIso = (v: unknown): string => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : '');
/** Segundos epoch (como los guarda el servidor) a AAAA-MM-DD local */
const fechaDeSegundos = (v: unknown): string => {
  const n = numero(v);
  if (n === null || n <= 0) return '';
  const d = new Date(n * 1000);
  const p = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

const TIPOS: readonly TipoSemana[] = ['acumulacion', 'intensificacion', 'descarga', 'puesta_a_punto', 'competicion'];
const tipoSemana = (v: unknown): TipoSemana | null => (TIPOS.includes(v as TipoSemana) ? (v as TipoSemana) : null);

const AJUSTES: Record<string, string> = {
  menos_volumen: 'menos volumen', menos_tiempo: 'poco tiempo', cambio_sesion: 'cambio de sesión', sustitucion: 'ejercicio sustituido', dolor: 'molestia', mas_carga: 'más carga',
};
/** {tipo, motivo} del servidor a una frase corta: «menos volumen (cansado)» */
function textoAjuste(raw: unknown): string {
  if (!esObj(raw)) return '';
  const t = AJUSTES[texto(raw.tipo, 30)] ?? (texto(raw.tipo, 30) === 'otro' ? 'adaptada' : '');
  const m = texto(raw.motivo, 120);
  return t && m ? `${t} (${m})` : t || m;
}

function normalizarSemana(raw: unknown, i: number, cump: Map<number, { hechas: number; previstas: number }>): SemanaBloque | null {
  if (!esObj(raw)) return null;
  const n = entero(raw.n, i + 1);
  const c = cump.get(n);
  return {
    n,
    lunes: fechaIso(raw.lunes),
    tipo: tipoSemana(raw.tipo),
    rir: numero(raw.rir),
    factorVolumen: numero(raw.factorVolumen),
    nota: texto(raw.nota, 200),
    sesionesHechas: c ? c.hechas : null,
    sesionesPrevistas: c ? c.previstas : null,
  };
}

function normalizarVolumen(raw: unknown): VolumenGrupo | null {
  if (!esObj(raw)) return null;
  const nombre = texto(raw.grupo ?? raw.nombre, 60);
  if (!nombre) return null;
  const min = Math.max(0, entero(raw.min));
  return { grupoId: entero(raw.grupoId), nombre, hecho: Math.max(0, numero(raw.hecho) ?? 0), min, max: Math.max(min, entero(raw.max, min)) };
}

function normalizarEstaSemana(raw: unknown, nombres: Map<string, string>, semanas: SemanaBloque[]): EstaSemana | null {
  if (!esObj(raw)) return null;
  const hechas: SesionSemana[] = lista(raw.hechas).flatMap((s) => {
    if (!esObj(s)) return [];
    const clave = texto(s.sesion, 4);
    const nombre = texto(s.nombre, 60) || nombres.get(clave) || clave;
    if (!nombre) return [];
    return [{ clave, nombre, hecha: true, fecha: fechaIso(s.fecha), entrenoId: numero(s.entrenoId), ajuste: textoAjuste(s.ajuste) }];
  });
  const pendientes: SesionSemana[] = lista(raw.pendientes).flatMap((k) => {
    const clave = texto(k, 4);
    return clave ? [{ clave, nombre: nombres.get(clave) ?? clave, hecha: false, fecha: '', entrenoId: null, ajuste: '' }] : [];
  });
  const n = numero(raw.semana);
  return {
    n,
    tipo: tipoSemana(raw.tipo),
    rir: semanas.find((s) => s.n === n)?.rir ?? null,
    hechas: Math.max(0, entero(raw.sesionesHechas, hechas.length)),
    previstas: Math.max(0, entero(raw.sesionesPrevistas, hechas.length + pendientes.length)),
    sesiones: [...hechas, ...pendientes],
    volumen: lista(raw.volumen).map(normalizarVolumen).filter((v): v is VolumenGrupo => v !== null),
    senales: lista(raw.senales).filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim().slice(0, 300)).slice(0, 6),
  };
}

const kgTexto = (kg: number): string => `${String(Math.round(kg * 100) / 100).replace('.', ',')} kg`;

/** Texto del objetivo de un eje, construido desde series[{kg,reps}]: «80 kg × 8, 8, 7» (sin series = sin historial: calibrar) */
export function textoObjetivoEje(series: { kg: number | null; reps: number }[]): string {
  if (!series.length) return 'Calibra con una serie ligera';
  const mismoKg = series.every((x) => x.kg === series[0].kg);
  if (mismoKg) {
    const reps = series.map((x) => x.reps).join(', ');
    return series[0].kg ? `${kgTexto(series[0].kg)} × ${reps}` : reps;
  }
  return series.map((x) => (x.kg ? `${kgTexto(x.kg)} × ${x.reps}` : String(x.reps))).join(' · ');
}

function objetivoEje(e: Obj): string {
  const s = lista(e.series).filter(esObj).flatMap((x) => { const reps = numero(x.reps); return reps === null ? [] : [{ kg: numero(x.kg), reps }]; });
  return textoObjetivoEje(s);
}

function normalizarHoy(raw: unknown, nombres: Map<string, string>): HoyToca | null {
  if (!esObj(raw)) return null;
  const clave = texto(raw.sesion, 4);
  const nombre = texto(raw.nombre, 60) || nombres.get(clave) || '';
  if (!nombre) return null;
  const alt = lista(raw.alternativas).find((a) => esObj(a) && texto(a.nombre, 60)) as Obj | undefined;
  const rirSesion = numero(raw.rir);
  const ejes: EjeHoy[] = lista(raw.ejes).flatMap((e) => {
    if (!esObj(e)) return [];
    const n = texto(e.nombre, 80);
    if (!n) return [];
    const obj = objetivoEje(e);
    const rir = numero(e.rirObjetivo) ?? rirSesion;
    // Sin series (sin historial) no hay RIR que mostrar
    return [{ nombre: n, objetivo: lista(e.series).length && rir !== null ? `${obj} · RIR ${rir}` : obj }];
  });
  return { clave, nombre, motivo: texto(raw.motivo, 240), alternativa: alt ? { clave: texto(alt.sesion, 4), nombre: texto(alt.nombre, 60) } : null, ejes, yaEntrenadoHoy: raw.yaEntrenadoHoy === true };
}

/** AAAA-MM-DD de hoy en la zona horaria del dispositivo (la del usuario) */
export function fechaLocalHoy(ahora: Date = new Date()): string {
  const p = (x: number) => String(x).padStart(2, '0');
  return `${ahora.getFullYear()}-${p(ahora.getMonth() + 1)}-${p(ahora.getDate())}`;
}

/** Rótulo de la tarjeta de la sesión sugerida: «Hoy toca», o «Siguiente entreno» si hoy ya se entrenó */
export function rotuloSesionSugerida(hoy: Pick<HoyToca, 'yaEntrenadoHoy'> | null): string {
  return hoy?.yaEntrenadoHoy ? 'Siguiente entreno' : 'Hoy toca';
}

const porcentaje = (v: unknown): number | null => {
  const n = numero(v);
  return n === null ? null : Math.max(0, Math.min(100, Math.round(n)));
};

const UNIDADES_MARCA: readonly UnidadMarca[] = ['kg', 'carga', 'reps', 's', 'm'];

/** Detalle por eje; nombre y unidad son campos nuevos del Worker: sin ellos, «Ejercicio N» y kg (retrocompatible) */
function normalizarDetalleEjes(raw: unknown): EjeMejora[] {
  return lista(raw).flatMap((d) => {
    if (!esObj(d)) return [];
    const id = numero(d.exerciseId);
    if (id === null) return [];
    const inicio = numero(d.e1rmInicio); const ahora = numero(d.e1rmAhora);
    const unidad = UNIDADES_MARCA.find((u) => u === d.unidad) ?? 'kg';
    // Sin las dos marcas no hay mejora que enseñar, aunque el servidor diga otra cosa
    const sube = inicio === null || ahora === null ? null : typeof d.sube === 'boolean' ? d.sube : null;
    return [{ exerciseId: id, nombre: texto(d.nombre, 80) || `Ejercicio ${id}`, inicio, ahora, sube, unidad }];
  });
}

function normalizarCumplimiento(raw: unknown): Cumplimiento | null {
  if (!esObj(raw)) return null;
  const e = esObj(raw.ejes) ? raw.ejes : null;
  const detalle = e ? normalizarDetalleEjes(e.detalle) : [];
  const ejes = e && entero(e.total) > 0 ? { suben: Math.max(0, entero(e.progresan)), total: Math.max(0, entero(e.total)), ...(detalle.length ? { detalle } : {}) } : null;
  const c: Cumplimiento = { sesiones: porcentaje(raw.sesionesPct), volumen: porcentaje(raw.volumenPct), ejes };
  return c.sesiones === null && c.volumen === null && c.ejes === null ? null : c;
}

export function normalizarPropuesta(raw: unknown): Propuesta | null {
  if (!esObj(raw)) return null;
  const id = numero(raw.proposalId ?? raw.id);
  if (id === null) return null;
  const tipo = (['crear', 'cambiar', 'cerrar'] as const).find((t) => t === raw.tipo) ?? 'cambiar';
  return {
    proposalId: Math.round(id),
    tipo,
    resumen: texto(raw.resumen, 1500),
    avisos: lista(raw.avisos).filter((a): a is string => typeof a === 'string' && a.trim() !== '').map((a) => a.trim().slice(0, 300)).slice(0, 8),
    motivo: texto(raw.motivo, 300),
    jobId: typeof raw.jobId === 'string' && raw.jobId ? raw.jobId : typeof raw.jobId === 'number' ? String(raw.jobId) : null,
    creadaEn: numero(raw.createdAt ?? raw.creadaEn),
  };
}

function normalizarBloque(raw: Obj, resto: Obj): Bloque | null {
  const nombre = texto(raw.nombre, 80);
  if (!nombre) return null;
  const cumpRaw = esObj(resto.cumplimiento) ? resto.cumplimiento : {};
  const cump = new Map<number, { hechas: number; previstas: number }>();
  for (const c of lista(cumpRaw.semanas)) if (esObj(c)) cump.set(entero(c.n), { hechas: entero(c.hechas), previstas: entero(c.previstas) });
  const semanas = lista(raw.semanas).map((s, i) => normalizarSemana(s, i, cump)).filter((s): s is SemanaBloque => s !== null);
  const totalSemanas = Math.max(semanas.length, entero(raw.totalSemanas));
  const nombres = new Map<string, string>();
  for (const s of lista(raw.sesiones)) if (esObj(s) && texto(s.clave, 4)) nombres.set(texto(s.clave, 4), texto(s.nombre, 60));
  const estaSemana = normalizarEstaSemana(resto.estaSemana, nombres, semanas);
  const hoyCrudo = normalizarHoy(resto.hoyToca, nombres);
  // Servidor sin el campo `yaEntrenadoHoy` (Worker anterior): se deduce de las sesiones hechas con fecha de hoy
  const hoyLocal = fechaLocalHoy();
  const hoyToca = hoyCrudo && !hoyCrudo.yaEntrenadoHoy && !('yaEntrenadoHoy' in (esObj(resto.hoyToca) ? resto.hoyToca : {}))
    && !!estaSemana?.sesiones.some((s) => s.hecha && s.fecha === hoyLocal)
    ? { ...hoyCrudo, yaEntrenadoHoy: true }
    : hoyCrudo;
  const hy = esObj(raw.hyrox) ? raw.hyrox : null;
  const fechaHy = fechaIso(hy?.fecha);
  const faseCruda = raw.fase;
  const fase: FaseBloque = faseCruda === 'previo' || faseCruda === 'proximo' ? 'proximo' : faseCruda === 'terminado' ? 'terminado' : 'en_curso';
  const semanaActual = Math.max(0, entero(raw.semanaActual));
  return {
    id: entero(raw.id) > 0 ? entero(raw.id) : null,
    nombre,
    objetivo: texto(raw.objetivo, 40),
    fechaInicio: fechaIso(raw.fechaInicio),
    fechaFin: fechaIso(raw.fechaFin),
    diasSemana: Math.max(0, entero(raw.diasSemana)),
    fase,
    semanaActual,
    totalSemanas,
    hyrox: fechaHy ? { fecha: fechaHy, categoria: texto(hy?.categoria, 60), semanasRestantes: semanasHasta(fechaHy) } : null,
    semanas,
    estaSemana,
    hoy: hoyToca,
    cumplimiento: normalizarCumplimiento(resto.cumplimiento),
    cambios: lista(resto.cambios).flatMap((c) => {
      if (!esObj(c)) return [];
      const resumen = texto(c.resumen, 600);
      return resumen ? [{ fecha: fechaDeSegundos(c.fecha), resumen, motivo: texto(c.motivo, 300) }] : [];
    }).slice(0, 20),
  };
}

/** Semanas enteras desde hoy hasta una fecha futura (null si ya pasó); el servidor no las manda */
function semanasHasta(fecha: string, ahora = Date.now()): number | null {
  const ms = Date.parse(`${fecha}T00:00:00`) - ahora;
  return ms > 0 ? Math.ceil(ms / (7 * 86_400_000)) : null;
}

/** Convierte la respuesta cruda (o una caché antigua) en un estado seguro. Nunca lanza. */
export function normalizarEstadoPlan(raw: unknown): EstadoPlan {
  if (!esObj(raw)) return ESTADO_PLAN_VACIO;
  if (raw.disponible === false) return ESTADO_PLAN_VACIO;
  const propuesta = normalizarPropuesta(raw.propuestaPendiente);
  const bloque = esObj(raw.bloque) ? normalizarBloque(raw.bloque, raw) : null;
  return { disponible: true, bloque, propuesta };
}

// ---------- Red ----------

export type ResultadoCarga =
  | { tipo: 'ok'; estado: EstadoPlan; raw: unknown }
  /** 404 o disponible:false: el Worker aún no tiene la función (o la migración). Se muestra «sin plan», sin error. */
  | { tipo: 'no_disponible' }
  | { tipo: 'sin_acceso' }
  | { tipo: 'sin_red' }
  | { tipo: 'error' };

const TIMEOUT_MS = 15_000;

/** Pide el plan. Nunca lanza: traduce cada fallo a un resultado que la interfaz sabe pintar. */
export async function cargarPlan(): Promise<ResultadoCarga> {
  try {
    const raw = await apiFetch<unknown>(`/api/block?tzOffsetMin=${desplazamientoLocalMin()}`, undefined, { method: 'GET', timeoutMs: TIMEOUT_MS });
    const estado = normalizarEstadoPlan(raw);
    return estado.disponible ? { tipo: 'ok', estado, raw } : { tipo: 'no_disponible' };
  } catch (e) {
    if (e instanceof ApiError) {
      if (e.kind === 'red' || e.kind === 'timeout') return { tipo: 'sin_red' };
      if (e.status === 403) return { tipo: 'sin_acceso' };
      // Solo un 404 significa «el Worker aún no tiene la función». Un 5xx es un fallo: error con «Reintentar» (o la caché), nunca «sin plan»
      if (e.status === 404) return { tipo: 'no_disponible' };
    }
    return { tipo: 'error' };
  }
}

export interface ResultadoAccion { ok: boolean; mensaje: string }

const MENSAJES_OK: Record<'confirmar' | 'descartar', Record<TipoPropuesta, string>> = {
  confirmar: { crear: 'Bloque activado.', cambiar: 'Cambio aplicado al plan.', cerrar: 'Bloque cerrado.' },
  descartar: { crear: 'Propuesta descartada.', cambiar: 'Seguimos con el plan como estaba.', cerrar: 'El bloque sigue activo.' },
};

async function resolverPropuesta(accion: 'confirmar' | 'descartar', p: Propuesta): Promise<ResultadoAccion> {
  const ruta = accion === 'confirmar' ? '/api/block/proposal/confirm' : '/api/block/proposal/discard';
  try {
    await apiFetch(ruta, { proposalId: p.proposalId }, { timeoutMs: TIMEOUT_MS });
    return { ok: true, mensaje: MENSAJES_OK[accion][p.tipo] };
  } catch (e) {
    if (e instanceof ApiError && (e.kind === 'red' || e.kind === 'timeout')) return { ok: false, mensaje: 'Necesita conexión. Inténtalo de nuevo cuando vuelva la red.' };
    // Mensaje del servidor solo si es de nuestra API (p. ej. «El bloque cambió desde la propuesta»); si no, uno genérico
    if (e instanceof ApiError && e.esDeApi && e.message && e.message.length <= 200) return { ok: false, mensaje: e.message };
    return { ok: false, mensaje: accion === 'confirmar' ? 'No se pudo aplicar la propuesta. Inténtalo de nuevo.' : 'No se pudo descartar la propuesta. Inténtalo de nuevo.' };
  }
}
export const confirmarPropuesta = (p: Propuesta) => resolverPropuesta('confirmar', p);
export const descartarPropuesta = (p: Propuesta) => resolverPropuesta('descartar', p);

// ---------- Borrar el plan ----------

export const MENSAJE_BORRADO = 'Plan borrado. Tus entrenos siguen guardados.';

/** Borra el plan (no los entrenos). Nunca lanza. */
export async function borrarPlan(blockId: number): Promise<ResultadoAccion> {
  try {
    await apiFetch('/api/block/delete', { blockId }, { timeoutMs: TIMEOUT_MS });
    return { ok: true, mensaje: MENSAJE_BORRADO };
  } catch (e) {
    if (e instanceof ApiError && (e.kind === 'red' || e.kind === 'timeout')) return { ok: false, mensaje: 'Necesita conexión. Inténtalo de nuevo cuando vuelva la red.' };
    if (e instanceof ApiError && e.esDeApi && [404, 409].includes(e.status ?? 0) && e.message && e.message.length <= 200) return { ok: false, mensaje: e.message };
    return { ok: false, mensaje: 'No se pudo borrar el plan. Inténtalo de nuevo.' };
  }
}

// ---------- Caché local (solo lectura sin conexión) ----------

// El prefijo mypr_coach_ lo borra el cierre de sesión (stores/auth.ts)
export const CLAVE_CACHE_PLAN = 'mypr_coach_plan';

export interface CachePlan { guardadoEn: number; raw: unknown }

export function guardarCachePlan(raw: unknown, ahora = Date.now()): void {
  try { localStorage.setItem(CLAVE_CACHE_PLAN, JSON.stringify({ guardadoEn: ahora, raw })); } catch { /* sin almacenamiento */ }
}

export function leerCachePlan(): CachePlan | null {
  try {
    const s = localStorage.getItem(CLAVE_CACHE_PLAN);
    if (!s) return null;
    const p = JSON.parse(s);
    if (!esObj(p) || typeof p.guardadoEn !== 'number') return null;
    return { guardadoEn: p.guardadoEn, raw: p.raw };
  } catch {
    try { localStorage.removeItem(CLAVE_CACHE_PLAN); } catch { /* nada */ }
    return null;
  }
}

export function borrarCachePlan(): void {
  try { localStorage.removeItem(CLAVE_CACHE_PLAN); } catch { /* sin almacenamiento */ }
}

/** «hace 2 h», «hace 5 min», «hace un momento», «hace 3 días» */
export function textoActualizado(guardadoEn: number, ahora = Date.now()): string {
  const min = Math.max(0, Math.round((ahora - guardadoEn) / 60_000));
  if (min < 2) return 'hace un momento';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.round(h / 24);
  return `hace ${d} ${d === 1 ? 'día' : 'días'}`;
}

// ---------- Formato ----------

export const NOMBRE_TIPO: Record<TipoSemana, string> = {
  acumulacion: 'Acumulación',
  intensificacion: 'Intensificación',
  descarga: 'Descarga',
  puesta_a_punto: 'Puesta a punto',
  competicion: 'Competición',
};
export const LETRA_TIPO: Record<TipoSemana, string> = { acumulacion: 'A', intensificacion: 'I', descarga: 'D', puesta_a_punto: 'P', competicion: 'C' };

export const nombreTipo = (t: TipoSemana | null): string => (t ? NOMBRE_TIPO[t] : 'Semana');
export const letraTipo = (t: TipoSemana | null): string => (t ? LETRA_TIPO[t] : '·');

/** «lun 4 ene» a partir de YYYY-MM-DD, con año cuando no es el de `hoy` */
export function fechaConDia(fecha: string, hoy: string = fechaLocalHoy()): string {
  return fecha ? fechaLista(fecha, hoy) : '';
}

/** «10-12» (o «10» si el rango es un solo valor) */
export const textoRango = (min: number, max: number): string => (min === max ? String(min) : `${min}-${max}`);

export type EstadoVolumen = 'bajo' | 'rango' | 'exceso';
/** Debajo del mínimo = «bajo»; por encima de 1,25 × máximo = «exceso» (aviso, no fallo) */
export function estadoVolumen(v: Pick<VolumenGrupo, 'hecho' | 'min' | 'max'>): EstadoVolumen {
  if (v.hecho < v.min) return 'bajo';
  if (v.hecho > v.max * 1.25 && v.max > 0) return 'exceso';
  return 'rango';
}

const num = (n: number): string => String(Math.round(n * 10) / 10).replace('.', ',');
const series = (n: number): string => `${num(n)} ${n === 1 ? 'serie' : 'series'}`;

/** «Pectoral: 6 series de un objetivo de 10 a 12» (+ estado en palabras) */
export function etiquetaVolumen(v: VolumenGrupo): string {
  const obj = v.min === v.max ? `de ${v.min}` : `de ${v.min} a ${v.max}`;
  const est = estadoVolumen(v);
  const aviso = est === 'exceso' ? ', por encima del objetivo' : est === 'rango' ? ', en el objetivo' : '';
  return `${v.nombre}: ${series(v.hecho)} de un objetivo ${obj}${aviso}`;
}

/** Posiciones (0-100) de la barra de un grupo: el relleno hecho y la zona objetivo sombreada */
export function geometriaBarra(v: Pick<VolumenGrupo, 'hecho' | 'min' | 'max'>): { hecho: number; desde: number; hasta: number } {
  const escala = Math.max(v.hecho, v.max * 1.25, 1);
  const p = (x: number) => Math.round(Math.min(100, (x / escala) * 100) * 10) / 10;
  return { hecho: p(v.hecho), desde: p(v.min), hasta: p(v.max) };
}

/** «Semana 3 de 6 · Acumulación · 1 de 3 sesiones» (tarjeta de la portada) */
export function resumenPortada(estado: EstadoPlan | null, hoy: string = fechaLocalHoy()): { titulo: string; detalle: string; estado: 'sin_plan' | 'bloque' | 'propuesta' | 'proximo' | 'terminado' } {
  const b = estado?.bloque ?? null;
  if (!b) {
    if (estado?.propuesta) return { titulo: 'Propuesta pendiente', detalle: 'Revísala y actívala cuando quieras', estado: 'propuesta' };
    return { titulo: 'Sin plan', detalle: 'Crea uno con el entrenador', estado: 'sin_plan' };
  }
  if (b.fase === 'proximo') return { titulo: b.nombre, detalle: `Empieza el ${fechaConDia(b.fechaInicio, hoy)}`, estado: 'proximo' };
  if (b.fase === 'terminado') return { titulo: b.nombre, detalle: 'Bloque terminado: planifica el siguiente', estado: 'terminado' };
  const e = b.estaSemana;
  const tipo = e?.tipo ?? b.semanas.find((s) => s.n === b.semanaActual)?.tipo ?? null;
  const partes = [`Semana ${b.semanaActual} de ${b.totalSemanas}`];
  if (tipo) partes.push(nombreTipo(tipo));
  if (e && e.previstas > 0) partes.push(`${e.hechas} de ${e.previstas} ${e.previstas === 1 ? 'sesión' : 'sesiones'}`);
  return { titulo: b.nombre, detalle: partes.join(' · '), estado: 'bloque' };
}

/** «Hyrox 14 mar · Open · faltan 12 semanas» */
export function textoHyrox(h: NonNullable<Bloque['hyrox']>, hoy: string = fechaLocalHoy()): string {
  const partes = [`Hyrox ${fechaCorta(h.fecha, h.fecha.slice(0, 4) !== hoy.slice(0, 4))}`];
  if (h.categoria) partes.push(h.categoria);
  if (h.semanasRestantes !== null && h.semanasRestantes > 0) partes.push(`faltan ${h.semanasRestantes} ${h.semanasRestantes === 1 ? 'semana' : 'semanas'}`);
  return partes.join(' · ');
}

/** Texto de cada celda de la barra de semanas para lectores de pantalla */
export function etiquetaSemana(s: SemanaBloque, actual: number): string {
  const partes = [`Semana ${s.n}`, nombreTipo(s.tipo)];
  if (s.rir !== null) partes.push(`RIR ${s.rir}`);
  if (s.n < actual && s.sesionesPrevistas) partes.push(`${s.sesionesHechas ?? 0} de ${s.sesionesPrevistas} sesiones`);
  if (s.n === actual) partes.push('semana actual');
  return partes.join(', ');
}

/** Líneas de un texto del servidor (sin HTML: se pintan con interpolación) */
export const lineas = (t: string): string[] => t.split('\n').map((l) => l.trim()).filter(Boolean);

export const ETIQUETA_APLICAR: Record<TipoPropuesta, string> = { crear: 'Activar bloque', cambiar: 'Aplicar cambio', cerrar: 'Cerrar bloque' };
export const ETIQUETA_DESCARTAR: Record<TipoPropuesta, string> = { crear: 'Descartar', cambiar: 'Seguir como estaba', cerrar: 'Seguir con el bloque' };
export const TITULO_PROPUESTA: Record<TipoPropuesta, string> = { crear: 'Propuesta de bloque', cambiar: 'Propuesta de cambio', cerrar: 'Propuesta para cerrar el bloque' };

// ---------- Ejercicios principales: mejora desde el inicio del bloque ----------

const ROTULO_UNIDAD: Record<UnidadMarca, string> = { kg: 'kg', carga: 'kg eq.', reps: 'reps', s: 's', m: 'm' };
const decimal = (n: number): string => String(Math.round(n * 10) / 10).replace('.', ',');

/** «100 kg», «45 s», «60 kg eq.»: la marca con su unidad (1 decimal como máximo) */
export const textoMarca = (v: number, u: UnidadMarca): string => `${decimal(v)} ${ROTULO_UNIDAD[u]}`;

/** Mejora absoluta (1 decimal) y relativa (% redondeado); null sin las dos marcas o con inicio 0 para el %. */
export function mejoraEje(e: Pick<EjeMejora, 'inicio' | 'ahora'>): { abs: number; pct: number | null } | null {
  if (e.inicio === null || e.ahora === null) return null;
  const abs = Math.round((e.ahora - e.inicio) * 10) / 10;
  return { abs, pct: e.inicio > 0 ? Math.round(((e.ahora - e.inicio) / e.inicio) * 100) : null };
}

export type GrupoEje = 'mejora' | 'sin-mejora' | 'sin-datos';
export const grupoEje = (e: Pick<EjeMejora, 'sube'>): GrupoEje => (e.sube === true ? 'mejora' : e.sube === false ? 'sin-mejora' : 'sin-datos');

/** Los que han mejorado primero (mayor mejora relativa arriba), luego los que no, al final los que aún no se pueden comparar. Orden estable por nombre. */
/** Mismo umbral que el Worker (estado.ts): menos de 0,5 de la unidad o de 0,5 % no se enseña como mejora */
export function ordenarEjesMejora(ejes: readonly EjeMejora[]): EjeMejora[] {
  const rango: Record<GrupoEje, number> = { mejora: 0, 'sin-mejora': 1, 'sin-datos': 2 };
  const clave = (e: EjeMejora) => { const m = mejoraEje(e); return m ? (m.pct ?? m.abs) : 0; }; // % relativo; con inicio 0, el absoluto
  return [...ejes].sort((a, b) => rango[grupoEje(a)] - rango[grupoEje(b)] || (grupoEje(a) === 'mejora' ? clave(b) - clave(a) : 0) || a.nombre.localeCompare(b.nombre, 'es'));
}

/** «100 → 105 kg» o, sin comparación posible, «aún sin datos para comparar» */
export function textoEvolucionEje(e: EjeMejora): string {
  if (e.inicio === null || e.ahora === null || e.sube === null) return 'aún sin datos para comparar';
  return `${decimal(e.inicio)} → ${textoMarca(e.ahora, e.unidad)}`;
}

/** «+5 kg (+5 %)» para quien ha mejorado; «sin cambios» o «sin mejora» (tono neutro, sin cifras negativas) para el resto */
export function textoMejoraEje(e: EjeMejora): string {
  const m = mejoraEje(e);
  if (e.sube === null || !m) return '';
  if (e.sube) return `+${decimal(m.abs)} ${ROTULO_UNIDAD[e.unidad]}${m.pct !== null && m.pct > 0 ? ` (+${m.pct} %)` : ''}`;
  return m.abs === 0 ? 'sin cambios' : 'sin mejora';
}
