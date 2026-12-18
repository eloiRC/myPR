// Avisos locales del APK que no son del descanso: respuesta del entrenador IA. En la web es un no-op.
import { Capacitor, registerPlugin } from '@capacitor/core';

export interface AvisoCoach {
  titulo: string;
  texto: string;
  /** Entreno al que lleva el toque (/entreno/<id>?chat=1); sin él, al perfil (entrevista) */
  entrenoId?: number;
}

interface PluginNotificaciones {
  mostrarCoach(o: AvisoCoach): Promise<unknown>;
  quitarCoach(): Promise<void>;
  solicitarPermiso(): Promise<unknown>;
}

export type AccionAvisoCoach = 'notificacion' | 'haptico' | 'nada';

/**
 * Qué hacer cuando termina una respuesta del entrenador:
 * - app oculta (segundo plano o pantalla bloqueada) en el APK: notificación local (su canal ya vibra);
 * - app a la vista: solo una vibración suave (la respuesta ya se ve);
 * - web con la pestaña oculta: nada (sin push no hay forma fiable de avisar).
 */
export const decidirAvisoCoach = (e: { oculta: boolean; nativo: boolean }): AccionAvisoCoach => {
  if (e.oculta) return e.nativo ? 'notificacion' : 'nada';
  return 'haptico';
};

/** Ruta de la app a la que lleva el aviso (la misma que abre el lado nativo) */
export const rutaCoach = (entrenoId?: number | null): string =>
  entrenoId != null && entrenoId > 0 ? `/entreno/${entrenoId}?chat=1` : '/user?chat=1';

/** Lista blanca: cualquier app puede lanzar la actividad con un intent explícito, así que solo se aceptan estas rutas (con `?chat=1` opcional) */
const RUTA_AVISO = /^mypr:\/\/app(\/(?:entreno\/(?:\d+|actual)|user|entrenos|ejercicios)(?:\?chat=1)?)$/;

/** Convierte la URL de un aviso (`mypr://app/entreno/7?chat=1`) en la ruta interna; null si no es nuestra. */
export const rutaDesdeUrl = (url: string | null | undefined): string | null => {
  if (!url) return null;
  const m = RUTA_AVISO.exec(url);
  return m ? m[1] : null;
};

/** Texto plano y corto para la notificación (sin marcas de Markdown) */
export const textoAviso = (md: string | undefined, max = 180): string => {
  const plano = (md ?? '').replace(/[*_`#>|]/g, '').replace(/\s+/g, ' ').trim();
  if (!plano) return 'Respuesta lista';
  return plano.length > max ? plano.slice(0, max).replace(/\s+\S*$/, '') + '…' : plano;
};

export interface Notificaciones {
  readonly nativo: boolean;
  mostrarCoach(a: AvisoCoach): Promise<boolean>;
  quitarCoach(): Promise<void>;
  /** Pregunta por el permiso de notificaciones si todavía se puede preguntar */
  solicitarPermiso(): Promise<boolean>;
}

export const notificacionesWeb: Notificaciones = {
  nativo: false,
  mostrarCoach: async () => false,
  quitarCoach: async () => {},
  solicitarPermiso: async () => false,
};

export const crearNotificacionesNativas = (p: PluginNotificaciones): Notificaciones => ({
  nativo: true,
  mostrarCoach: async (a) => {
    try { return (await p.mostrarCoach(a) as { mostrada?: boolean } | null)?.mostrada === true; } catch { return false; }
  },
  quitarCoach: async () => { try { await p.quitarCoach(); } catch { /* sin plugin */ } },
  solicitarPermiso: async () => {
    try { return (await p.solicitarPermiso() as { activas?: boolean } | null)?.activas === true; } catch { return false; }
  },
});

export const notificaciones: Notificaciones = Capacitor.isNativePlatform()
  ? crearNotificacionesNativas(registerPlugin<PluginNotificaciones>('Notificaciones'))
  : notificacionesWeb;
