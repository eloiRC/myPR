// Identificadores de la capa offline.
//  - Id local: entero NEGATIVO para lo creado sin conexión (pasa por las estructuras actuales, que indexan por número).
//  - clientId: texto de 8 a 64 caracteres [A-Za-z0-9_-] que viaja al servidor y hace seguro el reintento.

let ultimoLocal = 0;

/** Entero negativo único (monótono dentro del proceso y creciente en magnitud entre recargas). */
export function nuevoIdLocal(ahoraMs: number = Date.now()): number {
  // Date.now() ≈ 1,8e12; ×1000 sigue por debajo de 2^53
  const base = ahoraMs * 1000;
  ultimoLocal = base > ultimoLocal ? base : ultimoLocal + 1;
  return -ultimoLocal;
}

export const esIdLocal = (id: unknown): id is number => typeof id === 'number' && Number.isInteger(id) && id < 0;

const CLIENT_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
export const esClientIdValido = (s: unknown): s is string => typeof s === 'string' && CLIENT_ID_RE.test(s);

/** clientId nuevo (UUID v4 sin guiones raros: vale tal cual para el servidor). */
export function nuevoClientId(): string {
  const c: any = (globalThis as any).crypto;
  if (c?.randomUUID) return c.randomUUID();
  const bytes = new Uint8Array(16);
  if (c?.getRandomValues) c.getRandomValues(bytes);
  else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

export const nuevoIdOperacion = nuevoClientId;
