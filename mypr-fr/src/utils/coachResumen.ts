// Resumen del entrenador IA al terminar un entreno y revisión semanal. Las cifras las calcula el servidor (coachResumen.ts del Worker);
// aquí solo se piden y se dan formato. Mantener los tipos alineados con el Worker.
import { apiFetch } from '../services/api';
import { desplazamientoLocalMin } from './constancia';

export interface PrDato { ejercicioId: number; ejercicio: string; tipo: 'peso' | 'e1rm' | 'cantidad'; valor: number; anterior: number; unidad: 'kg' | 'reps' | 's' | 'm'; fecha?: string }
export interface GrupoVolumen { grupoId: number; nombre: string; series: number; cargaKg: number; media: number | null; deltaPct: number | null; estado: 'sobre' | 'igual' | 'bajo' | 'nuevo' | 'parcial' }
export interface RecomendacionDato { ejercicioId: number; ejercicio: string; accion: 'subir_peso' | 'subir_reps' | 'mantener'; detalle: string }

export interface DatosEntreno {
  entrenoId: number;
  nombre: string;
  totales: { series: number; hechas: number; ejercicios: number; cargaKg: number };
  prs: PrDato[];
  nuevos: string[];
  grupos: GrupoVolumen[];
  bajoPrevisto: { noHechas: { ejercicio: string; planeadas: number; hechas: number }[]; retrocesos: { ejercicio: string; cambioPct: number }[] };
  recomendaciones: RecomendacionDato[];
}

export type Tendencia = 'sube' | 'plano' | 'baja' | 'nuevo';
export interface EjercicioPrincipal { ejercicioId: number; nombre: string; tendencia: Tendencia; variacionPct: number | null; semanasEstancado: number; estancado: boolean; sesiones: number }

export interface DatosSemana {
  lunes: string;
  domingo: string;
  enCurso: boolean;
  entrenos: { dias: number; sesiones: number; series: number; cargaKg: number; objetivo: number; cumple: boolean; diasSemanaAnterior: number | null };
  volumen: GrupoVolumen[];
  progresion: { principales: EjercicioPrincipal[]; estancados: string[] };
  prs: PrDato[];
  descompensaciones: string[];
  propuesta: string[];
  vacio: boolean;
}

export interface RespuestaResumen<D> {
  tipo: 'entreno' | 'semana';
  referencia: string;
  datos: D;
  /** null = aún sin redactar (solo cifras) */
  texto: string | null;
  /** 'ia' = redactado por el modelo y guardado · 'respaldo' = texto determinista (el modelo falló o no hacía falta) */
  fuente: 'ia' | 'respaldo' | null;
  modelo: string | null;
  generadoEn: number | null;
  guardado: boolean;
  obsoleto: boolean;
  error?: string;
}

/** Mensajes de producto: nunca se muestra el texto crudo del servidor */
export const MENSAJE_ERROR_CARGA = 'No se pudo cargar el resumen. Revisa la conexión e inténtalo de nuevo.';
export const MENSAJE_ERROR_GENERAR = 'No se pudo generar el resumen. Inténtalo de nuevo.';
export const MENSAJE_SIN_REDACTAR = 'No se pudo redactar con el entrenador: estas son las cifras de la sesión.';

/** Un modelo puede tardar varios segundos en redactar */
const TIMEOUT_REDACTAR_MS = 90_000;

export interface OpcionesPedir { regenerar?: boolean; soloLeer?: boolean }

export const pedirResumenEntreno = (entrenoId: number, o: OpcionesPedir = {}): Promise<RespuestaResumen<DatosEntreno>> =>
  apiFetch('/api/coach/resumen-entreno', { entrenoId, ...o }, { timeoutMs: TIMEOUT_REDACTAR_MS });

export type SemanaPedida = 'anterior' | 'actual';

export const pedirRevisionSemanal = (semana: SemanaPedida, o: OpcionesPedir = {}): Promise<RespuestaResumen<DatosSemana>> =>
  apiFetch('/api/coach/revision-semanal', { semana, tzOffsetMin: desplazamientoLocalMin(), ...o }, { timeoutMs: TIMEOUT_REDACTAR_MS });

// ---- Formato ----

const num = (n: number): string => String(Math.round(n * 10) / 10).replace('.', ',');
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** «14 dic» a partir de YYYY-MM-DD */
export function fechaCorta(fecha: string): string {
  const [, m, d] = fecha.split('-').map(Number);
  return m >= 1 && m <= 12 ? `${d} ${MESES[m - 1]}` : fecha;
}

/** «14 – 20 dic» (o «28 nov – 4 dic» si cruza de mes) */
export function rangoSemana(lunes: string, domingo: string): string {
  const [, m1, d1] = lunes.split('-').map(Number);
  const [, m2, d2] = domingo.split('-').map(Number);
  return m1 === m2 ? `${d1} – ${d2} ${MESES[m2 - 1]}` : `${d1} ${MESES[m1 - 1]} – ${d2} ${MESES[m2 - 1]}`;
}

export const etiquetaTendencia = (t: Tendencia): string => ({ sube: 'Sube', plano: 'Plano', baja: 'Baja', nuevo: 'Nuevo' }[t]);

/** Texto accesible de la tendencia de un ejercicio principal: «Press banca: sube un 4,2 %» */
export function textoProgresion(e: EjercicioPrincipal): string {
  const v = e.variacionPct === null ? '' : ` ${e.variacionPct > 0 ? '+' : ''}${num(e.variacionPct)} %`;
  const est = e.estancado ? `, estancado ${e.semanasEstancado} semanas` : '';
  return `${e.nombre}: ${etiquetaTendencia(e.tendencia).toLowerCase()}${v}${est}`;
}

/** Variación del volumen de un grupo: «+50 % sobre la media», «media 4», «sin historial» */
export function textoVolumen(g: GrupoVolumen): string {
  if (g.media === null) return 'sin historial';
  if (g.deltaPct === null) return `media ${num(g.media)}`;
  return `${g.deltaPct > 0 ? '+' : ''}${g.deltaPct} % · media ${num(g.media)}`;
}

/** Récord en una línea: «Press banca · 62,5 kg (antes 60)» */
export function textoPr(p: PrDato): string {
  const t = p.tipo === 'e1rm' ? ' (1RM estimado)' : '';
  return `${p.ejercicio} · ${num(p.valor)} ${p.unidad}${t} (antes ${num(p.anterior)})`;
}

/** Párrafos del texto del modelo (líneas no vacías) */
export function lineasTexto(texto: string): string[] {
  return texto.split('\n').map((l) => l.trim()).filter(Boolean);
}

/** Título de la tarjeta de la semana: «Semana pasada · 7 – 13 dic» o «Esta semana · 14 – 20 dic» */
export function tituloSemana(d: Pick<DatosSemana, 'lunes' | 'domingo' | 'enCurso'>): string {
  return `${d.enCurso ? 'Esta semana' : 'Semana pasada'} · ${rangoSemana(d.lunes, d.domingo)}`;
}

/** Texto de «días de entreno»: «2 de 2» */
export const textoDias = (e: DatosSemana['entrenos']): string => `${e.dias} de ${e.objetivo}`;
