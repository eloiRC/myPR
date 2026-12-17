export const NOMBRE_APP = 'MyPR';

/** Título del documento para una ruta: "Entrenos · MyPR", o solo "MyPR" si la ruta no tiene título. */
export function tituloDocumento(titulo: unknown): string {
  return typeof titulo === 'string' && titulo.trim() ? `${titulo.trim()} · ${NOMBRE_APP}` : NOMBRE_APP;
}
