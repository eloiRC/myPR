import { Hono, type Context } from 'hono'
import { logger } from 'hono/logger'
import { zValidator } from '@hono/zod-validator'
import { HTTPException } from 'hono/http-exception'
import { cors } from 'hono/cors'
import { nouExercici, petition, getEntrenos, novaSerie, getEntreno, editSerie, signup, login, deleteSerie, editExercici, getGrupsMusculars, getExercici, archivarExercici, getPesosHistorial, nouEntreno, editEntreno, getCargaHistorial, chatGPT, getUser, deleteEntreno, reorderSerie, toggleSerieCompletada, updateRestTimer, updateLlmModel, chatStatus, memoryList, memoryCreate, memoryUpdate, memoryDelete } from './schema'
import { hashPassword, verifyPassword, generateJWT, verifyJWT } from './jwt'
import { setCookie, deleteCookie, getCookie } from 'hono/cookie'
import { COOKIE_SESION, CABECERA_RENOVADO, EMITIR_COOKIE_WEB } from './sesion'
import { crearSesion, validarSesion, revocarSesion, revocarSesionesDe, claveLogin, loginBloqueado, loginFallido, loginCorrecto } from './sesiones'
import { COACH_EXERCISES_SQL } from './coachSql'
import { cargaDe, columnaMarca, medidaDe, validarSerie, sqlCarga, MEDIDA_DEFECTO, type Medida } from './medidas'
import { INTERVIEW_PERSONA, INTERVIEW_TOOLS, INTERVIEW_TOOL_DEFS, buildInterviewContext } from './coachInterview'
import { createProvider, formatUsage, MODEL_CATALOG, DEFAULT_MODEL_ID, findModel, modelAvailable } from './llm'
import { runToolLoop, type LoopPhaseEvent } from './llm/loop'
import { convertHistory } from './llm/history'
import { executeTool, TOOL_DEFS, TERMINAL_TOOLS, type ToolContext } from './coachTools'
import { COACH_PERSONA, buildVolatileContext } from './coachPrompt'
import { listActiveMemories, listAllMemories, insertMemory, updateMemory as updateCoachMemory, deleteMemory as deleteCoachMemory } from './coachMemory'
import { createOrGetJob, getJob, updateJobText, setJobPhase, finishJob, failJob, normalizeRequestId, shouldFlush, phaseForTool, effectiveJobView, decideJobRun, PHASE_THINKING, PHASE_WRITING, RETRY_ABORT_MESSAGE } from './chatJobs'
import { analyzeTraining, formatSeriesHoy, type HistoryRow, type ExerciseRow, type SerieHoyRow } from './coachAnalysis'

/** Lo mínimo que usan los helpers de BD: sirve tanto el contexto de Hono como `{ env }` desde la cola. */
type DbCtx = { env: { DB: D1Database } }

/** Datos que necesita la generación del coach (lo que se encola; el contexto pesado se recarga de D1). */
type CoachPayload = { message: string; entrenoId: number | null; history: unknown; mode?: 'entreno' | 'entrevista' }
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
  LLM_PROVIDER: string;
  LLM_MODEL?: string;
}

type AppEnv = { Bindings: Bindings; Variables: { jwtPayload: any; sid?: string; viaCookie?: boolean } }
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

// Función auxiliar para añadir series (Refactorizada para usar en API y en las herramientas del coach)
async function addSerieToDb(c: DbCtx,userId: number, entrenoId: number, exerciciId: number, kgEntrada: number, reps: number, descansoSeg: number | null = null) {
  const data = Math.floor(Date.now() / 1000)
  const medida = await medidaEjercicio(c, userId, exerciciId)
  if (!medida) throw new HTTPException(404, { message: 'Ejercicio no encontrado' })
  // Sin peso: se guarda kg 0 aunque un cliente antiguo (caché del PWA) mande un kg de relleno, como 1
  const kg = medida.usaPes ? kgEntrada : 0
  const errorSerie = validarSerie(kg, reps, medida)
  if (errorSerie) throw new HTTPException(400, { message: errorSerie })
  // Carga equivalente al peso (los segundos y metros se convierten en repeticiones equivalentes; sin peso, 0)
  const carga = medida.usaPes ? cargaDe(kg, reps, medida.unitat) : 0
  // La marca del récord es el peso si el ejercicio lo usa y, si no, la cantidad (segundos, metros o reps)
  const col = columnaMarca(medida)
  const marca = medida.usaPes ? kg : reps

  // Récord: se compara con el máximo real de las series (la columna Exercici.PR puede estar desfasada).
  // Solo si hay récord nuevo se quitan las marcas de PR anteriores; si no, la serie récord la conserva.
  // Misma regla que checkPr: la serie lleva PR si iguala o supera el máximo; solo un récord nuevo (estricto) desmarca las anteriores.
  const maxAntesStmt = c.env.DB.prepare(`SELECT ${maxMarcaSql(col)} AS maxAntes`).bind(userId, exerciciId);
  const updatePrStmt = c.env.DB.prepare(`UPDATE Exercici SET PR=? WHERE UserId=? AND ExerciciId=? AND ? > ${maxMarcaSql(col)}`)
    .bind(marca, userId, exerciciId, marca, userId, exerciciId);
  const resetPrStmt = c.env.DB.prepare(`UPDATE Series SET PR=0 WHERE UserId=? AND ExerciciId=? AND ? > ${maxMarcaSql(col)}`)
    .bind(userId, exerciciId, marca, userId, exerciciId);
  const maxOrdenStmt = c.env.DB.prepare('SELECT COALESCE(MAX(Orden), 0) + 1 AS newOrden FROM Series WHERE UserId=? AND EntrenoId=?')
    .bind(userId, entrenoId);

  const [maxAntesResult, prResult, , ordenResult] = await c.env.DB.batch([maxAntesStmt, updatePrStmt, resetPrStmt, maxOrdenStmt]);

  // Récord nuevo (estricto): avisa al usuario. Empate con el récord: la serie también queda marcada, sin aviso.
  const prUpdated = (prResult.meta?.rows_written ?? 0) > 0;
  const maxAntes = Number((maxAntesResult.results?.[0] as any)?.maxAntes ?? 0) || 0;
  const marcaPr = marca > 0 && marca >= maxAntes;
  const newOrden = Number((ordenResult.results?.[0] as any)?.newOrden || 1);

  const insertStmt = c.env.DB.prepare(
    'INSERT INTO Series (UserId,EntrenoId,ExerciciId,Kg,Reps,Carga,PR,Completada,Data,Orden,DescansoSeg) VALUES (?,?,?,?,?,?,?,?,?,?,?) RETURNING SerieId'
  ).bind(userId, entrenoId, exerciciId, kg, reps, carga, marcaPr ? 1 : 0, 0, data, newOrden, descansoSeg);

  const updateCargaStmt = c.env.DB.prepare(
    'UPDATE Entreno SET CargaTotal=CargaTotal+? WHERE UserId=? AND EntrenoId=? RETURNING CargaTotal'
  ).bind(carga, userId, entrenoId);

  const [insertResult, cargaResult] = await c.env.DB.batch([insertStmt, updateCargaStmt]);

  return {
    serieId: (insertResult.results?.[0] as any)?.SerieId ?? 0,
    newPr: prUpdated,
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
    const tocaMedida = unitat !== undefined || usaPes !== undefined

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
app.post('/api/nouEntreno', async (c) => {
  const data = Math.floor(Date.now() / 1000)
  const userId = await c.get('jwtPayload').UserId

  try {
    const result = await c.env.DB.prepare(
      `INSERT INTO Entreno (UserId, Data, CargaTotal, Nom, Descripcio, Puntuacio)
       SELECT ?, ?, 0,
         'Entreno #' || (COALESCE(MAX(CAST(SUBSTR(Nom, 10) AS INTEGER)), 0) + 1),
         '', 3
       FROM Entreno WHERE UserId = ? AND Nom LIKE 'Entreno #%'`
    ).bind(userId, data, userId).run();

    return c.json({ message: 'Nou Entreno Creat', entrenoId: result.meta.last_row_id, dataInici: data })
  } catch (error) {
    console.error('nouEntreno error:', error)
    throw new HTTPException(500, { message: 'error sql query' })
  }
})

//crea nova serie i comprova si es un nou PR iactualitza la carga total
app.post('/api/novaSerie', zValidator('json', novaSerie), async (c, next) => {
  const { entrenoId, exerciciId, kg, reps, descansoSeg } = await c.req.json()
  const userId = await c.get('jwtPayload').UserId

  try {
    const result = await addSerieToDb(c, userId, entrenoId, exerciciId, kg, reps, descansoSeg ?? null);
    return c.json({
      message: 'Serie Guardada',
      serieId: result.serieId,
      newPr: result.newPr,
      cargaTotal: result.cargaTotal
    })
  } catch (error) {
    if (error instanceof HTTPException) throw error
    throw new HTTPException(500, { message: 'error sql query' })
  }
})

//edit serie nou pes i reps
app.post('/api/editSerie', zValidator('json', editSerie), async (c) => {
  const { exerciciId, kg: kgEntrada, reps, serieId, entrenoId, descansoSeg } = await c.req.json()
  const userId = await c.get('jwtPayload').UserId
  let newPr = false

  try {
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
    const anterior = await c.env.DB.prepare('SELECT ExerciciId FROM Series WHERE SerieId=? AND UserId=?').bind(serieId, userId).first<{ ExerciciId: number }>()
    const updateSerie = await c.env.DB.prepare('UPDATE Series SET ExerciciId=?,Kg=?,Reps=?,Carga=?,DescansoSeg=CASE WHEN ?=1 THEN ? ELSE DescansoSeg END WHERE UserID=? AND SerieId=?  RETURNING *').bind(exerciciId, kg, reps, carga, tocaDescanso, descansoSeg ?? null, userId, serieId).run()

    //actualitzem el pr
    const updatePr = await checkPr(c, userId, exerciciId, kg)
    if (updatePr.prUpdated && updatePr.serieIds.includes(Number(serieId))) {
      newPr = true
    }
    // Si la serie cambió de ejercicio, el anterior puede haber perdido su récord
    if (anterior && anterior.ExerciciId !== Number(exerciciId)) await checkPr(c, userId, anterior.ExerciciId, 0)

    //actualitzem la carga total de l'entreno
    const updateCT = await updateCargaTotal(c, userId, entrenoId)


    return c.json({ message: 'Serie Actualitzada', serieId: updateSerie.results[0].SerieId, newPr: newPr, cargaTotal: updateCT.results[0].CargaTotal })

  } catch (error) {
    if (error instanceof HTTPException) throw error
    throw new HTTPException(500, { message: 'error sql query' })
  }
})

//toggle serie completada
app.post('/api/toggleSerieCompletada', zValidator('json', toggleSerieCompletada), async (c) => {
  const { serieId, completada } = await c.req.json();
  const userId = await c.get('jwtPayload').UserId;
  try {
    const result = await c.env.DB.prepare(
      'UPDATE Series SET Completada=? WHERE SerieId=? AND UserId=? RETURNING Completada'
    ).bind(completada ? 1 : 0, serieId, userId).run();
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
app.post('/api/deleteSerie', zValidator('json', deleteSerie), async (c) => {
  const { serieId } = await c.req.json();
  const userId = await c.get('jwtPayload').UserId

  try {
    const result = await c.env.DB.prepare('SELECT * FROM Series WHERE SerieId=? AND UserId=?').bind(serieId, userId).run()
    const resultD = await c.env.DB.prepare('DELETE FROM Series WHERE SerieId=? AND UserId = ?').bind(serieId, userId).run()
    //recalcular el pr

    if (result.results.length != 0) {
      const updatePr = await checkPr(c, userId, result.results[0].ExerciciId, 0)
      //reclacular carga
      const updateCT = await updateCargaTotal(c, userId, result.results[0].EntrenoId)
      return c.json({ message: 'Serie Borrada', cargaTotal: updateCT.results[0].CargaTotal })
    }
    else {
      return c.json({ message: 'Serie NO Borrada' })
    }

  } catch (error) {
    console.error(error)
    throw new HTTPException(500, { message: 'error sql query' })
  }

})

// eliminar un entreno completo del usuario (primero borra sus series)
app.post('/api/deleteEntreno', zValidator('json', deleteEntreno), async (c) => {
  const { entrenoId } = await c.req.json();
  const userId = await c.get('jwtPayload').UserId

  try {
    // Ejercicios afectados: tras borrar sus series hay que recalcular su récord
    const { results: afectados } = await c.env.DB.prepare('SELECT DISTINCT ExerciciId FROM Series WHERE EntrenoId=? AND UserId=?').bind(entrenoId, userId).all<{ ExerciciId: number }>()

    // Borrar todas las series asociadas a este entreno para el usuario
    await c.env.DB.prepare('DELETE FROM Series WHERE EntrenoId=? AND UserId=?').bind(entrenoId, userId).run()
    for (const a of afectados ?? []) await checkPr(c, userId, a.ExerciciId, 0)

    // Borrar el entreno
    const result = await c.env.DB.prepare('DELETE FROM Entreno WHERE EntrenoId=? AND UserId=?').bind(entrenoId, userId).run()

    if (result.meta.rows_written && result.meta.rows_written > 0) {
      return c.json({ message: 'Entreno Borrado', entrenoId })
    } else {
      return c.json({ message: 'Entreno NO Borrado' }, 404)
    }
  } catch (error) {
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

    for (let i = 0; i < reordered.length; i++) {
      await c.env.DB
        .prepare('UPDATE Series SET Orden=? WHERE SerieId=? AND UserId=? AND EntrenoId=?')
        .bind(i + 1, reordered[i], userId, entrenoId)
        .run();
    }

    return c.json({ message: 'reordered', orden: reordered.map((id, i) => ({ serieId: id, orden: i + 1 })) });
  } catch (error) {
    console.error(error)
    throw new HTTPException(500, { message: 'error sql query' })
  }
})

//retorna la llista d'exercicis
app.post('/api/getExercicis', zValidator('json', petition), async (c) => {//retorna tots els exercisi de la taula d'aquest usuari

  try {
    const { results } = await c.env.DB.prepare('SELECT * FROM EXERCICI WHERE UserId=? ORDER BY Nom ASC').bind(c.get('jwtPayload').UserId).all();
    return c.json(results)
  } catch (error) {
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
  const stats = new Map<string, { Jobs: number; TtftMsSum: number; SpeedSum: number; SpeedN: number }>();
  try {
    const { results } = await c.env.DB.prepare('SELECT Model, Jobs, TtftMsSum, SpeedSum, SpeedN FROM LlmStats').all<any>();
    for (const r of results ?? []) stats.set(r.Model, r);
  } catch { /* la tabla aún no existe: sin datos de velocidad */ }
  return c.json({
    selected: elegido,
    models: MODEL_CATALOG.map(m => ({
      ttftMs: stats.get(m.id)?.Jobs ? Math.round(stats.get(m.id)!.TtftMsSum / stats.get(m.id)!.Jobs) : null,
      tokPerSec: stats.get(m.id)?.SpeedN ? Math.round(stats.get(m.id)!.SpeedSum / stats.get(m.id)!.SpeedN) : null,
      samples: stats.get(m.id)?.Jobs ?? 0,
      id: m.id, label: m.label, group: m.group, inputPrice: m.inputPrice, outputPrice: m.outputPrice, note: m.note ?? null,
      available: modelAvailable(c.env, m.id),
    })),
  });
});

app.post('/api/updateLlmModel', zValidator('json', updateLlmModel), async (c) => {
  const { modelId } = await c.req.json()
  const userId = await c.get('jwtPayload').UserId
  requireCoach(c.env, userId)
  if (!findModel(modelId)) throw new HTTPException(400, { message: 'Modelo no válido' })
  if (!modelAvailable(c.env, modelId)) throw new HTTPException(400, { message: 'Ese modelo no está disponible todavía (falta la clave del proveedor).' })
  await c.env.DB.prepare('UPDATE Users SET LlmModel = ? WHERE UserId = ?').bind(modelId, userId).run()
  return c.json({ selected: modelId })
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

const coachHandler = async (c: any) => {
  const { message, currentTraining, history, requestId: rawRequestId, mode } = await c.req.json();
  const userId = await c.get('jwtPayload').UserId;
  requireCoach(c.env, userId);
  const requestId = normalizeRequestId(rawRequestId);
  // Idempotente: un reintento con el mismo requestId devuelve el job existente
  const { id: jobId, created } = await createOrGetJob(c.env.DB, userId, requestId);

  if (created) {
    // Solo viaja lo imprescindible: el contexto pesado (series, historial de entrenos) se recarga de D1
    // al procesar, y los mensajes de cola tienen un límite de 128 KB.
    const entrevista = mode === 'entrevista';
    const payload: CoachPayload = {
      message,
      entrenoId: entrevista ? null : Number(currentTraining.entreno.EntrenoId),
      history: Array.isArray(history) ? history.slice(-60) : history,
      ...(entrevista ? { mode: 'entrevista' as const } : {}),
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

async function procesarChatJob(jobId: string, userId: number, payload: CoachPayload, env: Bindings) {
  const { message, history } = payload;
  const entrevista = payload.mode === 'entrevista';
  const entrenoId = payload.entrenoId ?? 0;
  // Contexto mínimo { env } para los helpers que antes recibían el contexto de Hono
  const c: DbCtx & { env: Bindings } = { env };
  // Si falla a mitad, se registra si ya se aplicó algo para que el front refresque
  const state: { workoutUpdated: boolean; quickReplies?: string[] } = { workoutUpdated: false };
  // Tiempos para diagnosticar la latencia percibida (se registran al final del job)
  const t0 = Date.now();
  let tCtx = 0, tFirstText = 0;
  try {
    // Falla pronto (y en español) si falta la clave del proveedor seleccionado
    const userModel = await c.env.DB.prepare('SELECT LlmModel FROM Users WHERE UserId = ?').bind(userId).first<{ LlmModel: string | null }>();
    const provider = createProvider(c.env, userModel?.LlmModel);

    let system: { stable: string; volatile: string };
    let tools = TOOL_DEFS;
    let toolCtx: ToolContext;
    const nowSec = Math.floor(Date.now() / 1000);
    const dateLabel = new Date().toLocaleDateString('es-ES');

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

    const analysis = analyzeTraining(coachData);

    const volatile = buildVolatileContext({
      dateLabel,
      nowSec,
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
      validExerciseIds: analysis.validExerciseIds,
      archivedExerciseIds: analysis.archivedExerciseIds,
      validMuscleGroupIds: new Set(coachData.muscleGroups.map(g => g.GrupMuscularId)),
      state,
      deps: {
        addSerie: (exerciciId, kg, reps, restSec) => addSerieToDb(c, userId, entrenoId, exerciciId, kg, reps, restSec ?? null),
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
    const onPhase = (e: LoopPhaseEvent): Promise<void> | void => {
      if (e.type === 'writing') { currentPhase = PHASE_WRITING; return; }
      // suggest_replies no cambia datos: ni cambia la fase ni cuenta como progreso para los reintentos
      if (e.type === 'tool' && e.call.name === 'suggest_replies') return;
      const label = e.type === 'thinking' ? PHASE_THINKING : phaseForTool(e.call.name, e.call.args);
      const toolStarted = e.type === 'tool';
      // En herramientas siempre se escribe: marca WorkoutUpdated antes de tener efectos (ver decideJobRun)
      if (label === currentPhase && !toolStarted) return;
      currentPhase = label;
      flushing = flushing.then(() => setJobPhase(c.env.DB, jobId, label, toolStarted)).catch(err => console.error('phase error:', err));
      return flushing;
    };

    const result = await runToolLoop({
      provider,
      input: {
        system,
        messages: [...convertHistory(history), { role: 'user', text: message }],
        tools,
        maxTokens: 8000,
      },
      // En la entrevista solo se ejecutan las herramientas ofrecidas (memoria y respuestas rápidas)
      exec: call => entrevista && !INTERVIEW_TOOLS.has(call.name)
        ? Promise.resolve({ content: 'Herramienta no disponible en la entrevista.', isError: true })
        : executeTool(toolCtx, call.name, call.args),
      onText,
      onPhase,
      terminalTools: TERMINAL_TOOLS,
    });
    await flushing;

    console.log(formatUsage(provider.name, provider.model, result.usage), `iterations=${result.iterations} stop=${result.stopReason}`);
    console.log(`[coach-timing] contexto_ms=${tCtx} primer_texto_ms=${tFirstText} total_ms=${Date.now() - t0} iteraciones=${result.iterations} historial=${Array.isArray(history) ? history.length : 0}`);

    // Velocidad medida de este modelo: primer texto (desde que se pide al modelo) y tokens de salida por segundo
    try {
      const totalMs = Date.now() - t0;
      const ttft = tFirstText ? Math.max(0, tFirstText - tCtx) : 0;
      const genMs = totalMs - tCtx - ttft;
      const speed = result.usage.outputTokens >= 30 && genMs > 300 ? result.usage.outputTokens / (genMs / 1000) : 0;
      await recordLlmStats(c.env.DB, findModel(userModel?.LlmModel)?.id ?? provider.model, ttft, speed);
    } catch (e) {
      console.error('No se pudo guardar la velocidad del modelo:', e);
    }

    let finalText = result.text.trim();
    if (!finalText) finalText = state.workoutUpdated ? 'Hecho.' : 'No he podido generar una respuesta. Inténtalo de nuevo.';
    await finishJob(c.env.DB, jobId, state.workoutUpdated, finalText, state.quickReplies);

  } catch (error: any) {
    console.error('❌ Error coach IA:', error);
    try {
      await failJob(c.env.DB, jobId, error.message || 'Error desconocido', state.workoutUpdated);
    } catch (e) {
      console.error('No se pudo marcar el job como fallido:', e);
    }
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
async function checkPr(c: DbCtx, userId: any, exerciciId: any, _kg?: any) {
  try {
    const db = c.env.DB;
    const col = columnaMarca((await medidaEjercicio(c, userId, exerciciId)) ?? MEDIDA_DEFECTO);
    const [antes, despues, , marcadas] = await db.batch([
      db.prepare('SELECT PR FROM Exercici WHERE UserId=? AND ExerciciId=?').bind(userId, exerciciId),
      db.prepare(`UPDATE Exercici SET PR=${maxMarcaSql(col)} WHERE UserId=? AND ExerciciId=? RETURNING PR`).bind(userId, exerciciId, userId, exerciciId),
      db.prepare('UPDATE Series SET PR=0 WHERE UserId=? AND ExerciciId=?').bind(userId, exerciciId),
      db.prepare(`UPDATE Series SET PR=1 WHERE UserId=? AND ExerciciId=? AND ${col}>0 AND ${col}=${maxMarcaSql(col)} RETURNING SerieId`).bind(userId, exerciciId, userId, exerciciId),
    ]);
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
    const updateCarga = c.env.DB.prepare('UPDATE Entreno SET CargaTotal=(SELECT COALESCE(SUM(Carga), 0) From Series WHERE EntrenoId=?) WHERE UserId=? AND EntrenoId=?  RETURNING *').bind(entrenoId, userId, entrenoId).run()

    return updateCarga

  } catch (error) {
    throw new HTTPException(500, { message: 'error sql query' })
  }


}

// Datos crudos para el análisis del coach (ver coachAnalysis.ts)
async function getCoachData(userId: number, currentEntrenoId: number, c: DbCtx) {
  // Últimos 40 entrenos (excluyendo el actual, que va aparte); limitamos por entreno, no por filas
  const historyStmt = c.env.DB.prepare(`
    SELECT E.EntrenoId, E.Nom, E.Data, S.ExerciciId, Ex.Nom AS NomExercici, S.Kg, S.Reps, Ex.Unitat, Ex.UsaPes
    FROM Entreno E
    JOIN Series S ON E.EntrenoId = S.EntrenoId AND S.UserId = E.UserId
    LEFT JOIN Exercici Ex ON S.ExerciciId = Ex.ExerciciId
    WHERE E.EntrenoId IN (
      SELECT EntrenoId FROM Entreno WHERE UserId = ? AND EntrenoId != ? ORDER BY Data DESC LIMIT 40
    )
    ORDER BY E.Data DESC, S.Orden ASC, S.SerieId ASC
  `).bind(userId, currentEntrenoId);
  const exercisesStmt = c.env.DB.prepare(
    COACH_EXERCISES_SQL
  ).bind(userId);
  const groupsStmt = c.env.DB.prepare('SELECT GrupMuscularId, Nom FROM GrupMuscular');

  const [history, exercises, groups] = await c.env.DB.batch([historyStmt, exercisesStmt, groupsStmt]);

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
