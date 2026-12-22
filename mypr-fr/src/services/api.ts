import { API_URL, CLIENTE } from './config';

/** Tiempo máximo por defecto de una petición. */
export const TIMEOUT_POR_DEFECTO_MS = 20_000;

export function getToken(): string | null {
  return localStorage.getItem('token');
}

export type ApiErrorKind = 'red' | 'http' | 'auth' | 'timeout';

/**
 * Error tipado de la API. `message` conserva el texto que ya se mostraba
 * (mensaje del servidor en errores HTTP), así que los `catch` existentes siguen valiendo.
 */
export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status: number | null;
  /** true si la respuesta de error era un JSON de nuestra API (con `message`/`error`); false si viene de un proxy, un portal cautivo o un 404 por defecto */
  readonly esDeApi: boolean;

  /** Causa estable que envía el Worker (p. ej. 'propio', 'pareja'): las decisiones del cliente no deben depender del texto */
  readonly motivo: string | null;
  /** Espera sugerida en segundos (429). Se lee del cuerpo: Retry-After puede no ser legible por CORS desde el APK */
  readonly reintentarEnSeg: number | null;

  constructor(kind: ApiErrorKind, message: string, status: number | null = null, esDeApi = false, motivo: string | null = null, reintentarEnSeg: number | null = null) {
    super(message);
    this.motivo = motivo;
    this.reintentarEnSeg = reintentarEnSeg;
    this.name = 'ApiError';
    this.kind = kind;
    this.status = status;
    this.esDeApi = esDeApi;
  }
}

// El servidor renueva el token (sesión deslizante) en la cabecera X-Token-Renovado cuando le quedan pocos días.
// main.ts registra un manejador que lo guarda en el store; sin él se guarda directamente en localStorage.
let onTokenRenovado: ((token: string) => void) | null = null;

export function setTokenRenovadoHandler(handler: ((token: string) => void) | null): void {
  onTokenRenovado = handler;
}

function guardarTokenRenovado(res: Response): void {
  const nuevo = res.headers.get('X-Token-Renovado');
  // Solo si sigue habiendo sesión (si se cerró mientras la petición volaba, no se resucita)
  if (!nuevo || !getToken()) return;
  if (onTokenRenovado) onTokenRenovado(nuevo);
  else localStorage.setItem('token', nuevo);
}

// Se llama cuando una petición autenticada recibe 401 (lo registra main.ts: limpia la sesión y va a /login).
// Nunca se llama por errores de red ni por timeouts.
let onUnauthorized: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorized = handler;
}

interface ApiOptions {
  skipAuth?: boolean;
  /** Método HTTP (por defecto POST; GET sin cuerpo). */
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  /** Tiempo máximo en ms (por defecto 20 s). */
  timeoutMs?: number;
}

/** Hace la petición con timeout y traduce los fallos de transporte a ApiError. */
async function enviar(path: string, body: any, options: ApiOptions): Promise<{ res: Response; conToken: boolean }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Cliente': CLIENTE,
    ...options.headers,
  };

  let conToken = false;
  if (!options.skipAuth) {
    const token = getToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
      conToken = true;
    }
  }

  try {
    const res = await fetch(API_URL + path, {
      method: options.method ?? 'POST',
      headers,
      body: body !== undefined && (options.method ?? 'POST') !== 'GET' ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(options.timeoutMs ?? TIMEOUT_POR_DEFECTO_MS),
    });
    if (conToken) guardarTokenRenovado(res);
    return { res, conToken };
  } catch (e: any) {
    if (e?.name === 'TimeoutError' || e?.name === 'AbortError') {
      throw new ApiError('timeout', 'El servidor tarda demasiado en responder. Inténtalo de nuevo.');
    }
    throw new ApiError('red', 'Sin conexión con el servidor.');
  }
}

function avisarSiNoAutorizado(res: Response, conToken: boolean): void {
  if (res.status === 401 && conToken && onUnauthorized) onUnauthorized();
}

export async function apiFetch<T = any>(
  path: string,
  body?: any,
  options: ApiOptions = {}
): Promise<T> {
  const { res, conToken } = await enviar(path, body, options);

  if (!res.ok) {
    let errorMsg: string;
    let esDeApi = false;
    let motivo: string | null = null;
    let reintentarEnSeg: number | null = null;
    try {
      const errData = await res.json();
      esDeApi = typeof errData?.message === 'string' || typeof errData?.error === 'string';
      errorMsg = errData.message || errData.error || `Error ${res.status}`;
      motivo = typeof errData?.motivo === 'string' ? errData.motivo : null;
      reintentarEnSeg = typeof errData?.reintentarEnSeg === 'number' ? errData.reintentarEnSeg : null;
    } catch {
      errorMsg = (await res.text().catch(() => '')) || `Error ${res.status}`;
    }
    avisarSiNoAutorizado(res, conToken);
    throw new ApiError(res.status === 401 ? 'auth' : 'http', errorMsg, res.status, esDeApi, motivo, reintentarEnSeg);
  }

  return res.json();
}

export async function apiFetchRaw(
  path: string,
  body: any,
  options: ApiOptions = {}
): Promise<Response> {
  const { res, conToken } = await enviar(path, body, options);
  avisarSiNoAutorizado(res, conToken);
  return res;
}
