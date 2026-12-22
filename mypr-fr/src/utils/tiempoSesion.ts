// Duración real de un entreno: desde la PRIMERA serie marcada como hecha hasta la ÚLTIMA.
// Las series se crean al montar el entreno (su `Data` es la de creación, no la de hacerla) y los instantes
// de la primera y la última marca se recuerdan en este dispositivo (el servidor guarda además Series.FetaEl, desde la 0023).
import { MAX_SESION_SEG } from './entreno';

export interface MarcasSesion {
  /** Segundo (epoch) de la primera serie marcada */
  primera: number;
  /** Segundo (epoch) de la última serie marcada */
  ultima: number;
}

export const claveMarcas = (entrenoId: number) => `mypr_entreno_marcas:${entrenoId}`;

const almacen = (): Storage | null => {
  try { return globalThis.localStorage ?? null; } catch { return null; }
};

export function leerMarcas(entrenoId: number, storage: Storage | null = almacen()): MarcasSesion | null {
  try {
    const raw = storage?.getItem(claveMarcas(entrenoId));
    if (!raw) return null;
    const v = JSON.parse(raw);
    if (!v || !Number.isFinite(v.primera) || !Number.isFinite(v.ultima) || v.primera <= 0 || v.ultima < v.primera) return null;
    return { primera: v.primera, ultima: v.ultima };
  } catch {
    return null;
  }
}

/**
 * Anota que se marcó una serie en `ahoraSeg` (la hora real de la marca, también la de una orden «Hecha» nativa): fija la primera
 * marca si no había y adelanta/retrasa los extremos. Una marca a más de 6 h de las ya guardadas (p. ej. una serie olvidada que se marca
 * al día siguiente) se ignora: no estira la duración del entreno.
 */
export function registrarMarca(entrenoId: number, ahoraSeg: number, storage: Storage | null = almacen()): MarcasSesion {
  const previa = leerMarcas(entrenoId, storage);
  if (previa && (ahoraSeg - previa.ultima > MAX_SESION_SEG || previa.primera - ahoraSeg > MAX_SESION_SEG)) return previa;
  const nueva: MarcasSesion = { primera: previa ? Math.min(previa.primera, ahoraSeg) : ahoraSeg, ultima: previa ? Math.max(previa.ultima, ahoraSeg) : ahoraSeg };
  try { storage?.setItem(claveMarcas(entrenoId), JSON.stringify(nueva)); } catch { /* sin almacenamiento */ }
  return nueva;
}

/** Se desmarcó todo: ya no hay sesión que medir. */
export function borrarMarcas(entrenoId: number, storage: Storage | null = almacen()): void {
  try { storage?.removeItem(claveMarcas(entrenoId)); } catch { /* sin almacenamiento */ }
}

/** Deshace una marca (la escritura falló): vuelve al estado anterior. */
export function restaurarMarcas(entrenoId: number, previas: MarcasSesion | null, storage: Storage | null = almacen()): void {
  if (!previas) { borrarMarcas(entrenoId, storage); return; }
  try { storage?.setItem(claveMarcas(entrenoId), JSON.stringify(previas)); } catch { /* sin almacenamiento */ }
}

/** Un entreno creado sin conexión pasa de id local (negativo) a real: se llevan las marcas fusionándolas con las que ya hubiera. */
export function trasladarMarcas(local: number, real: number, storage: Storage | null = almacen()): MarcasSesion | null {
  const a = leerMarcas(local, storage);
  if (!a) return leerMarcas(real, storage);
  const b = leerMarcas(real, storage);
  const fusion: MarcasSesion = { primera: b ? Math.min(a.primera, b.primera) : a.primera, ultima: b ? Math.max(a.ultima, b.ultima) : a.ultima };
  try {
    storage?.setItem(claveMarcas(real), JSON.stringify(fusion));
    storage?.removeItem(claveMarcas(local));
  } catch { /* sin almacenamiento */ }
  return fusion;
}

/** Duración de la sesión en segundos: última marca − primera marca. null si no hay series hechas o no se sabe cuándo (no se muestra). */
export function duracionSesion(marcas: MarcasSesion | null, hechas: number): number | null {
  if (!marcas || hechas <= 0) return null;
  return Math.max(0, marcas.ultima - marcas.primera);
}
