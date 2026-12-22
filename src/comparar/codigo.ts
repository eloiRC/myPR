// Código de invitación de Comparar (docs/DISENO-estadisticas-comparar.md §5.6).
// 10 caracteres de un alfabeto de 30 símbolos sin los que se confunden (~49 bits), generados con crypto.getRandomValues
// y descarte de sesgo. En la base de datos solo se guarda un hash: el código en claro no se puede recuperar.

export const ALFABETO_CODIGO = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';
export const LONGITUD_CODIGO = 10;

/** Código nuevo, sin sesgo: se descartan los bytes >= 240 (múltiplo de 30) antes de tomar el módulo. */
export function generarCodigo(): string {
  const limite = 256 - (256 % ALFABETO_CODIGO.length);
  let out = '';
  while (out.length < LONGITUD_CODIGO) {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    for (const b of bytes) {
      if (b < limite && out.length < LONGITUD_CODIGO) out += ALFABETO_CODIGO[b % ALFABETO_CODIGO.length];
    }
  }
  return out;
}

/** XXXX-XXXX-XX */
export const formatearCodigo = (c: string): string => `${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8)}`;

/** Mayúsculas y sin nada que no sea letra o número (acepta minúsculas, espacios y guiones). */
export const normalizarCodigo = (c: string): string => c.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** ¿Tiene la forma de un código válido? (longitud y alfabeto; no dice si existe) */
export const codigoBienFormado = (c: string): boolean =>
  c.length === LONGITUD_CODIGO && [...c].every((ch) => ALFABETO_CODIGO.includes(ch));

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

/**
 * HMAC-SHA256 del código normalizado con una clave del servidor (el secreto del JWT con un prefijo de dominio).
 * Una copia de la tabla no permite probar los ~2^49 códigos fuera de línea sin esa clave.
 */
export async function hashCodigo(codigoNormalizado: string, secreto: string | undefined): Promise<string> {
  if (!secreto) throw new Error('falta el secreto del servidor para los códigos de Comparar');
  const enc = new TextEncoder();
  const clave = await crypto.subtle.importKey('raw', enc.encode(`mypr-compara-codigo-v1|${secreto}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', clave, enc.encode(codigoNormalizado)));
}

/** Comparación en tiempo constante (para cadenas de la misma longitud; si no coinciden en longitud devuelve false). */
export function igualesConstante(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
