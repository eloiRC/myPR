import { evaluarFormulaPeso, formatKgInput } from './pesoFormula';

export const PASO_KG = 2.5;
export const PASO_REPS = 1;

/** Mientras se escribe: devuelve el número, o null si es una fórmula en curso («=...») o no es un número. */
export function parseKgEscrito(raw: string): number | null {
  if (raw.startsWith('=')) return null;
  // El teclado numérico en español escribe coma decimal: «82,5» debe valer 82.5 (parseFloat se quedaría en 82)
  const num = parseFloat(raw.trim().replace(',', '.'));
  return isNaN(num) ? null : num;
}

export type ResultadoKgBlur =
  | { tipo: 'nada' }
  | { tipo: 'formula'; valor: number; texto: string }
  | { tipo: 'invalida'; texto: string };

/** Al salir del campo: resuelve una fórmula («=20x2+20») o indica que es inválida y qué texto restaurar. */
export function resolverKgAlSalir(raw: string, actual: number): ResultadoKgBlur {
  const limpio = raw.trim();
  if (!limpio.startsWith('=')) return { tipo: 'nada' };
  const resultado = evaluarFormulaPeso(limpio);
  if (resultado !== null) return { tipo: 'formula', valor: resultado, texto: String(resultado).replace('.', ',') };
  return { tipo: 'invalida', texto: formatKgInput(actual) };
}

export function sumarKg(kg: number, delta: number): number {
  return Math.max(0, Math.round((kg + delta) * 100) / 100);
}

export function sumarReps(reps: number, delta: number): number {
  return Math.max(0, Math.round(reps + delta));
}

export type ResultadoKgEnviar = { ok: true; kg: number; texto: string } | { ok: false; error: string };

/**
 * Al guardar (también con Intro, que no dispara `blur`): lo que vale es lo que se ve en el campo. Resuelve fórmulas y
 * comas; si está vacío o no es un número, devuelve el aviso en lugar de guardar el peso anterior.
 */
export function resolverKgAlEnviar(raw: string): ResultadoKgEnviar {
  const limpio = raw.trim();
  if (!limpio) return { ok: false, error: 'Escribe el peso.' };
  if (limpio.startsWith('=')) {
    const valor = evaluarFormulaPeso(limpio);
    return valor === null ? { ok: false, error: 'Fórmula inválida. Ejemplo: =10x2+25' } : { ok: true, kg: valor, texto: formatKgInput(valor) };
  }
  if (!/^(\d+([.,]\d*)?|[.,]\d+)$/.test(limpio)) return { ok: false, error: 'Peso no válido.' };
  const kg = Number(limpio.replace(',', '.'));
  return { ok: true, kg, texto: formatKgInput(kg) };
}
