import { Hono, type Context } from 'hono'
import { logger } from 'hono/logger'
import { zValidator } from '@hono/zod-validator'
import { HTTPException } from 'hono/http-exception'
import { cors } from 'hono/cors'
import { nouExercici, petition, getEntrenos, novaSerie, getEntreno, editSerie, signup, login, deleteSerie, editExercici, getGrupsMusculars, getExercici, archivarExercici, getPesosHistorial, nouEntreno, editEntreno, getCargaHistorial, chatGPT, getUser, deleteEntreno, reorderSerie, setOrdenSeries, nouEntrenoOffline, toggleSerieCompletada, updateRestTimer, updateLlmModel, chatStatus, memoryList, memoryCreate, memoryUpdate, memoryDelete, getResumenEntrenos, coachUsageQuery, resumenEntreno, revisionSemanal, blockQuery, blockAction, blockProposalAction, getExercicis, getUltimasSesiones } from './schema'
import { inicioDeHoy, ultimoUsoPorEjercicio, ultimasSesiones } from './usoEjercicios'
import { hashPassword, verifyPassword, generateJWT, verifyJWT } from './jwt'
import { setCookie, deleteCookie, getCookie } from 'hono/cookie'
import { COOKIE_SESION, CABECERA_RENOVADO, EMITIR_COOKIE_WEB } from './sesion'
import { crearSesion, validarSesion, revocarSesion, revocarSesionesDe, claveLogin, loginBloqueado, loginFallido, loginCorrecto } from './sesiones'
import { resolverDataCliente, resolverFetaEl } from './offline'
import { calcularResumen, diaLocal } from './resumen'
import { COACH_EXERCISES_SQL } from './coachSql'
import { cargaDe, columnaMarca, medidaDe, validarSerie, sqlCarga, MEDIDA_DEFECTO, type Medida } from './medidas'
import { INTERVIEW_PERSONA, INTERVIEW_TOOLS, INTERVIEW_TOOL_DEFS, buildInterviewContext } from './coachInterview'
import { createProvider, formatUsage, modelosOfrecidos, DEFAULT_MODEL_ID, findModel, modelAvailable, modeloParaPlan, modeloRespaldoPlan } from './llm'
import { runToolLoop, type LoopPhaseEvent } from './llm/loop'
import { convertHistory } from './llm/history'
import { executeTool, TOOL_DEFS, TERMINAL_TOOLS, type ToolContext } from './coachTools'
import { COACH_PERSONA, buildVolatileContext, renderPlanActivo, renderParaHoy, renderPuntoDePartida } from './coachPrompt'
import { cargarContextoBloque, type ContextoBloque } from './bloques/contexto'
import { borrarBloque, cargarContextoPlan, confirmarPropuesta, descartarPropuesta, historialCambios, leerPropuesta } from './bloques/db'
import { construirVistaBloque, vistaSinBloque } from './bloques/vista'
import type { LlmProvider } from './llm/types'
import { medirProveedor, registrarUso, leerUso } from './coachUsage'
import { resumenEntreno as generarResumenEntreno, revisionSemanal as generarRevisionSemanal, lunesDe, ErrorResumen } from './coachResumen'
import { listActiveMemories, listAllMemories, insertMemory, updateMemory as updateCoachMemory, deleteMemory as deleteCoachMemory } from './coachMemory'
import { createOrGetJob, getJob, updateJobText, setJobPhase, finishJob, failJob, normalizeRequestId, shouldFlush, respuestasRapidasRespaldo, phaseForTool, phaseThinkingPlan, touchJob, effectiveJobView, decideJobRun, PHASE_THINKING, PHASE_WRITING, RETRY_ABORT_MESSAGE } from './chatJobs'
import { incrementosDeMemoria } from './progresion'
import { SERIE_VALIDA_SQL } from './coachResumen'
import { registrarRutasEstadisticas } from './estadisticas/rutas'
import { registrarRutasComparar } from './comparar/rutas'
import { analyzeTraining, formatSeriesHoy, type HistoryRow, type ExerciseRow, type SerieHoyRow } from './coachAnalysis'

/** Lo mínimo que usan los helpers de BD: sirve tanto el contexto de Hono como `{ env }` desde la cola. */
type DbCtx = { env: { DB: D1Database } }

/** Datos que necesita la generación del coach (lo que se encola; el contexto pesado se recarga de D1). */
type CoachPayload = { message: string; entrenoId: number | null; history: unknown; mode?: 'entreno' | 'entrevista' | 'plan'; tzOffsetMin?: number }
type CoachQueueMessage = { jobId: string; userId: number; payload: CoachPayload }

type Bindings = {
  DB: D1Database;
  // Cola de generación del coach; si falta (p. ej. entorno sin colas) se usa waitUntil
  COACH_QUEUE?: Queue<CoachQueueMessage>;
  test_password: string;
  jwt_secret: string;
  ANTHROPIC_API_KEY: string;
  OPENAI_API_KEY: string;
  OPENROUTER_API_KEY?: string;
  /** Ids de usuario con acceso al entrenador IA, separados por comas (por ahora solo el 13) */
  COACH_USER_IDS?: string;
  /** "off" desactiva el modelo Pro con razonamiento alto para crear planes (ver PLAN_PRO) */
  COACH_PLAN_PRO?: string;
  LLM_PROVIDER: string;
  LLM_MODEL?: string;
}

export type AppEnv = { Bindings: Bindings; Variables: { jwtPayload: any; sid?: string; viaCookie?: boolean } }
const app = new Hono<AppEnv>()

app.use(logger())

// Configurar CORS
app.use('*', cors({
  // Frontend local, WebView del APK (Capacitor, https://localhost) y Cloudflare Pages
  origin: ['http://localhost:5175', 'https://localhost', 'https://myprfr.pages.dev'],
  allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'Authorization', 'X-Cliente'],
  exposeHeaders: ['Content-Length', CABECERA_RENOVADO],
  maxAge: 600,
  credentials: true,
}))


/** Rutas de autenticación que no exigen un JWT válido (login/registro; logout limpia la cookie aunque el token esté caducado). */
const RUTAS_AUTH_ABIERTAS = ['/api/auth/login', '/api/auth/signup', '/api/auth/logout']

/** Token de la petición: cabecera Authorization, cookie de sesión (modo web) o, por compatibilidad, `token` en el cuerpo. */
async function leerToken(c: Context<AppEnv>): Promise<{ token: string | null; viaCookie: boolean }> {
  const auth = c.req.header('Authorization');
  if (auth?.startsWith('Bearer ')) return { token: auth.slice(7), viaCookie: false };
  const cookie = getCookie(c, COOKIE_SESION);
  if (cookie) return { token: cookie, viaCookie: true };
  try {
    const body = await c.req.json();
    if (body?.token) return { token: body.token, viaCookie: false };
  } catch { }
  return { token: null, viaCookie: false };
}

app.use('/api/*', async (c, next) => {
  if (RUTAS_AUTH_ABIERTAS.includes(new URL(c.req.url).pathname)) return next()

  const { token, viaCookie } = await leerToken(c);
  if (!token) return c.text('invalid token', 401);

  let decodedPayload;
  try {
    decodedPayload = await verifyJWT(token, c.env.jwt_secret);
  } catch (error) {
    return c.text('invalid token', 401)
  }

  // Token con sid: la sesión debe seguir viva en D1. Los antiguos (7 días, sin sid) valen hasta que caduquen.
  let renovadoHasta: number | undefined
  if (decodedPayload.sid) {
    let r
    try {
      r = await validarSesion(c.env.DB, decodedPayload.sid, decodedPayload.UserId, undefined, Number(decodedPayload.exp))
    } catch (e) {
      console.error('Error al validar la sesión:', e)
      return c.text('error de sesión', 500)
    }
    if (!r.ok) return c.text('invalid token', 401)
    renovadoHasta = r.renovadoHasta
    c.set('sid', decodedPayload.sid)
  }
  c.set('jwtPayload', decodedPayload)
  c.set('viaCookie', viaCookie)

  await next()

  if (renovadoHasta && decodedPayload.sid) {
    const nuevo = await generateJWT({ email: decodedPayload.email, UserId: decodedPayload.UserId, sid: decodedPayload.sid, exp: renovadoHasta }, c.env.jwt_secret)
    c.res.headers.set(CABECERA_RENOVADO, nuevo)
    if (viaCookie) ponerCookieSesion(c, nuevo, renovadoHasta)
  }
})

/** Máximo de la marca (Kg o Reps según el ejercicio) registrado de un ejercicio (parámetros: UserId, ExerciciId) */
const maxMarcaSql = (col: 'Kg' | 'Reps') => `(SELECT COALESCE(MAX(${col}), 0) FROM Series WHERE UserId=? AND ExerciciId=?)`;

/** Medida del ejercicio de un usuario (null si no existe o no es suyo) */
async function medidaEjercicio(c: DbCtx, userId: number, exerciciId: number): Promise<Medida | null> {
  const row = await c.env.DB.prepare('SELECT Unitat, UsaPes FROM Exercici WHERE ExerciciId=? AND UserId=?').bind(exerciciId, userId).first();
  return row ? medidaDe(row as any) : null;
}

/** La columna Series.Rir aún no existe (Worker desplegado antes de la migración 0019): se degrada guardando sin RIR */
const sinColumnaRir = (e: unknown) => /no such column:?\s*(Series\.)?Rir|no column named Rir|has no column named Rir/i.test(String((e as any)?.message ?? e)) 

/** Opciones de la creación de una serie desde una cola offline (todas opcionales: sin ellas el comportamiento es el de siempre). */
type OpcionesSerie = { clientId?: string; data?: unknown; rir?: number | null; planKg?: number | null; planReps?: number | null }
/** Columna opcional que falta en el esquema (migración 0019 o 0021 sin aplicar), según el mensaje de SQLite */
/** La columna Users.LlmModelPlan aún no existe (Worker desplegado antes de la migración 0022) */
export const sinColumnaModeloPlan = (e: unknown) => /no such column:?\s*(Users\.)?LlmModelPlan|no column named LlmModelPlan|has no column named LlmModelPlan/i.test(String((e as any)?.message ?? e))

/** Modelo elegido para crear el plan (null = automático); sin la columna se trata como automático */
export async function leerModeloPlan(db: D1Database, userId: number): Promise<string | null> {
  try {
    const r = await db.prepare('SELECT LlmModelPlan FROM Users WHERE UserId = ?').bind(userId).first<{ LlmModelPlan: string | null }>();
    return r?.LlmModelPlan ?? null;
  } catch (e) {
    if (!sinColumnaModeloPlan(e)) throw e;
    return null;
  }
}

const columnaFaltante = (e: unknown): 'Rir' | 'PlanKg' | 'PlanReps' | 'FetaEl' | null => {
  const m = /(?:no such column:?\s*(?:Series\.)?|no column named\s+)(Rir|PlanKg|PlanReps|FetaEl)/i.exec(String((e as any)?.message ?? e))
  if (!m) return null
  const n = m[1].toLowerCase()
  return n === 'rir' ? 'Rir' : n === 'fetael' ? 'FetaEl' : n === 'plankg' ? 'PlanKg' : 'PlanReps'
}

/** Serie ya existente con ese clientId del usuario (reintento de una creación), con la carga actual de su entreno. */
async function serieExistente(c: DbCtx, userId: number, clientId: string) {
  const fila = await c.env.DB.prepare(
    'SELECT S.SerieId, S.EntrenoId, E.CargaTotal FROM Series S LEFT JOIN Entreno E ON E.EntrenoId=S.EntrenoId AND E.UserId=S.UserId WHERE S.UserId=? AND S.ClientId=?'
  ).bind(userId, clientId).first<{ SerieId: number; EntrenoId: number; CargaTotal: number | null }>()
  return fila ? { serieId: fila.SerieId, newPr: false, cargaTotal: fila.CargaTotal ?? 0 } : null
}

/**
 * Añade una serie (API y herramientas del coach). Es atómica e idempotente:
 * - el entreno debe ser del usuario (404 si no);
 * - Orden, PR y la inserción se calculan dentro de un único `batch` (una transacción de D1), así que dos altas
 *   simultáneas reciben Orden distintos y solo una puede ser récord estricto (newPr);
 * - con `clientId`, repetir la misma alta devuelve la serie existente (newPr false) sin insertar ni tocar la carga;
 * - CargaTotal del entreno se recalcula siempre con SUM(Series.Carga) filtrado por usuario, nunca con +=.
 */
async function addSerieToDb(c: DbCtx,userId: number, entrenoId: number, exerciciId: number, kgEntrada: number, reps: number, descansoSeg: number | null = null, opciones: OpcionesSerie = {}) {
  const clientId = opciones.clientId ?? null
  // Rir, PlanKg y PlanReps solo entran en el INSERT cuando llega un valor: sin ellos la sentencia es la de siempre (clientes antiguos y esquema sin 0019/0021)
  const rir = opciones.rir ?? null
  const extras: [string, number][] = []
  if (rir !== null) extras.push(['Rir', rir])
  if (opciones.planKg != null && opciones.planReps != null) extras.push(['PlanKg', opciones.planKg], ['PlanReps', opciones.planReps])
  if (clientId) {
    const previa = await serieExistente(c, userId, clientId)
    if (previa) return previa
  }
  const data = resolverDataCliente(opciones.data)
  const medida = await medidaEjercicio(c, userId, exerciciId)
  if (!medida) throw new HTTPException(404, { message: 'Ejercicio no encontrado' })
  // Sin peso: se guarda kg 0 aunque un cliente antiguo (caché del PWA) mande un kg de relleno, como 1
  const kg = medida.usaPes ? kgEntrada : 0
  const errorSerie = validarSerie(kg, reps, medida)
  if (errorSerie) throw new HTTPException(400, { message: errorSerie })
  const entreno = await c.env.DB.prepare('SELECT EntrenoId FROM Entreno WHERE EntrenoId=? AND UserId=?').bind(entrenoId, userId).first()
  if (!entreno) throw new HTTPException(404, { message: 'Entreno no encontrado' })
  // Carga equivalente al peso (los segundos y metros se convierten en repeticiones equivalentes; sin peso, 0)
  const carga = medida.usaPes ? cargaDe(kg, reps, medida.unitat) : 0
  // La marca del récord es el peso si el ejercicio lo usa y, si no, la cantidad (segundos, metros o reps)
  const col = columnaMarca(medida)
  const marca = medida.usaPes ? kg : reps
  const db = c.env.DB

  // Récord: se compara con el máximo real de las series (la columna Exercici.PR puede estar desfasada).
  // Misma regla que checkPr: la serie lleva PR si iguala o supera el máximo; solo un récord nuevo (estricto) desmarca las anteriores.
  // Todo se evalúa en la misma transacción que la inserción; NOT EXISTS evita tocar el récord si la serie ya existe (alta repetida).
  const noRepetida = 'NOT EXISTS (SELECT 1 FROM Series WHERE UserId=? AND ClientId=?) AND EXISTS (SELECT 1 FROM Entreno WHERE EntrenoId=? AND UserId=?)'
  const resetPrStmt = db.prepare(`UPDATE Series SET PR=0 WHERE UserId=? AND ExerciciId=? AND ? > ${maxMarcaSql(col)} AND ${noRepetida}`)
    .bind(userId, exerciciId, marca, userId, exerciciId, userId, clientId, entrenoId, userId)
  const updatePrStmt = db.prepare(`UPDATE Exercici SET PR=? WHERE UserId=? AND ExerciciId=? AND ? > ${maxMarcaSql(col)} AND ${noRepetida} RETURNING ExerciciId`)
    .bind(marca, userId, exerciciId, marca, userId, exerciciId, userId, clientId, entrenoId, userId)
  const insertStmt = db.prepare(
    `INSERT INTO Series (UserId,EntrenoId,ExerciciId,Kg,Reps,Carga,PR,Completada,Data,Orden,DescansoSeg,ClientId${extras.map(([col]) => `,${col}`).join('')})
     SELECT ?, E.EntrenoId, ?, ?, ?, ?,
       CASE WHEN ? > 0 AND ? >= ${maxMarcaSql(col)} THEN 1 ELSE 0 END,
       0, ?, (SELECT COALESCE(MAX(Orden), 0) + 1 FROM Series WHERE UserId=? AND EntrenoId=?), ?, ?${extras.map(() => ', ?').join('')}
     FROM Entreno E WHERE E.EntrenoId=? AND E.UserId=?
     ON CONFLICT(UserId, ClientId) WHERE ClientId IS NOT NULL DO NOTHING
     RETURNING SerieId`
  ).bind(userId, exerciciId, kg, reps, carga, marca, marca, userId, exerciciId, data, userId, entrenoId, descansoSeg, clientId, ...extras.map(([, v]) => v), entrenoId, userId)
  const cargaStmt = db.prepare(
    'UPDATE Entreno SET CargaTotal=(SELECT COALESCE(SUM(Carga), 0) FROM Series WHERE UserId=? AND EntrenoId=?) WHERE UserId=? AND EntrenoId=? RETURNING CargaTotal'
  ).bind(userId, entrenoId, userId, entrenoId)

  let lote
  try {
    lote = await db.batch([resetPrStmt, updatePrStmt, insertStmt, cargaStmt])
  } catch (e) {
    // Sin alguna columna opcional (0019 o 0021 sin aplicar) el lote entero falla y se revierte: se repite sin esa columna
    const falta = columnaFaltante(e)
    if (falta && extras.some(([col]) => col === falta)) {
      console.warn(`Series.${falta} no existe: aplica la migracion pendiente (0019 o 0021). Se guarda la serie sin ese dato`)
      const sin = falta === 'Rir' ? { rir: null } : { planKg: null, planReps: null }
      return addSerieToDb(c, userId, entrenoId, exerciciId, kgEntrada, reps, descansoSeg, { ...opciones, ...sin })
    }
    throw e
  }
  const [, prResult, insertResult, cargaResult] = lote

  const serieId = Number((insertResult.results?.[0] as any)?.SerieId ?? 0)
  if (!serieId) {
    // Sin fila nueva: otra petición con el mismo clientId se adelantó (devolver la suya) o el entreno desapareció
    const previa = clientId ? await serieExistente(c, userId, clientId) : null
    if (previa) return previa
    throw new HTTPException(404, { message: 'Entreno no encontrado' })
  }
  return {
    serieId,
    // Récord nuevo (estricto): avisa al usuario. Empate con el récord: la serie también queda marcada, sin aviso.
    newPr: (prResult.results?.length ?? 0) > 0,
    cargaTotal: (cargaResult.results?.[0] as any)?.CargaTotal ?? 0
  }
}

/**
 * Tras cambiar la medida de un ejercicio (unidad o uso de peso): recalcula la carga de sus series, la carga total
 * de los entrenos que lo contienen y su récord. Las series conservan Kg y Reps; solo cambia cómo se interpretan.
 */
async function recalcularEjercicio(c: DbCtx, userId: number, exerciciId: number, medida: Medida) {
  const db = c.env.DB
  const cargaSql = medida.usaPes ? sqlCarga(medida.unitat) : '0'
  await db.batch([
    db.prepare(`UPDATE Series SET Carga=${cargaSql} WHERE UserId=? AND ExerciciId=?`).bind(userId, exerciciId),
    db.prepare(`UPDATE Entreno SET CargaTotal=(SELECT COALESCE(SUM(Carga), 0) FROM Series WHERE Series.EntrenoId=Entreno.EntrenoId) WHERE UserId=? AND EntrenoId IN (SELECT DISTINCT EntrenoId FROM Series WHERE UserId=? AND ExerciciId=?)`).bind(userId, userId, exerciciId),
  ])
  await checkPr(c, userId, exerciciId, 0)
}

//crear un exercisi nou, requerim nom y grup muscular(id del grup)
app.post('/api/nouExercici', zValidator('json', nouExercici), async (c) => {
  const { nom, grupsMusculars, unitat, usaPes } = await c.req.json();

  const [GM1, GM2, GM3, GM4, GM5] = grupsMusculars
  // Un ejercicio de repeticiones sin peso es válido (p. ej. fondos o dominadas con el propio cuerpo)
  const medida = medidaDe({ Unitat: unitat, UsaPes: usaPes === undefined ? 1 : (usaPes ? 1 : 0) })

  try {
    const result = await c.env.DB.prepare('INSERT INTO Exercici (Nom, UserId, PR, GrupMuscular1, GrupMuscular2, GrupMuscular3, GrupMuscular4, GrupMuscular5, Unitat, UsaPes) VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?, ?);').bind(nom, await c.get('jwtPayload').UserId, GM1 || null, GM2 || null, GM3 || null, GM4 || null, GM5 || null, medida.unitat, medida.usaPes ? 1 : 0).run()
    return c.json({ message: 'exercici creat', exerciciId: result.meta.last_row_id })

  } catch (error) {
    throw new HTTPException(500, { message: 'error sql query' })
  }
})

app.post('/api/editExercici', zValidator('json', editExercici), async (c) => {
  const { exerciciId, nom, grupsMusculars, descansoSeg, unitat, usaPes } = await c.req.json()
  const userId = await c.get('jwtPayload').UserId


  const [GM1, GM2, GM3, GM4, GM5] = grupsMusculars

  try {
    // Medida: ausente = no tocar. Si cambia, se recalculan la carga de sus series, la de los entrenos y su récord
    const actual = await medidaEjercicio(c, userId, exerciciId)
    if (!actual) throw new HTTPException(404, { message: 'Ejercicio no encontrado' })
    const nueva: Medida = {
      unitat: unitat ?? actual.unitat,
      usaPes: usaPes === undefined ? actual.usaPes : usaPes,
    }
    // Se compara con la guardada: los clientes mandan la medida aunque no la hayan cambiado (no hay que recalcular ni avisar)
    const tocaMedida = nueva.unitat !== actual.unitat || nueva.usaPes !== actual.usaPes

    // descansoSeg: ausente = no tocar (clientes antiguos), null = borrar, número = fijar
    const tocaDescanso = descansoSeg !== undefined ? 1 : 0
    const result = await c.env.DB.prepare('UPDATE Exercici SET Nom=?, GrupMuscular1=?, GrupMuscular2=?, GrupMuscular3=?, GrupMuscular4=?, GrupMuscular5=?, DescansoSeg=CASE WHEN ?=1 THEN ? ELSE DescansoSeg END, Unitat=?, UsaPes=? WHERE ExerciciId=? AND UserId=?').bind(nom, GM1 || null, GM2 || null, GM3 || null, GM4 || null, GM5 || null, tocaDescanso, descansoSeg ?? null, nueva.unitat, nueva.usaPes ? 1 : 0, exerciciId, userId).run()
    if (tocaMedida) await recalcularEjercicio(c, userId, exerciciId, nueva)
    return c.json({ message: 'exercici actualitzat', recalculat: tocaMedida })
  } catch (error) {
    if (error instanceof HTTPException) throw error
    console.error('editExercici error:', error)
    throw new HTTPException(500, { message: 'error sql query' })
  }
})

// Archivar / desarchivar un ejercicio propio. No borra nada: las series y entrenos antiguos lo siguen mostrando
app.post('/api/archivarExercici', zValidator('json', archivarExercici), async (c) => {
  const { exerciciId, archivat } = await c.req.json()
  const userId = await c.get('jwtPayload').UserId

  let changes = 0
  try {
    const result = await c.env.DB.prepare('UPDATE Exercici SET Archivat=? WHERE ExerciciId=? AND UserId=?').bind(archivat ? 1 : 0, exerciciId, userId).run()
    changes = result.meta.changes ?? 0
  } catch (error) {
    console.error('archivarExercici error:', error)
    throw new HTTPException(500, { message: 'error sql query' })
  }
  if (!changes) throw new HTTPException(404, { message: 'Ejercicio no encontrado' })
  return c.json({ message: archivat ? 'exercici arxivat' : 'exercici desarxivat', exerciciId, archivat })
})

//creem un entreno nou l'entrem a la DB retoem OK, Id de l'entereno i data de creacio
// Cuerpo opcional { clientId, data }: con clientId es idempotente (repetirlo devuelve el mismo entreno); data = fecha del cliente acotada
app.post('/api/nouEntreno', async (c) => {
  const userId = await c.get('jwtPayload').UserId
  // Los clientes antiguos mandan {} (o nada); clientId o data mal formados son un 400 permanente
  let bruto: unknown = {}
  try { bruto = await c.req.json() } catch { }
  const parsed = nouEntrenoOffline.safeParse(bruto && typeof bruto === 'object' ? bruto : {})
  if (!parsed.success) throw new HTTPException(400, { message: 'clientId o data no válidos' })
  const cuerpo = parsed.data
  const clientId = cuerpo.clientId ?? null
  const data = resolverDataCliente(cuerpo.data)
  const respuesta = (entrenoId: number, dataInici: number) => c.json({ message: 'Nou Entreno Creat', entrenoId, dataInici })

  try {
    if (clientId) {
      const previo = await c.env.DB.prepare('SELECT EntrenoId, Data FROM Entreno WHERE UserId=? AND ClientId=?').bind(userId, clientId).first<{ EntrenoId: number; Data: number }>()
      if (previo) return respuesta(previo.EntrenoId, previo.Data)
    }
    const result = await c.env.DB.prepare(
      `INSERT INTO Entreno (UserId, Data, CargaTotal, Nom, Descripcio, Puntuacio, ClientId)
       SELECT ?, ?, 0,
         'Entreno #' || (COALESCE(MAX(CAST(SUBSTR(Nom, 10) AS INTEGER)), 0) + 1),
         '', 3, ?
       FROM Entreno WHERE UserId = ? AND Nom LIKE 'Entreno #%'
       ON CONFLICT(UserId, ClientId) WHERE ClientId IS NOT NULL DO NOTHING
       RETURNING EntrenoId`
    ).bind(userId, data, clientId, userId).run();

    const entrenoId = Number((result.results?.[0] as any)?.EntrenoId ?? 0)
    if (!entrenoId) {
      // Otra petición con el mismo clientId se adelantó entre la comprobación y el INSERT
      const previo = clientId ? await c.env.DB.prepare('SELECT EntrenoId, Data FROM Entreno WHERE UserId=? AND ClientId=?').bind(userId, clientId).first<{ EntrenoId: number; Data: number }>() : null
      if (previo) return respuesta(previo.EntrenoId, previo.Data)
      throw new Error('INSERT sin fila')
    }
    return respuesta(entrenoId, data)
  } catch (error) {
    if (error instanceof HTTPException) throw error
    console.error('nouEntreno error:', error)
    throw new HTTPException(500, { message: 'error sql query' })
  }
})

//crea nova serie i comprova si es un nou PR iactualitza la carga total
// Idempotente con clientId; el entreno se indica con entrenoId o con entrenoClientId (entreno creado offline)
app.post('/api/novaSerie', zValidator('json', novaSerie), async (c, next) => {
  const { entrenoId: entrenoIdEntrada, entrenoClientId, exerciciId, kg, reps, descansoSeg, clientId, data, rir } = await c.req.json()
  const userId = await c.get('jwtPayload').UserId

  try {
    let entrenoId = entrenoIdEntrada
    if (entrenoId === undefined) {
      const fila = await c.env.DB.prepare('SELECT EntrenoId FROM Entreno WHERE UserId=? AND ClientId=?').bind(userId, entrenoClientId).first<{ EntrenoId: number }>()
      // Entreno desconocido: si la serie ya se guardó con ese clientId es un reintento (idempotente); si no, 404
      if (!fila) {
        const previa = clientId ? await serieExistente(c, userId, clientId) : null
        if (previa) return c.json({ message: 'Serie Guardada', serieId: previa.serieId, newPr: false, cargaTotal: previa.cargaTotal })
        throw new HTTPException(404, { message: 'Entreno no encontrado' })
      }
      entrenoId = fila.EntrenoId
    }
    const result = await addSerieToDb(c, userId, entrenoId, exerciciId, kg, reps, descansoSeg ?? null, { clientId, data, rir });
    return c.json({
      message: 'Serie Guardada',
      serieId: result.serieId,
      newPr: result.newPr,
      cargaTotal: result.cargaTotal
    })
  } catch (error) {
    if (error instanceof HTTPException) throw error
    console.error('novaSerie error:', error)
    throw new HTTPException(500, { message: 'error sql query' })
  }
})

//edit serie nou pes i reps
app.post('/api/editSerie', zValidator('json', editSerie), async (c) => {
  const { exerciciId, kg: kgEntrada, reps, serieId, entrenoId, descansoSeg, rir } = await c.req.json()
  const userId = await c.get('jwtPayload').UserId
  let newPr = false

  try {
    // La serie debe existir, ser del usuario y pertenecer al entreno indicado (404 si no: la cola no debe reintentarlo)
    const anterior = await c.env.DB.prepare('SELECT ExerciciId FROM Series WHERE SerieId=? AND UserId=? AND EntrenoId=?').bind(serieId, userId, entrenoId).first<{ ExerciciId: number }>()
    if (!anterior) throw new HTTPException(404, { message: 'Serie no encontrada' })
    const medida = await medidaEjercicio(c, userId, exerciciId)
    if (!medida) throw new HTTPException(404, { message: 'Ejercicio no encontrado' })
    // Sin peso: kg 0 aunque un cliente antiguo mande un kg de relleno
    const kg = medida.usaPes ? kgEntrada : 0
    const errorSerie = validarSerie(kg, reps, medida)
    if (errorSerie) throw new HTTPException(400, { message: errorSerie })
    const carga = medida.usaPes ? cargaDe(kg, reps, medida.unitat) : 0
    //actualitzem la serie
    // descansoSeg: ausente = no tocar (clientes antiguos), null = borrar, número = fijar
    const tocaDescanso = descansoSeg !== undefined ? 1 : 0
    const updateSerie = await c.env.DB.prepare('UPDATE Series SET ExerciciId=?,Kg=?,Reps=?,Carga=?,DescansoSeg=CASE WHEN ?=1 THEN ? ELSE DescansoSeg END WHERE UserID=? AND SerieId=? AND EntrenoId=?  RETURNING *').bind(exerciciId, kg, reps, carga, tocaDescanso, descansoSeg ?? null, userId, serieId, entrenoId).run()
    // rir: ausente = no tocar (clientes antiguos), null = borrar, 0-10 = fijar. Sentencia aparte para no exigir la columna si no llega
    if (rir !== undefined && updateSerie.results?.length) {
      try { await c.env.DB.prepare('UPDATE Series SET Rir=? WHERE UserId=? AND SerieId=?').bind(rir, userId, serieId).run() }
      catch (e) { if (!sinColumnaRir(e)) throw e; console.warn('Series.Rir no existe: aplica la migracion 0019') }
    }
    if (!updateSerie.results?.length) throw new HTTPException(404, { message: 'Serie no encontrada' })

    //actualitzem el pr
    const updatePr = await checkPr(c, userId, exerciciId, kg)
    if (updatePr.prUpdated && updatePr.serieIds.includes(Number(serieId))) {
      newPr = true
    }
    // Si la serie cambió de ejercicio, el anterior puede haber perdido su récord
    if (anterior.ExerciciId !== Number(exerciciId)) await checkPr(c, userId, anterior.ExerciciId, 0)

    //actualitzem la carga total de l'entreno
    const updateCT = await updateCargaTotal(c, userId, entrenoId)

    return c.json({ message: 'Serie Actualitzada', serieId: (updateSerie.results[0] as any).SerieId, newPr: newPr, cargaTotal: (updateCT.results[0] as any)?.CargaTotal ?? 0 })

  } catch (error) {
    if (error instanceof HTTPException) throw error
    console.error('editSerie error:', error)
    throw new HTTPException(500, { message: 'error sql query' })
  }
})

//toggle serie completada
app.post('/api/toggleSerieCompletada', zValidator('json', toggleSerieCompletada), async (c) => {
  const { serieId, completada, rir, fetaEl } = await c.req.json();
  const userId = await c.get('jwtPayload').UserId;
  try {
    // rir: ausente = no tocar (cliente antiguo o marca nativa), null = borrar, 0-10 = fijar
    // FetaEl (hora real de la marca): desmarcar la borra; marcar guarda la del cliente si es válida y, si no, no toca la columna
    // (mejor sin dato que con un dato falso: cambiar el RIR de una serie vieja o un cliente antiguo no inventan una hora)
    const ahoraSeg = Math.floor(Date.now() / 1000)
    const feta = completada ? resolverFetaEl(fetaEl, ahoraSeg) : null
    const columnas: { col: string; sql: string; valor: number | null }[] = [{ col: 'Completada', sql: 'Completada=?', valor: completada ? 1 : 0 }]
    if (rir !== undefined) columnas.push({ col: 'Rir', sql: 'Rir=?', valor: rir })
    if (!completada) columnas.push({ col: 'FetaEl', sql: 'FetaEl=NULL', valor: null })
    else if (feta !== null) columnas.push({ col: 'FetaEl', sql: 'FetaEl=?', valor: feta })
    let result
    // Sin alguna columna opcional (0019 o 0023 sin aplicar) la marca no se pierde: se repite sin esa columna
    for (;;) {
      try {
        const usadas = columnas.filter(x => x.sql.includes('?'))
        result = await c.env.DB.prepare(`UPDATE Series SET ${columnas.map(x => x.sql).join(', ')} WHERE SerieId=? AND UserId=? RETURNING Completada`)
          .bind(...usadas.map(x => x.valor), serieId, userId).run()
        break
      } catch (e) {
        const falta = columnaFaltante(e)
        const i = falta && falta !== 'PlanKg' && falta !== 'PlanReps' ? columnas.findIndex(x => x.col === falta) : -1
        if (i < 1) throw e
        console.warn(`Series.${falta} no existe: aplica la migracion pendiente (0019 o 0023). Se guarda la marca sin ese dato`)
        columnas.splice(i, 1)
      }
    }
    if (!result.results || result.results.length === 0) {
      throw new HTTPException(404, { message: 'Serie no encontrada' });
    }
    return c.json({ message: 'Serie actualizada', completada: (result.results[0] as any).Completada === 1 });
  } catch (error) {
    if (error instanceof HTTPException) throw error;
    console.error('toggleSerieCompletada error:', error);
    throw new HTTPException(500, { message: 'error sql query' });
  }
})

//delete serie
// Una serie inexistente sigue respondiendo 200 (clientes antiguos); `deleted` indica si se borró algo
app.post('/api/deleteSerie', zValidator('json', deleteSerie), async (c) => {
  const { serieId } = await c.req.json();
  const userId = await c.get('jwtPayload').UserId

  try {
    const serie = await c.env.DB.prepare('SELECT ExerciciId, EntrenoId FROM Series WHERE SerieId=? AND UserId=?').bind(serieId, userId).first<{ ExerciciId: number; EntrenoId: number }>()
    if (!serie) return c.json({ message: 'Serie NO Borrada', deleted: false })

    // Borrado y recálculo de la carga del entreno en una sola transacción; después el récord del ejercicio
    const [, cargaResult] = await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM Series WHERE SerieId=? AND UserId=?').bind(serieId, userId),
      c.env.DB.prepare('UPDATE Entreno SET CargaTotal=(SELECT COALESCE(SUM(Carga), 0) FROM Series WHERE UserId=? AND EntrenoId=?) WHERE UserId=? AND EntrenoId=? RETURNING CargaTotal').bind(userId, serie.EntrenoId, userId, serie.EntrenoId),
    ])
    await checkPr(c, userId, serie.ExerciciId, 0)
    return c.json({ message: 'Serie Borrada', deleted: true, cargaTotal: (cargaResult.results?.[0] as any)?.CargaTotal ?? 0 })

  } catch (error) {
    if (error instanceof HTTPException) throw error
    console.error(error)
    throw new HTTPException(500, { message: 'error sql query' })
  }

})

// eliminar un entreno completo del usuario (primero borra sus series)
// Borrado de series, del entreno y recálculo de récords de los ejercicios afectados en un único batch
app.post('/api/deleteEntreno', zValidator('json', deleteEntreno), async (c) => {
  const { entrenoId } = await c.req.json();
  const userId = await c.get('jwtPayload').UserId

  try {
    const existe = await c.env.DB.prepare('SELECT EntrenoId FROM Entreno WHERE EntrenoId=? AND UserId=?').bind(entrenoId, userId).first()
    if (!existe) return c.json({ message: 'Entreno NO Borrado' }, 404)

    // Ejercicios afectados: tras borrar sus series hay que recalcular su récord
    const { results: afectados } = await c.env.DB.prepare('SELECT DISTINCT ExerciciId FROM Series WHERE EntrenoId=? AND UserId=?').bind(entrenoId, userId).all<{ ExerciciId: number }>()
    const prStmts: D1PreparedStatement[] = []
    for (const a of afectados ?? []) prStmts.push(...await prStatements(c, userId, a.ExerciciId))

    await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM Series WHERE EntrenoId=? AND UserId=?').bind(entrenoId, userId),
      c.env.DB.prepare('DELETE FROM Entreno WHERE EntrenoId=? AND UserId=?').bind(entrenoId, userId),
      ...prStmts,
    ])
    // El resumen del entrenador de ese entreno (si lo hay) se borra con él. Fuera del batch: sin la migración 0018 no debe impedir el borrado
    try {
      await c.env.DB.prepare("DELETE FROM CoachSummary WHERE UserId=? AND Tipo='entreno' AND Referencia=?").bind(userId, String(entrenoId)).run()
    } catch (e) { console.warn('No se pudo borrar el resumen del entreno:', e) }
    return c.json({ message: 'Entreno Borrado', entrenoId })
  } catch (error) {
    if (error instanceof HTTPException) throw error
    console.error(error)
    throw new HTTPException(500, { message: 'error sql query' })
  }
})


//retorna tots els entrtenos entre dos dates d'un usuari
app.post('/api/getEntrenos', zValidator('json', getEntrenos), async (c) => {
  const { dataInici, dataFi } = await c.req.json()

  try {
    const { results } = await c.env.DB.prepare('SELECT * FROM Entreno WHERE UserId=? AND Data > ? AND Data < ?').bind(c.get('jwtPayload').UserId, dataInici, dataFi).all()
    return c.json(results)
  } catch (error) {
    throw new HTTPException(500, { message: 'error sql query' })

  }

})

// Resumen de constancia (portada): días de los últimos 84, racha, récords, entrenos del mes y series por grupo muscular. Solo lectura.
app.post('/api/getResumenEntrenos', zValidator('json', getResumenEntrenos), async (c) => {
  const { tzOffsetMin } = await c.req.json()
  try {
    return c.json(await calcularResumen(c.env.DB, c.get('jwtPayload').UserId, Math.floor(Date.now() / 1000), tzOffsetMin ?? 0))
  } catch (error) {
    console.error('Error al calcular el resumen:', error)
    throw new HTTPException(500, { message: 'error sql query' })
  }
})

// Descargar historial completo de entrenos del usuario
app.post('/api/downloadHistorial', zValidator('json', petition), async (c) => {
  const userId = await c.get('jwtPayload').UserId;

  try {
    const { results } = await c.env.DB.prepare(`
      SELECT
        T1.EntrenoId,
        DATE(T1.Data, 'unixepoch') AS FechaEntreno,
        T3.Nom AS NombreEjercicio,
        T2.Kg,
        T2.Reps,
        T3.Unitat AS Unitat
      FROM
        Entreno AS T1
      LEFT JOIN
        Series AS T2 ON T1.EntrenoId = T2.EntrenoId
      LEFT JOIN
        Exercici AS T3 ON T2.ExerciciId = T3.ExerciciId
      WHERE
        T1.UserId = ?
      ORDER BY
        FechaEntreno DESC,
        T1.EntrenoId,
        T2.SerieId ASC
    `).bind(userId).all();

    return c.json(results);
  } catch (error) {
    console.error('Error al obtener historial:', error);
    throw new HTTPException(500, { message: 'error sql query' });
  }
});

//retona dades de l'entreno + series 
app.post('/api/getEntreno', zValidator('json', getEntreno), async (c) => {
  const { entrenoId } = await c.req.json()
  const userId = await c.get('jwtPayload').UserId

  try {
    const resultsE = await c.env.DB.prepare('SELECT * FROM Entreno WHERE EntrenoId=? AND UserId=?').bind(entrenoId, userId).all();
    const resultsS = await c.env.DB.prepare('SELECT * FROM Series WHERE EntrenoId = ? AND UserId=? ORDER BY Orden ASC, SerieId ASC').bind(entrenoId, userId).all();

    return c.json({ entreno: resultsE.results, series: resultsS.results })
  } catch (error) {
    console.error(error)
    throw new HTTPException(500, { message: 'error sql query' })
  }
})

// Reordenar una serie dentro de un entreno
app.post('/api/reorderSerie', zValidator('json', reorderSerie), async (c) => {
  const { entrenoId, serieId, newIndex } = await c.req.json();
  const userId = await c.get('jwtPayload').UserId;

  try {
    const current = await c.env.DB
      .prepare('SELECT SerieId, Orden FROM Series WHERE EntrenoId=? AND UserId=? ORDER BY Orden ASC, SerieId ASC')
      .bind(entrenoId, userId)
      .all();

    const list = current.results || [];
    if (list.length === 0) return c.json({ message: 'no series' });

    const ids = list.map((s: any) => s.SerieId);
    const fromIdx = ids.indexOf(serieId);
    if (fromIdx === -1) throw new HTTPException(404, { message: 'serie not found' });

    const toIdx = Math.min(Math.max(newIndex, 0), ids.length - 1);
    if (toIdx === fromIdx) return c.json({ message: 'no change' });

    const reordered = [...ids];
    const [moved] = reordered.splice(fromIdx, 1);
    reordered.splice(toIdx, 0, moved);

    // Un único batch: o se renumera todo o nada
    await c.env.DB.batch(reordered.map((id, i) =>
      c.env.DB.prepare('UPDATE Series SET Orden=? WHERE SerieId=? AND UserId=? AND EntrenoId=?').bind(i + 1, id, userId, entrenoId)));

    return c.json({ message: 'reordered', orden: reordered.map((id, i) => ({ serieId: id, orden: i + 1 })) });
  } catch (error) {
    if (error instanceof HTTPException) throw error
    console.error(error)
    throw new HTTPException(500, { message: 'error sql query' })
  }
})

// Fija el orden completo de las series de un entreno (idempotente: repetirlo deja el mismo resultado).
// Los ids que no existen o no son de ese entreno se ignoran; las series no listadas van al final en su orden actual.
app.post('/api/setOrdenSeries', zValidator('json', setOrdenSeries), async (c) => {
  const { entrenoId, serieIds } = await c.req.json();
  const userId = await c.get('jwtPayload').UserId;

  try {
    const entreno = await c.env.DB.prepare('SELECT EntrenoId FROM Entreno WHERE EntrenoId=? AND UserId=?').bind(entrenoId, userId).first();
    if (!entreno) throw new HTTPException(404, { message: 'Entreno no encontrado' });

    const { results } = await c.env.DB
      .prepare('SELECT SerieId, Orden FROM Series WHERE EntrenoId=? AND UserId=? ORDER BY Orden ASC, SerieId ASC')
      .bind(entrenoId, userId)
      .all<{ SerieId: number; Orden: number | null }>();
    const actuales = results ?? [];
    const ordenActual = new Map(actuales.map(s => [s.SerieId, s.Orden]));

    const final: number[] = [];
    const vistos = new Set<number>();
    for (const id of serieIds as number[]) {
      if (ordenActual.has(id) && !vistos.has(id)) { vistos.add(id); final.push(id); }
    }
    for (const s of actuales) if (!vistos.has(s.SerieId)) final.push(s.SerieId);
    const ignorados = [...new Set(serieIds as number[])].filter(id => !ordenActual.has(id));

    // Solo se actualizan las que cambian de posición; todas en un único batch
    const cambios = final
      .map((id, i) => ({ id, orden: i + 1 }))
      .filter(x => ordenActual.get(x.id) !== x.orden);
    if (cambios.length > 0) {
      await c.env.DB.batch(cambios.map(x =>
        c.env.DB.prepare('UPDATE Series SET Orden=? WHERE SerieId=? AND UserId=? AND EntrenoId=?').bind(x.orden, x.id, userId, entrenoId)));
    }

    return c.json({ message: 'ordenado', orden: final.map((id, i) => ({ serieId: id, orden: i + 1 })), ignorados });
  } catch (error) {
    if (error instanceof HTTPException) throw error
    console.error('setOrdenSeries error:', error)
    throw new HTTPException(500, { message: 'error sql query' })
  }
})

//retorna la llista d'exercicis
app.post('/api/getExercicis', zValidator('json', getExercicis), async (c) => {//retorna tots els exercisi de la taula d'aquest usuari
  const userId = c.get('jwtPayload').UserId
  const { tzOffsetMin } = c.req.valid('json')

  let filas: any[]
  try {
    const { results } = await c.env.DB.prepare('SELECT * FROM EXERCICI WHERE UserId=? ORDER BY Nom ASC').bind(userId).all();
    filas = results
  } catch (error) {
    throw new HTTPException(500, { message: 'error sql query' })
  }

  // UltimoUso es un campo adicional y opcional. Solo se calcula si lo pide la lista (manda tzOffsetMin): recorre las series
  // del usuario y el detalle del entreno llama a este endpoint tras cada serie marcada. Si falla, la lista sale sin él
  if (tzOffsetMin === undefined) return c.json(filas)
  try {
    const usos = await ultimoUsoPorEjercicio(c.env.DB, userId, inicioDeHoy(Math.floor(Date.now() / 1000), tzOffsetMin))
    return c.json(filas.map((e) => ({ ...e, UltimoUso: usos.get(Number(e.ExerciciId)) ?? null })))
  } catch (error) {
    console.error('Error al calcular el último uso de los ejercicios:', error)
    return c.json(filas)
  }
})

// Últimas sesiones de un ejercicio (detalle). Solo lectura; con un ejercicio ajeno o inexistente devuelve una lista vacía
app.post('/api/getUltimasSesiones', zValidator('json', getUltimasSesiones), async (c) => {
  const { exerciciId, tzOffsetMin } = c.req.valid('json')
  try {
    const sesiones = await ultimasSesiones(c.env.DB, c.get('jwtPayload').UserId, exerciciId, inicioDeHoy(Math.floor(Date.now() / 1000), tzOffsetMin ?? 0))
    c.header('Cache-Control', 'no-store')
    return c.json({ sesiones })
  } catch (error) {
    console.error('Error al obtener las últimas sesiones:', error)
    throw new HTTPException(500, { message: 'error sql query' })
  }
})

//retorna la llista de grupos musculares
app.post('/api/getGrupsMusculars', zValidator('json', getGrupsMusculars), async (c) => {
  try {
    const { results } = await c.env.DB.prepare('SELECT * FROM GrupMuscular ORDER BY Nom').all();
    return c.json(results)
  } catch (error) {
    console.error(error)
    throw new HTTPException(500, { message: 'Error al obtener grupos musculares' })
  }
})

// Obtener detalles de un ejercicio
app.post('/api/getExercici', zValidator('json', getExercici), async (c) => {
  const { exerciciId } = await c.req.json();
  const userId = await c.get('jwtPayload').UserId;

  try {
    const exercici = await c.env.DB.prepare('SELECT * FROM Exercici WHERE ExerciciId = ? AND UserId = ?').bind(exerciciId, userId).first();
    if (!exercici) throw new HTTPException(404, { message: 'Ejercicio no encontrado' });

    const entrenoPr = await c.env.DB.prepare(
      `SELECT E.* FROM Entreno E
       INNER JOIN Series S ON S.EntrenoId = E.EntrenoId
       WHERE S.ExerciciId = ? AND S.PR = 1 AND S.UserId = ? AND E.UserId = ?
       ORDER BY E.Data DESC LIMIT 1`
    ).bind(exerciciId, userId, userId).first();

    return c.json({ ...exercici, entrenoPr: entrenoPr ?? null });
  } catch (error) {
    if (error instanceof HTTPException) throw error;
    console.error('Error al obtener el ejercicio:', error);
    throw new HTTPException(500, { message: 'Error al obtener el ejercicio' });
  }
});


// Obtener historial de pesos de un ejercicio
app.post('/api/getPesosHistorial', zValidator('json', getPesosHistorial), async (c) => {
  const { exerciciId } = await c.req.json();
  const userId = await c.get('jwtPayload').UserId;

  try {
    const results = await c.env.DB.prepare(`
      SELECT e.Data,
        MAX(CASE WHEN x.UsaPes = 1 THEN s.Kg ELSE s.Reps END) as PesoMaximo,
        MAX(CASE WHEN x.UsaPes = 1 THEN s.Kg ELSE s.Reps END) as Marca
      FROM Entreno e
      JOIN Series s ON e.EntrenoId = s.EntrenoId
      JOIN Exercici x ON x.ExerciciId = s.ExerciciId
      WHERE s.ExerciciId = ? AND e.UserId = ?
      GROUP BY e.EntrenoId
      ORDER BY e.Data DESC
    `).bind(exerciciId, userId).all();

    return c.json(results.results);
  } catch (error) {
    throw new HTTPException(500, { message: 'Error al obtener el historial de pesos' });
  }
});

// Obtener historial de carga de un ejercicio
app.post('/api/getCargaHistorial', zValidator('json', getCargaHistorial), async (c) => {
  const { exerciciId } = await c.req.json();
  const userId = await c.get('jwtPayload').UserId;

  try {
    const results = await c.env.DB.prepare(`
      SELECT 
        e.Data,
        COALESCE(SUM(s.Carga), 0) as CargaTotal
      FROM Entreno e
      JOIN Series s ON e.EntrenoId = s.EntrenoId
      WHERE s.ExerciciId = ? AND e.UserId = ?
      GROUP BY e.Data, e.EntrenoId
      ORDER BY e.Data DESC
    `).bind(exerciciId, userId).all();

    return c.json(results.results);
  } catch (error) {
    console.error('Error al obtener el historial de carga:', error);
    throw new HTTPException(500, { message: 'Error al obtener el historial de carga' });
  }
});

// Editar un entrenamiento
app.post('/api/editEntreno', zValidator('json', editEntreno), async (c) => {
  const { entrenoId, nom, descripcio, puntuacio } = await c.req.json();
  const userId = await c.get('jwtPayload').UserId;

  try {
    // Verificar que el entrenamiento existe y pertenece al usuario
    const checkEntreno = await c.env.DB.prepare('SELECT * FROM Entreno WHERE EntrenoId = ? AND UserId = ?')
      .bind(entrenoId, userId)
      .all();

    if (checkEntreno.results.length === 0) {
      throw new HTTPException(404, { message: 'Entrenamiento no encontrado' });
    }

    // Actualizar el entrenamiento
    const result = await c.env.DB.prepare(`
      UPDATE Entreno 
      SET Nom = COALESCE(?, Nom),
          Descripcio = ?,
          Puntuacio = ?
      WHERE EntrenoId = ? AND UserId = ?
    `).bind(nom ?? null, descripcio || '', puntuacio ?? null, entrenoId, userId).run();

    if (result.meta.rows_written === 0) {
      throw new HTTPException(500, { message: 'Error al actualizar el entrenamiento' });
    }

    // Obtener el entrenamiento actualizado para devolverlo
    const updatedEntreno = await c.env.DB.prepare('SELECT * FROM Entreno WHERE EntrenoId = ? AND UserId = ?')
      .bind(entrenoId, userId)
      .all();

    return c.json({
      message: 'Entrenamiento actualizado correctamente',
      entreno: updatedEntreno.results[0]
    });
  } catch (error) {
    console.error('Error al actualizar el entrenamiento:', error);
    if (error instanceof HTTPException) {
      throw error;
    }
    throw new HTTPException(500, { message: 'Error al actualizar el entrenamiento' });
  }
});



// ---- Autenticación: /login y /signup (antiguos, se mantienen) y /api/auth/* (los usa el frontend) ----

/** Dispositivo de la sesión: tipo de cliente (X-Cliente) y navegador, solo informativo. */
function dispositivoDe(c: Context<AppEnv>): string {
  return `${(c.req.header('X-Cliente') ?? '').slice(0, 20)} ${c.req.header('User-Agent') ?? ''}`.trim()
}

/** Cookie de sesión del modo web: HttpOnly, solo HTTPS, SameSite=Strict y limitada a /api. */
function ponerCookieSesion(c: Context<AppEnv>, token: string, caducaEn: number) {
  setCookie(c, COOKIE_SESION, token, {
    httpOnly: true, secure: true, sameSite: 'Strict', path: '/api',
    maxAge: Math.max(0, caducaEn - Math.floor(Date.now() / 1000)),
  })
}

/** Crea la sesión en D1 y devuelve el JWT con su sid. Con `X-Cliente: web` también deja la cookie. */
async function iniciarSesion(c: Context<AppEnv>, email: string, userId: number): Promise<string> {
  const { sid, caducaEn } = await crearSesion(c.env.DB, userId, dispositivoDe(c))
  const token = await generateJWT({ email, UserId: userId, sid, exp: caducaEn }, c.env.jwt_secret)
  if (EMITIR_COOKIE_WEB && c.req.header('X-Cliente') === 'web') ponerCookieSesion(c, token, caducaEn)
  return token
}

async function signupHandler(c: Context<AppEnv>) {
  const { email, password } = await c.req.json()

  try {
    // Encriptar la contraseña antes de guardarla
    const hashedPassword = await hashPassword(password);

    const { results } = await c.env.DB.prepare('INSERT INTO Users (Email,Password) VALUES (?,?) RETURNING *').bind(email, hashedPassword).run()
    const token = await iniciarSesion(c, email, Number(results[0].UserId))

    return c.json({ message: 'signup succesfull', token: token })
  } catch (error: any) {

    if (error.message == "D1_ERROR: UNIQUE constraint failed: Users.Email: SQLITE_CONSTRAINT") {

      return c.text('este email ya esta registrado', 500)
    }
    throw new HTTPException(500, { message: 'error sql query' })
  }
}

async function loginHandler(c: Context<AppEnv>) {
  const { email, password } = await c.req.json();

  // Límite de intentos: 10 fallos por IP + email en 15 min
  const clave = claveLogin(c.req.header('CF-Connecting-IP') ?? 'desconocida', email)
  try {
    const espera = await loginBloqueado(c.env.DB, clave)
    if (espera > 0) {
      c.header('Retry-After', String(espera))
      return c.text('Demasiados intentos. Espera unos minutos antes de volver a probar.', 429)
    }
  } catch (e) {
    console.error('Error en el límite de intentos de login:', e)
  }

  try {
    // Buscar usuario en la DB y obtener la contraseña encriptada
    const { results } = await c.env.DB.prepare('SELECT * FROM Users WHERE Email=?').bind(email).run();

    if (results.length === 0) {
      await loginFallido(c.env.DB, clave).catch(() => {})
      return c.text('invalid credentials', 401)
    }

    // Verificar la contraseña
    const isPasswordValid = await verifyPassword(results[0].Password as string, password);

    if (isPasswordValid) {
      console.log("log in succesfull")
      await loginCorrecto(c.env.DB, clave).catch(() => {})
      const token = await iniciarSesion(c, email, Number(results[0].UserId))

      //retornem el jwt token al client
      return c.json({ message: 'authorized', token: token })

    }
    else {
      await loginFallido(c.env.DB, clave).catch(() => {})
      return c.text('invalid credentials', 401)
    }
  } catch (error) {
    const message = "error " + error
    throw new HTTPException(500, { message: message })
  }
}

// Logout: revoca la sesión del token y limpia la cookie. Está fuera del middleware para poder limpiar la cookie aunque el token haya caducado.
async function logoutHandler(c: Context<AppEnv>) {
  const { token } = await leerToken(c)
  if (token) {
    try {
      const p = await verifyJWT(token, c.env.jwt_secret)
      if (p.sid) await revocarSesion(c.env.DB, p.sid)
    } catch { /* token inválido o caducado: no hay nada que revocar */ }
  }
  deleteCookie(c, COOKIE_SESION, { path: '/api', secure: true, httpOnly: true, sameSite: 'Strict' })
  return c.json({ message: 'logout' })
}

app.post('/signup', zValidator('json', signup), (c) => signupHandler(c as unknown as Context<AppEnv>))
app.post('/login', zValidator('json', login), (c) => loginHandler(c as unknown as Context<AppEnv>))
app.post('/api/auth/signup', zValidator('json', signup), (c) => signupHandler(c as unknown as Context<AppEnv>))
app.post('/api/auth/login', zValidator('json', login), (c) => loginHandler(c as unknown as Context<AppEnv>))
app.post('/api/auth/logout', logoutHandler)
// Cierra todas las sesiones del usuario (también las de otros dispositivos). Los JWT antiguos sin sid no son revocables.
app.post('/api/auth/logoutAll', async (c) => {
  await revocarSesionesDe(c.env.DB, Number(c.get('jwtPayload').UserId))
  deleteCookie(c, COOKIE_SESION, { path: '/api', secure: true, httpOnly: true, sameSite: 'Strict' })
  return c.json({ message: 'logout all' })
})

app.post('/api/getUser', zValidator('json', getUser), async (c) => {
  const userId = await c.get('jwtPayload').UserId;
  try {
    const user = await c.env.DB.prepare('SELECT Email, UserId, RestTimerEnabled, RestTimerDefaultSec, RestTimerAutoStart FROM Users WHERE UserId = ?').bind(userId).first();
    if (!user) {
      throw new HTTPException(404, { message: 'User not found' });
    }
    return c.json({ ...user, CoachEnabled: coachAllowed(c.env, userId) });
  } catch (error) {
    throw new HTTPException(500, { message: 'Error fetching user' });
  }
});

// Ajustes del temporizador de descanso del usuario (actualización parcial)
app.post('/api/updateRestTimer', zValidator('json', updateRestTimer), async (c) => {
  const { enabled, defaultSec, autoStart } = await c.req.json()
  const userId = await c.get('jwtPayload').UserId
  try {
    const row = await c.env.DB.prepare(
      'UPDATE Users SET RestTimerEnabled = COALESCE(?, RestTimerEnabled), RestTimerDefaultSec = COALESCE(?, RestTimerDefaultSec), RestTimerAutoStart = COALESCE(?, RestTimerAutoStart) WHERE UserId = ? RETURNING RestTimerEnabled, RestTimerDefaultSec, RestTimerAutoStart'
    ).bind(enabled === undefined ? null : (enabled ? 1 : 0), defaultSec ?? null, autoStart === undefined ? null : (autoStart ? 1 : 0), userId).first()
    if (!row) throw new HTTPException(404, { message: 'User not found' })
    return c.json(row)
  } catch (error) {
    if (error instanceof HTTPException) throw error
    console.error('updateRestTimer error:', error)
    throw new HTTPException(500, { message: 'error sql query' })
  }
});



// ---- Modelo del entrenador IA: catálogo cerrado, elección por usuario ----

app.post('/api/getLlmModels', zValidator('json', getUser), async (c) => {
  const userId = await c.get('jwtPayload').UserId;
  requireCoach(c.env, userId);
  const row = await c.env.DB.prepare('SELECT LlmModel FROM Users WHERE UserId = ?').bind(userId).first<{ LlmModel: string | null }>();
  const elegido = findModel(row?.LlmModel)?.id ?? DEFAULT_MODEL_ID;
  const planElegido = findModel(await leerModeloPlan(c.env.DB, userId))?.id ?? null;
  const stats = new Map<string, { Jobs: number; TtftMsSum: number; SpeedSum: number; SpeedN: number }>();
  try {
    const { results } = await c.env.DB.prepare('SELECT Model, Jobs, TtftMsSum, SpeedSum, SpeedN FROM LlmStats').all<any>();
    for (const r of results ?? []) stats.set(r.Model, r);
  } catch { /* la tabla aún no existe: sin datos de velocidad */ }
  return c.json({
    selected: elegido,
    selectedPlan: planElegido,
    models: modelosOfrecidos(elegido, planElegido).map(m => ({
      ttftMs: stats.get(m.id)?.Jobs ? Math.round(stats.get(m.id)!.TtftMsSum / stats.get(m.id)!.Jobs) : null,
      tokPerSec: stats.get(m.id)?.SpeedN ? Math.round(stats.get(m.id)!.SpeedSum / stats.get(m.id)!.SpeedN) : null,
      samples: stats.get(m.id)?.Jobs ?? 0,
      id: m.id, label: m.label, group: m.group, inputPrice: m.inputPrice, outputPrice: m.outputPrice, note: m.note ?? null,
      available: modelAvailable(c.env, m.id),
    })),
  });
});

app.post('/api/updateLlmModel', zValidator('json', updateLlmModel), async (c) => {
  const { modelId, planModelId } = await c.req.json()
  const userId = await c.get('jwtPayload').UserId
  requireCoach(c.env, userId)
  // Se valida todo antes de escribir nada: o se guardan los dos cambios pedidos o ninguno
  const validar = (id: string) => {
    if (!findModel(id)) throw new HTTPException(400, { message: 'Modelo no válido' })
    if (!modelAvailable(c.env, id)) throw new HTTPException(400, { message: 'Ese modelo no está disponible todavía (falta la clave del proveedor).' })
  }
  if (modelId !== undefined) validar(modelId)
  // null o 'auto' = Automático (NULL en la columna)
  const planId: string | null | undefined = planModelId === undefined ? undefined : (planModelId === null || planModelId === 'auto' ? null : planModelId)
  if (typeof planId === 'string') validar(planId)
  if (planId !== undefined) {
    // Sin la columna (migración 0022 sin aplicar) se avisa sin tocar el modelo del chat
    try { await c.env.DB.prepare('UPDATE Users SET LlmModelPlan = ? WHERE UserId = ?').bind(planId, userId).run() }
    catch (e) {
      if (!sinColumnaModeloPlan(e)) throw e
      console.warn('Users.LlmModelPlan no existe: aplica la migracion 0022')
      throw new HTTPException(503, { message: 'El modelo para crear el plan aún no está disponible. Inténtalo más tarde.' })
    }
  }
  if (modelId !== undefined) await c.env.DB.prepare('UPDATE Users SET LlmModel = ? WHERE UserId = ?').bind(modelId, userId).run()
  return c.json({ selected: modelId, selectedPlan: planId })
});

// ---- Memoria del entrenador IA (JWT, siempre filtrada por usuario) ----

app.post('/api/memory/list', zValidator('json', memoryList), async (c) => {
  const userId = await c.get('jwtPayload').UserId;
  try {
    return c.json(await listAllMemories(c.env.DB, userId));
  } catch (error) {
    console.error('memory/list error:', error);
    throw new HTTPException(500, { message: 'error sql query' });
  }
});

// Alta manual desde Ajustes (la IA usa la herramienta save_memory)
app.post('/api/memory/create', zValidator('json', memoryCreate), async (c) => {
  const { kind, text } = await c.req.json();
  const userId = await c.get('jwtPayload').UserId;
  try {
    const memoryId = await insertMemory(c.env.DB, userId, kind, text);
    return c.json({ memoryId });
  } catch (error) {
    console.error('memory/create error:', error);
    throw new HTTPException(500, { message: 'error sql query' });
  }
});

app.post('/api/memory/update', zValidator('json', memoryUpdate), async (c) => {
  const { memoryId, kind, text, status } = await c.req.json();
  const userId = await c.get('jwtPayload').UserId;
  try {
    const done = await updateCoachMemory(c.env.DB, userId, memoryId, { text, status, kind });
    if (!done) throw new HTTPException(404, { message: 'Memoria no encontrada' });
    return c.json({ message: 'Memoria actualizada' });
  } catch (error) {
    if (error instanceof HTTPException) throw error;
    console.error('memory/update error:', error);
    throw new HTTPException(500, { message: 'error sql query' });
  }
});

app.post('/api/memory/delete', zValidator('json', memoryDelete), async (c) => {
  const { memoryId } = await c.req.json();
  const userId = await c.get('jwtPayload').UserId;
  try {
    const done = await deleteCoachMemory(c.env.DB, userId, memoryId);
    if (!done) throw new HTTPException(404, { message: 'Memoria no encontrada' });
    return c.json({ message: 'Memoria borrada' });
  } catch (error) {
    if (error instanceof HTTPException) throw error;
    console.error('memory/delete error:', error);
    throw new HTTPException(500, { message: 'error sql query' });
  }
});

// Endpoint del coach IA (long-polling). /api/gemini se mantiene como alias para clientes antiguos en caché.
// El entrenador IA (chat, memoria y selector de modelo) está limitado a unos usuarios mientras se prueba
const coachAllowed = (env: Bindings, userId: number | string) =>
  (env.COACH_USER_IDS ?? '13').split(',').map(s => s.trim()).filter(Boolean).includes(String(userId));
const requireCoach = (env: Bindings, userId: number | string) => {
  if (!coachAllowed(env, userId)) throw new HTTPException(403, { message: 'El entrenador IA aún no está disponible para tu cuenta.' });
};

// Precalentamiento al abrir el chat: despierta el Worker y la conexión con D1 para que el primer mensaje no pague el arranque.
// NO llama a ningún LLM (no gasta tokens ni devuelve respuesta de IA). Sin acceso al coach responde 403 (el front lo ignora).
app.get('/api/coach/warmup', async (c) => {
  const userId = await c.get('jwtPayload').UserId;
  requireCoach(c.env, userId);
  try {
    await c.env.DB.prepare('SELECT LlmModel FROM Users WHERE UserId = ?').bind(userId).first();
  } catch (e) {
    console.warn('warmup: no se pudo tocar D1:', e);
  }
  return c.json({ ok: true });
});

const coachHandler = async (c: any) => {
  const { message, currentTraining, history, requestId: rawRequestId, mode, tzOffsetMin } = await c.req.json();
  const userId = await c.get('jwtPayload').UserId;
  requireCoach(c.env, userId);
  const requestId = normalizeRequestId(rawRequestId);
  // Idempotente: un reintento con el mismo requestId devuelve el job existente
  const { id: jobId, created } = await createOrGetJob(c.env.DB, userId, requestId);

  if (created) {
    // Solo viaja lo imprescindible: el contexto pesado (series, historial de entrenos) se recarga de D1
    // al procesar, y los mensajes de cola tienen un límite de 128 KB.
    const entrevista = mode === 'entrevista';
    const plan = mode === 'plan';
    const payload: CoachPayload = {
      message,
      entrenoId: entrevista || plan ? null : Number(currentTraining.entreno.EntrenoId),
      history: Array.isArray(history) ? history.slice(-60) : history,
      ...(entrevista ? { mode: 'entrevista' as const } : {}),
      ...(plan ? { mode: 'plan' as const } : {}),
      ...(typeof tzOffsetMin === 'number' ? { tzOffsetMin } : {}),
    };
    let encolado = false;
    if (c.env.COACH_QUEUE) {
      try {
        await c.env.COACH_QUEUE.send({ jobId, userId, payload });
        encolado = true;
      } catch (e) {
        console.error('No se pudo encolar el job del coach, se usa waitUntil:', e);
      }
    }
    // Sin cola (p. ej. entorno sin el binding) o si falla el envío: waitUntil, con su límite de ~30 s tras responder
    if (!encolado) c.executionCtx.waitUntil(procesarChatJob(jobId, userId, payload, c.env));
  }
  return c.json({ jobId });
};
app.post('/api/coach', zValidator('json', chatGPT), coachHandler);
app.post('/api/gemini', zValidator('json', chatGPT), coachHandler);

// ---------- Bloques de entrenamiento (plan) ----------
// Lectura del bloque activo (pantalla Plan) y botones de la tarjeta de propuesta. Mismo acceso que el coach. Sin las migraciones 0020/0021
// responde { disponible: false, bloque: null }. Las propuestas las crea el coach (propose_block*): aquí solo se confirman o descartan.
app.get('/api/block', zValidator('query', blockQuery), async (c) => {
  const userId = Number(c.get('jwtPayload').UserId);
  requireCoach(c.env, userId);
  const { tzOffsetMin } = c.req.valid('query');
  const nowSec = Math.floor(Date.now() / 1000);
  const hoy = diaLocal(nowSec, tzOffsetMin);
  try {
    const memorias = await listActiveMemories(c.env.DB, userId).catch(() => []);
    const ctx = await cargarContextoBloque(c.env.DB, userId, { hoy, tzOffsetMin, nowSec, memorias });
    if (!ctx.bloque || !ctx.estado) return c.json(vistaSinBloque(ctx, hoy));
    const cambios = await historialCambios(c.env.DB, userId, ctx.bloque.blockId);
    return c.json(construirVistaBloque(ctx, { cambios, hoy }));
  } catch (error) {
    console.error('Error al leer el bloque:', error);
    throw new HTTPException(500, { message: 'error sql query' });
  }
});

app.post('/api/block/proposal/confirm', zValidator('json', blockProposalAction), async (c) => {
  const userId = Number(c.get('jwtPayload').UserId);
  requireCoach(c.env, userId);
  const { proposalId } = c.req.valid('json');
  try {
    const r = await confirmarPropuesta(c.env.DB, { userId, proposalId, via: 'boton', nowSec: Math.floor(Date.now() / 1000) });
    if (!r.ok) throw new HTTPException(r.status, { message: r.error });
    const p = await leerPropuesta(c.env.DB, userId, proposalId);
    return c.json({ ok: true, estado: 'aplicada', aplicada: true, yaAplicada: r.yaAplicada, tipo: r.tipo, resumen: r.resumen, mensaje: mensajeAplicada(r.tipo, p?.resumen ?? r.resumen) });
  } catch (error) {
    if (error instanceof HTTPException) throw error;
    console.error('Error al confirmar la propuesta:', error);
    throw new HTTPException(500, { message: 'error sql query' });
  }
});

app.post('/api/block/proposal/discard', zValidator('json', blockProposalAction), async (c) => {
  const userId = Number(c.get('jwtPayload').UserId);
  requireCoach(c.env, userId);
  const { proposalId } = c.req.valid('json');
  try {
    const r = await descartarPropuesta(c.env.DB, { userId, proposalId, nowSec: Math.floor(Date.now() / 1000) });
    if (!r.ok) throw new HTTPException(r.status, { message: r.error });
    return c.json({ ok: true, estado: r.estado, descartada: r.descartada, aplicada: r.estado === 'aplicada', mensaje: r.descartada ? 'Propuesta descartada.' : `La propuesta ya estaba ${r.estado}.` });
  } catch (error) {
    if (error instanceof HTTPException) throw error;
    console.error('Error al descartar la propuesta:', error);
    throw new HTTPException(500, { message: 'error sql query' });
  }
});

// Quitar el plan desde su pantalla. Cambiarlo por otro va por el chat (propose_block).
app.post('/api/block/delete', zValidator('json', blockAction), async (c) => {
  const userId = Number(c.get('jwtPayload').UserId);
  requireCoach(c.env, userId);
  try {
    const r = await borrarBloque(c.env.DB, { userId, blockId: c.req.valid('json').blockId, nowSec: Math.floor(Date.now() / 1000) });
    if (!r.ok) throw new HTTPException(r.status, { message: r.error });
    return c.json({ ok: true });
  } catch (error) {
    if (error instanceof HTTPException) throw error;
    console.error('Error al borrar el plan:', error);
    throw new HTTPException(500, { message: 'error sql query' });
  }
});

const mensajeAplicada = (tipo: 'crear' | 'cambiar' | 'cerrar', resumen: string) =>
  tipo === 'crear' ? `Bloque activado. ${resumen.split('\n')[0]}` : tipo === 'cerrar' ? 'Bloque cerrado.' : 'Cambio aplicado al plan.';


// Consumo propio del entrenador IA por mes y modelo (USD ESTIMADO). Solo las filas del usuario autenticado.
app.get('/api/coach/usage', zValidator('query', coachUsageQuery), async (c) => {
  const userId = Number(c.get('jwtPayload').UserId);
  requireCoach(c.env, userId);
  const { meses } = c.req.valid('query');
  try {
    return c.json(await leerUso(c.env.DB, userId, meses, Math.floor(Date.now() / 1000)));
  } catch (error) {
    console.error('Error al leer el consumo del coach:', error);
    throw new HTTPException(500, { message: 'error sql query' });
  }
});

// Resumen al terminar un entreno y revisión semanal del entrenador IA. Las cifras se calculan en código (coachResumen.ts) y el
// modelo elegido por el usuario solo las redacta. Idempotentes (CoachSummary): `regenerar` fuerza una redacción nueva, `soloLeer` nunca llama al modelo.
const resumenCoach = async <T>(c: Context<AppEnv>, trabajo: (userId: number) => Promise<T>) => {
  const userId = Number(c.get('jwtPayload').UserId);
  requireCoach(c.env, userId);
  try {
    return c.json(await trabajo(userId));
  } catch (error) {
    if (error instanceof ErrorResumen) throw new HTTPException(error.status, { message: error.message });
    if (error instanceof HTTPException) throw error;
    console.error('Error en el resumen del coach:', error);
    throw new HTTPException(500, { message: 'error sql query' });
  }
};

app.post('/api/coach/resumen-entreno', zValidator('json', resumenEntreno), (c) => {
  const { entrenoId, regenerar, soloLeer, tzOffsetMin } = c.req.valid('json');
  return resumenCoach(c as unknown as Context<AppEnv>, (userId) =>
    generarResumenEntreno({ db: c.env.DB, env: c.env, ahoraSeg: Math.floor(Date.now() / 1000) }, userId, entrenoId, { regenerar, soloLeer, tzOffsetMin }));
});

app.post('/api/coach/revision-semanal', zValidator('json', revisionSemanal), (c) => {
  const { lunes, semana, tzOffsetMin, regenerar, soloLeer } = c.req.valid('json');
  const ahoraSeg = Math.floor(Date.now() / 1000);
  const offset = tzOffsetMin ?? 0;
  const lunesActual = lunesDe(diaLocal(ahoraSeg, offset));
  const objetivo = lunes ?? (semana === 'actual' ? lunesActual : lunesDe(diaLocal(ahoraSeg - 7 * 86400, offset)));
  return resumenCoach(c as unknown as Context<AppEnv>, (userId) =>
    generarRevisionSemanal({ db: c.env.DB, env: c.env, ahoraSeg }, userId, objetivo, offset, { regenerar, soloLeer }));
});

/**
 * Consumidor de la cola: una entrega por mensaje (max_batch_size 1).
 * procesarChatJob captura sus propios errores y deja el job en 'error', así que solo se llega a una
 * reentrega si el isolate muere a mitad. Ahí decideJobRun evita repetir herramientas ya ejecutadas.
 */
async function procesarMensajeCola(env: Bindings, body: CoachQueueMessage) {
  const job = await getJob(env.DB, body.jobId, body.userId);
  const decision = decideJobRun(job);
  if (decision === 'skip') return;
  if (decision === 'abort') {
    await failJob(env.DB, body.jobId, RETRY_ABORT_MESSAGE, job?.workoutUpdated ?? false);
    return;
  }
  await procesarChatJob(body.jobId, body.userId, body.payload, env);
}

/** Modelo al que se reintenta UNA vez la creación de un bloque cuando falla el barato (solo en modo plan) */
const MODELO_BARATO_PLAN = 'deepseek-v4.1-flash'
const MODELO_REINTENTO_PLAN = 'deepseek-v4-pro'

export async function procesarChatJob(jobId: string, userId: number, payload: CoachPayload, env: Bindings, opts: { crearProveedor?: (env: Bindings, modelId?: string | null, overrides?: { effort?: 'low' | 'medium' | 'high' }) => LlmProvider } = {}) {
  const { message, history } = payload;
  const entrevista = payload.mode === 'entrevista';
  const planMode = payload.mode === 'plan';
  const tzOffsetMin = typeof payload.tzOffsetMin === 'number' ? payload.tzOffsetMin : 0;
  const crearProveedor = opts.crearProveedor ?? createProvider;
  const entrenoId = payload.entrenoId ?? 0;
  // Contexto mínimo { env } para los helpers que antes recibían el contexto de Hono
  const c: DbCtx & { env: Bindings } = { env };
  // Si falla a mitad, se registra si ya se aplicó algo para que el front refresque
  const state: ToolContext['state'] = { workoutUpdated: false };
  // Tiempos para diagnosticar la latencia percibida (se registran al final del job)
  const t0 = Date.now();
  let tCtx = 0, tFirstText = 0;
  // Uso acumulado del trabajo (todas las vueltas del bucle) para registrarlo al final, también si falla a mitad
  let medidor: ReturnType<typeof medirProveedor> | undefined;
  let modeloUsado: { id: string; provider: string } | undefined;
  // Segundo intento con otro modelo (solo al crear bloques): su consumo se registra aparte
  let medidorPro: ReturnType<typeof medirProveedor> | undefined;
  let modeloPro: { id: string; provider: string } | undefined;
  let sufijoSegundo = ':pro';
  // Latido: un turno largo del modelo (razonamiento alto) no escribe en D1 y el job se daría por interrumpido (STALE_JOB_MS)
  let latido: ReturnType<typeof setInterval> | undefined;
  let plazo: ReturnType<typeof setTimeout> | undefined;
  try {
    // Falla pronto (y en español) si falta la clave del proveedor seleccionado
    const userModel = await c.env.DB.prepare('SELECT LlmModel FROM Users WHERE UserId = ?').bind(userId).first<{ LlmModel: string | null }>();
    // Modo plan con modelo DeepSeek: Pro con razonamiento alto (ver PLAN_PRO); si no, el modelo del usuario
    const planElegido = planMode ? await leerModeloPlan(c.env.DB, userId) : null;
    const sel = planMode ? modeloParaPlan(userModel?.LlmModel, env.COACH_PLAN_PRO, planElegido, (id) => modelAvailable(c.env, id)) : { modelId: userModel?.LlmModel, forzado: false as const, effort: undefined, maxTokens: undefined, plazoMs: undefined };
    const provider0 = crearProveedor(c.env, sel.modelId, sel.effort ? { effort: sel.effort } : undefined);
    medidor = medirProveedor(provider0);
    const provider = medidor.provider;
    // Mismo criterio que resolveModelConfig: un modelo desconocido cae al por defecto
    const modeloCat = findModel(sel.modelId) ?? findModel(DEFAULT_MODEL_ID);
    if (!modeloCat) console.warn(`[coach-usage] modelo fuera del catálogo: ${provider0.model}`);
    modeloUsado = { id: modeloCat?.id ?? provider0.model, provider: provider0.name };

    let system: { stable: string; volatile: string };
    let tools = TOOL_DEFS;
    let toolCtx: ToolContext;
    const nowSec = Math.floor(Date.now() / 1000);
    const hoy = diaLocal(nowSec, tzOffsetMin);
    // Con el desplazamiento del cliente la fecha es la del usuario (el Worker corre en UTC); sin él, como siempre
    const dateLabel = planMode || typeof payload.tzOffsetMin === 'number'
      ? `${Number(hoy.slice(8, 10))}/${Number(hoy.slice(5, 7))}/${hoy.slice(0, 4)}`
      : new Date().toLocaleDateString('es-ES');

    if (entrevista) {
      // Entrevista: sin entreno ni análisis; solo la memoria actual y herramientas de memoria
      const memories = await listActiveMemories(c.env.DB, userId);
      tCtx = Date.now() - t0;
      system = { stable: INTERVIEW_PERSONA, volatile: buildInterviewContext({ dateLabel, nowSec, memories }) };
      tools = INTERVIEW_TOOL_DEFS;
      toolCtx = {
        db: c.env.DB,
        userId,
        entrenoId: 0,
        validExerciseIds: new Set<number>(),
        validMuscleGroupIds: new Set<number>(),
        state,
        deps: {
          addSerie: () => Promise.reject(new Error('No hay entreno en la entrevista')),
          checkPr: () => Promise.reject(new Error('No hay entreno en la entrevista')),
          updateCargaTotal: () => Promise.reject(new Error('No hay entreno en la entrevista')),
        },
      };
    } else if (planMode) {
      // Chat del plan: sin entreno abierto. Contexto = memoria + análisis + PLAN ACTIVO + PUNTO DE PARTIDA
      const [coachData, memories, restSettings] = await Promise.all([
        getCoachData(userId, 0, c),
        listActiveMemories(c.env.DB, userId),
        c.env.DB.prepare('SELECT RestTimerEnabled, RestTimerDefaultSec, RestTimerAutoStart FROM Users WHERE UserId = ?').bind(userId).first(),
      ]);
      const cb = await contextoBloqueSeguro(c.env.DB, userId, { hoy, tzOffsetMin, nowSec, memorias: memories, ejercicios: coachData.exercises, muscleGroups: coachData.muscleGroups });
      const bloques: string[] = [renderPlanActivo(cb, hoy)];
      try {
        const cp = await cargarContextoPlan(c.env.DB, userId, hoy, nowSec);
        const n = await c.env.DB.prepare('SELECT COUNT(DISTINCT E.EntrenoId) AS n FROM Entreno E JOIN Series S ON S.UserId = E.UserId AND S.EntrenoId = E.EntrenoId WHERE E.UserId = ? AND E.Data >= ?').bind(userId, nowSec - 28 * 86400).first<{ n: number }>();
        bloques.push(renderPuntoDePartida(cp, cp.sinHistorial ? null : Number(n?.n ?? 0) / 4));
      } catch (e) { console.warn('No se pudo cargar el punto de partida del plan:', e); }
      tCtx = Date.now() - t0;
      const analysis = analyzeTraining({ ...coachData, incrementos: incrementosDeMemoria(memories), conBloque: !!cb.bloque });
      system = {
        stable: COACH_PERSONA,
        volatile: buildVolatileContext({
          dateLabel, nowSec, modo: 'plan', memories, muscleGroups: coachData.muscleGroups, analysisText: analysis.text, bloques,
          restTimer: restSettings ? { enabled: !!restSettings.RestTimerEnabled, defaultSec: Number(restSettings.RestTimerDefaultSec) || 90, autoStart: !!restSettings.RestTimerAutoStart } : undefined,
        }),
      };
      toolCtx = {
        db: c.env.DB, userId, entrenoId: 0, modo: 'plan', jobId, tzOffsetMin, hoy,
        validExerciseIds: analysis.validExerciseIds, archivedExerciseIds: analysis.archivedExerciseIds,
        validMuscleGroupIds: new Set(coachData.muscleGroups.map(g => g.GrupMuscularId)),
        state,
        deps: {
          addSerie: () => Promise.reject(new Error('No hay entreno abierto en el chat del plan')),
          checkPr: () => Promise.reject(new Error('No hay entreno abierto en el chat del plan')),
          updateCargaTotal: () => Promise.reject(new Error('No hay entreno abierto en el chat del plan')),
        },
      };
    } else {
    const [entreno, coachData, seriesCurrentTraining, memories, restSettings] = await Promise.all([
      c.env.DB.prepare('SELECT EntrenoId, Nom FROM Entreno WHERE EntrenoId = ? AND UserId = ?').bind(entrenoId, userId).first<{ EntrenoId: number; Nom: string | null }>(),
      getCoachData(userId, entrenoId, c),
      getFullSeriesListFromTraining(entrenoId, userId, c),
      listActiveMemories(c.env.DB, userId),
      c.env.DB.prepare('SELECT RestTimerEnabled, RestTimerDefaultSec, RestTimerAutoStart FROM Users WHERE UserId = ?').bind(userId).first(),
    ]);
    if (!entreno) throw new Error('Entreno no encontrado');
    tCtx = Date.now() - t0;

    const cb = await contextoBloqueSeguro(c.env.DB, userId, { hoy, tzOffsetMin, nowSec, excluirEntrenoId: entrenoId, memorias: memories, ejercicios: coachData.exercises, muscleGroups: coachData.muscleGroups });
    const analysis = analyzeTraining({ ...coachData, incrementos: incrementosDeMemoria(memories), conBloque: !!cb.bloque });
    // Sin bloque ni propuesta pendiente el contexto es el de siempre (nada de «PLAN ACTIVO: ninguno»)
    const bloquesTexto = cb.disponible && (cb.bloque || cb.propuesta) ? [renderPlanActivo(cb, hoy), renderParaHoy(cb)].filter(Boolean) : [];

    const volatile = buildVolatileContext({
      dateLabel,
      nowSec,
      bloques: bloquesTexto,
      entreno: { EntrenoId: entrenoId, Nom: entreno.Nom || '' },
      seriesToday: seriesCurrentTraining,
      memories,
      muscleGroups: coachData.muscleGroups,
      analysisText: analysis.text,
      restTimer: restSettings ? {
        enabled: !!restSettings.RestTimerEnabled,
        defaultSec: Number(restSettings.RestTimerDefaultSec) || 90,
        autoStart: !!restSettings.RestTimerAutoStart,
      } : undefined,
    });

    system = { stable: COACH_PERSONA, volatile };
    toolCtx = {
      db: c.env.DB,
      userId,
      entrenoId,
      modo: 'entreno',
      jobId,
      tzOffsetMin,
      hoy,
      validExerciseIds: analysis.validExerciseIds,
      archivedExerciseIds: analysis.archivedExerciseIds,
      validMuscleGroupIds: new Set(coachData.muscleGroups.map(g => g.GrupMuscularId)),
      state,
      deps: {
        addSerie: (exerciciId, kg, reps, restSec, rir, plan) => addSerieToDb(c, userId, entrenoId, exerciciId, kg, reps, restSec ?? null, { rir, planKg: plan?.planKg, planReps: plan?.planReps }),
        checkPr: (exerciciId, kg) => checkPr(c, userId, exerciciId, kg),
        updateCargaTotal: (id) => updateCargaTotal(c, userId, id),
      },
    };
    }

    // Texto en streaming hacia D1 con throttle (no en cada delta)
    let fullText = '';
    let lastFlush = 0;
    let flushedLength = 0;
    let flushing: Promise<void> = Promise.resolve();
    const onText = (delta: string) => {
      if (!tFirstText && delta.trim()) tFirstText = Date.now() - t0;
      fullText += delta;
      const now = Date.now();
      if (shouldFlush(now, lastFlush, fullText.length - flushedLength)) {
        lastFlush = now;
        flushedLength = fullText.length;
        const snapshot = fullText;
        flushing = flushing.then(() => updateJobText(c.env.DB, jobId, snapshot)).catch(e => console.error('flush error:', e));
      }
    };

    // Fase visible: solo se escribe en D1 cuando cambia (el texto ya vuelca 'Escribiendo…' con su propio flush)
    let currentPhase = PHASE_THINKING;
    let ultimaHerramienta: string | undefined;
    const onPhase = (e: LoopPhaseEvent): Promise<void> | void => {
      if (e.type === 'writing') { currentPhase = PHASE_WRITING; return; }
      // suggest_replies no cambia datos: ni cambia la fase ni cuenta como progreso para los reintentos
      if (e.type === 'tool' && (e.call.name === 'suggest_replies' || e.call.name === 'mark_block_session')) return;
      const label = e.type === 'thinking' ? (planMode ? phaseThinkingPlan(ultimaHerramienta) : PHASE_THINKING) : phaseForTool(e.call.name, e.call.args, planMode);
      const toolStarted = e.type === 'tool';
      if (e.type === 'tool') ultimaHerramienta = e.call.name;
      // En herramientas siempre se escribe: marca WorkoutUpdated antes de tener efectos (ver decideJobRun)
      if (label === currentPhase && !toolStarted) return;
      currentPhase = label;
      flushing = flushing.then(() => setJobPhase(c.env.DB, jobId, label, toolStarted)).catch(err => console.error('phase error:', err));
      return flushing;
    };

    // Solo con el modelo forzado del plan (turnos largos con razonamiento alto): latido y plazo total con cancelación
    const cancelar = sel.forzado ? new AbortController() : undefined;
    if (sel.forzado) {
      latido = setInterval(() => { void touchJob(c.env.DB, jobId).catch(() => {}); }, 30_000);
      plazo = setTimeout(() => cancelar!.abort(), sel.plazoMs ?? 8 * 60_000);
    }

    // `limitar`: solo el primer intento con el modelo forzado lleva el plazo; el respaldo no
    const ejecutar = (prov: LlmProvider, limitar = false) => runToolLoop({
      provider: prov,
      input: {
        system,
        messages: [...convertHistory(history), { role: 'user', text: message }],
        tools,
        maxTokens: limitar ? (sel.maxTokens ?? 8000) : 8000,
        ...(limitar && cancelar ? { signal: cancelar.signal } : {}),
      },
      // En la entrevista solo se ejecutan las herramientas ofrecidas (memoria y respuestas rápidas)
      exec: call => entrevista && !INTERVIEW_TOOLS.has(call.name)
        ? Promise.resolve({ content: 'Herramienta no disponible en la entrevista.', isError: true })
        : executeTool(toolCtx, call.name, call.args),
      onText,
      onPhase,
      terminalTools: TERMINAL_TOOLS,
      maxIterations: planMode ? 6 : undefined,
    });

    // Crear un bloque con el modelo barato (DeepSeek V4.1 Flash) puede fallar: se reintenta UNA vez con V4 Pro solo para esta creación
    // Con el modelo forzado del plan (Pro, alto) el respaldo es el modelo que eligió el usuario; sin forzar, Flash -> Pro como antes
    const idRespaldo = sel.forzado ? (modeloRespaldoPlan(modeloCat?.id, userModel?.LlmModel, (id) => modelAvailable(c.env, id)) ?? MODELO_REINTENTO_PLAN) : MODELO_REINTENTO_PLAN;
    const modeloRespaldo = findModel(idRespaldo);
    const puedeReintentar = planMode && !!modeloRespaldo && (sel.forzado ? modeloRespaldo.id !== modeloCat?.id : modeloCat?.id === MODELO_BARATO_PLAN);
    // Un error del proveedor solo justifica el reintento si el usuario pedía crear o cambiar un plan (no un «hola»)
    const pedidoDePlan = /bloque|planific|program|mesociclo|periodiz|semanas|descarga|plan\b/i.test(message);
    let avisoReintento = '';
    const reintentarConPro = async () => {
      const proProvider = crearProveedor(c.env, idRespaldo);
      medidorPro = medirProveedor(proProvider);
      const pro = modeloRespaldo!;
      if (sel.forzado) sufijoSegundo = ':respaldo';
      modeloPro = { id: pro.id, provider: proProvider.name };
      // El texto del primer intento no vale: el usuario solo ve el del segundo
      fullText = ''; flushedLength = 0;
      state.propuestasFallidas = 0;
      state.quickReplies = undefined;
      avisoReintento = `\n\n_Nota: ${modeloCat?.label ?? 'el modelo del plan'} no consiguió preparar el bloque, así que he usado ${pro.label} solo para esta propuesta._`;
      return ejecutar(medidorPro.provider);
    };
    let result: Awaited<ReturnType<typeof ejecutar>>;
    try {
      result = await ejecutar(provider, true);
    } catch (e) {
      // Error del proveedor sin ningún efecto todavía: segundo intento con el modelo mayor
      if (!puedeReintentar || state.workoutUpdated || !((state.propuestasFallidas ?? 0) > 0 || pedidoDePlan)) throw e;
      console.warn('Fallo del proveedor al planificar; se reintenta con el modelo mayor:', (e as any)?.message ?? e);
      result = await reintentarConPro();
    }
    // schema_failed: la propuesta ni siquiera llegó a ejecutarse (no cuenta en propuestasFallidas)
    if (puedeReintentar && !medidorPro && !state.workoutUpdated && ((state.propuestasFallidas ?? 0) > 0 || (result.stopReason === 'schema_failed' && pedidoDePlan)) && !(state.propuestasCreadas ?? 0)) {
      result = await reintentarConPro();
    }
    await flushing;

    console.log(formatUsage(provider.name, provider.model, result.usage), `iterations=${result.iterations} stop=${result.stopReason}`);
    console.log(`[coach-timing] contexto_ms=${tCtx} primer_texto_ms=${tFirstText} total_ms=${Date.now() - t0} iteraciones=${result.iterations} historial=${Array.isArray(history) ? history.length : 0}`);

    // Velocidad medida de este modelo: primer texto (desde que se pide al modelo) y tokens de salida por segundo
    try {
      const totalMs = Date.now() - t0;
      const ttft = tFirstText ? Math.max(0, tFirstText - tCtx) : 0;
      const genMs = totalMs - tCtx - ttft;
      const speed = result.usage.outputTokens >= 30 && genMs > 300 ? result.usage.outputTokens / (genMs / 1000) : 0;
      await recordLlmStats(c.env.DB, modeloUsado?.id ?? provider.model, ttft, speed);
    } catch (e) {
      console.error('No se pudo guardar la velocidad del modelo:', e);
    }

    let finalText = result.text.trim();
    if (!finalText) finalText = state.workoutUpdated ? 'Hecho.' : 'No he podido generar una respuesta. Inténtalo de nuevo.';
    finalText += avisoReintento;
    await finishJob(c.env.DB, jobId, state.workoutUpdated, finalText, respuestasRapidasRespaldo(finalText, state.quickReplies));

  } catch (error: any) {
    console.error('❌ Error coach IA:', error);
    try {
      await failJob(c.env.DB, jobId, mensajeErrorJob(error), state.workoutUpdated);
    } catch (e) {
      console.error('No se pudo marcar el job como fallido:', e);
    }
  } finally {
    if (latido) clearInterval(latido);
    if (plazo) clearTimeout(plazo);
    // Nunca lanza: un fallo al registrar el consumo no rompe la respuesta
    const usos = [{ m: medidor, modelo: modeloUsado, sufijo: '' }, { m: medidorPro, modelo: modeloPro, sufijo: sufijoSegundo }];
    if (usos.some(u => u.m && u.modelo)) {
      let requestId: string | null = null;
      try {
        requestId = (await env.DB.prepare('SELECT RequestId FROM ChatJobs WHERE id = ?').bind(jobId).first<{ RequestId: string | null }>())?.RequestId ?? null;
      } catch { /* sin RequestId */ }
      for (const u of usos) {
        if (!u.m || !u.modelo) continue;
        const { usage, calls } = u.m.total();
        await registrarUso(env.DB, { userId, requestId: `${requestId ?? jobId}${u.sufijo}`, modelId: u.modelo.id, provider: u.modelo.provider, usage, calls, mode: entrevista ? 'entrevista' : planMode ? 'plan' : 'coach', nowSec: Math.floor(Date.now() / 1000) });
      }
    }
  }
}

/** Bloque activo con su estado, sin que un fallo rompa el chat: ante cualquier error el coach sigue sin plan */
/** Mensaje de error del job en español: el plazo vencido del plan llega como «Request was aborted.» */
export function mensajeErrorJob(error: any): string {
  const msg = String(error?.message ?? '');
  if (error?.name === 'AbortError' || /abort/i.test(msg)) return 'El modelo tardó demasiado en preparar el plan. Inténtalo de nuevo o elige otro modelo en el perfil.';
  return msg || 'Error desconocido';
}

async function contextoBloqueSeguro(db: D1Database, userId: number, o: Parameters<typeof cargarContextoBloque>[2]): Promise<ContextoBloque> {
  try {
    return await cargarContextoBloque(db, userId, o);
  } catch (e) {
    console.warn('No se pudo cargar el bloque activo:', e);
    return { disponible: false, bloque: null, propuesta: null, estado: null, semanaObjetivo: null, objetivos: new Map(), ejercicios: new Map(), grupos: new Map() };
  }
}

async function recordLlmStats(db: D1Database, modelId: string, ttftMs: number, speed: number) {
  await db.prepare(
    `INSERT INTO LlmStats (Model, Jobs, TtftMsSum, SpeedSum, SpeedN) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(Model) DO UPDATE SET Jobs = Jobs + ?, TtftMsSum = TtftMsSum + ?, SpeedSum = SpeedSum + ?, SpeedN = SpeedN + ?`
  ).bind(modelId, ttftMs ? 1 : 0, ttftMs, speed, speed ? 1 : 0, ttftMs ? 1 : 0, ttftMs, speed, speed ? 1 : 0).run();
}

// Chat job status (polling)
app.post('/api/chatStatus', zValidator('json', chatStatus), async (c) => {
  const { jobId } = await c.req.json();
  const userId = await c.get('jwtPayload').UserId;
  const job = await getJob(c.env.DB, jobId, userId);
  if (!job) throw new HTTPException(404, { message: 'Job no encontrado' });
  // Un job en curso sin actividad reciente se informa como error (el isolate pudo morir)
  const view = effectiveJobView(job, Date.now());
  return c.json({
    status: view.status,
    fullText: view.fullText,
    workoutUpdated: view.workoutUpdated,
    error: view.error,
    phase: view.phase ?? null,
    quickReplies: view.quickReplies ?? null
  });
});

app.onError((err, c) => {
  // Errores con estado propio (404, 400, 403...): se responde con ese estado y el mismo cuerpo JSON de siempre.
  // Los 500 siguen por las ramas de abajo. Sin esto, un `throw new HTTPException(404)` salía como 500.
  if (err instanceof HTTPException && err.status !== 500) {
    return c.json({ error: true, message: err.message || 'Error' }, err.status);
  }
  console.error(`❌ Error capturado: `, err);

  // Manejar errores de validación de Zod
  if (err.message && err.message.includes('Invalid')) {
    console.error('❌ Error de validación:', err.message);
    return c.json({
      error: true,
      message: 'Los datos enviados no son válidos. Por favor, verifica que todos los campos estén correctos.',
      details: err.message
    }, 400);
  }

  if (err.message == "error sql query") {
    return c.text('error sql query', 500)
  }

  return c.json({
    error: true,
    message: err.message || 'Error desconocido'
  }, 500)
})



// Estadísticas y Comparar (módulos propios): se registran después del middleware de /api/*
registrarRutasEstadisticas(app)
registrarRutasComparar(app)

// Worker con dos puntos de entrada: HTTP (Hono) y consumidor de la cola de generación del coach
export { app }
export default {
  fetch: app.fetch,
  async queue(batch: MessageBatch<CoachQueueMessage>, env: Bindings, _ctx: ExecutionContext) {
    for (const msg of batch.messages) {
      try {
        await procesarMensajeCola(env, msg.body);
        msg.ack();
      } catch (e) {
        // Fallo de infraestructura (p. ej. D1 caído antes de empezar): se reintenta; si se agotan, va a la DLQ
        console.error('Error en el consumidor de la cola del coach:', e);
        msg.retry();
      }
    }
  },
}

/**
 * Recalcula el récord de un ejercicio desde sus series: Exercici.PR = máxima marca (0 si no quedan series) y marca PR=1
 * solo en las series que la alcanzan. La marca es el peso si el ejercicio lo usa y, si no, la cantidad (segundos, metros
 * o repeticiones). prUpdated indica si el récord ha subido. El kg de la serie ya no hace falta (se mantiene el
 * parámetro por compatibilidad con las herramientas).
 */
/** Sentencias (en este orden: récord anterior, nuevo récord, quitar marcas, marcar) que recalculan el récord de un ejercicio. */
async function prStatements(c: DbCtx, userId: any, exerciciId: any): Promise<D1PreparedStatement[]> {
  const db = c.env.DB;
  const col = columnaMarca((await medidaEjercicio(c, userId, exerciciId)) ?? MEDIDA_DEFECTO);
  return [
    db.prepare('SELECT PR FROM Exercici WHERE UserId=? AND ExerciciId=?').bind(userId, exerciciId),
    db.prepare(`UPDATE Exercici SET PR=${maxMarcaSql(col)} WHERE UserId=? AND ExerciciId=? RETURNING PR`).bind(userId, exerciciId, userId, exerciciId),
    db.prepare('UPDATE Series SET PR=0 WHERE UserId=? AND ExerciciId=?').bind(userId, exerciciId),
    db.prepare(`UPDATE Series SET PR=1 WHERE UserId=? AND ExerciciId=? AND ${col}>0 AND ${col}=${maxMarcaSql(col)} RETURNING SerieId`).bind(userId, exerciciId, userId, exerciciId),
  ];
}

async function checkPr(c: DbCtx, userId: any, exerciciId: any, _kg?: any) {
  try {
    const [antes, despues, , marcadas] = await c.env.DB.batch(await prStatements(c, userId, exerciciId));
    const prAntes = Number((antes.results?.[0] as any)?.PR ?? 0) || 0;
    const prAhora = Number((despues.results?.[0] as any)?.PR ?? 0) || 0;
    const serieIds = (marcadas.results ?? []).map((r: any) => Number(r.SerieId));
    return {
      prUpdated: prAhora > prAntes,
      newPR: prAhora,
      serieId: serieIds[0] ?? 0,
      serieIds,
    };
  } catch (error) {
    console.error(error)
    throw new HTTPException(500, { message: 'error sql query' })
  }
}

function updateCargaTotal(c: DbCtx,userId: any, entrenoId: any) {

  try {
    const updateCarga = c.env.DB.prepare('UPDATE Entreno SET CargaTotal=(SELECT COALESCE(SUM(Carga), 0) FROM Series WHERE UserId=? AND EntrenoId=?) WHERE UserId=? AND EntrenoId=?  RETURNING *').bind(userId, entrenoId, userId, entrenoId).run()

    return updateCarga

  } catch (error) {
    throw new HTTPException(500, { message: 'error sql query' })
  }


}

// Datos crudos para el análisis del coach (ver coachAnalysis.ts)
async function getCoachData(userId: number, currentEntrenoId: number, c: DbCtx) {
  // Últimos 40 entrenos (excluyendo el actual, que va aparte); limitamos por entreno, no por filas.
  // Rir (migración 0019) es opcional: sin la columna se repite la consulta sin ella.
  const historyStmt = (conRir: boolean) => c.env.DB.prepare(`
    SELECT E.EntrenoId, E.Nom, E.Data, S.ExerciciId, Ex.Nom AS NomExercici, S.Kg, S.Reps, Ex.Unitat, Ex.UsaPes${conRir ? ', S.Rir' : ''}
    FROM Entreno E
    JOIN Series S ON E.EntrenoId = S.EntrenoId AND S.UserId = E.UserId
    LEFT JOIN Exercici Ex ON S.ExerciciId = Ex.ExerciciId
    WHERE ${SERIE_VALIDA_SQL} AND E.EntrenoId IN (
      SELECT EntrenoId FROM Entreno WHERE UserId = ? AND EntrenoId != ? ORDER BY Data DESC LIMIT 40
    )
    ORDER BY E.Data DESC, S.Orden ASC, S.SerieId ASC
  `).bind(userId, currentEntrenoId);
  const exercisesStmt = c.env.DB.prepare(
    COACH_EXERCISES_SQL
  ).bind(userId);
  const groupsStmt = c.env.DB.prepare('SELECT GrupMuscularId, Nom FROM GrupMuscular');

  let batch;
  try {
    batch = await c.env.DB.batch([historyStmt(true), exercisesStmt, groupsStmt]);
  } catch (e: any) {
    if (!/no such column/i.test(String(e?.message ?? e))) throw e;
    batch = await c.env.DB.batch([historyStmt(false), exercisesStmt, groupsStmt]);
  }
  const [history, exercises, groups] = batch;

  return {
    rows: (history.results || []) as HistoryRow[],
    exercises: (exercises.results || []) as ExerciseRow[],
    muscleGroups: (groups.results || []) as { GrupMuscularId: number; Nom: string }[],
  };
}


async function getFullSeriesListFromTraining(EntrenoId: any, userId: any, c: DbCtx) {
  try {
    const { results } = await c.env.DB.prepare(`
SELECT
Series.SerieId,
  Series.EntrenoId,
  Series.ExerciciId,
  Exercici.Nom AS NomExercici,
    Exercici.Unitat,
    Exercici.UsaPes,
    Series.Kg,
    Series.Reps,
    Series.Data,
    Series.Carga,
    Series.PR,
    Series.Completada,
    Series.DescansoSeg
FROM
Series
JOIN 
    Exercici ON Series.ExerciciId = Exercici.ExerciciId
WHERE
Series.EntrenoId = ? AND Series.UserId = ?;
`).bind(EntrenoId, userId).all();



    // Texto compacto (antes JSON con todos los campos): menos tokens en cada llamada al modelo
    return formatSeriesHoy((results || []) as unknown as SerieHoyRow[])
  } catch (error) {
    console.error("Error retrieving full history:", error);
    // You might want to throw a specific error or return an empty string/array
    return formatSeriesHoy([]);
  }
}
