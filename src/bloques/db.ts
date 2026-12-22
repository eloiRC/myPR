// Acceso a D1 de los bloques (TrainingBlock, BlockProposal y las columnas Entreno.Block*). Todo filtrado por UserId.
// Si las migraciones 0020/0021 no están aplicadas, `cargarBloque` responde disponible: false en lugar de fallar.
import { medidaDe } from '../medidas';
import { SERIE_VALIDA_SQL, type FilaSerie } from '../coachResumen';
import { numeroDia, diaLocal } from '../resumen';
import { buildSessions, type HistoryRow } from '../coachAnalysis';
import type { Exposicion } from '../progresion';
import {
  MAX_PROPUESTAS_DIA, sumaDias,
  type BloqueMeta, type ContextoPlan, type EjercicioCat, type ObjetivoBloque, type PlanJson, type PropuestaGuardada,
} from './plan';
import type { AjusteEntreno, EntrenoBloque, FilaBloque } from './estado';

const DIA = 86400;
/** Una propuesta pendiente caduca a los 7 días */
export const CADUCIDAD_PROPUESTA_S = 7 * DIA;
/** Un bloque terminado se marca completado cuando pasan 14 días de su fin */
export const DIAS_CIERRE_AUTOMATICO = 14;

export interface BloqueFila extends BloqueMeta {
  blockId: number;
  userId: number;
  estado: 'activo' | 'completado' | 'cancelado';
  plan: PlanJson;
  version: number;
  motivoCierre: string | null;
  createdAt: number;
  updatedAt: number;
  closedAt: number | null;
}
export interface PropuestaFila {
  proposalId: number;
  userId: number;
  blockId: number | null;
  tipo: 'crear' | 'cambiar' | 'cerrar';
  baseVersion: number | null;
  propuesta: PropuestaGuardada | null;
  resumen: string;
  motivo: string | null;
  avisos: string[];
  estado: 'pendiente' | 'aplicada' | 'descartada' | 'superada' | 'caducada';
  jobId: string | null;
  resueltaPor: string | null;
  createdAt: number;
  resolvedAt: number | null;
}

/** Error de «no such table / column»: la migración 0020 o 0021 aún no está aplicada */
export const esErrorSinMigracion = (e: unknown) => /no such (table|column)|has no column named/i.test(String((e as any)?.message ?? e));

const parseJson = <T,>(raw: unknown, def: T): T => { try { return typeof raw === 'string' ? (JSON.parse(raw) as T) : def; } catch { return def; } };

export function filaABloque(r: any): BloqueFila {
  return {
    blockId: Number(r.BlockId), userId: Number(r.UserId), estado: r.Estado, nombre: r.Nombre, objetivo: r.Objetivo as ObjetivoBloque,
    fechaInicio: r.FechaInicio, fechaFin: r.FechaFin, diasSemana: Number(r.DiasSemana),
    fechaCompeticion: r.FechaCompeticion ?? null, categoriaCompeticion: r.CategoriaCompeticion ?? null,
    plan: JSON.parse(r.PlanJson) as PlanJson, version: Number(r.Version), motivoCierre: r.MotivoCierre ?? null,
    createdAt: Number(r.CreatedAt), updatedAt: Number(r.UpdatedAt), closedAt: r.ClosedAt == null ? null : Number(r.ClosedAt),
  };
}
export function filaAPropuesta(r: any): PropuestaFila {
  return {
    proposalId: Number(r.ProposalId), userId: Number(r.UserId), blockId: r.BlockId == null ? null : Number(r.BlockId), tipo: r.Tipo,
    baseVersion: r.BaseVersion == null ? null : Number(r.BaseVersion), propuesta: parseJson<PropuestaGuardada | null>(r.PlanJson, null),
    resumen: r.Resumen, motivo: r.Motivo ?? null, avisos: parseJson<string[]>(r.Avisos, []), estado: r.Estado, jobId: r.JobId ?? null,
    resueltaPor: r.ResueltaPor ?? null, createdAt: Number(r.CreatedAt), resolvedAt: r.ResolvedAt == null ? null : Number(r.ResolvedAt),
  };
}

export async function leerBloqueActivo(db: D1Database, userId: number): Promise<BloqueFila | null> {
  const r = await db.prepare(`SELECT * FROM TrainingBlock WHERE UserId = ? AND Estado = 'activo'`).bind(userId).first();
  return r ? filaABloque(r) : null;
}

export async function leerBloque(db: D1Database, userId: number, blockId: number): Promise<BloqueFila | null> {
  const r = await db.prepare('SELECT * FROM TrainingBlock WHERE UserId = ? AND BlockId = ?').bind(userId, blockId).first();
  return r ? filaABloque(r) : null;
}

export async function leerPropuesta(db: D1Database, userId: number, proposalId: number): Promise<PropuestaFila | null> {
  const r = await db.prepare('SELECT * FROM BlockProposal WHERE UserId = ? AND ProposalId = ?').bind(userId, proposalId).first();
  return r ? filaAPropuesta(r) : null;
}

export async function leerPropuestaPendiente(db: D1Database, userId: number): Promise<PropuestaFila | null> {
  const r = await db.prepare(`SELECT * FROM BlockProposal WHERE UserId = ? AND Estado = 'pendiente' AND (BlockId IS NULL OR EXISTS (SELECT 1 FROM TrainingBlock b WHERE b.BlockId = BlockProposal.BlockId AND b.UserId = BlockProposal.UserId AND b.Estado = 'activo')) ORDER BY CreatedAt DESC, ProposalId DESC LIMIT 1`).bind(userId).first();
  return r ? filaAPropuesta(r) : null;
}

/**
 * Lee el bloque activo y la propuesta pendiente del usuario, caducando lo que toque (propuestas de más de 7 días y bloques
 * terminados hace más de 14). `disponible: false` si las tablas aún no existen (migración 0020 sin aplicar).
 */
export async function cargarBloque(db: D1Database, userId: number, hoy: string, nowSec: number): Promise<{ disponible: boolean; bloque: BloqueFila | null; propuesta: PropuestaFila | null }> {
  try {
    // Primero se lee; solo se escribe (caducar o cerrar) cuando hay algo que limpiar: el chat de quien no tiene bloque no escribe nada
    let bloque = await leerBloqueActivo(db, userId);
    let propuesta = await leerPropuestaPendiente(db, userId);
    if (propuesta && propuesta.createdAt < nowSec - CADUCIDAD_PROPUESTA_S) {
      await db.prepare(`UPDATE BlockProposal SET Estado = 'caducada', ResolvedAt = ? WHERE UserId = ? AND Estado = 'pendiente' AND CreatedAt < ?`).bind(nowSec, userId, nowSec - CADUCIDAD_PROPUESTA_S).run();
      propuesta = null;
    }
    if (bloque && bloque.fechaFin < sumaDias(hoy, -DIAS_CIERRE_AUTOMATICO)) {
      await db.prepare(`UPDATE TrainingBlock SET Estado = 'completado', MotivoCierre = 'terminado', ClosedAt = ?, UpdatedAt = ? WHERE UserId = ? AND Estado = 'activo' AND FechaFin < ?`)
        .bind(nowSec, nowSec, userId, sumaDias(hoy, -DIAS_CIERRE_AUTOMATICO)).run();
      bloque = null;
    }
    return { disponible: true, bloque, propuesta };
  } catch (e) {
    if (esErrorSinMigracion(e)) return { disponible: false, bloque: null, propuesta: null };
    throw e;
  }
}

// ---------- Propuestas ----------

export interface NuevaPropuesta {
  userId: number;
  blockId: number | null;
  tipo: 'crear' | 'cambiar' | 'cerrar';
  baseVersion: number | null;
  propuesta: PropuestaGuardada | null;
  resumen: string;
  motivo: string | null;
  avisos: string[];
  jobId: string | null;
  nowSec: number;
}

/** Crea una propuesta pendiente: supera la anterior en el mismo lote y aplica el tope diario de propuestas */
export async function crearPropuesta(db: D1Database, p: NuevaPropuesta): Promise<{ ok: true; proposalId: number } | { ok: false; error: string }> {
  const n = await db.prepare('SELECT COUNT(*) AS n FROM BlockProposal WHERE UserId = ? AND CreatedAt > ?').bind(p.userId, p.nowSec - DIA).first<{ n: number }>();
  if (Number(n?.n ?? 0) >= MAX_PROPUESTAS_DIA) return { ok: false, error: `Has llegado al máximo de ${MAX_PROPUESTAS_DIA} propuestas en 24 horas. Inténtalo más tarde.` };
  const [, ins] = await db.batch([
    db.prepare(`UPDATE BlockProposal SET Estado = 'superada', ResolvedAt = ? WHERE UserId = ? AND Estado = 'pendiente'`).bind(p.nowSec, p.userId),
    db.prepare(`INSERT INTO BlockProposal (UserId, BlockId, Tipo, BaseVersion, PlanJson, Resumen, Motivo, Avisos, Estado, JobId, CreatedAt) VALUES (?,?,?,?,?,?,?,?, 'pendiente', ?, ?) RETURNING ProposalId`)
      .bind(p.userId, p.blockId, p.tipo, p.baseVersion, p.propuesta ? JSON.stringify(p.propuesta) : null, p.resumen, p.motivo, JSON.stringify(p.avisos), p.jobId, p.nowSec),
  ]);
  const id = Number((ins.results?.[0] as any)?.ProposalId ?? 0);
  if (!id) return { ok: false, error: 'No se pudo guardar la propuesta.' };
  return { ok: true, proposalId: id };
}

export type ResultadoConfirmar =
  | { ok: true; aplicada: true; yaAplicada: boolean; tipo: PropuestaFila['tipo']; resumen: string }
  | { ok: false; status: 404 | 409; error: string };

/**
 * Aplica una propuesta pendiente. `via` es 'boton' (el usuario tocó la tarjeta) o el job del chat que llama a
 * confirm_block_proposal: en ese caso se rechaza si la propuesta nació en ese mismo job (el usuario aún no la ha visto).
 * Idempotente: aplicar de nuevo una propuesta ya aplicada devuelve el estado sin error.
 */
export async function confirmarPropuesta(db: D1Database, a: { userId: number; proposalId: number; via: 'boton' | { jobId: string }; nowSec: number }): Promise<ResultadoConfirmar> {
  const { userId, proposalId, nowSec } = a;
  const p = await leerPropuesta(db, userId, proposalId);
  if (!p) return { ok: false, status: 404, error: `No existe la propuesta ${proposalId}.` };
  if (p.estado === 'aplicada') return { ok: true, aplicada: true, yaAplicada: true, tipo: p.tipo, resumen: p.resumen };
  if (p.estado !== 'pendiente') return { ok: false, status: 409, error: `La propuesta ${proposalId} ya no está pendiente (${p.estado}). Si hace falta, vuelve a proponerla.` };
  if (a.via !== 'boton' && p.jobId && p.jobId === a.via.jobId) {
    return { ok: false, status: 409, error: `La propuesta ${proposalId} se creó en esta misma respuesta: el usuario todavía no la ha visto. Pide confirmación con suggest_replies.` };
  }
  if (nowSec - p.createdAt > CADUCIDAD_PROPUESTA_S) {
    await db.prepare(`UPDATE BlockProposal SET Estado = 'caducada', ResolvedAt = ? WHERE ProposalId = ? AND UserId = ? AND Estado = 'pendiente'`).bind(nowSec, proposalId, userId).run();
    return { ok: false, status: 409, error: `La propuesta ${proposalId} ha caducado (más de 7 días): vuelve a proponerla.` };
  }
  const resueltaPor = a.via === 'boton' ? 'boton' : 'chat';
  const pendiente = `EXISTS (SELECT 1 FROM BlockProposal WHERE ProposalId = ? AND UserId = ? AND Estado = 'pendiente')`;
  const marca = db.prepare(`UPDATE BlockProposal SET Estado = 'aplicada', ResueltaPor = ?, ResolvedAt = ? WHERE ProposalId = ? AND UserId = ? AND Estado = 'pendiente'`).bind(resueltaPor, nowSec, proposalId, userId);

  // Marca aplicada solo si además se cumple la condición (el bloque pasó a la versión esperada)
  const marcaSi = (cond: string, ...args: unknown[]) => db.prepare(`UPDATE BlockProposal SET Estado = 'aplicada', ResueltaPor = ?, ResolvedAt = ? WHERE ProposalId = ? AND UserId = ? AND Estado = 'pendiente' AND ${cond}`).bind(resueltaPor, nowSec, proposalId, userId, ...args);

  if (p.tipo === 'crear') {
    if (!p.propuesta) return { ok: false, status: 409, error: 'La propuesta no tiene plan: vuelve a proponerla.' };
    const { meta, plan } = p.propuesta;
    const finAnterior = sumaDias(meta.fechaInicio, -1);
    await db.batch([
      // El bloque activo anterior se cierra (su fin no pasa del domingo anterior al inicio del nuevo)
      db.prepare(`UPDATE TrainingBlock SET Estado = 'completado', MotivoCierre = 'sustituido', ClosedAt = ?, UpdatedAt = ?, FechaFin = CASE WHEN FechaFin > ? THEN (CASE WHEN ? < FechaInicio THEN FechaInicio ELSE ? END) ELSE FechaFin END WHERE UserId = ? AND Estado = 'activo' AND ${pendiente}`)
        .bind(nowSec, nowSec, finAnterior, finAnterior, finAnterior, userId, proposalId, userId),
      db.prepare(`INSERT INTO TrainingBlock (UserId, Estado, Nombre, Objetivo, FechaInicio, FechaFin, DiasSemana, FechaCompeticion, CategoriaCompeticion, PlanJson, Version, CreatedAt, UpdatedAt)
        SELECT ?, 'activo', ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ? WHERE ${pendiente}`)
        .bind(userId, meta.nombre, meta.objetivo, meta.fechaInicio, meta.fechaFin, meta.diasSemana, meta.fechaCompeticion, meta.categoriaCompeticion, JSON.stringify(plan), nowSec, nowSec, proposalId, userId),
      marca,
    ]);
  } else {
    const bloque = p.blockId == null ? null : await leerBloque(db, userId, p.blockId);
    if (!bloque || bloque.estado !== 'activo' || bloque.version !== p.baseVersion) {
      return { ok: false, status: 409, error: 'El bloque cambió desde la propuesta; vuelve a proponer el cambio.' };
    }
    if (p.tipo === 'cerrar') {
      // La propuesta solo se marca aplicada si el bloque realmente pasó a la versión siguiente
      await db.batch([
        db.prepare(`UPDATE TrainingBlock SET Estado = 'completado', MotivoCierre = 'cerrado', ClosedAt = ?, UpdatedAt = ?, Version = Version + 1 WHERE BlockId = ? AND UserId = ? AND Version = ? AND Estado = 'activo' AND ${pendiente}`)
          .bind(nowSec, nowSec, bloque.blockId, userId, bloque.version, proposalId, userId),
        marcaSi(`EXISTS (SELECT 1 FROM TrainingBlock WHERE BlockId = ? AND UserId = ? AND Version = ? AND Estado = 'completado')`, bloque.blockId, userId, bloque.version + 1),
      ]);
    } else {
      if (!p.propuesta) return { ok: false, status: 409, error: 'La propuesta no tiene plan: vuelve a proponerla.' };
      const { meta, plan } = p.propuesta;
      await db.batch([
        db.prepare(`UPDATE TrainingBlock SET Nombre = ?, FechaFin = ?, DiasSemana = ?, FechaCompeticion = ?, CategoriaCompeticion = ?, PlanJson = ?, Version = Version + 1, UpdatedAt = ? WHERE BlockId = ? AND UserId = ? AND Version = ? AND Estado = 'activo' AND ${pendiente}`)
          .bind(meta.nombre, meta.fechaFin, meta.diasSemana, meta.fechaCompeticion, meta.categoriaCompeticion, JSON.stringify(plan), nowSec, bloque.blockId, userId, bloque.version, proposalId, userId),
        marcaSi(`EXISTS (SELECT 1 FROM TrainingBlock WHERE BlockId = ? AND UserId = ? AND Version = ?)`, bloque.blockId, userId, bloque.version + 1),
      ]);
    }
  }
  const despues = await leerPropuesta(db, userId, proposalId);
  if (despues?.estado !== 'aplicada') return { ok: false, status: 409, error: p.tipo === 'crear' ? `No se pudo aplicar la propuesta ${proposalId}: ya no está pendiente.` : 'El bloque cambió desde la propuesta; vuelve a proponer el cambio.' };
  return { ok: true, aplicada: true, yaAplicada: false, tipo: p.tipo, resumen: p.resumen };
}

export type ResultadoDescartar = { ok: true; estado: PropuestaFila['estado']; descartada: boolean } | { ok: false; status: 404; error: string };

/** Descarta una propuesta pendiente. Idempotente: si ya estaba resuelta devuelve su estado sin cambiarla. */
export async function descartarPropuesta(db: D1Database, a: { userId: number; proposalId: number; nowSec: number }): Promise<ResultadoDescartar> {
  const p = await leerPropuesta(db, a.userId, a.proposalId);
  if (!p) return { ok: false, status: 404, error: `No existe la propuesta ${a.proposalId}.` };
  if (p.estado !== 'pendiente') return { ok: true, estado: p.estado, descartada: p.estado === 'descartada' };
  await db.prepare(`UPDATE BlockProposal SET Estado = 'descartada', ResueltaPor = 'boton', ResolvedAt = ? WHERE ProposalId = ? AND UserId = ? AND Estado = 'pendiente'`).bind(a.nowSec, a.proposalId, a.userId).run();
  return { ok: true, estado: 'descartada', descartada: true };
}

export type ResultadoGestion = { ok: true } | { ok: false; status: 404 | 409; error: string };

const BLOQUE_CAMBIADO = 'El plan ha cambiado mientras tanto. Míralo de nuevo y repite la acción.';

/** Descarta los cambios pendientes de un bloque que deja de estar activo (una propuesta de bloque nuevo se conserva). Se ejecuta tras cancelarlo */
const descartarCambiosDe = (db: D1Database, userId: number, blockId: number, nowSec: number) =>
  db.prepare(`UPDATE BlockProposal SET Estado = 'descartada', ResueltaPor = 'boton', ResolvedAt = ? WHERE UserId = ? AND BlockId = ? AND Estado = 'pendiente' AND EXISTS (SELECT 1 FROM TrainingBlock WHERE BlockId = ? AND UserId = ? AND Estado = 'cancelado')`)
    .bind(nowSec, userId, blockId, blockId, userId);

/** Quita el bloque activo (queda como 'cancelado'; los entrenos y sus series no se tocan). Idempotente si ya estaba cancelado. */
export async function borrarBloque(db: D1Database, a: { userId: number; blockId: number; nowSec: number }): Promise<ResultadoGestion> {
  const { userId, blockId, nowSec } = a;
  const b = await leerBloque(db, userId, blockId);
  if (!b) return { ok: false, status: 404, error: 'No se encuentra ese plan.' };
  if (b.estado === 'cancelado' && b.motivoCierre === 'borrado') return { ok: true };
  if (b.estado !== 'activo') return { ok: false, status: 409, error: BLOQUE_CAMBIADO };
  // Version no sube: forma parte de la firma de los resúmenes guardados y los marcaría como desactualizados sin motivo
  await db.batch([
    db.prepare(`UPDATE TrainingBlock SET Estado = 'cancelado', MotivoCierre = 'borrado', ClosedAt = ?, UpdatedAt = ? WHERE BlockId = ? AND UserId = ? AND Estado = 'activo'`).bind(nowSec, nowSec, blockId, userId),
    descartarCambiosDe(db, userId, blockId, nowSec),
  ]);
  const d = await leerBloque(db, userId, blockId);
  return d?.estado === 'cancelado' && d.motivoCierre === 'borrado' ? { ok: true } : { ok: false, status: 409, error: BLOQUE_CAMBIADO };
}

/** Cambios aplicados del bloque (historial para la pantalla Plan y get_block) */
export async function historialCambios(db: D1Database, userId: number, blockId: number, limite = 10): Promise<{ proposalId: number; fecha: number; tipo: string; resumen: string; motivo: string | null }[]> {
  const { results } = await db.prepare(`SELECT ProposalId, ResolvedAt, Tipo, Resumen, Motivo FROM BlockProposal WHERE UserId = ? AND Estado = 'aplicada' AND (BlockId = ? OR (Tipo = 'crear' AND ResolvedAt >= (SELECT CreatedAt FROM TrainingBlock WHERE BlockId = ? AND UserId = ?))) ORDER BY ResolvedAt DESC, ProposalId DESC LIMIT ?`)
    .bind(userId, blockId, blockId, userId, limite).all<any>();
  return (results ?? []).map(r => ({ proposalId: Number(r.ProposalId), fecha: Number(r.ResolvedAt), tipo: r.Tipo, resumen: r.Resumen, motivo: r.Motivo ?? null }));
}

// ---------- Entreno ----------

/** Enlaza el entreno con su bloque y guarda el ajuste del día (idempotente: sobrescribe) */
export async function marcarSesion(db: D1Database, a: { userId: number; entrenoId: number; blockId: number; semana: number; sesion: string; ajuste: AjusteEntreno | null }): Promise<boolean> {
  const res = await db.prepare('UPDATE Entreno SET BlockId = ?, BlockSemana = ?, BlockSesion = ?, BlockAjuste = ? WHERE EntrenoId = ? AND UserId = ?')
    .bind(a.blockId, a.semana, a.sesion, a.ajuste ? JSON.stringify(a.ajuste) : null, a.entrenoId, a.userId).run();
  return (res.meta.changes ?? 0) > 0;
}

// ---------- Datos para calcular el estado ----------

const inicioDelDia = (dia: string, tzOffsetMin: number) => numeroDia(dia) * DIA - tzOffsetMin * 60;

const GRUPOS_COLS = 'X.GrupMuscular1 AS g1, X.GrupMuscular2 AS g2, X.GrupMuscular3 AS g3, X.GrupMuscular4 AS g4, X.GrupMuscular5 AS g5';
const gruposDe = (r: any): number[] => [r.g1, r.g2, r.g3, r.g4, r.g5].map(Number).filter(n => n > 0);

/**
 * Series válidas y entrenos desde `desdeDia` (día local) hasta ahora, y el último entreno de todo el historial.
 * `excluirEntrenoId`: el entreno abierto del chat (lo que ya añadió el coach hoy no cuenta como hecho).
 * Rir, PlanKg/PlanReps y las columnas Block* se leen si existen (migraciones 0019 y 0021).
 */
export async function cargarDatosEstado(db: D1Database, userId: number, o: { desdeDia: string; tzOffsetMin: number; excluirEntrenoId?: number | null }): Promise<{ filas: FilaBloque[]; entrenos: EntrenoBloque[]; ultimoEntreno: number | null }> {
  const desde = inicioDelDia(o.desdeDia, o.tzOffsetMin);
  // Hoy una serie solo cuenta si está marcada hecha: un entreno recién preparado (sin nada marcado) no es «ya entrenado hoy»
  const inicioHoy = inicioDelDia(diaLocal(Math.floor(Date.now() / 1000), o.tzOffsetMin), o.tzOffsetMin);
  const soloHechasHoy = `(E.Data < ${inicioHoy} OR S.Completada = 1)`;
  const excl = o.excluirEntrenoId ? ' AND E.EntrenoId != ?' : '';
  const args = (...x: unknown[]) => [...x, ...(o.excluirEntrenoId ? [o.excluirEntrenoId] : [])];
  const consultaFilas = (extra: string) => `SELECT S.EntrenoId AS entrenoId, E.Data AS data, S.ExerciciId AS ejercicioId, X.Nom AS nombre, S.Kg AS kg, S.Reps AS reps, COALESCE(S.Carga, 0) AS carga,
      X.Unitat AS unitat, X.UsaPes AS usaPes, X.Archivat AS archivat, ${GRUPOS_COLS}${extra}
    FROM Series S JOIN Entreno E ON E.UserId = S.UserId AND E.EntrenoId = S.EntrenoId
      LEFT JOIN Exercici X ON X.ExerciciId = S.ExerciciId AND X.UserId = S.UserId
    WHERE S.UserId = ? AND E.Data >= ?${excl} AND ${SERIE_VALIDA_SQL} AND ${soloHechasHoy}
    ORDER BY E.Data, E.EntrenoId, COALESCE(S.Orden, S.SerieId), S.SerieId`;
  let rows: any[];
  try {
    rows = ((await db.prepare(consultaFilas(', S.Rir AS rir, S.PlanKg AS planKg, S.PlanReps AS planReps')).bind(...args(userId, desde)).all()).results ?? []) as any[];
  } catch (e) {
    if (!esErrorSinMigracion(e)) throw e;
    try { rows = ((await db.prepare(consultaFilas(', S.Rir AS rir')).bind(...args(userId, desde)).all()).results ?? []) as any[]; }
    catch (e2) { if (!esErrorSinMigracion(e2)) throw e2; rows = ((await db.prepare(consultaFilas('')).bind(...args(userId, desde)).all()).results ?? []) as any[]; }
  }
  const filas: FilaBloque[] = rows.map(r => {
    const m = medidaDe({ Unitat: r.unitat, UsaPes: r.usaPes });
    return {
      entrenoId: Number(r.entrenoId), data: Number(r.data), ejercicioId: Number(r.ejercicioId), nombre: String(r.nombre ?? `Ejercicio ${r.ejercicioId}`),
      kg: Number(r.kg) || 0, reps: Number(r.reps) || 0, carga: Number(r.carga) || 0, unitat: m.unitat, usaPes: m.usaPes, grupos: gruposDe(r), archivado: Number(r.archivat) === 1,
      rir: r.rir == null ? null : Number(r.rir), planKg: r.planKg == null ? null : Number(r.planKg), planReps: r.planReps == null ? null : Number(r.planReps),
    };
  });

  const consultaEntrenos = (cols: string) => `SELECT E.EntrenoId AS id, E.Data AS data, E.Puntuacio AS puntuacion${cols} FROM Entreno E WHERE E.UserId = ? AND E.Data >= ?${excl}`;
  let ents: any[];
  try { ents = ((await db.prepare(consultaEntrenos(', E.BlockId AS blockId, E.BlockSemana AS blockSemana, E.BlockSesion AS blockSesion, E.BlockAjuste AS blockAjuste')).bind(...args(userId, desde)).all()).results ?? []) as any[]; }
  catch (e) { if (!esErrorSinMigracion(e)) throw e; ents = ((await db.prepare(consultaEntrenos('')).bind(...args(userId, desde)).all()).results ?? []) as any[]; }
  const entrenos: EntrenoBloque[] = ents.map(r => ({
    entrenoId: Number(r.id), data: Number(r.data), puntuacion: r.puntuacion == null ? null : Number(r.puntuacion),
    blockId: r.blockId == null ? null : Number(r.blockId), blockSemana: r.blockSemana == null ? null : Number(r.blockSemana), blockSesion: r.blockSesion ?? null,
    ajuste: parseJson<AjusteEntreno | null>(r.blockAjuste, null),
  }));

  const ult = await db.prepare(`SELECT MAX(E.Data) AS d FROM Entreno E WHERE E.UserId = ?${excl} AND EXISTS (SELECT 1 FROM Series S WHERE S.UserId = E.UserId AND S.EntrenoId = E.EntrenoId)`).bind(...args(userId)).first<{ d: number | null }>();
  return { filas, entrenos, ultimoEntreno: ult?.d ? Number(ult.d) : null };
}

/**
 * Sesiones recientes (la más reciente primero) de ejercicios concretos, con las series de trabajo (sin aproximación) y su RIR.
 * Sirve para calcular el objetivo de hoy de cada eje. Excluye el entreno abierto.
 */
export async function cargarExposiciones(db: D1Database, userId: number, ejercicioIds: number[], ahoraSeg: number, excluirEntrenoId?: number | null, dias = 120): Promise<Map<number, Exposicion[]>> {
  const out = new Map<number, Exposicion[]>();
  const ids = [...new Set(ejercicioIds)];
  if (!ids.length) return out;
  const q = (conRir: boolean) => `SELECT E.EntrenoId, E.Nom, E.Data, S.ExerciciId, Ex.Nom AS NomExercici, S.Kg, S.Reps, Ex.Unitat, Ex.UsaPes${conRir ? ', S.Rir' : ''}
    FROM Series S JOIN Entreno E ON E.UserId = S.UserId AND E.EntrenoId = S.EntrenoId LEFT JOIN Exercici Ex ON Ex.ExerciciId = S.ExerciciId AND Ex.UserId = S.UserId
    WHERE S.UserId = ? AND E.Data >= ? AND S.ExerciciId IN (${ids.map(() => '?').join(',')})${excluirEntrenoId ? ' AND E.EntrenoId != ?' : ''} AND ${SERIE_VALIDA_SQL}
    ORDER BY E.Data DESC, E.EntrenoId DESC, COALESCE(S.Orden, S.SerieId), S.SerieId`;
  const bind = [userId, ahoraSeg - dias * DIA, ...ids, ...(excluirEntrenoId ? [excluirEntrenoId] : [])];
  let rows: any[];
  try { rows = ((await db.prepare(q(true)).bind(...bind).all()).results ?? []) as any[]; }
  catch (e) { if (!esErrorSinMigracion(e)) throw e; rows = ((await db.prepare(q(false)).bind(...bind).all()).results ?? []) as any[]; }
  const sesiones = buildSessions(rows as HistoryRow[]);
  for (const s of sesiones) {
    for (const [id, sets] of s.exercises) {
      const l = out.get(id) ?? [];
      l.push({ fecha: s.data, sets: sets.map(x => ({ kg: x.kg, reps: x.reps, rir: x.rir })) });
      out.set(id, l);
    }
  }
  return out;
}

/** Contexto de validación de propuestas: catálogo, grupos, medias de las últimas 4 semanas y ejercicios recientes */
export async function cargarContextoPlan(db: D1Database, userId: number, hoy: string, nowSec: number): Promise<ContextoPlan> {
  const [ex, gr, med, rec, hist] = await Promise.all([
    db.prepare('SELECT ExerciciId, Nom, Unitat, UsaPes, Archivat, GrupMuscular1, GrupMuscular2, GrupMuscular3, GrupMuscular4, GrupMuscular5 FROM Exercici WHERE UserId = ?').bind(userId).all<any>(),
    db.prepare('SELECT GrupMuscularId, Nom FROM GrupMuscular').all<any>(),
    db.prepare(`SELECT S.ExerciciId AS id, COUNT(*) AS n FROM Series S JOIN Entreno E ON E.UserId = S.UserId AND E.EntrenoId = S.EntrenoId
      WHERE S.UserId = ? AND E.Data >= ? AND ${SERIE_VALIDA_SQL} GROUP BY S.ExerciciId`).bind(userId, nowSec - 28 * DIA).all<any>(),
    db.prepare(`SELECT S.ExerciciId AS id, MAX(E.Data) AS ult FROM Series S JOIN Entreno E ON E.UserId = S.UserId AND E.EntrenoId = S.EntrenoId
      WHERE S.UserId = ? AND ${SERIE_VALIDA_SQL} GROUP BY S.ExerciciId ORDER BY ult DESC LIMIT 40`).bind(userId).all<any>(),
    db.prepare(`SELECT COUNT(*) AS n FROM Entreno E WHERE E.UserId = ? AND EXISTS (SELECT 1 FROM Series S WHERE S.UserId = E.UserId AND S.EntrenoId = E.EntrenoId)`).bind(userId).first<{ n: number }>(),
  ]);
  const catalogo = new Map<number, EjercicioCat>();
  for (const r of (ex.results ?? []) as any[]) {
    const m = medidaDe({ Unitat: r.Unitat, UsaPes: r.UsaPes });
    catalogo.set(Number(r.ExerciciId), { id: Number(r.ExerciciId), nombre: String(r.Nom), unitat: m.unitat, usaPes: m.usaPes, archivado: Number(r.Archivat) === 1, grupos: [r.GrupMuscular1, r.GrupMuscular2, r.GrupMuscular3, r.GrupMuscular4, r.GrupMuscular5].map(Number).filter(n => n > 0) });
  }
  const grupos = new Map<number, string>(((gr.results ?? []) as any[]).map(r => [Number(r.GrupMuscularId), String(r.Nom)]));
  const medias = new Map<number, number>();
  for (const r of (med.results ?? []) as any[]) for (const g of catalogo.get(Number(r.id))?.grupos ?? []) medias.set(g, (medias.get(g) ?? 0) + Number(r.n) / 4);
  const recientes = ((rec.results ?? []) as any[]).map(r => catalogo.get(Number(r.id))).filter((c): c is EjercicioCat => !!c);
  return { hoy, catalogo, grupos, medias, recientes, sinHistorial: Number(hist?.n ?? 0) === 0 };
}

export type { FilaSerie };
