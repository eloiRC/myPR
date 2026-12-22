// Relaciones de Comparar: estados, límites y AUTORIZACIÓN (docs/DISENO-estadisticas-comparar.md §4.2, §5.6, §5.7).
// Toda consulta usa sentencias preparadas y el UserId del token. El UserId de la otra persona solo sale de `relacionDe`
// y nunca se devuelve por la API.
import { LOGIN_MAX_INTENTOS, LOGIN_VENTANA_SEGUNDOS } from '../sesion';
import { codigoBienFormado, formatearCodigo, generarCodigo, hashCodigo, igualesConstante, normalizarCodigo } from './codigo';

export const CADUCIDAD_INVITACION_SEG = 72 * 3600;
export const CADUCIDAD_CONFIRMACION_SEG = 7 * 86400;
export const MAX_CODIGOS_ABIERTOS = 3;
export const MAX_RELACIONES_ACTIVAS = 10;
export const MAX_CODIGOS_AL_DIA = 10;
/** Los contadores diarios viven en LoginIntentos con una ventana muy alta para no chocar con la limpieza de los de login. */
const BASE_VENTANA_DIA = 1_000_000_000;

export const MENSAJE_CODIGO_INVALIDO = 'Ese código no vale o ha caducado. Pide uno nuevo';
export const MENSAJE_NO_ENCONTRADO = 'No encontrado';

export class ErrorComparar extends Error {
  constructor(readonly status: 400 | 403 | 404 | 409 | 429 | 503, mensaje: string, readonly extra: Record<string, unknown> = {}, readonly cabeceras: Record<string, string> = {}) {
    super(mensaje);
  }
}
export const noEncontrado = () => new ErrorComparar(404, MENSAJE_NO_ENCONTRADO);

/** ¿El error de D1 es «falta la tabla de Comparar» (migración 0024 sin aplicar)? */
export const faltaTabla = (e: unknown) => /no such table:?\s*Compara/i.test(String((e as any)?.message ?? e));
const esUnique = (e: unknown) => /UNIQUE|constraint/i.test(String((e as any)?.message ?? e));

export type Rol = 'invita' | 'acepta';
export type EstadoRelacion = 'invitada' | 'por_confirmar' | 'activa';

export interface Relacion {
  id: string;
  rol: Rol;
  estado: EstadoRelacion;
  /** UserId de la otra persona (null mientras la invitación no se ha aceptado). SOLO uso interno. */
  otroUserId: number | null;
  misMarcas: boolean;
  otrasMarcas: boolean;
  caducaEn: number | null;
}

const COLUMNAS = 'RelacionId, UserInvita, UserAcepta, Estado, MarcasInvita, MarcasAcepta, CaducaEn';
const vigente = '(CaducaEn IS NULL OR CaducaEn > ?)';

function mapear(f: any, userId: number): Relacion {
  const invita = Number(f.UserInvita) === userId;
  return {
    id: String(f.RelacionId),
    rol: invita ? 'invita' : 'acepta',
    estado: f.Estado as EstadoRelacion,
    otroUserId: invita ? (f.UserAcepta == null ? null : Number(f.UserAcepta)) : Number(f.UserInvita),
    misMarcas: Number(invita ? f.MarcasInvita : f.MarcasAcepta) !== 0,
    otrasMarcas: Number(invita ? f.MarcasAcepta : f.MarcasInvita) !== 0,
    caducaEn: f.CaducaEn == null ? null : Number(f.CaducaEn),
  };
}

/**
 * ÚNICA función de autorización: la relación `id` si el usuario es una de sus dos partes y no ha caducado
 * (y, con `soloActiva`, solo si está activa). Inexistente, caducada, ajena y no activa dan el mismo `null`.
 */
export async function relacionDe(db: any, id: string, userId: number, opts: { soloActiva?: boolean; ahora: number }): Promise<Relacion | null> {
  const f = await db.prepare(
    `SELECT ${COLUMNAS} FROM ComparaRelacion WHERE RelacionId = ? AND (UserInvita = ? OR UserAcepta = ?) AND ${vigente}${opts.soloActiva ? " AND Estado = 'activa'" : ''}`,
  ).bind(id, userId, userId, opts.ahora).first();
  return f ? mapear(f, userId) : null;
}

/** Apodo de una persona (interno: el llamador ya ha autorizado la relación). */
export async function apodoDe(db: any, userId: number): Promise<string | null> {
  const f = await db.prepare('SELECT Apodo FROM ComparaPerfil WHERE UserId = ?').bind(userId).first();
  return f ? String(f.Apodo) : null;
}

export async function guardarPerfil(db: any, userId: number, apodo: string, ahora: number): Promise<void> {
  await db.prepare(
    'INSERT INTO ComparaPerfil (UserId, Apodo, ActualizadoEn) VALUES (?, ?, ?) ON CONFLICT(UserId) DO UPDATE SET Apodo = excluded.Apodo, ActualizadoEn = excluded.ActualizadoEn',
  ).bind(userId, apodo, ahora).run();
}

/** Borra las filas caducadas de esta persona (invitaciones sin aceptar y aceptaciones sin confirmar). */
async function purgar(db: any, userId: number, ahora: number) {
  await db.prepare('DELETE FROM ComparaRelacion WHERE CaducaEn IS NOT NULL AND CaducaEn <= ? AND (UserInvita = ? OR UserAcepta = ?)').bind(ahora, userId, userId).run();
}

export async function estadoDe(db: any, userId: number, ahora: number) {
  await purgar(db, userId, ahora);
  const { results } = await db.prepare(
    `SELECT r.RelacionId, r.UserInvita, r.UserAcepta, r.Estado, r.MarcasInvita, r.MarcasAcepta, r.CaducaEn, p.Apodo AS ApodoOtro
     FROM ComparaRelacion r
     LEFT JOIN ComparaPerfil p ON p.UserId = CASE WHEN r.UserInvita = ?1 THEN r.UserAcepta ELSE r.UserInvita END
     WHERE (r.UserInvita = ?1 OR r.UserAcepta = ?1) AND (r.CaducaEn IS NULL OR r.CaducaEn > ?2)
     ORDER BY r.CreadaEn DESC, r.RelacionId`,
  ).bind(userId, ahora).all();
  return {
    v: 1,
    apodo: await apodoDe(db, userId),
    relaciones: (results ?? []).map((f: any) => {
      const r = mapear(f, userId);
      return {
        id: r.id, estado: r.estado, rol: r.rol,
        apodo: r.estado === 'invitada' ? null : (f.ApodoOtro == null ? null : String(f.ApodoOtro)),
        misMarcas: r.misMarcas,
        marcasActivas: r.estado !== 'invitada' && r.misMarcas && r.otrasMarcas,
        caducaEn: r.caducaEn,
      };
    }),
  };
}

// ---- Límites de uso (contadores atómicos en LoginIntentos; sin lectura-y-luego-escritura) ----

const claveIntentos = (userId: number) => `cmp:${userId}`;
const ventanaIntentos = (ahora: number) => Math.floor(ahora / LOGIN_VENTANA_SEGUNDOS);

/** Reserva con un solo UPSERT condicional; `false` si el contador ya está en el tope (no cambia nada). */
async function reservar(db: any, clave: string, ventana: number, tope: number): Promise<boolean> {
  const r = await db.prepare(
    'INSERT INTO LoginIntentos (Clave, Ventana, Cuenta) VALUES (?1, ?2, 1) ON CONFLICT(Clave, Ventana) DO UPDATE SET Cuenta = Cuenta + 1 WHERE Cuenta < ?3',
  ).bind(clave, ventana, tope).run();
  return Number(r.meta?.changes ?? 0) > 0;
}
const liberar = (db: any, clave: string, ventana: number) =>
  db.prepare('UPDATE LoginIntentos SET Cuenta = Cuenta - 1 WHERE Clave = ? AND Ventana = ? AND Cuenta > 0').bind(clave, ventana).run();

/**
 * Reserva UN intento de código ANTES de mirarlo (así una ráfaga no pasa del tope): al décimo primero, 429 con Retry-After.
 * El llamador debe marcar `fallo = true` si el código resulta inválido; en cualquier otro caso (acierto, código propio, límite
 * de relaciones) el intento se devuelve en `terminar()`: un acierto NO reinicia el contador, solo no cuenta como fallo.
 */
async function intentoDeCodigo(db: any, userId: number, ahora: number) {
  const clave = claveIntentos(userId);
  const v = ventanaIntentos(ahora);
  if (!(await reservar(db, clave, v, LOGIN_MAX_INTENTOS))) {
    const espera = (v + 1) * LOGIN_VENTANA_SEGUNDOS - ahora;
    throw new ErrorComparar(429, 'Demasiados intentos. Espera unos minutos antes de volver a probar.', { reintentarEnSeg: espera }, { 'Retry-After': String(espera) });
  }
  await db.prepare('DELETE FROM LoginIntentos WHERE Clave = ? AND Ventana < ?').bind(clave, v - 2).run();
  let fallo = false;
  return { fallar() { fallo = true; }, async terminar() { if (!fallo) await liberar(db, clave, v); } };
}

const DATOS_POR_VENTANA = 60;
/** Límite de uso razonable de /datos: 60 consultas cada 15 minutos por cuenta (cada una lee el historial de las dos). */
export async function exigirUsoDatos(db: any, userId: number, ahora: number) {
  const v = BASE_VENTANA_DIA + ventanaIntentos(ahora);
  const clave = `cmpd:${userId}`;
  if (!(await reservar(db, clave, v, DATOS_POR_VENTANA))) {
    const espera = (ventanaIntentos(ahora) + 1) * LOGIN_VENTANA_SEGUNDOS - ahora;
    throw new ErrorComparar(429, 'Demasiadas consultas seguidas. Espera unos minutos.', { reintentarEnSeg: espera, motivo: 'uso' }, { 'Retry-After': String(espera) });
  }
  await db.prepare('DELETE FROM LoginIntentos WHERE Clave = ? AND Ventana < ?').bind(clave, v).run();
}

// ---- Invitar ----

export async function crearInvitacion(db: any, userId: number, apodo: string, marcas: boolean, secreto: string | undefined, ahora: number) {
  await purgar(db, userId, ahora);
  await guardarPerfil(db, userId, apodo, ahora);
  const id = crypto.randomUUID();
  const caducaEn = ahora + CADUCIDAD_INVITACION_SEG;
  let codigo = '';
  let insertada = false;
  for (let intento = 0; intento < 4 && !insertada; intento++) {
    codigo = generarCodigo();
    const hash = await hashCodigo(codigo, secreto);
    try {
      // El tope de códigos abiertos se comprueba dentro del propio INSERT: dos peticiones simultáneas no lo superan
      const r = await db.prepare(
        `INSERT INTO ComparaRelacion (RelacionId, UserInvita, UserAcepta, CodigoHash, Estado, MarcasInvita, MarcasAcepta, CreadaEn, CaducaEn, ActivaDesde, MarcasCambioInvita)
         SELECT ?1, ?2, NULL, ?3, 'invitada', ?4, 1, ?5, ?6, NULL, ?8
         WHERE (SELECT COUNT(*) FROM ComparaRelacion WHERE UserInvita = ?2 AND Estado = 'invitada' AND CaducaEn > ?5) < ?7`,
      ).bind(id, userId, hash, marcas ? 1 : 0, ahora, caducaEn, MAX_CODIGOS_ABIERTOS, marcas ? null : ahora).run();
      if (!Number(r.meta?.changes ?? 0)) throw new ErrorComparar(409, `Ya tienes ${MAX_CODIGOS_ABIERTOS} códigos abiertos. Anula alguno para crear otro.`, { motivo: 'limite_abiertos' });
      insertada = true;
    } catch (e) {
      if (e instanceof ErrorComparar) throw e;
      if (!esUnique(e)) throw e; // colisión de hash (casi imposible): se genera otro código
    }
  }
  if (!insertada) throw new Error('no se pudo generar un código único');
  // Tope diario de códigos creados (contador atómico: la condición va en el propio UPSERT)
  const dia = Math.floor(ahora / 86400);
  const clave = `cmpc:${userId}`;
  const c = await db.prepare(
    'INSERT INTO LoginIntentos (Clave, Ventana, Cuenta) VALUES (?1, ?2, 1) ON CONFLICT(Clave, Ventana) DO UPDATE SET Cuenta = Cuenta + 1 WHERE Cuenta < ?3',
  ).bind(clave, BASE_VENTANA_DIA + dia, MAX_CODIGOS_AL_DIA).run();
  if (!Number(c.meta?.changes ?? 0)) {
    await db.prepare('DELETE FROM ComparaRelacion WHERE RelacionId = ? AND UserInvita = ?').bind(id, userId).run();
    throw new ErrorComparar(409, `Has creado ${MAX_CODIGOS_AL_DIA} códigos hoy. Prueba mañana.`, { motivo: 'limite_diario' });
  }
  await db.prepare('DELETE FROM LoginIntentos WHERE Clave = ? AND Ventana < ?').bind(clave, BASE_VENTANA_DIA + dia).run();
  return { id, codigo: formatearCodigo(codigo), caducaEn };
}

// ---- Ver y aceptar un código ----

const codigoInvalido = () => new ErrorComparar(404, MENSAJE_CODIGO_INVALIDO, { motivo: 'invalido' });
const codigoPropio = () => new ErrorComparar(409, 'Ese código es tuyo: envíaselo a la otra persona', { motivo: 'propio' });

async function buscarInvitacion(db: any, hash: string, ahora: number) {
  const f = await db.prepare(
    `SELECT r.UserInvita, r.CaducaEn, r.CodigoHash, p.Apodo FROM ComparaRelacion r LEFT JOIN ComparaPerfil p ON p.UserId = r.UserInvita
     WHERE r.CodigoHash = ? AND r.Estado = 'invitada' AND r.CaducaEn > ?`,
  ).bind(hash, ahora).first();
  // Defensa en profundidad: la fila encontrada debe tener exactamente ese hash (comparación en tiempo constante)
  return f && igualesConstante(String(f.CodigoHash), hash) ? f : null;
}

/** Datos públicos de un código (apodo de quien invita y caducidad); no cambia nada. Los fallos cuentan para el límite. */
export async function vistaCodigo(db: any, userId: number, codigo: string, secreto: string | undefined, ahora: number) {
  const intento = await intentoDeCodigo(db, userId, ahora);
  try {
    const norm = normalizarCodigo(codigo);
    const f = codigoBienFormado(norm) ? await buscarInvitacion(db, await hashCodigo(norm, secreto), ahora) : null;
    if (!f) { intento.fallar(); throw codigoInvalido(); }
    if (Number(f.UserInvita) === userId) throw codigoPropio();
    return { apodo: f.Apodo == null ? null : String(f.Apodo), caducaEn: Number(f.CaducaEn) };
  } finally { await intento.terminar(); }
}

export async function aceptarCodigo(db: any, userId: number, codigo: string, apodo: string, marcas: boolean, secreto: string | undefined, ahora: number) {
  const intento = await intentoDeCodigo(db, userId, ahora);
  try {
    const norm = normalizarCodigo(codigo);
    if (!codigoBienFormado(norm)) { intento.fallar(); throw codigoInvalido(); }
    const hash = await hashCodigo(norm, secreto);
    const f = await buscarInvitacion(db, hash, ahora);
    if (!f) { intento.fallar(); throw codigoInvalido(); }
    if (Number(f.UserInvita) === userId) throw codigoPropio();
    // Una fila caducada no debe bloquear la pareja ni contar para el tope
    await purgar(db, userId, ahora);
    const abiertas = await db.prepare(
      "SELECT COUNT(*) AS n FROM ComparaRelacion WHERE (UserInvita = ? OR UserAcepta = ?) AND Estado IN ('por_confirmar', 'activa') AND (CaducaEn IS NULL OR CaducaEn > ?)",
    ).bind(userId, userId, ahora).first();
    if (Number(abiertas?.n ?? 0) >= MAX_RELACIONES_ACTIVAS) throw new ErrorComparar(409, 'Has llegado al máximo de personas con las que comparar.', { motivo: 'limite_relaciones' });
    await guardarPerfil(db, userId, apodo, ahora);
    let filas: any[];
    try {
      // Atómico: solo una petición puede cambiar la fila (el código queda gastado en el mismo UPDATE)
      const r = await db.prepare(
        `UPDATE ComparaRelacion SET UserAcepta = ?1, MarcasAcepta = ?2, MarcasCambioAcepta = ?6, Estado = 'por_confirmar', CodigoHash = NULL, CaducaEn = ?3
         WHERE CodigoHash = ?4 AND Estado = 'invitada' AND CaducaEn > ?5 AND UserInvita <> ?1
         RETURNING RelacionId`,
      ).bind(userId, marcas ? 1 : 0, ahora + CADUCIDAD_CONFIRMACION_SEG, hash, ahora, marcas ? null : ahora).all();
      filas = r.results ?? [];
    } catch (e) {
      if (esUnique(e)) throw new ErrorComparar(409, 'Ya os estáis comparando', { motivo: 'pareja' }); // el código sigue sin usar
      throw e;
    }
    if (!filas.length) { intento.fallar(); throw codigoInvalido(); } // otra persona lo usó antes
    return { id: String(filas[0].RelacionId), estado: 'por_confirmar' as const };
  } finally { await intento.terminar(); }
}

// ---- Confirmar, ajustar y terminar ----

export async function confirmarRelacion(db: any, userId: number, id: string, ahora: number) {
  const r = await relacionDe(db, id, userId, { ahora });
  if (!r) throw noEncontrado();
  if (r.rol !== 'invita') throw new ErrorComparar(403, 'Solo quien invitó puede confirmar');
  if (r.estado === 'activa') return { id, estado: 'activa' as const }; // repetir (o dos peticiones a la vez) es inocuo
  if (r.estado !== 'por_confirmar' || r.otroUserId == null) throw new ErrorComparar(409, 'No hay nada que confirmar', { motivo: 'estado' });
  // Los dos topes de relaciones activas se comprueban en el propio UPDATE
  const cuenta = "(SELECT COUNT(*) FROM ComparaRelacion WHERE Estado = 'activa' AND (UserInvita = ?# OR UserAcepta = ?#)) < ?4";
  const u = await db.prepare(
    `UPDATE ComparaRelacion SET Estado = 'activa', CaducaEn = NULL, ActivaDesde = ?1
     WHERE RelacionId = ?2 AND UserInvita = ?3 AND Estado = 'por_confirmar' AND CaducaEn > ?1
       AND ${cuenta.replaceAll('?#', '?3')} AND ${cuenta.replaceAll('?#', '?5')}`,
  ).bind(ahora, id, userId, MAX_RELACIONES_ACTIVAS, r.otroUserId).run();
  if (!Number(u.meta?.changes ?? 0)) {
    const de = await relacionDe(db, id, userId, { ahora });
    if (!de) throw noEncontrado();
    if (de.estado === 'activa') return { id, estado: 'activa' as const }; // otra petición igual se adelantó
    throw new ErrorComparar(409, 'No se puede confirmar ahora', { motivo: de.estado === 'por_confirmar' ? 'limite_relaciones' : 'estado' });
  }
  return { id, estado: 'activa' as const };
}

export const ESPERA_REACTIVAR_MARCAS_SEG = 24 * 3600;

/**
 * Apagar las marcas es siempre inmediato. Volver a encenderlas exige 24 h desde que se apagaron: así no se pueden activar un
 * instante para ver las marcas de la otra persona y apagarlas de nuevo (la reciprocidad no se esquiva).
 */
export async function ajustarMarcas(db: any, userId: number, id: string, marcas: boolean, ahora: number) {
  const r = await relacionDe(db, id, userId, { ahora });
  if (!r) throw noEncontrado();
  const invita = r.rol === 'invita';
  if (marcas === r.misMarcas) return { id, misMarcas: marcas, marcasActivas: r.estado !== 'invitada' && marcas && r.otrasMarcas };
  const col = invita ? 'MarcasInvita' : 'MarcasAcepta';
  const cambio = invita ? 'MarcasCambioInvita' : 'MarcasCambioAcepta';
  const quien = invita ? 'UserInvita' : 'UserAcepta';
  // Una sola sentencia: el cambio solo se aplica si sigue el estado leído y, al encender, si pasó la espera
  const u = await db.prepare(
    marcas
      ? `UPDATE ComparaRelacion SET ${col} = 1 WHERE RelacionId = ? AND ${quien} = ? AND ${col} = 0 AND (${cambio} IS NULL OR ${cambio} <= ?)`
      : `UPDATE ComparaRelacion SET ${col} = 0, ${cambio} = ? WHERE RelacionId = ? AND ${quien} = ? AND ${col} = 1`,
  ).bind(...(marcas ? [id, userId, ahora - ESPERA_REACTIVAR_MARCAS_SEG] : [ahora, id, userId])).run();
  if (!Number(u.meta?.changes ?? 0)) {
    const ahoraR = await relacionDe(db, id, userId, { ahora });
    if (!ahoraR) throw noEncontrado();
    if (ahoraR.misMarcas === marcas) return { id, misMarcas: marcas, marcasActivas: ahoraR.estado !== 'invitada' && marcas && ahoraR.otrasMarcas };
    const f = await db.prepare(`SELECT ${cambio} AS c FROM ComparaRelacion WHERE RelacionId = ? AND ${quien} = ?`).bind(id, userId).first();
    const espera = Math.max(1, Number(f?.c ?? 0) + ESPERA_REACTIVAR_MARCAS_SEG - ahora);
    throw new ErrorComparar(409, 'Podrás volver a compartir tus marcas pasadas 24 horas desde que las desactivaste.', { motivo: 'marcas_espera', reintentarEnSeg: espera });
  }
  return { id, misMarcas: marcas, marcasActivas: r.estado !== 'invitada' && marcas && r.otrasMarcas };
}

/** Anular, rechazar, retirar o terminar: borra la fila. Una relación ajena o inexistente da el mismo 404. */
export async function terminarRelacion(db: any, userId: number, id: string, ahora: number) {
  const r = await relacionDe(db, id, userId, { ahora });
  if (!r) throw noEncontrado();
  await db.prepare('DELETE FROM ComparaRelacion WHERE RelacionId = ? AND (UserInvita = ? OR UserAcepta = ?)').bind(id, userId, userId).run();
  return { ok: true as const };
}

/** Campo `comparar` de getResumenEntrenos: relaciones activas y personas pendientes de confirmar por esta cuenta. */
export async function resumenComparar(db: any, userId: number, ahora: number): Promise<{ activas: number; porConfirmar: number; apodo?: string }> {
  const { results } = await db.prepare(
    `SELECT r.Estado, r.UserInvita, p.Apodo FROM ComparaRelacion r
     LEFT JOIN ComparaPerfil p ON p.UserId = CASE WHEN r.UserInvita = ?1 THEN r.UserAcepta ELSE r.UserInvita END
     WHERE (r.UserInvita = ?1 OR r.UserAcepta = ?1) AND (r.CaducaEn IS NULL OR r.CaducaEn > ?2)
       AND (r.Estado = 'activa' OR (r.Estado = 'por_confirmar' AND r.UserInvita = ?1))`,
  ).bind(userId, ahora).all();
  const filas = (results ?? []) as any[];
  const activas = filas.filter((f) => f.Estado === 'activa').length;
  const porConfirmar = filas.length - activas;
  return { activas, porConfirmar, ...(filas.length === 1 && filas[0].Apodo != null ? { apodo: String(filas[0].Apodo) } : {}) };
}
