// Disparadores de sincronización. Cada uno recibe `disparar(forzar?)` y devuelve la función que lo desregistra.
// La cola acepta una lista inyectable; estos son los de la app (navegador y Capacitor).
export type Disparador = (disparar: (forzar?: boolean) => void) => () => void;

/** Evento `online` (forzado: vuelve la red, se salta la espera del backoff) y `offline`. */
export const disparadorRed: Disparador = disparar => {
  const w: any = (globalThis as any).window ?? globalThis;
  if (typeof w.addEventListener !== 'function') return () => {};
  const alVolver = () => disparar(true);
  const alIrse = () => disparar(false);
  w.addEventListener('online', alVolver);
  w.addEventListener('offline', alIrse);
  return () => { w.removeEventListener('online', alVolver); w.removeEventListener('offline', alIrse); };
};

/** La pestaña vuelve a ser visible. */
export const disparadorVisibilidad: Disparador = disparar => {
  const d: any = (globalThis as any).document;
  if (!d || typeof d.addEventListener !== 'function') return () => {};
  const al = () => { if (d.visibilityState === 'visible') disparar(true); };
  d.addEventListener('visibilitychange', al);
  return () => d.removeEventListener('visibilitychange', al);
};

/** Capacitor App: `appStateChange` con isActive (equivale a reanudar). `app` = import { App } from '@capacitor/app'. */
export function disparadorCapacitor(app: { addListener: (ev: string, cb: (e: any) => void) => Promise<{ remove: () => unknown }> | { remove: () => unknown } }): Disparador {
  return disparar => {
    let handle: { remove: () => unknown } | null = null;
    let cancelado = false;
    Promise.resolve(app.addListener('appStateChange', (e: { isActive?: boolean }) => { if (e?.isActive) disparar(true); }))
      .then(h => { if (cancelado) void h.remove(); else handle = h; })
      .catch(() => {});
    return () => { cancelado = true; void handle?.remove(); };
  };
}

export const disparadoresPorDefecto = (): Disparador[] => [disparadorRed, disparadorVisibilidad];
