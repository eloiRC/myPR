import {
  SESION_SEGUNDOS, SESION_TOPE_SEGUNDOS, SESION_RENOVAR_SEGUNDOS, SESION_ULTIMO_USO_SEGUNDOS,
  LOGIN_VENTANA_SEGUNDOS, LOGIN_MAX_INTENTOS,
} from './sesion';

type Db = D1Database;
const ahoraSeg = () => Math.floor(Date.now() / 1000);

/** Crea la fila de una sesión nueva. Devuelve su id y cuándo caduca (el `exp` del JWT). */
export async function crearSesion(db: Db, userId: number, dispositivo: string, ahora = ahoraSeg()) {
  const sid = crypto.randomUUID();
  const caducaEn = ahora + SESION_SEGUNDOS;
  await db
    .prepare('INSERT INTO Sesiones (SesionId, UserId, Dispositivo, CreadaEn, UltimoUso, CaducaEn, RevocadaEn) VALUES (?,?,?,?,?,?,NULL)')
    .bind(sid, userId, dispositivo.slice(0, 160), ahora, ahora, caducaEn)
    .run();
  return { sid, caducaEn };
}

export type ResultadoSesion =
  | { ok: false }
  | { ok: true; renovadoHasta?: number };

/**
 * Comprueba un token con `sid` con una lectura indexada: la sesión existe, es del usuario, no está revocada ni caducada.
 * Si le quedan menos de 15 días y el tope de 180 lo permite, amplía CaducaEn y devuelve `renovadoHasta` (el llamador
 * emite el token nuevo). Si no, solo actualiza UltimoUso cuando tiene más de 24 h.
 */
export async function validarSesion(db: Db, sid: string, userId: number, ahora = ahoraSeg(), expToken?: number): Promise<ResultadoSesion> {
  const fila = await db
    .prepare('SELECT UserId, CreadaEn, UltimoUso, CaducaEn, RevocadaEn FROM Sesiones WHERE SesionId=?')
    .bind(sid)
    .first<{ UserId: number; CreadaEn: number; UltimoUso: number; CaducaEn: number; RevocadaEn: number | null }>();
  if (!fila || Number(fila.UserId) !== Number(userId) || fila.RevocadaEn != null || Number(fila.CaducaEn) <= ahora) {
    return { ok: false };
  }
  const caducaEn = Number(fila.CaducaEn);
  // La decisión de renovar mira el exp del TOKEN que llega (no solo D1): si una renovación anterior se perdió por el camino,
  // el cliente sigue con el token viejo y se le vuelve a enviar uno nuevo.
  const expRef = Math.min(caducaEn, expToken ?? caducaEn);
  if (expRef - ahora < SESION_RENOVAR_SEGUNDOS) {
    const nueva = Math.min(ahora + SESION_SEGUNDOS, Number(fila.CreadaEn) + SESION_TOPE_SEGUNDOS);
    if (nueva > expRef) {
      if (nueva > caducaEn) await db.prepare('UPDATE Sesiones SET CaducaEn=?, UltimoUso=? WHERE SesionId=?').bind(nueva, ahora, sid).run();
      return { ok: true, renovadoHasta: nueva };
    }
  }
  if (ahora - Number(fila.UltimoUso ?? 0) > SESION_ULTIMO_USO_SEGUNDOS) {
    await db.prepare('UPDATE Sesiones SET UltimoUso=? WHERE SesionId=?').bind(ahora, sid).run();
  }
  return { ok: true };
}

/** Revoca una sesión (idempotente). */
export async function revocarSesion(db: Db, sid: string, ahora = ahoraSeg()) {
  await db.prepare('UPDATE Sesiones SET RevocadaEn=? WHERE SesionId=? AND RevocadaEn IS NULL').bind(ahora, sid).run();
}

/** Revoca todas las sesiones del usuario, salvo `excepto` si se indica (p. ej. al cambiar la contraseña). */
export async function revocarSesionesDe(db: Db, userId: number, excepto?: string, ahora = ahoraSeg()) {
  if (excepto) {
    await db.prepare('UPDATE Sesiones SET RevocadaEn=? WHERE UserId=? AND RevocadaEn IS NULL AND SesionId<>?').bind(ahora, userId, excepto).run();
  } else {
    await db.prepare('UPDATE Sesiones SET RevocadaEn=? WHERE UserId=? AND RevocadaEn IS NULL').bind(ahora, userId).run();
  }
}

// ---- Límite de intentos de login (contador en D1, sin binding de Rate Limiting) ----

export const claveLogin = (ip: string, email: string) => `${ip}|${email.trim().toLowerCase()}`;
const ventanaDe = (ahora: number) => Math.floor(ahora / LOGIN_VENTANA_SEGUNDOS);

/** Segundos de espera si la clave ya agotó sus intentos en la ventana actual; 0 si puede intentar. */
export async function loginBloqueado(db: Db, clave: string, ahora = ahoraSeg()): Promise<number> {
  const v = ventanaDe(ahora);
  const fila = await db.prepare('SELECT Cuenta FROM LoginIntentos WHERE Clave=? AND Ventana=?').bind(clave, v).first<{ Cuenta: number }>();
  if (fila && Number(fila.Cuenta) >= LOGIN_MAX_INTENTOS) return (v + 1) * LOGIN_VENTANA_SEGUNDOS - ahora;
  return 0;
}

/** Cuenta un intento fallido (y limpia ventanas viejas). */
export async function loginFallido(db: Db, clave: string, ahora = ahoraSeg()) {
  const v = ventanaDe(ahora);
  await db
    .prepare('INSERT INTO LoginIntentos (Clave, Ventana, Cuenta) VALUES (?,?,1) ON CONFLICT(Clave, Ventana) DO UPDATE SET Cuenta=Cuenta+1')
    .bind(clave, v)
    .run();
  await db.prepare('DELETE FROM LoginIntentos WHERE Ventana < ?').bind(v - 2).run();
}

/** Un login correcto borra los fallos de esa clave. */
export async function loginCorrecto(db: Db, clave: string) {
  await db.prepare('DELETE FROM LoginIntentos WHERE Clave=?').bind(clave).run();
}
