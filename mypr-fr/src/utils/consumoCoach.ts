// Formateo del consumo del entrenador IA (tarjeta de Perfil). Las cifras son ESTIMACIONES del servidor.

export interface UsoModeloCoach { modelId: string; consultas: number; tokens: number; costeUsd: number; costeEur: number; costeReal: boolean }
export interface UsoMesCoach { mes: string; consultas: number; tokens: number; costeUsd: number; costeEur: number; costeReal: boolean; modelos: UsoModeloCoach[] }
export interface ConsumoCoach {
  meses: UsoMesCoach[];
  total: { consultas: number; tokens: number; costeUsd: number; costeEur: number; costeReal: boolean };
}

const VACIO = { consultas: 0, tokens: 0, costeUsd: 0, costeEur: 0, costeReal: false };

/** YYYY-MM del mes en curso (UTC, igual que el servidor). */
export const mesActual = (ahora: Date = new Date()): string => ahora.toISOString().slice(0, 7);

/** Cifras de este mes (ceros si aÃºn no hay consultas). */
export const usoEsteMes = (c: ConsumoCoach, ahora: Date = new Date()) =>
  c.meses.find((m) => m.mes === mesActual(ahora)) ?? VACIO;

/** 1234 -> Â«1.234Â»; 1,2 M a partir de un millÃ³n. */
export function formatoTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace('.', ',')} M`;
  return Math.round(n).toLocaleString('es-ES');
}

/** Euros con coma decimal; por debajo de 1 cÃ©ntimo se indica Â«< 0,01 â‚¬Â». */
export function formatoEur(n: number): string {
  if (n > 0 && n < 0.005) return '< 0,01 â‚¬';
  return `${n.toFixed(2).replace('.', ',')} â‚¬`;
}

export function formatoUsd(n: number): string {
  if (n > 0 && n < 0.005) return '< 0,01 $';
  return `${n.toFixed(2).replace('.', ',')} $`;
}

export const textoConsultas = (n: number): string => (n === 1 ? '1 consulta' : `${n} consultas`);

/** Â«realÂ» si el coste viene de la factura del proveedor (OpenRouter), Â«estimadoÂ» si se calcula con las tarifas del catÃ¡logo. */
export const etiquetaCoste = (real: boolean): string => (real ? 'real' : 'estimado');

/** Nota al pie segÃºn si todo el consumo mostrado es real, mixto o estimado. */
export function notaCoste(c: ConsumoCoach): string {
  const reales = c.meses.flatMap((m) => m.modelos).map((m) => m.costeReal);
  if (reales.length > 0 && reales.every(Boolean)) return 'Coste real facturado por el proveedor (OpenRouter), con un cambio aproximado a euros.';
  if (reales.some(Boolean)) return 'Mezcla de coste real (OpenRouter) y estimado con las tarifas del catÃ¡logo (Anthropic y consultas antiguas), con un cambio aproximado a euros.';
  return 'EstimaciÃ³n con las tarifas del catÃ¡logo y un cambio aproximado a euros: el proveedor factura el coste real.';
}
