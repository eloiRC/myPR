import type { CatalogModel } from './models';
import type { LlmUsage } from './types';

/** Lectura de caché: 10 % del precio de entrada. Escritura de caché (Anthropic): 125 %. */
export const CACHE_READ_FACTOR = 0.1;
export const CACHE_WRITE_FACTOR = 1.25;

/**
 * Coste ESTIMADO en USD de un uso acumulado con las tarifas del catálogo (USD por 1M tokens).
 * Es una estimación: OpenRouter y Anthropic facturan el coste real (que puede diferir por el reparto
 * de proveedores, descuentos, tarifas por tramos o cambios de precio no reflejados en el catálogo).
 * `inputTokens` es la entrada NO cacheada (ya normalizada por los adaptadores).
 */
export function costeUsd(modelo: Pick<CatalogModel, 'inputPrice' | 'outputPrice'>, u: LlmUsage): number {
  const { inputPrice, outputPrice } = modelo;
  return (
    u.inputTokens * inputPrice +
    u.outputTokens * outputPrice +
    u.cacheReadTokens * inputPrice * CACHE_READ_FACTOR +
    u.cacheWriteTokens * inputPrice * CACHE_WRITE_FACTOR
  ) / 1_000_000;
}

/**
 * Tipo de cambio aproximado EUR por 1 USD, ÚNICO sitio donde vive. Revisar de vez en cuando.
 * Se aplica en el momento de registrar la consulta (CoachUsage.CostEur); los registros antiguos no se recalculan.
 */
export const EUR_POR_USD = 0.86;

export const usdAEur = (usd: number): number => usd * EUR_POR_USD;
