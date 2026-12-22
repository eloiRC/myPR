import { z } from 'zod'
import { fechaLocal } from '../estadisticas/schema'

// Contratos de entrada de /api/comparar/* (docs/DISENO-estadisticas-comparar.md §5.7). Los ids y códigos viajan en el cuerpo.
// Los handlers deben leer el cuerpo con `c.req.valid('json')` (no `c.req.json()`): `c.req.json()` devuelve el original sin normalizar.

/**
 * Apodo: se normaliza a NFC y se recorta. Se rechazan caracteres de control, formato (ancho cero, inversión de escritura),
 * separadores de línea y de párrafo, letras «relleno» invisibles (U+115F, U+1160, U+3164, U+FFA0), el braille en blanco (U+2800),
 * el unión de grafemas (U+034F) y los selectores de variación; más de dos marcas combinantes seguidas; y mezclar el alfabeto
 * latino con el cirílico o el griego (letras imitadas). Debe haber al menos una letra o número visibles. Longitud: 2 a 20 CARACTERES
 * (puntos de código, como cuenta el cliente).
 */
const INVISIBLES = /[\p{C}\p{Zl}\p{Zp}\u115F\u1160\u3164\uFFA0\u2800\u034F\uFE00-\uFE0F]/u
export const apodoSchema = z.string().max(200).transform((s) => s.normalize('NFC').trim()).pipe(z.string()
  .refine((s) => { const n = [...s].length; return n >= 2 && n <= 20 }, 'Longitud no válida')
  .refine((s) => !INVISIBLES.test(s), 'Caracteres no permitidos')
  .refine((s) => !/\p{M}{3,}/u.test(s), 'Demasiadas marcas combinantes')
  .refine((s) => !(/\p{Script=Latin}/u.test(s) && /[\p{Script=Cyrillic}\p{Script=Greek}]/u.test(s)), 'No mezcles alfabetos')
  .refine((s) => /[\p{L}\p{N}]/u.test(s), 'Debe contener una letra o un número'))
/** Se acepta por compatibilidad con el cliente, pero Comparar lo IGNORA (el servidor fija el huso: ver calcular.ts). */
const tzOffsetMin = z.number().int().min(-840).max(840)
const idRelacion = z.string().min(8).max(64)

export const comparaEstado = z.object({})
export const comparaPerfil = z.object({ apodo: apodoSchema })
export const comparaInvitar = z.object({ apodo: apodoSchema, marcas: z.boolean() })
export const comparaCodigo = z.object({ codigo: z.string().min(1).max(64) })
export const comparaAceptar = z.object({ codigo: z.string().min(1).max(64), apodo: apodoSchema, marcas: z.boolean() })
export const comparaConfirmar = z.object({ id: idRelacion })
export const comparaAjustes = z.object({ id: idRelacion, marcas: z.boolean() })
export const comparaTerminar = z.object({ id: idRelacion })

/**
 * `semanas`: 4, 12, 52 o null (todo, máximo 156); o bien un rango `desde`/`hasta` de fechas reales que el servidor amplía a semanas cerradas.
 * Las dos formas son excluyentes (`.strict()`). El handler debe limitar también el rango manual a 156 semanas, conservando el final (A3).
 */
export const comparaDatos = z.union([
  z.object({ id: idRelacion, semanas: z.union([z.literal(4), z.literal(12), z.literal(52), z.null()]), tzOffsetMin }).strict(),
  z.object({ id: idRelacion, desde: fechaLocal, hasta: fechaLocal, tzOffsetMin }).strict()
    .refine((v) => v.desde <= v.hasta, { message: 'desde debe ser anterior o igual a hasta', path: ['desde'] }),
])
