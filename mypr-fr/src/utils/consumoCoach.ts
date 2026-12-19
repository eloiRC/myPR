// Formateo del consumo del entrenador IA (tarjeta de Perfil). Las cifras son ESTIMACIONES del servidor.

export interface UsoModeloCoach { modelId: string; consultas: number; tokens: number; costeUsd: number; costeEur: number }
export interface UsoMesCoach { mes: string; consultas: number; tokens: number; costeUsd: number; costeEur: number; modelos: UsoModeloCoach[] }
export interface ConsumoCoach {
  meses: UsoMesCoach[];
  total: { consultas: number; tokens: number; costeUsd: number; costeEur: number };
}

const VACIO = { consultas: 0, tokens: 0, costeUsd: 0, costeEur: 0 };

/** YYYY-MM del mes en curso (UTC, igual que el servidor). */
export const mesActual = (ahora: Date = new Date()): string => ahora.toISOString().slice(0, 7);

/** Cifras de este mes (ceros si aún no hay consultas). */
export const usoEsteMes = (c: ConsumoCoach, ahora: Date = new Date()) =>
  c.meses.find((m) => m.mes === mesActual(ahora)) ?? VACIO;

/** 1234 -> «1.234»; 1,2 M a partir de un millón. */
export function formatoTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace('.', ',')} M`;
  return Math.round(n).toLocaleString('es-ES');
}

/** Euros con coma decimal; por debajo de 1 céntimo se indica «< 0,01 €». */
export function formatoEur(n: number): string {
  if (n > 0 && n < 0.005) return '< 0,01 €';
  return `${n.toFixed(2).replace('.', ',')} €`;
}

export function formatoUsd(n: number): string {
  if (n > 0 && n < 0.005) return '< 0,01 $';
  return `${n.toFixed(2).replace('.', ',')} $`;
}

export const textoConsultas = (n: number): string => (n === 1 ? '1 consulta' : `${n} consultas`);
