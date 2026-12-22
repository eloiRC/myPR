import type { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import type { ZodTypeAny } from 'zod'
import {
  comparaAceptar, comparaAjustes, comparaCodigo, comparaConfirmar, comparaDatos, comparaEstado,
  comparaInvitar, comparaPerfil, comparaTerminar,
} from './schema'
import {
  ErrorComparar, aceptarCodigo, ajustarMarcas, apodoDe, confirmarRelacion, crearInvitacion, estadoDe, faltaTabla,
  exigirUsoDatos, guardarPerfil, noEncontrado, relacionDe, terminarRelacion, vistaCodigo,
} from './db'
import { calcularComparacion } from './calcular'

/**
 * Rutas de /api/comparar/* (docs/DISENO-estadisticas-comparar.md §5.7). Se registran DESPUÉS del middleware de `/api/*`.
 * Reglas: el UserId sale SIEMPRE del token; ningún cuerpo lleva ids de usuario; el cuerpo se lee con `c.req.valid('json')`;
 * toda respuesta lleva `Cache-Control: no-store`; no se escribe en el log ningún código ni cuerpo.
 */
export function registrarRutasComparar(app: Hono<any>): void {
  const ruta = <S extends ZodTypeAny>(path: string, schema: S, manejar: (c: any, userId: number, body: any, ahora: number) => Promise<unknown>) => {
    app.post(
      path,
      // Un cuerpo no válido da un 400 genérico: no se devuelve nada de lo recibido
      zValidator('json', schema, (r, c) => { if (!r.success) { c.header('Cache-Control', 'no-store'); return c.json({ error: 'Petición no válida' }, 400) } }),
      async (c) => {
        c.header('Cache-Control', 'no-store')
        try {
          const userId = Number(c.get('jwtPayload')?.UserId)
          if (!Number.isInteger(userId) || userId <= 0) return c.json({ error: 'No autorizado' }, 401)
          return c.json(await manejar(c, userId, c.req.valid('json'), Math.floor(Date.now() / 1000)))
        } catch (e) {
          if (e instanceof ErrorComparar) {
            for (const [k, v] of Object.entries(e.cabeceras)) c.header(k, v)
            return c.json({ error: e.message, ...e.extra }, e.status)
          }
          if (faltaTabla(e)) return c.json({ error: 'Comparar aún no está disponible' }, 503)
          console.error('Error en comparar:', path, e instanceof Error ? e.message : 'desconocido')
          return c.json({ error: 'error sql query' }, 500)
        }
      },
    )
  }

  ruta('/api/comparar/estado', comparaEstado, (c, userId, _b, ahora) => estadoDe(c.env.DB, userId, ahora))

  ruta('/api/comparar/perfil', comparaPerfil, async (c, userId, b, ahora) => {
    await guardarPerfil(c.env.DB, userId, b.apodo, ahora)
    return { apodo: b.apodo }
  })

  ruta('/api/comparar/invitar', comparaInvitar, (c, userId, b, ahora) =>
    crearInvitacion(c.env.DB, userId, b.apodo, b.marcas, c.env.jwt_secret, ahora))

  ruta('/api/comparar/codigo', comparaCodigo, (c, userId, b, ahora) =>
    vistaCodigo(c.env.DB, userId, b.codigo, c.env.jwt_secret, ahora))

  ruta('/api/comparar/aceptar', comparaAceptar, (c, userId, b, ahora) =>
    aceptarCodigo(c.env.DB, userId, b.codigo, b.apodo, b.marcas, c.env.jwt_secret, ahora))

  ruta('/api/comparar/confirmar', comparaConfirmar, (c, userId, b, ahora) => confirmarRelacion(c.env.DB, userId, b.id, ahora))

  ruta('/api/comparar/ajustes', comparaAjustes, (c, userId, b, ahora) => ajustarMarcas(c.env.DB, userId, b.id, b.marcas, ahora))

  ruta('/api/comparar/terminar', comparaTerminar, (c, userId, b, ahora) => terminarRelacion(c.env.DB, userId, b.id, ahora))

  ruta('/api/comparar/datos', comparaDatos, async (c, userId, b, ahora) => {
    // Autorización en CADA petición y ANTES de leer nada de la otra cuenta; solo relaciones activas
    const r = await relacionDe(c.env.DB, b.id, userId, { soloActiva: true, ahora })
    if (!r || r.otroUserId == null) throw noEncontrado()
    await exigirUsoDatos(c.env.DB, userId, ahora) // tras autorizar: las peticiones ajenas no gastan cuota
    // tzOffsetMin se acepta pero Comparar lo ignora (huso fijo del servidor)
    const req = 'semanas' in b ? { semanas: b.semanas, tzOffsetMin: 0 } : { desde: b.desde, hasta: b.hasta, tzOffsetMin: 0 }
    return calcularComparacion(c.env.DB, { userId, marcas: r.misMarcas }, { userId: r.otroUserId, marcas: r.otrasMarcas }, await apodoDe(c.env.DB, r.otroUserId), ahora, req)
  })
}
