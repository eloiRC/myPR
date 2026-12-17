// Sesión (JWT): un único sitio para las duraciones. Todo en segundos.
/** Duración de cada token; se renueva de forma deslizante mientras se usa. */
export const SESION_SEGUNDOS = 30 * 24 * 60 * 60;
/** Tope absoluto desde el inicio de sesión: pasado este plazo hay que volver a entrar. */
export const SESION_TOPE_SEGUNDOS = 180 * 24 * 60 * 60;
/** Si al token le quedan menos de esto, la respuesta lleva uno nuevo (cabecera X-Token-Renovado). */
export const SESION_RENOVAR_SEGUNDOS = 15 * 24 * 60 * 60;
/** UltimoUso solo se escribe si es más antiguo que esto (evita una escritura en D1 por petición). */
export const SESION_ULTIMO_USO_SEGUNDOS = 24 * 60 * 60;

/** Cookie de sesión del modo web (HttpOnly, Path=/api). */
export const COOKIE_SESION = 'mypr_sesion';
export const CABECERA_RENOVADO = 'X-Token-Renovado';

/** Límite de intentos de login: LOGIN_MAX_INTENTOS fallos por clave y ventana. */
export const LOGIN_VENTANA_SEGUNDOS = 15 * 60;
export const LOGIN_MAX_INTENTOS = 10;

/** La web aún guarda el token en localStorage; la cookie HttpOnly se activará cuando el front deje de usarlo (una cookie que no se usa solo sobrevive a un logout sin red). */
export const EMITIR_COOKIE_WEB = false;
