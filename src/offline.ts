// Utilidades de las escrituras aptas para la cola offline del cliente (P4 del plan del APK).

/** Identificador generado por el cliente (UUID o similar): solo caracteres seguros, 8-64. */
export const CLIENT_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

/** Margen aceptado para la fecha del cliente: de hace 7 días a 5 minutos en el futuro. */
export const DATA_CLIENTE_MAX_ATRAS_SEG = 7 * 86400;
export const DATA_CLIENTE_MAX_ADELANTE_SEG = 5 * 60;

/**
 * Fecha (segundos Unix) que se guarda: la del cliente si es válida y está en [ahora-7d, ahora+5min]; si no, la del servidor.
 * El cliente puede mandar segundos o milisegundos Unix (número) o una fecha ISO 8601 (texto).
 */
export function resolverDataCliente(data: unknown, ahoraSeg: number = Math.floor(Date.now() / 1000)): number {
  let seg: number | null = null;
  if (typeof data === 'number' && Number.isFinite(data)) {
    seg = data > 1e11 ? data / 1000 : data; // más de 1e11 = milisegundos (en segundos sería el año 5138)
  } else if (typeof data === 'string' && data.trim() !== '') {
    const ms = Date.parse(data);
    if (Number.isFinite(ms)) seg = ms / 1000;
  }
  if (seg === null) return ahoraSeg;
  seg = Math.floor(seg);
  if (seg < ahoraSeg - DATA_CLIENTE_MAX_ATRAS_SEG || seg > ahoraSeg + DATA_CLIENTE_MAX_ADELANTE_SEG) return ahoraSeg;
  return seg;
}

/**
 * Hora real (segundos Unix) en que se marcó una serie, enviada por el cliente en milisegundos (o segundos).
 * Devuelve null si falta o no es válida: número finito dentro de [ahora-7d, ahora+5min] (el mismo margen que la fecha del cliente).
 */
export function resolverFetaEl(valor: unknown, ahoraSeg: number = Math.floor(Date.now() / 1000)): number | null {
  if (typeof valor !== 'number' || !Number.isFinite(valor) || valor <= 0) return null;
  const seg = Math.floor(valor > 1e11 ? valor / 1000 : valor);
  if (seg < ahoraSeg - DATA_CLIENTE_MAX_ATRAS_SEG || seg > ahoraSeg + DATA_CLIENTE_MAX_ADELANTE_SEG) return null;
  return seg;
}
