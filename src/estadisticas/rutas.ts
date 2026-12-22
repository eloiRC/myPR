import type { Hono } from 'hono'
import type { AppEnv } from '../index'
import { HTTPException } from 'hono/http-exception'
import { zValidator } from '@hono/zod-validator'
import { getEstadisticas, getRecords } from './schema'
import { calcularEstadisticas, calcularRecords } from './calcular'

/**
 * Registra las rutas de estadísticas (/api/getEstadisticas, /api/getRecords).
 * Se llama DESPUÉS del middleware de `/api/*`: todo endpoint toma el usuario de `c.get('jwtPayload').UserId`.
 * Se lee el cuerpo con `c.req.valid('json')` (no `c.req.json()`): así se usa lo ya validado.
 */
export function registrarRutasEstadisticas(app: Hono<AppEnv>): void {
  app.post('/api/getEstadisticas', zValidator('json', getEstadisticas), async (c) => {
    const body = c.req.valid('json')
    try {
      const r = await calcularEstadisticas(c.env.DB, c.get('jwtPayload').UserId, Math.floor(Date.now() / 1000), body)
      c.header('Cache-Control', 'no-store')
      return c.json(r)
    } catch (error) {
      console.error('Error al calcular las estadísticas:', error)
      throw new HTTPException(500, { message: 'error sql query' })
    }
  })

  app.post('/api/getRecords', zValidator('json', getRecords), async (c) => {
    const { tzOffsetMin } = c.req.valid('json')
    try {
      const r = await calcularRecords(c.env.DB, c.get('jwtPayload').UserId, Math.floor(Date.now() / 1000), tzOffsetMin)
      c.header('Cache-Control', 'no-store')
      return c.json(r)
    } catch (error) {
      console.error('Error al calcular los récords:', error)
      throw new HTTPException(500, { message: 'error sql query' })
    }
  })
}
