// Medidas de una serie (espejo de src/medidas.ts del servidor: mantener igual).
// Cada ejercicio define qué significa Series.Reps, la «cantidad»: repeticiones ('reps'), segundos ('s') o metros ('m'),
// y si usa peso (UsaPes). Los datos antiguos no cambian de columna; el ejercicio solo declara cómo se interpretan.

export type Unitat = 'reps' | 's' | 'm';

export const UNITATS: readonly Unitat[] = ['reps', 's', 'm'];

/** Una repetición ≈ 4 s bajo tensión ≈ 5 m de acarreo: así la carga de tiempo y distancia se compara con la de peso */
export const SEGUNDOS_POR_REP = 4;
export const METROS_POR_REP = 5;

export const LIMITE_CANTIDAD: Record<Unitat, number> = { reps: 1000, s: 7200, m: 100000 };

export interface Medida {
  unitat: Unitat;
  usaPes: boolean;
}

export const MEDIDA_DEFECTO: Medida = { unitat: 'reps', usaPes: true };

export function normalizarUnitat(v: unknown): Unitat {
  return v === 's' || v === 'm' ? v : 'reps';
}

/** Medida de un ejercicio (fila de Exercici con Unitat y UsaPes; pueden faltar en datos o respuestas antiguas) */
export function medidaDe(ex: { Unitat?: unknown; UsaPes?: unknown } | null | undefined): Medida {
  if (!ex) return MEDIDA_DEFECTO;
  return { unitat: normalizarUnitat(ex.Unitat), usaPes: ex.UsaPes === undefined || ex.UsaPes === null ? true : Number(ex.UsaPes) !== 0 };
}

export function repsEquivalentes(cantidad: number, unitat: Unitat): number {
  if (unitat === 's') return cantidad / SEGUNDOS_POR_REP;
  if (unitat === 'm') return cantidad / METROS_POR_REP;
  return cantidad;
}

/** Carga de una serie con un decimal; sin peso no hay carga */
export function cargaDe(kg: number, cantidad: number, m: Medida = MEDIDA_DEFECTO): number {
  if (!m.usaPes) return 0;
  return Math.round(kg * repsEquivalentes(cantidad, m.unitat) * 10) / 10;
}

export const nombreUnitat = (u: Unitat): string => (u === 's' ? 'Segundos' : u === 'm' ? 'Metros' : 'Repeticiones');
/** Etiqueta corta para rótulos de campos y cifras: REPS · SEG · M */
export const etiquetaCorta = (u: Unitat): string => (u === 's' ? 'seg' : u === 'm' ? 'm' : 'reps');
/** Sufijo pegado a la cifra en textos compactos: «45 s», «25 m», «8 reps» */
export const sufijoUnitat = (u: Unitat): string => (u === 's' ? 's' : u === 'm' ? 'm' : 'reps');

/** Segundos como m:ss a partir de 60 s (90 → 1:30), o la cifra sola por debajo */
export function segundosTexto(s: number): string {
  const n = Math.max(0, Math.round(s));
  return n >= 60 ? `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}` : String(n);
}

/** Cantidad para un display grande: 8, 45, 1:30, 25 (la unidad va en la etiqueta) */
export function cantidadDisplay(cantidad: number, unitat: Unitat): string {
  return unitat === 's' ? segundosTexto(cantidad) : String(cantidad);
}

/** Texto corto de una cantidad con su unidad: «8 reps», «45 s», «1:30 min», «25 m» */
export function textoCantidad(cantidad: number, unitat: Unitat): string {
  if (unitat === 's') return cantidad >= 60 ? `${segundosTexto(cantidad)} min` : `${cantidad} s`;
  return unitat === 'm' ? `${cantidad} m` : `${cantidad} reps`;
}

/** Marca de una serie para comparar récords: el peso si el ejercicio lo usa y, si no, la cantidad */
export function marcaDe(serie: { Kg?: number | null; Reps?: number | null }, m: Medida): number {
  return m.usaPes ? Number(serie.Kg) || 0 : Number(serie.Reps) || 0;
}

/** Unidad de la marca (récord): kg si usa peso, y si no la de la cantidad */
export function unidadMarca(m: Medida): string {
  return m.usaPes ? 'kg' : sufijoUnitat(m.unitat);
}

/** Lo que muestra una serie, p. ej. «80 kg × 8 reps», «20 kg × 45 s», «60 s», «500 m» */
export function textoSerie(kg: number, cantidad: number, m: Medida): string {
  const kgTxt = String(kg).replace('.', ',');
  const cant = m.unitat === 'reps' ? `${cantidad} reps` : textoCantidad(cantidad, m.unitat);
  return m.usaPes ? `${kgTxt} kg × ${cant}` : cant;
}

/** Valida kg y cantidad según la medida del ejercicio; devuelve el mensaje de error o null */
export function validarSerie(kg: number, cantidad: number, m: Medida): string | null {
  if (!Number.isFinite(kg) || kg < 0 || kg > 1000) return 'Peso no válido (0 a 1000 kg).';
  if (m.usaPes && m.unitat === 'reps' && kg <= 0) return 'El peso debe ser mayor que 0.';
  if (!Number.isFinite(cantidad) || !Number.isInteger(cantidad) || cantidad <= 0) return 'La cantidad debe ser un entero mayor que 0.';
  const max = LIMITE_CANTIDAD[m.unitat];
  if (cantidad > max) return `Máximo ${max} ${m.unitat === 's' ? 'segundos' : m.unitat === 'm' ? 'metros' : 'repeticiones'} por serie.`;
  return null;
}

// ---------- Solo cliente (la interfaz; el servidor no los necesita) ----------

/** Paso de los botones +/− de la cantidad: reps de 1 en 1, segundos y metros de 5 en 5 */
export function pasoCantidad(unitat: Unitat): number {
  return unitat === 'reps' ? 1 : 5;
}

/** Cantidad con la que se arranca una serie cuando no hay una anterior de la que partir */
export function cantidadInicial(unitat: Unitat): number {
  return unitat === 's' ? 30 : unitat === 'm' ? 20 : 0;
}

export function mismaMedida(a: Medida, b: Medida): boolean {
  return a.unitat === b.unitat && a.usaPes === b.usaPes;
}

/** Repeticiones que cuentan en un resumen: solo las de ejercicios medidos en reps (segundos y metros no se suman) */
export function repsContables(cantidad: number, m: Medida): number {
  return m.unitat === 'reps' ? Number(cantidad) || 0 : 0;
}

/** Marca (récord) para un display de segmentos: kg con decimal o la cantidad (m:ss en segundos largos) */
export function marcaDisplay(valor: number, m: Medida): string {
  if (m.usaPes) {
    const r = Math.round(valor * 10) / 10;
    return Number.isInteger(r) ? String(r) : r.toFixed(1);
  }
  return cantidadDisplay(valor, m.unitat);
}

/** Rótulo bajo la cifra de una marca: kg · reps · seg · m */
export function rotuloMarca(m: Medida): string {
  return m.usaPes ? 'kg' : etiquetaCorta(m.unitat);
}

/** Marca en texto para lectores de pantalla y avisos: «82,5 kg», «75 s», «500 m», «12 reps» */
export function marcaTexto(valor: number, m: Medida): string {
  if (m.usaPes) return `${String(Math.round(valor * 10) / 10).replace('.', ',')} kg`;
  return textoCantidad(valor, m.unitat);
}

/** Lo que dice el aviso de récord: «82,5 kg × 12» con peso en reps; sin peso, solo la cantidad */
export function textoRecord(kg: number, cantidad: number, m: Medida): string {
  if (m.usaPes && m.unitat === 'reps') return `${String(kg).replace('.', ',')} kg × ${cantidad}`;
  return textoSerie(kg, cantidad, m);
}

/** Título y unidad de la gráfica de evolución de la marca */
export function tituloMarca(m: Medida): string {
  return `Evolución de la marca (${unidadMarca(m)})`;
}
export function nombreMarca(m: Medida): string {
  if (m.usaPes) return 'Peso máximo';
  return m.unitat === 's' ? 'Tiempo máximo' : m.unitat === 'm' ? 'Distancia máxima' : 'Repeticiones máximas';
}

/** Valor de marca de una fila del historial (Marca; PesoMaximo en respuestas antiguas) */
export function marcaDeFila(h: { Marca?: number | null; PesoMaximo?: number | null }): number {
  return Number(h.Marca ?? h.PesoMaximo) || 0;
}

/** Carga de una serie para mostrar: la del servidor y, si falta, la calculada */
export function cargaSerie(s: { Kg: number; Reps: number; Carga?: number | null }, m: Medida): number {
  return s.Carga ?? cargaDe(s.Kg, s.Reps, m);
}
