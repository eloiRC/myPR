// Medidas de una serie. Cada ejercicio define qué significa la columna Series.Reps (la «cantidad») y si usa peso:
//   Unitat 'reps' → repeticiones · 's' → segundos (isométricos) · 'm' → metros (Hyrox, acarreos, remo…)
//   UsaPes 1 → Kg es carga externa (puede ser 0) · UsaPes 0 → el ejercicio no usa peso (Kg = 0)
// Series.Kg y Series.Reps no cambian de columna: los datos antiguos con «reps como metros/segundos» siguen valiendo,
// solo hay que marcar el ejercicio con su unidad. Esta lógica está duplicada en mypr-fr/src/utils/medidas.ts: mantener igual.

export type Unitat = 'reps' | 's' | 'm';

export const UNITATS: readonly Unitat[] = ['reps', 's', 'm'];

/**
 * Equivalencia con una repetición, para que la carga (kg × reps) de series de tiempo o distancia sea comparable
 * con la de peso: una repetición dura ~4 s bajo tensión y un acarreo avanza ~5 m en ese tiempo.
 * Si se cambian, hay que recalcular Series.Carga y Entreno.CargaTotal (ver migración 0012).
 */
export const SEGUNDOS_POR_REP = 4;
export const METROS_POR_REP = 5;

/** Tope de la cantidad por serie según la unidad */
export const LIMITE_CANTIDAD: Record<Unitat, number> = { reps: 1000, s: 7200, m: 100000 };

export interface Medida {
  unitat: Unitat;
  usaPes: boolean;
}

export const MEDIDA_DEFECTO: Medida = { unitat: 'reps', usaPes: true };

export function normalizarUnitat(v: unknown): Unitat {
  return v === 's' || v === 'm' ? v : 'reps';
}

/** Medida de una fila de Exercici (con columnas Unitat y UsaPes, que pueden faltar en datos antiguos) */
export function medidaDe(ex: { Unitat?: unknown; UsaPes?: unknown } | null | undefined): Medida {
  if (!ex) return MEDIDA_DEFECTO;
  return { unitat: normalizarUnitat(ex.Unitat), usaPes: ex.UsaPes === undefined || ex.UsaPes === null ? true : Number(ex.UsaPes) !== 0 };
}

/** Repeticiones equivalentes de una cantidad (para la carga) */
export function repsEquivalentes(cantidad: number, unitat: Unitat): number {
  if (unitat === 's') return cantidad / SEGUNDOS_POR_REP;
  if (unitat === 'm') return cantidad / METROS_POR_REP;
  return cantidad;
}

/** Carga de una serie (kg·reps equivalentes), con un decimal. Sin peso no hay carga. */
export function cargaDe(kg: number, cantidad: number, unitat: Unitat = 'reps'): number {
  return Math.round(kg * repsEquivalentes(cantidad, unitat) * 10) / 10;
}

/** Columna de Series que marca el récord del ejercicio: el peso si lo usa, la cantidad (tiempo/distancia/reps) si no */
export function columnaMarca(m: Medida): 'Kg' | 'Reps' {
  return m.usaPes ? 'Kg' : 'Reps';
}

/** Expresión SQL de la carga de una serie de un ejercicio de unidad `unitat` (para migraciones y recálculos) */
export function sqlCarga(unitat: Unitat): string {
  const div = unitat === 's' ? SEGUNDOS_POR_REP : unitat === 'm' ? METROS_POR_REP : 1;
  return div === 1 ? 'ROUND(Kg * Reps, 1)' : `ROUND(Kg * Reps / ${div}.0, 1)`;
}

/** Valida kg y cantidad de una serie según la medida del ejercicio; devuelve el mensaje de error o null */
export function validarSerie(kg: number, cantidad: number, m: Medida): string | null {
  if (!Number.isFinite(kg) || kg < 0 || kg > 1000) return 'Peso no válido (0 a 1000 kg).';
  if (!m.usaPes && kg !== 0) return 'Este ejercicio no usa peso: kg debe ser 0.';
  // Con peso, kg > 0 siempre: una serie con kg 0 no tendría carga ni podría ser récord (para «sin carga» existe UsaPes 0)
  if (m.usaPes && kg <= 0) return 'El peso debe ser mayor que 0.';
  if (!Number.isFinite(cantidad) || !Number.isInteger(cantidad) || cantidad <= 0) return 'La cantidad debe ser un entero mayor que 0.';
  const max = LIMITE_CANTIDAD[m.unitat];
  if (cantidad > max) return `Máximo ${max} ${etiquetaUnitat(m.unitat)} por serie.`;
  return null;
}

export function etiquetaUnitat(u: Unitat): string {
  return u === 's' ? 'segundos' : u === 'm' ? 'metros' : 'repeticiones';
}

/** Texto corto de una cantidad: «8 reps», «45 s», «1:30», «25 m» */
export function textoCantidad(cantidad: number, unitat: Unitat): string {
  if (unitat === 's') {
    if (cantidad >= 60) return `${Math.floor(cantidad / 60)}:${String(cantidad % 60).padStart(2, '0')}`;
    return `${cantidad} s`;
  }
  return unitat === 'm' ? `${cantidad} m` : `${cantidad} reps`;
}
