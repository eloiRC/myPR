// Planificación por bloques del entrenador IA: tipos del plan, plantillas de semanas, validación de propuestas y aplicación de cambios.
// Todo son funciones PURAS (sin D1, sin red): el modelo propone, este código valida, completa y redacta el resumen.
// Los mensajes de error van en español, con la corrección concreta, y se devuelven TODOS juntos para que el modelo corrija de una vez.
import { z } from 'zod';
import { fechaDeNumero, numeroDia } from '../resumen';

// ---------- Tipos ----------

export const TIPOS_SEMANA = ['acumulacion', 'intensificacion', 'descarga', 'puesta_a_punto', 'competicion'] as const;
export type TipoSemana = typeof TIPOS_SEMANA[number];
export const OBJETIVOS_BLOQUE = ['hipertrofia', 'fuerza', 'hyrox', 'mixto', 'mantenimiento', 'reentrada'] as const;
export type ObjetivoBloque = typeof OBJETIVOS_BLOQUE[number];
export const PROGRESIONES = ['doble', 'carga', 'cantidad', 'fija'] as const;
export type TipoProgresion = typeof PROGRESIONES[number];
export const TIPOS_AJUSTE = ['ninguno', 'menos_volumen', 'menos_tiempo', 'cambio_sesion', 'sustitucion', 'dolor', 'mas_carga', 'otro'] as const;
export type TipoAjuste = typeof TIPOS_AJUSTE[number];

export interface Eje { exerciseId: number; repsMin: number; repsMax: number; progresion?: TipoProgresion; incrementoKg?: number }
export interface SesionTipo { clave: string; nombre: string; grupos: number[]; ejes: Eje[] }
export type Rango = [number, number];
export interface SemanaPlan {
  n: number;
  /** Lunes (YYYY-MM-DD) de la semana */
  lunes: string;
  tipo: TipoSemana;
  rir: number;
  factorVolumen: number;
  nota?: string;
  /** Volumen propio de la semana: sustituye (sin factor) al volumen base */
  volumen?: Record<string, Rango>;
}
export interface PlanJson {
  v: 1;
  objetivo: ObjetivoBloque;
  diasSemana: number;
  notas?: string;
  sesiones: SesionTipo[];
  /** grupoId -> [min, max] series por semana (antes de aplicar el factor de la semana) */
  volumenBase: Record<string, Rango>;
  semanas: SemanaPlan[];
}
/** Datos del bloque que viven en columnas de TrainingBlock */
export interface BloqueMeta {
  nombre: string;
  objetivo: ObjetivoBloque;
  fechaInicio: string;
  fechaFin: string;
  diasSemana: number;
  fechaCompeticion: string | null;
  categoriaCompeticion: string | null;
}
/** Lo que se guarda en BlockProposal.PlanJson: el plan resultante y los datos del bloque */
export interface PropuestaGuardada { meta: BloqueMeta; plan: PlanJson }

export interface EjercicioCat { id: number; nombre: string; unitat: 'reps' | 's' | 'm'; usaPes: boolean; archivado: boolean; grupos: number[] }
export interface ContextoPlan {
  /** Día local de hoy (YYYY-MM-DD) */
  hoy: string;
  catalogo: Map<number, EjercicioCat>;
  grupos: Map<number, string>;
  /** grupoId -> series por semana de media en las últimas 4 semanas */
  medias: Map<number, number>;
  /** Ejercicios usados recientemente, el más reciente primero (solo para sugerir en los errores) */
  recientes?: EjercicioCat[];
  /** El usuario no tiene historial: semana 1 de calibración */
  sinHistorial?: boolean;
}
export interface ContextoCambio extends ContextoPlan {
  /** Entrenos con series ya hechos en la semana en curso del bloque */
  entrenosEstaSemana?: number;
  /** Tipo de la semana que se repite al desplazar (la saltada, si la anterior no tuvo entrenos); por defecto el de la semana actual */
  tipoRepetir?: TipoSemana;
}

export const MAX_PLAN_BYTES = 8192;
export const MAX_SESIONES = 5;
export const MAX_EJES_SESION = 4;
export const MAX_EJES_TOTAL = 12;
export const MIN_SEMANAS = 3;
export const MAX_SEMANAS = 8;
export const MAX_SEMANAS_COMPETICION = 12;
export const MAX_SEMANAS_HASTA_COMPETICION = 26;
export const MAX_PROPUESTAS_DIA = 10;
export const MAX_RESUMEN = 1500;
export const MAX_MOTIVO = 300;

// ---------- Fechas ----------

export const sumaDias = (f: string, d: number): string => fechaDeNumero(numeroDia(f) + d);
export const diasEntre = (a: string, b: string): number => numeroDia(b) - numeroDia(a);
export const esFecha = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && fechaDeNumero(numeroDia(s)) === s;
export function lunesDe(f: string): string { const n = numeroDia(f); return fechaDeNumero(n - ((n + 3) % 7)); }
export const esLunes = (s: unknown): s is string => esFecha(s) && lunesDe(s) === s;
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
/** 2027-01-04 -> «4-ene» */
export const fmtFecha = (f: string): string => `${Number(f.slice(8, 10))}-${MESES[Number(f.slice(5, 7)) - 1]}`;
/** Lunes de inicio por defecto: el actual si hoy es lunes o martes, y si no el siguiente */
export function inicioPorDefecto(hoy: string): string {
  const l = lunesDe(hoy);
  return diasEntre(l, hoy) <= 1 ? l : sumaDias(l, 7);
}
/** Índice de la semana que contiene la fecha, o -1 */
export function indiceSemanaDe(plan: Pick<PlanJson, 'semanas'>, fecha: string): number {
  return plan.semanas.findIndex(s => fecha >= s.lunes && fecha < sumaDias(s.lunes, 7));
}
export const finDeBloque = (semanas: Pick<SemanaPlan, 'lunes'>[]): string => sumaDias(semanas[semanas.length - 1].lunes, 6);

// ---------- Plantillas de semanas ----------

const LETRA: Record<string, TipoSemana> = { A: 'acumulacion', I: 'intensificacion', D: 'descarga', P: 'puesta_a_punto', C: 'competicion' };
const SIN_COMPETICION: Record<number, string> = { 3: 'AAI', 4: 'AAID', 5: 'AAAID', 6: 'AAAIID', 7: 'AAADAAI', 8: 'AAADAAID' };
const CON_COMPETICION: Record<number, string> = { 1: 'C', 2: 'PC', 3: 'APC', 4: 'AAPC', 5: 'AAIPC', 6: 'AAAIPC', 7: 'AAADIPC', 8: 'AAADAIPC' };

/**
 * Secuencia de tipos de semana (opinión práctica, no evidencia: la periodización por bloques es opinión de expertos).
 * Con competición en la última semana acaba en puesta a punto (P) y competición (C).
 */
export function plantillaSemanas(n: number, conCompeticion: boolean): TipoSemana[] {
  const k = Math.max(1, Math.trunc(n));
  const tabla = conCompeticion ? CON_COMPETICION : SIN_COMPETICION;
  let letras = tabla[k];
  if (!letras) {
    if (conCompeticion) letras = 'AAAD'.repeat(Math.ceil(k / 4)).slice(0, Math.max(0, k - 3)) + 'IPC';
    else letras = 'AAAD'.repeat(Math.ceil(k / 4)).slice(0, k);
  }
  return [...letras].map(l => LETRA[l]);
}

/** RIR y factor de volumen por defecto de un tipo de semana */
export function defectosTipo(tipo: TipoSemana): { rir: number; factorVolumen: number } {
  switch (tipo) {
    case 'acumulacion': return { rir: 2, factorVolumen: 1.1 };
    case 'intensificacion': return { rir: 1, factorVolumen: 0.9 };
    case 'descarga': return { rir: 4, factorVolumen: 0.5 };
    case 'puesta_a_punto': return { rir: 3, factorVolumen: 0.5 };
    case 'competicion': return { rir: 3, factorVolumen: 0.3 };
  }
}

/** Semanas con sus fechas, RIR y factor: la acumulación empieza en RIR 3 y factor 1,0 y sube hasta RIR 2 y 1,2 */
export function construirSemanas(tipos: TipoSemana[], lunesInicio: string): SemanaPlan[] {
  let a = 0;
  return tipos.map((tipo, i) => {
    let rir: number; let factorVolumen: number;
    if (tipo === 'acumulacion') {
      rir = a === 0 ? 3 : 2;
      factorVolumen = [1.0, 1.1, 1.2][Math.min(a, 2)];
      a++;
    } else ({ rir, factorVolumen } = defectosTipo(tipo));
    return { n: i + 1, lunes: sumaDias(lunesInicio, 7 * i), tipo, rir, factorVolumen };
  });
}

/** Volumen base por defecto: la media real de 4 semanas +10 %, entre 6 y 20 series; sin media, 8-10 (calibración) */
export function volumenPorDefecto(medias: Map<number, number>, grupos: number[]): Record<string, Rango> {
  const out: Record<string, Rango> = {};
  for (const g of new Set(grupos)) {
    const m = medias.get(g) ?? 0;
    if (!(m > 0)) { out[String(g)] = [8, 10]; continue; }
    const centro = m * 1.1;
    const min = Math.min(20, Math.max(6, Math.round(centro)));
    const max = Math.min(20, Math.max(min + 2, Math.round(centro * 1.25)));
    out[String(g)] = [min, max];
  }
  return out;
}

/** Series objetivo de una semana por grupo: el volumen base por el factor de la semana, o el volumen propio de la semana */
export function volumenSemana(plan: PlanJson, n: number): Record<string, Rango> {
  const s = plan.semanas.find(x => x.n === n);
  if (!s) return {};
  if (s.volumen) return { ...s.volumen };
  const out: Record<string, Rango> = {};
  for (const [g, [min, max]] of Object.entries(plan.volumenBase)) out[g] = [Math.round(min * s.factorVolumen), Math.round(max * s.factorVolumen)];
  return out;
}

// ---------- Validación de la entrada del modelo (zod solo para la estructura) ----------

const int = z.number({ required_error: 'es obligatorio', invalid_type_error: 'debe ser un número' }).int('debe ser un entero');
const ejeIn = z.object({
  exerciseId: int, repsMin: int, repsMax: int,
  progresion: z.enum(PROGRESIONES).optional(),
  incrementoKg: z.number({ invalid_type_error: 'debe ser un número' }).positive('debe ser mayor que 0').max(20, 'máximo 20 kg').optional(),
});
const sesionIn = z.object({
  clave: z.string({ required_error: 'es obligatoria' }), nombre: z.string({ required_error: 'es obligatorio' }),
  grupos: z.array(int), ejes: z.array(ejeIn),
});
const volumenIn = z.object({ grupoId: int, min: int, max: int });
const motivoIn = z.string({ required_error: 'es obligatorio' }).min(1, 'es obligatorio').transform(s => s.trim().slice(0, MAX_MOTIVO));
const semanaTipoIn = z.enum(TIPOS_SEMANA);

export const proposeBlockInput = z.object({
  nombre: z.string({ required_error: 'es obligatorio' }).min(1, 'es obligatorio'),
  objetivo: z.enum(OBJETIVOS_BLOQUE),
  semanas: int,
  diasSemana: int,
  fechaInicio: z.string().nullish(),
  hyroxFecha: z.string().nullish(),
  hyroxCategoria: z.string().nullish(),
  sesiones: z.array(sesionIn),
  volumen: z.array(volumenIn).optional(),
  semanasPersonalizadas: z.array(z.object({ n: int, tipo: semanaTipoIn.optional(), rir: int.optional(), nota: z.string().optional() })).optional(),
  notas: z.string().optional(),
  motivo: motivoIn,
});
export type PropuestaInput = z.infer<typeof proposeBlockInput>;

export const proposeBlockChangeInput = z.object({
  motivo: motivoIn,
  semanas: z.array(z.object({ n: int, tipo: semanaTipoIn.optional(), rir: int.optional(), factorVolumen: z.number({ invalid_type_error: 'debe ser un número' }).optional(), nota: z.string().optional() })).optional(),
  volumen: z.array(volumenIn).optional(),
  ejes: z.array(z.object({
    accion: z.enum(['cambiar', 'anadir', 'quitar']), exerciseId: int, nuevoExerciseId: int.optional(),
    sesion: z.string().optional(), repsMin: int.optional(), repsMax: int.optional(),
  })).optional(),
  desplazarSemanas: int.optional(),
  descargaAhora: z.boolean().optional(),
  diasSemana: int.optional(),
  hyroxFecha: z.string().nullish(),
  hyroxCategoria: z.string().nullish(),
  extenderSemanas: int.optional(),
  cerrar: z.boolean().optional(),
});
export type CambioInput = z.infer<typeof proposeBlockChangeInput>;

/** Errores de zod en español, uno por problema, con la ruta (sesiones[0].ejes[1].repsMin) */
export function zodErrores(e: z.ZodError): string[] {
  return e.issues.map(i => {
    const ruta = i.path.map((p, k) => (typeof p === 'number' ? `[${p}]` : `${k ? '.' : ''}${p}`)).join('') || 'entrada';
    if (i.code === 'invalid_enum_value') return `${ruta}: valor no válido (admitidos: ${(i.options as string[]).join(', ')}).`;
    if (i.code === 'invalid_type' && i.received === 'undefined') return `${ruta}: es obligatorio.`;
    if (i.code === 'invalid_type') return `${ruta}: tipo no válido (se esperaba ${i.expected}).`;
    return `${ruta}: ${i.message}.`;
  });
}

// ---------- Utilidades de texto ----------

const fmtRango = (a: number, b: number) => (a === b ? String(a) : `${a}-${b}`);
const nombreEj = (cat: Map<number, EjercicioCat>, id: number) => cat.get(id)?.nombre ?? `ejercicio ${id}`;
const nombreGr = (g: Map<number, string>, id: number) => g.get(id) ?? `grupo ${id}`;
const unidadSufijo = (u?: 'reps' | 's' | 'm') => (u === 's' ? ' s' : u === 'm' ? ' m' : '');
const fmtNum = (n: number) => String(Math.round(n * 10) / 10).replace('.', ',');
const ETIQUETA_TIPO: Record<TipoSemana, string> = {
  acumulacion: 'acumulación', intensificacion: 'intensificación', descarga: 'descarga', puesta_a_punto: 'puesta a punto', competicion: 'competición',
};
export const etiquetaTipo = (t: TipoSemana) => ETIQUETA_TIPO[t];
const gruposValidos = (g: Map<number, string>) => [...g.entries()].sort((a, b) => a[0] - b[0]).map(([id, n]) => `${id} ${n}`).join(', ');
const clona = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

export function progresionDefecto(cat: EjercicioCat | undefined): TipoProgresion {
  return cat && cat.unitat !== 'reps' ? 'cantidad' : 'doble';
}

/** Valida un eje contra el catálogo; devuelve los errores (con prefijo `donde`) */
function validarEje(e: Eje, donde: string, ctx: ContextoPlan, sesionGrupos: number[], vistos: Set<number>): string[] {
  const err: string[] = [];
  const cat = ctx.catalogo.get(e.exerciseId);
  if (!cat) {
    const recientes = (ctx.recientes ?? []).filter(r => !r.archivado && (!sesionGrupos.length || r.grupos.some(g => sesionGrupos.includes(g)))).slice(0, 4);
    const g0 = sesionGrupos[0] !== undefined ? ctx.grupos.get(sesionGrupos[0]) : undefined;
    err.push(`${donde}.exerciseId ${e.exerciseId} no está en el catálogo.${recientes.length ? ` Ejercicios${g0 ? ` de ${g0.toLowerCase()}` : ''} recientes: ${recientes.map(r => `${r.id} ${r.nombre}`).join(', ')}.` : ' Usa search_exercises para buscar uno.'}`);
    return err;
  }
  if (cat.archivado) err.push(`${donde}.exerciseId ${e.exerciseId} (${cat.nombre}) está archivado: elige otro.`);
  if (vistos.has(e.exerciseId)) err.push(`${donde}.exerciseId ${e.exerciseId} (${cat.nombre}) está repetido en el bloque: cada eje solo puede aparecer una vez.`);
  vistos.add(e.exerciseId);
  const [lo, hi] = cat.unitat === 'reps' ? [1, 30] : [5, 5000];
  if (e.repsMin < lo || e.repsMin > hi) err.push(`${cat.nombre}: repsMin ${e.repsMin} fuera de rango (${lo} a ${hi}).`);
  if (e.repsMax < lo || e.repsMax > hi) err.push(`${cat.nombre}: repsMax ${e.repsMax} fuera de rango (${lo} a ${hi}).`);
  if (e.repsMin > e.repsMax) err.push(`${cat.nombre}: repsMin ${e.repsMin} > repsMax ${e.repsMax}.`);
  if (e.progresion === 'cantidad' && cat.unitat === 'reps') err.push(`${cat.nombre} se mide en repeticiones: usa progresion "doble" o "carga" (o omítela).`);
  if (e.progresion && e.progresion !== 'cantidad' && e.progresion !== 'fija' && cat.unitat !== 'reps') err.push(`${cat.nombre} mide ${cat.unitat === 's' ? 'segundos' : 'metros'}: usa progresion "cantidad" (o omítela).`);
  return err;
}

function validarVolumen(v: { grupoId: number; min: number; max: number }[] | undefined, ctx: ContextoPlan, donde = 'volumen'): string[] {
  const err: string[] = [];
  const vistos = new Set<number>();
  for (const x of v ?? []) {
    if (!ctx.grupos.has(x.grupoId)) { err.push(`${donde}: grupoId ${x.grupoId} no existe. Grupos válidos: ${gruposValidos(ctx.grupos)}.`); continue; }
    const n = nombreGr(ctx.grupos, x.grupoId);
    if (vistos.has(x.grupoId)) err.push(`${donde} ${n}: grupoId ${x.grupoId} repetido.`);
    vistos.add(x.grupoId);
    if (x.min < 0 || x.max > 30) err.push(`${donde} ${n}: los valores deben estar entre 0 y 30 (min ${x.min}, max ${x.max}).`);
    else if (x.min > x.max) err.push(`${donde} ${n} min ${x.min} > max ${x.max}.`);
  }
  return err;
}

function validarFechaCompeticion(f: string, hoy: string): string | null {
  if (!esFecha(f)) return `hyroxFecha ${f} no es una fecha válida (YYYY-MM-DD). Usa null si no hay competición.`;
  if (f < hoy) return `hyroxFecha ${f} ya ha pasado. Usa null si no hay competición.`;
  if (diasEntre(hoy, f) > MAX_SEMANAS_HASTA_COMPETICION * 7) return `hyroxFecha ${f} está a más de ${MAX_SEMANAS_HASTA_COMPETICION} semanas. Usa una fecha anterior al ${sumaDias(hoy, MAX_SEMANAS_HASTA_COMPETICION * 7)} o null.`;
  return null;
}

// ---------- Competición ----------

/** Quita puesta a punto y competición de las semanas futuras (vuelven a la plantilla sin competición) */
export function quitarCompeticion(plan: PlanJson, desdeIdx: number): void {
  const base = plantillaSemanas(plan.semanas.length, false);
  plan.semanas.forEach((s, i) => {
    if (i < desdeIdx || (s.tipo !== 'puesta_a_punto' && s.tipo !== 'competicion')) return;
    const tipo = base[i] === 'puesta_a_punto' || base[i] === 'competicion' ? 'acumulacion' : base[i];
    Object.assign(s, { tipo, ...defectosTipo(tipo) });
    delete s.volumen;
  });
}

/**
 * Encaja la competición en un plan existente. Si cae dentro: las semanas posteriores a la de la competición se quitan (el bloque
 * acaba ahí), esa semana pasa a competición y la anterior a puesta a punto (si no es una semana ya pasada o la actual).
 * Si cae después del fin, el plan no cambia y se avisa. Devuelve los avisos.
 */
export function encajarCompeticion(plan: PlanJson, fecha: string, hoy: string): string[] {
  const avisos: string[] = [];
  const cur = Math.max(0, indiceSemanaDe(plan, hoy));
  quitarCompeticion(plan, cur);
  const k = indiceSemanaDe(plan, fecha);
  if (k < 0) {
    if (fecha >= sumaDias(plan.semanas[0].lunes, 0) && fecha > finDeBloque(plan.semanas)) {
      avisos.push(`Hyrox ${fmtFecha(fecha)} cae después del fin del bloque: la puesta a punto irá en el siguiente bloque (o usa extenderSemanas, hasta ${MAX_SEMANAS_COMPETICION} semanas en total).`);
    }
    return avisos;
  }
  const quitadas = plan.semanas.length - (k + 1);
  if (quitadas > 0) {
    plan.semanas.splice(k + 1, quitadas);
    avisos.push(`El bloque termina en la semana de la competición (${fmtFecha(fecha)}): se quitan ${quitadas} ${quitadas === 1 ? 'semana' : 'semanas'} del final.`);
  }
  const c = plan.semanas[k];
  Object.assign(c, { tipo: 'competicion' as TipoSemana, ...defectosTipo('competicion') });
  delete c.volumen;
  if (k - 1 >= cur + (indiceSemanaDe(plan, hoy) >= 0 ? 1 : 0)) {
    const p = plan.semanas[k - 1];
    Object.assign(p, { tipo: 'puesta_a_punto' as TipoSemana, ...defectosTipo('puesta_a_punto') });
    delete p.volumen;
  } else {
    avisos.push('La competición está a menos de 2 semanas: solo se marca la semana de competición, sin puesta a punto previa.');
  }
  return avisos;
}

// ---------- Propuesta de bloque nuevo ----------

export type ResultadoPlan = { ok: true; plan: PlanJson; meta: BloqueMeta; avisos: string[] } | { ok: false; errores: string[] };

export function normalizarPropuesta(input: PropuestaInput, ctx: ContextoPlan): ResultadoPlan {
  const errores: string[] = [];
  const avisos: string[] = [];
  const hoy = ctx.hoy;
  const lunesActual = lunesDe(hoy);

  // semanas
  const conFecha = input.hyroxFecha != null && input.hyroxFecha !== '';
  const maxSem = conFecha ? MAX_SEMANAS_COMPETICION : MAX_SEMANAS;
  if (input.semanas > maxSem) errores.push(`semanas ${input.semanas}: el máximo ${conFecha ? 'con fecha de competición' : 'sin fecha de competición'} es ${maxSem}. Usa ${conFecha ? '8 o 12' : '6 u 8'}.`);
  else if (input.semanas < MIN_SEMANAS) errores.push(`semanas ${input.semanas}: el mínimo es ${MIN_SEMANAS}. Usa 3 o 4.`);
  if (input.diasSemana < 1 || input.diasSemana > 6) errores.push(`diasSemana ${input.diasSemana} no es válido: indica 1 a 6.`);

  // fechaInicio
  let inicio = inicioPorDefecto(hoy);
  if (input.fechaInicio) {
    const f = input.fechaInicio;
    if (!esFecha(f)) errores.push(`fechaInicio ${f} no es una fecha válida (YYYY-MM-DD). Usa ${inicio} o null.`);
    else if (!esLunes(f)) errores.push(`fechaInicio ${f} no es lunes. Usa ${lunesDe(f)} o ${sumaDias(lunesDe(f), 7)}.`);
    else if (f < lunesActual || f > sumaDias(lunesActual, 28)) errores.push(`fechaInicio ${f} está fuera de rango: debe estar entre ${lunesActual} y ${sumaDias(lunesActual, 28)}.`);
    else inicio = f;
  }

  // competición
  let fechaComp: string | null = null;
  if (conFecha) {
    const e = validarFechaCompeticion(input.hyroxFecha!, hoy);
    if (e) errores.push(e); else fechaComp = input.hyroxFecha!;
  }

  // sesiones
  const sesiones: SesionTipo[] = [];
  if (!input.sesiones.length) errores.push('sesiones: indica al menos 1 sesión tipo (máximo 5).');
  if (input.sesiones.length > MAX_SESIONES) errores.push(`sesiones: ${input.sesiones.length} sesiones tipo; el máximo es ${MAX_SESIONES}.`);
  const claves = new Set<string>();
  const vistos = new Set<number>();
  let totalEjes = 0;
  input.sesiones.forEach((s, i) => {
    const clave = s.clave.trim();
    if (!clave || clave.length > 3) errores.push(`sesiones[${i}].clave "${s.clave}" no es válida: usa de 1 a 3 caracteres (T, P, H...).`);
    else if (claves.has(clave)) errores.push(`Clave de sesión repetida "${clave}". Usa claves distintas (${[...new Set(input.sesiones.map(x => x.clave.trim()))].slice(0, 3).join(', ')}).`);
    claves.add(clave);
    const nombre = s.nombre.trim().slice(0, 40);
    if (!nombre) errores.push(`sesiones[${i}].nombre es obligatorio.`);
    const malos = s.grupos.filter(g => !ctx.grupos.has(g));
    if (malos.length) errores.push(`grupos ${[...new Set(malos)].join(', ')} no existe. Grupos válidos: ${gruposValidos(ctx.grupos)}.`);
    if (!s.ejes.length) errores.push(`sesiones[${i}].ejes: la sesión "${nombre || clave}" necesita al menos 1 ejercicio eje (2 a 4 es lo ideal).`);
    if (s.ejes.length > MAX_EJES_SESION) errores.push(`sesiones[${i}].ejes: ${s.ejes.length} ejes; el máximo por sesión es ${MAX_EJES_SESION}.`);
    totalEjes += s.ejes.length;
    const grupos = [...new Set(s.grupos.filter(g => ctx.grupos.has(g)))];
    const ejes: Eje[] = s.ejes.map((e, j) => {
      errores.push(...validarEje(e, `sesiones[${i}].ejes[${j}]`, ctx, grupos, vistos));
      const out: Eje = { exerciseId: e.exerciseId, repsMin: e.repsMin, repsMax: e.repsMax };
      out.progresion = e.progresion ?? progresionDefecto(ctx.catalogo.get(e.exerciseId));
      if (e.incrementoKg !== undefined) out.incrementoKg = e.incrementoKg;
      return out;
    });
    sesiones.push({ clave, nombre, grupos, ejes });
  });
  if (totalEjes > MAX_EJES_TOTAL) errores.push(`sesiones: ${totalEjes} ejes en total; el máximo es ${MAX_EJES_TOTAL}.`);

  // volumen
  errores.push(...validarVolumen(input.volumen, ctx));

  if (errores.length) return { ok: false, errores };

  // Semanas: la plantilla; si la competición cae dentro del bloque, este acaba en la semana de la competición
  let nSem = input.semanas;
  let tipos: TipoSemana[];
  if (fechaComp && fechaComp >= inicio) {
    const k = Math.floor(diasEntre(inicio, fechaComp) / 7);
    if (k < nSem) {
      if (k + 1 < nSem) avisos.push(`La competición del ${fmtFecha(fechaComp)} cae en la semana ${k + 1}: el bloque se acorta a ${k + 1} ${k + 1 === 1 ? 'semana' : 'semanas'} para que acabe en ella.`);
      nSem = k + 1;
      tipos = plantillaSemanas(nSem, true);
    } else {
      tipos = plantillaSemanas(nSem, false);
      avisos.push(`Hyrox ${fmtFecha(fechaComp)} cae fuera del bloque: la puesta a punto irá en el siguiente bloque.`);
    }
  } else {
    tipos = plantillaSemanas(nSem, false);
    if (fechaComp) avisos.push(fechaComp < inicio
      ? `Hyrox ${fmtFecha(fechaComp)} cae antes del inicio del bloque (${fmtFecha(inicio)}): no se planifica puesta a punto. Usa una fechaInicio anterior o null si no hay competición.`
      : `Hyrox ${fmtFecha(fechaComp)} cae fuera del bloque: la puesta a punto irá en el siguiente bloque.`);
  }
  const semanas = construirSemanas(tipos, inicio);
  if (input.objetivo === 'reentrada') Object.assign(semanas[0], { rir: 4, factorVolumen: 0.6, nota: 'Reentrada: cargas más bajas' });
  else if (ctx.sinHistorial) Object.assign(semanas[0], { rir: 3, nota: 'Calibración: cargas a calibrar, estima de forma conservadora' });

  // Semanas personalizadas
  for (const p of input.semanasPersonalizadas ?? []) {
    const s = semanas.find(x => x.n === p.n);
    if (!s) { errores.push(`semanasPersonalizadas: la semana ${p.n} no existe (el bloque tiene ${semanas.length}).`); continue; }
    if (p.tipo) { s.tipo = p.tipo; Object.assign(s, defectosTipo(p.tipo)); }
    if (p.rir !== undefined) {
      if (p.rir < 0 || p.rir > 6) { errores.push(`semanasPersonalizadas: rir ${p.rir} de la semana ${p.n} fuera de rango (0 a 6).`); continue; }
      s.rir = p.rir;
    }
    if (p.nota) s.nota = p.nota.trim().slice(0, 120);
  }

  // Volumen base: el del modelo sobre el que falta, rellenado con la media real
  const gruposUsados = sesiones.flatMap(s => s.grupos);
  const volumenBase = volumenPorDefecto(ctx.medias, gruposUsados);
  for (const v of input.volumen ?? []) volumenBase[String(v.grupoId)] = [v.min, v.max];

  const plan: PlanJson = { v: 1, objetivo: input.objetivo, diasSemana: input.diasSemana, ...(input.notas?.trim() ? { notas: input.notas.trim().slice(0, 300) } : {}), sesiones, volumenBase, semanas };
  const meta: BloqueMeta = {
    nombre: input.nombre.trim().slice(0, 60), objetivo: input.objetivo, fechaInicio: inicio, fechaFin: finDeBloque(semanas), diasSemana: input.diasSemana,
    fechaCompeticion: fechaComp, categoriaCompeticion: fechaComp && input.hyroxCategoria ? input.hyroxCategoria.trim().slice(0, 40) || null : null,
  };
  if (JSON.stringify(plan).length > MAX_PLAN_BYTES) errores.push(`El plan ocupa demasiado (máximo ${MAX_PLAN_BYTES} bytes): reduce las notas o el número de ejes.`);
  if (errores.length) return { ok: false, errores };
  avisos.push(...avisosPlan(plan, meta, ctx));
  return { ok: true, plan, meta, avisos };
}

/** Avisos que no bloquean: se muestran en la tarjeta */
export function avisosPlan(plan: PlanJson, meta: BloqueMeta, ctx: ContextoPlan): string[] {
  const out: string[] = [];
  for (const [g, [min, max]] of Object.entries(plan.volumenBase)) {
    const nombre = nombreGr(ctx.grupos, Number(g));
    if (max > 20) out.push(`${nombre}: ${max} series por semana como máximo (más de 20 es mucho volumen).`);
    const media = ctx.medias.get(Number(g));
    if (media && media >= 1) {
      const subida = Math.floor((((min + max) / 2) / media - 1) * 100);
      if (subida > 40) out.push(`${nombre}: ${fmtRango(min, max)} series/semana frente a una media de ${fmtNum(media)}: subida del ${subida} %.`);
    }
  }
  const semanal = Object.values(plan.volumenBase).reduce((a, [, max]) => a + max, 0);
  if (plan.diasSemana > 0 && semanal / plan.diasSemana > 25) out.push(`Unas ${Math.round(semanal / plan.diasSemana)} series por sesión (${semanal} series semanales entre ${plan.diasSemana} días): sesiones muy largas.`);
  if (plan.semanas.length >= 5 && !plan.semanas.some(s => s.tipo === 'descarga' || s.tipo === 'puesta_a_punto')) out.push(`Bloque de ${plan.semanas.length} semanas sin descarga ni puesta a punto.`);
  if (plan.sesiones.length >= 2) {
    const comunes = plan.sesiones[0].grupos.filter(g => plan.sesiones.every(s => s.grupos.includes(g)));
    if (comunes.length) out.push(`${comunes.map(g => nombreGr(ctx.grupos, g)).join(', ')} aparece en todas las sesiones: revisa que haya recuperación.`);
  }
  if (meta.fechaCompeticion && meta.fechaCompeticion > meta.fechaFin) out.push(`Hyrox ${fmtFecha(meta.fechaCompeticion)} fuera del bloque: la puesta a punto irá en el siguiente.`);
  return out;
}

// ---------- Resúmenes (texto de la tarjeta y del historial de cambios) ----------

function lineaSemanas(plan: PlanJson): string {
  const grupos: { desde: number; hasta: number; tipo: TipoSemana; rirA: number; rirB: number }[] = [];
  for (const s of plan.semanas) {
    const u = grupos[grupos.length - 1];
    if (u && u.tipo === s.tipo) { u.hasta = s.n; u.rirB = s.rir; } else grupos.push({ desde: s.n, hasta: s.n, tipo: s.tipo, rirA: s.rir, rirB: s.rir });
  }
  return grupos.map(g => {
    const rir = g.tipo === 'descarga' ? '' : ` (RIR ${g.rirA === g.rirB ? g.rirA : `${g.rirA}→${g.rirB}`})`;
    return `${fmtRango(g.desde, g.hasta)} ${etiquetaTipo(g.tipo)}${rir}`;
  }).join(' · ');
}

export function resumenPlan(plan: PlanJson, meta: BloqueMeta, cat: Map<number, EjercicioCat>, grupos: Map<number, string>): string {
  const l: string[] = [];
  l.push(`${meta.nombre} · ${plan.semanas.length} ${plan.semanas.length === 1 ? 'semana' : 'semanas'} (${fmtFecha(meta.fechaInicio)} → ${fmtFecha(meta.fechaFin)}) · ${plan.diasSemana} ${plan.diasSemana === 1 ? 'día' : 'días'}/semana`);
  l.push(`Sesiones: ${plan.sesiones.map(s => `${s.nombre} (${s.ejes.map(e => `${nombreEj(cat, e.exerciseId)} ${fmtRango(e.repsMin, e.repsMax)}${unidadSufijo(cat.get(e.exerciseId)?.unitat)}`).join(', ')})`).join(' · ')}`);
  l.push(`Semanas: ${lineaSemanas(plan)}`);
  const vol = Object.entries(volumenSemana(plan, plan.semanas[0]?.n ?? 1)).slice(0, 9);
  if (vol.length) l.push(`Volumen semana 1: ${vol.map(([g, [a, b]]) => `${nombreGr(grupos, Number(g))} ${fmtRango(a, b)}`).join(' · ')}`);
  if (meta.fechaCompeticion) {
    const cat2 = meta.categoriaCompeticion ? ` (${meta.categoriaCompeticion})` : '';
    const dentro = meta.fechaCompeticion <= meta.fechaFin;
    l.push(`Hyrox ${fmtFecha(meta.fechaCompeticion)}${cat2}: ${dentro ? `en la semana ${indiceSemanaDe(plan, meta.fechaCompeticion) + 1} del bloque; la puesta a punto es opinión práctica, no evidencia.` : 'fuera del bloque; la puesta a punto irá en el siguiente.'}`);
  }
  return l.join('\n').slice(0, MAX_RESUMEN);
}

export function resumenCambio(antes: { plan: PlanJson; meta: BloqueMeta }, despues: { plan: PlanJson; meta: BloqueMeta }, cat: Map<number, EjercicioCat>, grupos: Map<number, string>): string {
  const l: string[] = [];
  const a = antes.plan; const d = despues.plan;
  const n = Math.max(a.semanas.length, d.semanas.length);
  for (let i = 0; i < n; i++) {
    const sa = a.semanas[i]; const sd = d.semanas[i];
    if (sa && sd && (sa.tipo !== sd.tipo || sa.rir !== sd.rir || sa.factorVolumen !== sd.factorVolumen)) {
      l.push(`Semana ${sd.n}: ${etiquetaTipo(sa.tipo)}${sa.rir !== sd.rir ? ` RIR ${sa.rir}` : ''} → ${etiquetaTipo(sd.tipo)}${sa.rir !== sd.rir ? ` RIR ${sd.rir}` : ''}${sa.factorVolumen !== sd.factorVolumen ? ` · volumen ×${fmtNum(sd.factorVolumen)}` : ''}`);
    }
  }
  const delta = d.semanas.length - a.semanas.length;
  if (delta > 0) l.push(`Se ${delta === 1 ? 'añade 1 semana' : `añaden ${delta} semanas`} (${d.semanas.length} en total).`);
  if (delta < 0) l.push(`Se ${delta === -1 ? 'quita 1 semana' : `quitan ${-delta} semanas`} (${d.semanas.length} en total).`);
  if (antes.meta.fechaFin !== despues.meta.fechaFin) l.push(`Fin: ${fmtFecha(antes.meta.fechaFin)} → ${fmtFecha(despues.meta.fechaFin)}`);
  const ejesDe = (p: PlanJson) => new Map(p.sesiones.flatMap(s => s.ejes.map(e => [e.exerciseId, { ...e, ses: s.nombre }] as const)));
  const ea = ejesDe(a); const ed = ejesDe(d);
  for (const [id, e] of ea) if (!ed.has(id)) l.push(`Eje fuera: ${nombreEj(cat, id)} (${e.ses})`);
  for (const [id, e] of ed) {
    if (!ea.has(id)) l.push(`Eje nuevo: ${nombreEj(cat, id)} ${fmtRango(e.repsMin, e.repsMax)} (${e.ses})`);
    else if (ea.get(id)!.repsMin !== e.repsMin || ea.get(id)!.repsMax !== e.repsMax) l.push(`Rango de ${nombreEj(cat, id)}: ${fmtRango(ea.get(id)!.repsMin, ea.get(id)!.repsMax)} → ${fmtRango(e.repsMin, e.repsMax)}`);
  }
  for (const g of new Set([...Object.keys(a.volumenBase), ...Object.keys(d.volumenBase)])) {
    const va = a.volumenBase[g]; const vd = d.volumenBase[g];
    if (!va || !vd || va[0] !== vd[0] || va[1] !== vd[1]) l.push(`Volumen ${nombreGr(grupos, Number(g))}: ${va ? fmtRango(va[0], va[1]) : 'sin objetivo'} → ${vd ? fmtRango(vd[0], vd[1]) : 'sin objetivo'}`);
  }
  if (a.diasSemana !== d.diasSemana) l.push(`Días por semana: ${a.diasSemana} → ${d.diasSemana}`);
  if (antes.meta.fechaCompeticion !== despues.meta.fechaCompeticion) {
    l.push(`Hyrox: ${antes.meta.fechaCompeticion ? fmtFecha(antes.meta.fechaCompeticion) : 'sin fecha'} → ${despues.meta.fechaCompeticion ? fmtFecha(despues.meta.fechaCompeticion) : 'sin fecha'}`);
  }
  if (antes.meta.categoriaCompeticion !== despues.meta.categoriaCompeticion) l.push(`Categoría: ${antes.meta.categoriaCompeticion ?? 'sin categoría'} → ${despues.meta.categoriaCompeticion ?? 'sin categoría'}`);
  // Semanas que se retrasan sin cambiar de tipo
  const retrasadas = d.semanas.filter((s, i) => a.semanas[i] && a.semanas[i].lunes !== s.lunes && a.semanas[i].tipo === s.tipo).map(s => s.n);
  if (retrasadas.length && !delta) l.push(`Semanas ${retrasadas.length > 1 ? `${retrasadas[0]}-${retrasadas[retrasadas.length - 1]}` : retrasadas[0]} se retrasan.`);
  return (l.join('\n') || 'Sin cambios.').slice(0, MAX_RESUMEN);
}

// ---------- Cambios sobre el bloque activo ----------

export type ResultadoCambio =
  | { ok: true; tipo: 'cambiar'; plan: PlanJson; meta: BloqueMeta; avisos: string[] }
  | { ok: true; tipo: 'cerrar'; plan: PlanJson; meta: BloqueMeta; avisos: string[] }
  | { ok: false; errores: string[] };

function renumera(plan: PlanJson, inicio: string): void {
  plan.semanas.forEach((s, i) => { s.n = i + 1; s.lunes = sumaDias(inicio, 7 * i); });
}

/** Aplica un cambio al bloque activo (función pura). Devuelve el plan resultante completo o todos los errores. */
export function aplicarCambio(actual: { plan: PlanJson; meta: BloqueMeta }, cambio: CambioInput, ctx: ContextoCambio): ResultadoCambio {
  const errores: string[] = [];
  const avisos: string[] = [];
  const plan = clona(actual.plan);
  const meta = clona(actual.meta);
  const hoy = ctx.hoy;
  const cuantos = [cambio.semanas?.length, cambio.volumen?.length, cambio.ejes?.length, cambio.desplazarSemanas, cambio.descargaAhora ? 1 : 0, cambio.diasSemana, cambio.hyroxFecha !== undefined ? 1 : 0, cambio.hyroxCategoria !== undefined ? 1 : 0, cambio.extenderSemanas, cambio.cerrar ? 1 : 0].filter(Boolean).length;
  if (!cuantos) return { ok: false, errores: ['Indica al menos un cambio además de motivo (semanas, volumen, ejes, desplazarSemanas, descargaAhora, diasSemana, hyroxFecha, extenderSemanas o cerrar).'] };
  if (cambio.cerrar) {
    if (cuantos > 1) return { ok: false, errores: ['cerrar no se combina con otros cambios: propón el cierre por separado.'] };
    return { ok: true, tipo: 'cerrar', plan, meta, avisos };
  }

  const primera = plan.semanas[0]?.lunes ?? meta.fechaInicio;
  const empezado = hoy >= primera;
  if (empezado && hoy > finDeBloque(plan.semanas)) return { ok: false, errores: ['El bloque ya terminó: cierra el bloque o propón uno nuevo con propose_block.'] };
  const cur = Math.max(0, indiceSemanaDe(plan, hoy));
  const nCur = plan.semanas[cur]?.n ?? 1;
  const inicio = meta.fechaInicio;
  let reajustaCompeticion = false;

  // Semanas explícitas (solo la actual y futuras)
  for (const c of cambio.semanas ?? []) {
    const idx = plan.semanas.findIndex(s => s.n === c.n);
    if (idx < 0) { errores.push(`semanas: la semana ${c.n} no existe (el bloque tiene ${plan.semanas.length}).`); continue; }
    if (empezado && idx < cur) { errores.push(`semanas: la semana ${c.n} ya pasó; cambia de la ${nCur} en adelante.`); continue; }
    const s = plan.semanas[idx];
    if (c.tipo) { Object.assign(s, { tipo: c.tipo, ...defectosTipo(c.tipo) }); delete s.volumen; }
    if (c.rir !== undefined) { if (c.rir < 0 || c.rir > 6) { errores.push(`semanas: rir ${c.rir} de la semana ${c.n} fuera de rango (0 a 6).`); continue; } s.rir = c.rir; }
    if (c.factorVolumen !== undefined) { if (c.factorVolumen < 0.2 || c.factorVolumen > 1.5) { errores.push(`semanas: factorVolumen ${c.factorVolumen} de la semana ${c.n} fuera de rango (0,2 a 1,5).`); continue; } s.factorVolumen = c.factorVolumen; delete s.volumen; }
    if (c.nota !== undefined) s.nota = c.nota.trim().slice(0, 120);
  }

  // Ejes
  for (const e of cambio.ejes ?? []) {
    const donde = `ejes (${e.accion} ${e.exerciseId})`;
    const sesionDe = plan.sesiones.find(s => s.ejes.some(x => x.exerciseId === e.exerciseId));
    const usados = new Set(plan.sesiones.flatMap(s => s.ejes.map(x => x.exerciseId)));
    if (e.accion === 'quitar') {
      if (!sesionDe) { errores.push(`${donde}: el ejercicio ${e.exerciseId} no es un eje del bloque.`); continue; }
      if (sesionDe.ejes.length <= 1) { errores.push(`${donde}: la sesión "${sesionDe.nombre}" se quedaría sin ejes.`); continue; }
      sesionDe.ejes = sesionDe.ejes.filter(x => x.exerciseId !== e.exerciseId);
    } else if (e.accion === 'cambiar') {
      if (!sesionDe) { errores.push(`${donde}: el ejercicio ${e.exerciseId} no es un eje del bloque.`); continue; }
      if (e.nuevoExerciseId === undefined) { errores.push(`${donde}: falta nuevoExerciseId.`); continue; }
      const nuevo = ctx.catalogo.get(e.nuevoExerciseId);
      if (!nuevo) { errores.push(`${donde}: nuevoExerciseId ${e.nuevoExerciseId} no está en el catálogo. Usa search_exercises.`); continue; }
      if (nuevo.archivado) { errores.push(`${donde}: ${nuevo.nombre} está archivado: elige otro.`); continue; }
      if (usados.has(nuevo.id)) { errores.push(`${donde}: ${nuevo.nombre} ya es un eje del bloque.`); continue; }
      const eje = sesionDe.ejes.find(x => x.exerciseId === e.exerciseId)!;
      const antes = ctx.catalogo.get(e.exerciseId);
      if (antes && antes.unitat !== nuevo.unitat && (e.repsMin === undefined || e.repsMax === undefined)) { errores.push(`${donde}: ${nuevo.nombre} se mide distinto que ${antes.nombre}: indica repsMin y repsMax.`); continue; }
      eje.exerciseId = nuevo.id;
      if (e.repsMin !== undefined) eje.repsMin = e.repsMin;
      if (e.repsMax !== undefined) eje.repsMax = e.repsMax;
      eje.progresion = progresionDefecto(nuevo);
      delete eje.incrementoKg;
      errores.push(...validarEje(eje, donde, ctx, sesionDe.grupos, new Set([...usados].filter(x => x !== e.exerciseId))));
    } else {
      const ses = (e.sesion ? plan.sesiones.find(s => s.clave === e.sesion!.trim()) : plan.sesiones.length === 1 ? plan.sesiones[0] : undefined);
      if (!ses) { errores.push(`${donde}: indica sesion (${plan.sesiones.map(s => s.clave).join(', ')}).`); continue; }
      if (e.repsMin === undefined || e.repsMax === undefined) { errores.push(`${donde}: indica repsMin y repsMax.`); continue; }
      if (ses.ejes.length >= MAX_EJES_SESION) { errores.push(`${donde}: la sesión "${ses.nombre}" ya tiene ${MAX_EJES_SESION} ejes.`); continue; }
      if (usados.size >= MAX_EJES_TOTAL) { errores.push(`${donde}: el bloque ya tiene ${MAX_EJES_TOTAL} ejes.`); continue; }
      const nuevo: Eje = { exerciseId: e.exerciseId, repsMin: e.repsMin, repsMax: e.repsMax, progresion: progresionDefecto(ctx.catalogo.get(e.exerciseId)) };
      const err = validarEje(nuevo, donde, ctx, ses.grupos, new Set(usados));
      if (err.length) { errores.push(...err); continue; }
      ses.ejes.push(nuevo);
    }
  }

  // Volumen base
  const errVol = validarVolumen(cambio.volumen, ctx);
  errores.push(...errVol);
  if (!errVol.length) for (const v of cambio.volumen ?? []) plan.volumenBase[String(v.grupoId)] = [v.min, v.max];

  // Días por semana
  if (cambio.diasSemana !== undefined) {
    if (cambio.diasSemana < 1 || cambio.diasSemana > 6) errores.push(`diasSemana ${cambio.diasSemana} no es válido: indica 1 a 6.`);
    else { plan.diasSemana = cambio.diasSemana; meta.diasSemana = cambio.diasSemana; }
  }

  // Competición
  if (cambio.hyroxFecha !== undefined) {
    if (cambio.hyroxFecha === null || cambio.hyroxFecha === '') {
      quitarCompeticion(plan, empezado ? cur : 0);
      meta.fechaCompeticion = null; meta.categoriaCompeticion = null;
    } else {
      const e = validarFechaCompeticion(cambio.hyroxFecha, hoy);
      if (e) errores.push(e); else { meta.fechaCompeticion = cambio.hyroxFecha; reajustaCompeticion = true; }
    }
  }
  if (cambio.hyroxCategoria !== undefined) meta.categoriaCompeticion = cambio.hyroxCategoria?.trim().slice(0, 40) || null;

  // Extender
  if (cambio.extenderSemanas !== undefined) {
    const k = cambio.extenderSemanas;
    const tope = meta.fechaCompeticion || cambio.hyroxFecha ? MAX_SEMANAS_COMPETICION : MAX_SEMANAS;
    if (k < 1 || k > 4) errores.push(`extenderSemanas ${k} no es válido: indica 1 a 4.`);
    else if (plan.semanas.length + k > tope) errores.push(`extenderSemanas ${k}: el bloque tendría ${plan.semanas.length + k} semanas y el máximo es ${tope}${tope === MAX_SEMANAS ? ' (hasta 12 con fecha de competición)' : ''}.`);
    else {
      for (let i = 0; i < k; i++) plan.semanas.push({ n: 0, lunes: '', tipo: 'acumulacion', ...defectosTipo('acumulacion') });
      renumera(plan, inicio);
      reajustaCompeticion = true;
    }
  }

  // Desplazar: se repite la semana actual (o la saltada) y se retrasa el resto
  if (cambio.desplazarSemanas !== undefined) {
    const k = cambio.desplazarSemanas;
    if (k < 1 || k > 3) errores.push(`desplazarSemanas ${k} no es válido: indica 1 a 3.`);
    else {
      const base = plan.semanas[cur];
      const tipo = ctx.tipoRepetir ?? base.tipo;
      const copias: SemanaPlan[] = Array.from({ length: k }, () => ({ ...clona(base), tipo, ...(tipo === base.tipo ? {} : defectosTipo(tipo)), nota: `Repetida (semana desplazada)` }));
      plan.semanas.splice(cur, 0, ...copias);
      if (plan.semanas.length > (meta.fechaCompeticion ? MAX_SEMANAS_COMPETICION : MAX_SEMANAS + 3)) errores.push(`desplazarSemanas ${k}: el bloque tendría ${plan.semanas.length} semanas, demasiadas.`);
      renumera(plan, inicio);
      reajustaCompeticion = true;
    }
  }

  // Descarga ahora: la semana actual (si aún no se ha entrenado) o la siguiente
  if (cambio.descargaAhora) {
    const t = (ctx.entrenosEstaSemana ?? 0) > 0 ? cur + 1 : cur;
    if (t >= plan.semanas.length) errores.push('descargaAhora: no quedan semanas en el bloque para meter una descarga.');
    else if (plan.semanas[t].tipo === 'descarga') errores.push(`descargaAhora: la semana ${plan.semanas[t].n} ya es una descarga.`);
    else if (plan.semanas.length + 1 > (meta.fechaCompeticion ? MAX_SEMANAS_COMPETICION : MAX_SEMANAS + 3)) errores.push(`descargaAhora: el bloque tendría ${plan.semanas.length + 1} semanas, demasiadas.`);
    else {
      plan.semanas.splice(t, 0, { n: 0, lunes: '', tipo: 'descarga', ...defectosTipo('descarga'), nota: 'Descarga a petición' });
      renumera(plan, inicio);
      reajustaCompeticion = true;
      if (t > cur) avisos.push('Ya hay entrenos esta semana: la descarga va a la semana siguiente.');
    }
  }

  if (errores.length) return { ok: false, errores };

  // Competición: se reencaja con la fecha (comprime la acumulación si hace falta)
  if (meta.fechaCompeticion && reajustaCompeticion) avisos.push(...encajarCompeticion(plan, meta.fechaCompeticion, hoy));
  renumera(plan, inicio);
  meta.fechaFin = finDeBloque(plan.semanas);
  if (JSON.stringify(plan).length > MAX_PLAN_BYTES) return { ok: false, errores: [`El plan ocupa demasiado (máximo ${MAX_PLAN_BYTES} bytes).`] };
  if (JSON.stringify({ plan, meta }) === JSON.stringify(actual)) return { ok: false, errores: ['No cambia nada: el bloque ya está así.'] };
  avisos.push(...avisosPlan(plan, meta, ctx).filter(a => !avisosPlan(actual.plan, actual.meta, ctx).includes(a)));
  return { ok: true, tipo: 'cambiar', plan, meta, avisos };
}
