// Cerrojo de envío único entre pestañas: solo una envía la cola a la vez.
//  1. navigator.locks (ifAvailable) si existe.
//  2. Reserva con caducidad en localStorage (el envío es idempotente por clientId, así que una carrera
//     rara en este camino alternativo solo repite una operación, no la duplica).
export type ResultadoBloqueo<T> = { obtenido: true; valor: T } | { obtenido: false };

export interface BloqueoSync {
  ejecutar<T>(fn: () => Promise<T>): Promise<ResultadoBloqueo<T>>;
  /** Alarga la reserva mientras se sigue trabajando (solo la reserva en localStorage lo necesita) */
  renovar(): void;
}

export interface OpcionesBloqueo {
  /** navigator.locks; null fuerza el camino alternativo */
  locks?: { request: (...args: any[]) => Promise<any> } | null;
  almacen?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  ahora?: () => number;
  ttlMs?: number;
  /** Identificador de esta pestaña (para pruebas) */
  propietario?: string;
}

/** Mayor que el timeout más largo de una petición de la cola (60 s en las altas); además la reserva se renueva mientras dura el envío */
export const TTL_RESERVA_MS = 120_000;

export function crearBloqueo(userId: string | number, opciones: OpcionesBloqueo = {}): BloqueoSync {
  const nombre = `mypr-sync-${userId}`;
  const clave = `${nombre}-reserva`;
  const locks = opciones.locks === undefined ? ((globalThis as any).navigator?.locks ?? null) : opciones.locks;
  const almacen = opciones.almacen === undefined ? ((globalThis as any).localStorage ?? null) : opciones.almacen;
  const ahora = opciones.ahora ?? Date.now;
  const ttl = opciones.ttlMs ?? TTL_RESERVA_MS;
  const yo = opciones.propietario ?? Math.random().toString(36).slice(2) + ahora().toString(36);
  let ocupado = false;

  const leer = (): { owner: string; hasta: number } | null => {
    try { const t = almacen?.getItem(clave); return t ? JSON.parse(t) : null; } catch { return null; }
  };
  const escribir = () => { try { almacen?.setItem(clave, JSON.stringify({ owner: yo, hasta: ahora() + ttl })); } catch { /* sin almacenamiento */ } };

  return {
    renovar() { if (ocupado && !locks) escribir(); },
    async ejecutar<T>(fn: () => Promise<T>): Promise<ResultadoBloqueo<T>> {
      if (ocupado) return { obtenido: false };
      if (locks) {
        ocupado = true;
        try {
          return await locks.request(nombre, { ifAvailable: true }, async (lock: unknown) => {
            if (!lock) return { obtenido: false };
            return { obtenido: true, valor: await fn() };
          });
        } finally { ocupado = false; }
      }
      if (!almacen) { // sin nada con lo que coordinar: una sola pestaña
        ocupado = true;
        try { return { obtenido: true, valor: await fn() }; } finally { ocupado = false; }
      }
      const actual = leer();
      if (actual && actual.owner !== yo && actual.hasta > ahora()) return { obtenido: false };
      escribir();
      if (leer()?.owner !== yo) return { obtenido: false };
      ocupado = true;
      // Mientras se trabaja se renueva sola: una petición lenta no deja caducar la reserva
      const latido = setInterval(escribir, Math.max(1, Math.floor(ttl / 3)));
      try {
        return { obtenido: true, valor: await fn() };
      } finally {
        clearInterval(latido);
        ocupado = false;
        if (leer()?.owner === yo) { try { almacen.removeItem(clave); } catch { /* nada */ } }
      }
    },
  };
}
