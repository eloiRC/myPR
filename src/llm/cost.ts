import type { CatalogModel } from './models';
import type { LlmUsage } from './types';

/** Lectura de caché: 10 % del precio de entrada. Escritura de caché (Anthropic): 125 %. */
export const CACHE_READ_FACTOR = 0.1;
export const CACHE_WRITE_FACTOR = 1.25;

/**
 * Coste ESTIMADO en USD de un uso acumulado con las tarifas del catálogo (USD por 1M tokens).
 * Haiku 5.5 cobra más por encima de 100K tokens de prompt (0,50 / 2,50): no se modela, así que queda algo por debajo. Es una estimación: OpenRouter y Anthropic facturan el coste real (que puede diferir por el reparto
 * de proveedores, descuentos, tarifas por tramos o cambios de precio no reflejados en el catálogo).
 * `inputTokens` es la entrada NO cacheada (ya normalizada por los adaptadores).
 */
export function costeUsd(modelo: Pick<CatalogModel, 'inputPrice' | 'outputPrice' | 'cacheReadPrice'>, u: LlmUsage): number {
  const { inputPrice, outputPrice } = modelo;
  // Lectura de caché: tarifa propia del modelo si la tiene (Sonnet 0,10 / Haiku 0,01), si no el 10 % de la entrada
  const lecturaPrice = modelo.cacheReadPrice ?? inputPrice * CACHE_READ_FACTOR;
  return (
    u.inputTokens * inputPrice +
    u.outputTokens * outputPrice +
    u.cacheReadTokens * lecturaPrice +
    u.cacheWriteTokens * inputPrice * CACHE_WRITE_FACTOR
  ) / 1_000_000;
}

/**
 * Tipo de cambio aproximado EUR por 1 USD, ÚNICO sitio donde vive. Revisar de vez en cuando.
 * Se aplica en el momento de registrar la consulta (CoachUsage.CostEur); los registros antiguos no se recalculan.
 */
export const EUR_POR_USD = 0.86;

export const usdAEur = (usd: number): number => usd * EUR_POR_USD;
