import { z } from 'zod'

// Contratos de entrada de /api/getEstadisticas y /api/getRecords (docs/DISENO-estadisticas-comparar.md §5.2).
// Fechas locales inclusivas YYYY-MM-DD; el servidor las convierte con tzOffsetMin.
// Los handlers deben leer el cuerpo con `c.req.valid('json')` (no `c.req.json()`): así se usan los valores ya validados y normalizados.

/** Fecha más antigua admitida (la app no existía antes): evita rangos absurdos pero válidos */
export const FECHA_MINIMA = '2000-01-01'

/** Fecha real YYYY-MM-DD (rechaza 2026-02-30) y no anterior a FECHA_MINIMA. Compartida con Comparar. */
export const fechaLocal = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((f) => {
  const d = new Date(f + 'T00:00:00Z')
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === f
}, 'Fecha no válida').refine((f) => f >= FECHA_MINIMA, 'Fecha demasiado antigua')
const tzOffsetMin = z.number().int().min(-840).max(840)

/** `desde: null` = todo el historial. `hasta` posterior a hoy se recorta en el handler. */
export const getEstadisticas = z.object({
  desde: fechaLocal.nullable(),
  hasta: fechaLocal,
  tzOffsetMin,
}).refine((v) => v.desde === null || v.desde <= v.hasta, { message: 'desde debe ser anterior o igual a hasta', path: ['desde'] })

export const getRecords = z.object({ tzOffsetMin })
