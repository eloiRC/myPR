// Reglas puras del movimiento de la app: qué animación lleva cada cambio de pantalla y a qué pestaña pertenece una ruta.
// Los tiempos, la curva y los fotogramas viven en style.css.

export type Movimiento = 'avanzar' | 'volver' | 'fundido' | null;

export interface RutaMovimiento { path: string; name?: unknown }

/** Pestañas de la barra inferior (nivel 0) y las rutas que cuelgan de cada una. */
export const SECCIONES = [
  { to: '/entrenos', prefijos: ['/entrenos', '/entreno/', '/estadisticas', '/comparar', '/plan'] },
  { to: '/ejercicios', prefijos: ['/ejercicios', '/ejercicio/'] },
  { to: '/user', prefijos: ['/user'] },
] as const;

export const seccionDe = (path: string): string | undefined =>
  SECCIONES.find((s) => s.prefijos.some((p) => path === p || path.startsWith(p)))?.to;

const profundidad = (path: string): number => (SECCIONES.some((s) => s.to === path) ? 0 : 1);
const SIN_ANIMACION: unknown[] = ['login', 'register'];

/**
 * @param desde ruta anterior; null en la carga inicial
 * @param delta diferencia de posición en el historial (negativa = atrás, 0 = replace)
 */
export function movimientoEntre(desde: RutaMovimiento | null, hacia: RutaMovimiento, delta = 0): Movimiento {
  if (!desde) return null;
  if (SIN_ANIMACION.includes(desde.name) || SIN_ANIMACION.includes(hacia.name)) return null;
  // Misma vista (cambian query, hash o parámetros): no se anima
  if (desde.name === hacia.name) return null;
  const a = profundidad(desde.path);
  const b = profundidad(hacia.path);
  if (a === 0 && b === 0) return 'fundido';
  if (b > a) return delta < 0 ? 'volver' : 'avanzar';
  // De una pantalla hija a una pestaña: es «volver» si es la suya o si se va atrás; si no, es saltar de pestaña
  if (b < a) return delta < 0 || seccionDe(desde.path) === seccionDe(hacia.path) ? 'volver' : 'fundido';
  return delta < 0 ? 'volver' : 'avanzar';
}
