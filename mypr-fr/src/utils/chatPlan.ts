// Piezas puras del chat del entrenador para el plan por bloques (testeables sin Vue ni red):
// payload por modo, selector de estado «¿cómo vienes?» y decisión sobre la tarjeta de propuesta.
import type { HistoryEntry } from './chatHelpers';
import type { Propuesta, TipoPropuesta } from './bloque';

export type ModoChat = 'entreno' | 'entrevista' | 'plan';

export interface EntradaPayload {
  modo: ModoChat;
  message: string;
  history: HistoryEntry[];
  requestId: string;
  tzOffsetMin: number;
  /** Solo en modo entreno */
  currentTraining?: unknown;
}

/**
 * Cuerpo de POST /api/coach según el modo. La entrevista no lleva tzOffsetMin ni entreno (contrato anterior);
 * el plan lleva `mode: 'plan'` y no lleva entreno; el entreno lleva siempre tzOffsetMin (el día local importa cerca de medianoche).
 */
export function construirPayloadChat(e: EntradaPayload): Record<string, unknown> {
  if (e.modo === 'entrevista') return { message: e.message, mode: 'entrevista', history: e.history, requestId: e.requestId };
  if (e.modo === 'plan') return { message: e.message, mode: 'plan', history: e.history, requestId: e.requestId, tzOffsetMin: e.tzOffsetMin };
  return { message: e.message, currentTraining: e.currentTraining, chatId: null, history: e.history, requestId: e.requestId, tzOffsetMin: e.tzOffsetMin };
}

// ---------- Selector de estado del día ----------

export type Energia = 'bien' | 'normal' | 'cansado';
export type Tiempo = 45 | 60 | 75;
export interface EstadoHoy { energia: Energia; tiempo: Tiempo; molestias: boolean; detalleMolestias: string }

export const ESTADO_HOY_DEFECTO: EstadoHoy = { energia: 'normal', tiempo: 60, molestias: false, detalleMolestias: '' };
export const OPCIONES_ENERGIA: ReadonlyArray<{ valor: Energia; etiqueta: string }> = [
  { valor: 'bien', etiqueta: 'Bien' }, { valor: 'normal', etiqueta: 'Normal' }, { valor: 'cansado', etiqueta: 'Cansado' },
];
export const OPCIONES_TIEMPO: ReadonlyArray<{ valor: Tiempo; etiqueta: string }> = [
  { valor: 45, etiqueta: '45′' }, { valor: 60, etiqueta: '60′' }, { valor: 75, etiqueta: '75′+' },
];

/** «Entreno de hoy. Energía: cansado. Tiempo: 60 min. Molestias: no.» (con detalle: «Molestias: sí, hombro derecho.») */
export function componerEstadoHoy(s: EstadoHoy): string {
  const tiempo = s.tiempo === 75 ? '75 min o más' : `${s.tiempo} min`;
  const detalle = s.detalleMolestias.replace(/\s+/g, ' ').trim().slice(0, 200).replace(/[.\s]+$/, '');
  const molestias = s.molestias ? (detalle ? `sí, ${detalle}` : 'sí') : 'no';
  return `Entreno de hoy. Energía: ${s.energia}. Tiempo: ${tiempo}. Molestias: ${molestias}.`;
}

// ---------- Sugerencias ----------

/** Petición de seguimiento: el coach responde con las cifras ya calculadas del bloque */
export const PREGUNTA_SEGUIMIENTO = '¿Cómo va el plan?';

/** Chips del chat de entreno: con bloque activo «el entreno de hoy» sale del selector de estado (no es chip) y se añade el seguimiento */
export function sugerenciasEntreno(base: readonly string[], bloqueActivo: boolean): string[] {
  if (!bloqueActivo) return [...base];
  const sin = base.filter(p => p !== 'Propón el entreno de hoy' && p !== PREGUNTA_SEGUIMIENTO);
  return [PREGUNTA_SEGUIMIENTO, ...sin];
}

export function sugerenciasPlan(hayBloque: boolean | undefined): string[] {
  if (hayBloque === false) return ['Planificar un bloque', 'Tengo una competición'];
  // El seguimiento solo con bloque confirmado (no mientras carga) y el primero
  if (hayBloque === undefined) return ['Planificar un bloque', 'Mete una semana de descarga', 'Tengo una competición'];
  return [PREGUNTA_SEGUIMIENTO, 'Planificar un bloque', 'Mete una semana de descarga', 'Tengo una competición'];
}

// ---------- Tarjeta de propuesta ----------

/** La tarjeta se pinta bajo el mensaje del job que creó la propuesta (el servidor devuelve su jobId) */
export const propuestaDeEsteJob = (p: Propuesta | null | undefined, jobId: string): boolean => !!p && p.jobId !== null && p.jobId === jobId;

/** Mensaje local del asistente tras pulsar el botón: entra en el historial para que el modelo lo vea en el siguiente turno */
export function mensajeLocalResolucion(tipo: TipoPropuesta, accion: 'aplicada' | 'descartada', fechaInicioTexto = ''): string {
  if (accion === 'descartada') {
    return tipo === 'crear' ? 'Propuesta descartada. Dime qué quieres cambiar y preparo otra.' : 'Cambio descartado: seguimos con el plan como estaba.';
  }
  if (tipo === 'crear') return fechaInicioTexto ? `Bloque activado. Empieza el ${fechaInicioTexto}.` : 'Bloque activado.';
  if (tipo === 'cerrar') return 'Bloque cerrado.';
  return 'Cambio aplicado al plan.';
}

/** ¿Hay bloque en marcha (o próximo) en el que el selector de estado tenga sentido? */
export const hayBloqueActivo = (b: { fase: string } | null | undefined): boolean => !!b && b.fase !== 'terminado';
