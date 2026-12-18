// Temporizador de descanso nativo (plugin Kotlin `Descanso`). En la web es un no-op.
// Solo importa @capacitor/core: useRestTimer lo carga y no puede arrastrar el store de auth (ciclo).
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

/** Estado nativo del descanso; `activo: false` = no hay ninguno (nunca existió, se cerró o ya sonó el fin). */
export interface EstadoNativo {
  activo: boolean;
  totalMs: number;
  finMs: number | null;
  pausadoMs: number | null;
}

export interface OpcionesInicio {
  finMs: number;
  totalMs: number;
  /** Nombre del ejercicio (título de la notificación) */
  ejercicio?: string;
  /** Texto de la serie siguiente, p. ej. «Serie 3 · 82,5 kg × 8» */
  siguiente?: string;
  /** true: el aviso de fin suena como alarma (aunque el móvil esté en silencio) */
  sonidoComoAlarma?: boolean;
}

/** Lo que dice el lado nativo sobre si el aviso de fin podrá verse y oírse. */
export interface PermisosDescanso {
  /** Permiso POST_NOTIFICATIONS concedido y notificaciones no bloqueadas en los ajustes del sistema */
  notificacionesActivas: boolean;
  /** El canal del aviso de fin no está silenciado por el usuario */
  finCanalActivo: boolean;
}

/** Normaliza la respuesta del plugin: lo desconocido se da por bueno (solo `false` explícito desactiva). null si no es un objeto. */
export const normalizarPermisos = (r: unknown): PermisosDescanso | null => {
  if (!r || typeof r !== 'object') return null;
  const o = r as Record<string, unknown>;
  return { notificacionesActivas: o.notificacionesActivas !== false, finCanalActivo: o.finCanalActivo !== false };
};

export interface AvisoDescanso {
  /** true solo en el APK: la web silencia su propio pitido y vibración */
  readonly nativo: boolean;
  /** Devuelve el estado de los permisos (null si no se pudo saber). */
  iniciar(o: OpcionesInicio): Promise<PermisosDescanso | null>;
  /** Estado actual de los permisos de aviso (null si no se pudo saber). */
  permisos(): Promise<PermisosDescanso | null>;
  /** Pide el permiso de notificaciones (o abre los ajustes si ya no se puede preguntar). */
  solicitarPermisos(): Promise<PermisosDescanso | null>;
  /** Retira solo el aviso de fin de la bandeja; NO cancela la alarma ni el descanso en curso. */
  quitarAvisoFin(): Promise<void>;
  pausar(o: { restanteMs: number }): Promise<void>;
  reanudar(o: { finMs: number }): Promise<void>;
  ajustar(o: { deltaMs: number }): Promise<void>;
  cerrar(): Promise<void>;
  estado(): Promise<EstadoNativo>;
  /** El estado nativo cambió (p. ej. «+15 s» pulsado en la notificación). Devuelve la función para dejar de escuchar. */
  alCambiar(cb: (e: EstadoNativo) => void): Promise<() => void>;
  /** La app vuelve a primer plano. */
  alReanudar(cb: () => void): Promise<() => void>;
}

export const ESTADO_NATIVO_VACIO: EstadoNativo = { activo: false, totalMs: 0, finMs: null, pausadoMs: null };

/** Implementación de la web: no hace nada. */
export const avisoDescansoWeb: AvisoDescanso = {
  nativo: false,
  iniciar: async () => null,
  permisos: async () => null,
  solicitarPermisos: async () => null,
  quitarAvisoFin: async () => {},
  pausar: async () => {},
  reanudar: async () => {},
  ajustar: async () => {},
  cerrar: async () => {},
  estado: async () => ({ ...ESTADO_NATIVO_VACIO }),
  alCambiar: async () => () => {},
  alReanudar: async () => () => {},
};

interface PluginDescanso {
  iniciar(o: OpcionesInicio): Promise<unknown>;
  pausar(o: { restanteMs: number }): Promise<void>;
  reanudar(o: { finMs: number }): Promise<void>;
  ajustar(o: { deltaMs: number }): Promise<void>;
  cerrar(): Promise<void>;
  estado(): Promise<EstadoNativo>;
  permisos(): Promise<unknown>;
  solicitarPermisos(): Promise<unknown>;
  quitarAvisoFin(): Promise<void>;
  addListener(evento: 'cambio', cb: (e: EstadoNativo) => void): Promise<PluginListenerHandle>;
}

/** Envuelve un plugin (el real o uno falso en los tests) con la interfaz AvisoDescanso. */
export const crearAvisoNativo = (
  plugin: PluginDescanso,
  alReanudar: (cb: () => void) => Promise<() => void>,
): AvisoDescanso => ({
  nativo: true,
  iniciar: async (o) => normalizarPermisos(await plugin.iniciar(o)),
  permisos: async () => normalizarPermisos(await plugin.permisos()),
  solicitarPermisos: async () => normalizarPermisos(await plugin.solicitarPermisos()),
  quitarAvisoFin: () => plugin.quitarAvisoFin(),
  pausar: (o) => plugin.pausar(o),
  reanudar: (o) => plugin.reanudar(o),
  ajustar: (o) => plugin.ajustar(o),
  cerrar: () => plugin.cerrar(),
  estado: () => plugin.estado(),
  alCambiar: async (cb) => {
    const h = await plugin.addListener('cambio', cb);
    return () => { void h.remove(); };
  },
  alReanudar,
});

const alReanudarApp = async (cb: () => void): Promise<() => void> => {
  const { App } = await import('@capacitor/app');
  const h = await App.addListener('resume', cb);
  return () => { void h.remove(); };
};

export const avisoDescanso: AvisoDescanso = Capacitor.isNativePlatform()
  ? crearAvisoNativo(registerPlugin<PluginDescanso>('Descanso'), alReanudarApp)
  : avisoDescansoWeb;
