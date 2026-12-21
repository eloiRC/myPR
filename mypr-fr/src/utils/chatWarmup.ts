// Precalentamiento del chat del coach: una petición GET ligera al abrir el chat (despierta el Worker y D1).
// No llama a ningún modelo ni devuelve texto de IA. Solo se hace la primera vez desde la última sesión
// (pasado un tiempo sin abrir el chat) y nunca bloquea ni rompe la apertura.

const CLAVE = 'coachWarmupAt';
/** Pasado este tiempo desde el último precalentamiento se vuelve a hacer (el Worker ya está frío) */
export const WARMUP_TTL_MS = 20 * 60_000;
const TIMEOUT_MS = 8_000;

/** ¿Toca precalentar? Sin marca previa, o ya caducada (o con reloj raro: marca en el futuro). */
export function debeCalentar(ahora: number, ultimo: number | null): boolean {
  if (ultimo === null || !Number.isFinite(ultimo)) return true;
  return ahora < ultimo || ahora - ultimo >= WARMUP_TTL_MS;
}

interface Almacen { getItem(k: string): string | null; setItem(k: string, v: string): void }
type Peticion = (path: string, body: undefined, options: { method: 'GET'; timeoutMs: number }) => Promise<unknown>;

/**
 * Lanza el precalentamiento si toca. Devuelve true si se lanzó. Cualquier fallo (sin red, 403 sin acceso al coach,
 * almacenamiento no disponible) se ignora. La marca se guarda antes de pedir: si falla no se insiste en bucle.
 */
export function calentarChat(peticion: Peticion, almacen: Almacen | null, ahora = Date.now()): boolean {
  let ultimo: number | null = null;
  try {
    const raw = almacen?.getItem(CLAVE);
    ultimo = raw ? Number(raw) : null;
  } catch { /* sin almacenamiento: se calienta */ }
  if (!debeCalentar(ahora, ultimo)) return false;
  try { almacen?.setItem(CLAVE, String(ahora)); } catch { /* ignorado */ }
  try {
    void Promise.resolve(peticion('/api/coach/warmup', undefined, { method: 'GET', timeoutMs: TIMEOUT_MS })).catch(() => {});
  } catch { /* ignorado */ }
  return true;
}
