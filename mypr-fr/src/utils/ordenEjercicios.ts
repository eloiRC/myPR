// Orden de la lista de ejercicios: «Recientes» (último entreno con serie hecha) o «A–Z», recordado en este dispositivo.

export type OrdenEjercicios = 'recientes' | 'az';
export const ORDEN_DEFECTO: OrdenEjercicios = 'recientes';
export const CLAVE_ORDEN = 'mypr_orden_ejercicios';

export function leerOrden(): OrdenEjercicios {
  try {
    return localStorage.getItem(CLAVE_ORDEN) === 'az' ? 'az' : ORDEN_DEFECTO;
  } catch {
    return ORDEN_DEFECTO;
  }
}

export function guardarOrden(orden: OrdenEjercicios): void {
  try {
    localStorage.setItem(CLAVE_ORDEN, orden);
  } catch { /* sin almacenamiento: vale para esta visita */ }
}

/**
 * Copia ordenada. En «recientes» van primero los usados (el más reciente arriba) y al final, por nombre, los que no.
 * Sin `UltimoUso` (servidor antiguo o copia guardada) todos empatan y queda el orden alfabético.
 */
export function ordenarEjercicios<T extends { Nom: string; UltimoUso?: number | null }>(lista: T[], orden: OrdenEjercicios): T[] {
  const porNombre = (a: T, b: T) => a.Nom.localeCompare(b.Nom, 'es');
  const uso = (e: T) => Number(e.UltimoUso) || 0;
  return [...lista].sort(orden === 'az' ? porNombre : (a, b) => uso(b) - uso(a) || porNombre(a, b));
}
