// Récord de un ejercicio: la columna Exercici.PR se mantiene de forma incremental en el servidor
// y puede quedar desfasada respecto al historial (que se calcula en vivo sobre las series).
import { marcaDeFila } from './medidas';

// Lo que se muestra nunca debe ser inferior al máximo del historial.

export interface PuntoPeso { PesoMaximo?: number | null; Marca?: number | null }

export interface RecordEjercicio {
  /** Récord a mostrar (kg, o la cantidad si el ejercicio no usa peso): max(PR guardado, máximo del historial); 0 = no hay */
  valor: number;
  /** El PR guardado es menor que el historial (dato desfasado) */
  desfasado: boolean;
}

export function recordEjercicio(pr: number | null | undefined, historial: PuntoPeso[] | null | undefined): RecordEjercicio {
  const guardado = Number(pr) > 0 ? Number(pr) : 0;
  const maxHist = (historial ?? []).reduce((m, h) => (marcaDeFila(h) > m ? marcaDeFila(h) : m), 0);
  return { valor: Math.max(guardado, maxHist), desfasado: maxHist > guardado };
}