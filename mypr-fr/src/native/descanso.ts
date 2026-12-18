// Temporizador de descanso nativo (plugin Kotlin `Descanso`). En la web es un no-op.
// Solo importa @capacitor/core: useRestTimer lo carga y no puede arrastrar el store de auth (ciclo).
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { ProximaSerie } from '../utils/entreno';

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
  /** Serie que toca a continuación: la que marca el botón «Hecha» de la notificación */
  proxima?: ProximaSerie | null;
}

/** Orden «Hecha» pulsada en la notificación y pendiente de ejecutar (guardada en el lado nativo hasta confirmarla). */
export interface OrdenHechaNativa {
  serieId: number;
  entrenoId: number;
  /** Marca de tiempo (ms) de la pulsación */
  ts: number;
}

/** Confirmación de una orden: la notificación pasa a `proxima`, o a «Entreno completado» si `completado`. */
export interface ConfirmacionHecha {
  serieId: number;
  /** undefined = no tocar la serie próxima vigente (orden caducada); null = ya no queda ninguna */
  proxima?: ProximaSerie | null;
  completado: boolean;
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
  /** Empuja la serie que toca a continuación (null = ya no queda ninguna). Sin descanso en marcha solo se guarda. */
  actualizarProxima(p: ProximaSerie | null, completado?: boolean): Promise<void>;
  /** Cierre de sesión o cambio de usuario: borra serie próxima, órdenes pendientes, «completado» y descanso, y repinta widget y notificación. */
  limpiarUsuario(): Promise<void>;
  /** Órdenes «Hecha» pulsadas en la notificación que JS aún no ha confirmado. */
  ordenesHecha(): Promise<OrdenHechaNativa[]>;
  /** Borra la orden (ejecutada o descartada) y actualiza la notificación. */
  confirmarHecha(c: ConfirmacionHecha): Promise<void>;
  /** Llega una orden «Hecha» (con retención nativa: también las pulsadas antes de registrar el oyente). */
  alHecha(cb: (o: OrdenHechaNativa) => void): Promise<() => void>;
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
  actualizarProxima: async () => {},
  limpiarUsuario: async () => {},
  ordenesHecha: async () => [],
  confirmarHecha: async () => {},
  alHecha: async () => () => {},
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
  actualizarProxima(o: { proxima: ProximaSerie | null; completado?: boolean }): Promise<void>;
  limpiarUsuario(): Promise<void>;
  ordenesHecha(): Promise<{ ordenes?: unknown }>;
  confirmarHecha(c: ConfirmacionHecha): Promise<void>;
  addListener(evento: 'cambio', cb: (e: EstadoNativo) => void): Promise<PluginListenerHandle>;
  addListener(evento: 'hecha', cb: (o: OrdenHechaNativa) => void): Promise<PluginListenerHandle>;
}

/** Orden válida a partir de lo que llega del plugin; null si le falta algo. */
export const normalizarOrden = (r: unknown): OrdenHechaNativa | null => {
  if (!r || typeof r !== 'object') return null;
  const o = r as Record<string, unknown>;
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  if (!num(o.serieId) || !num(o.entrenoId)) return null;
  return { serieId: o.serieId, entrenoId: o.entrenoId, ts: num(o.ts) ? o.ts : 0 };
};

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
  // `completado` solo viaja cuando es true: JS es quien decide cuándo el widget dice «Entreno completado»
  actualizarProxima: (p, completado) => plugin.actualizarProxima(completado ? { proxima: p, completado: true } : { proxima: p }),
  limpiarUsuario: () => plugin.limpiarUsuario(),
  ordenesHecha: async () => {
    const r = await plugin.ordenesHecha();
    return Array.isArray(r?.ordenes) ? r.ordenes.map(normalizarOrden).filter((o): o is OrdenHechaNativa => o !== null) : [];
  },
  confirmarHecha: (c) => plugin.confirmarHecha(c),
  alHecha: async (cb) => {
    const h = await plugin.addListener('hecha', (o) => { const n = normalizarOrden(o); if (n) cb(n); });
    return () => { void h.remove(); };
  },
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

const oyentesLimpieza = new Set<() => void>();
/** Quien guarda estado ligado al usuario en memoria (useRestTimer) se registra para olvidarlo al cerrar sesión. */
export const alLimpiarUsuario = (cb: () => void): (() => void) => {
  oyentesLimpieza.add(cb);
  return () => { oyentesLimpieza.delete(cb); };
};

/**
 * Cierre de sesión (manual, «cerrar en todos», sesión caducada) o cambio de usuario: el widget y la notificación no pueden
 * seguir enseñando ni aceptando órdenes del usuario anterior. Nunca lanza.
 */
export const limpiarUsuarioNativo = (): void => {
  oyentesLimpieza.forEach((f) => { try { f(); } catch { /* nunca bloquea el cierre de sesión */ } });
  try { void Promise.resolve(avisoDescanso.limpiarUsuario()).catch(() => {}); } catch { /* plugin no disponible */ }
};
