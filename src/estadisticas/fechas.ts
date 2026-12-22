// Aritmética de días locales compartida por resumen.ts y las estadísticas (sin dependencias: evita ciclos de importación).
// Los días se calculan en la zona del cliente: el cliente envía su desplazamiento UTC en minutos (positivo al este).

export const DIA = 86400;

/** YYYY-MM-DD del día local de un instante (segundos Unix) con desplazamiento en minutos. */
export function diaLocal(segundos: number, offsetMin: number): string {
  return new Date((segundos + offsetMin * 60) * 1000).toISOString().slice(0, 10);
}

/** Número de día desde 1970-01-01 de una fecha YYYY-MM-DD. */
export function numeroDia(fecha: string): number {
  return Math.round(Date.parse(fecha + 'T00:00:00Z') / (DIA * 1000));
}

export function fechaDeNumero(n: number): string {
  return new Date(n * DIA * 1000).toISOString().slice(0, 10);
}

/** Índice de semana con lunes como primer día (1970-01-01 fue jueves). */
export function indiceSemana(fecha: string): number {
  return Math.floor((numeroDia(fecha) + 3) / 7);
}

/** Número de día del lunes de la semana de un número de día. */
export const lunesDeNumero = (n: number): number => n - ((n + 3) % 7);

/** Inicio (segundos Unix) del día local YYYY-MM-DD. */
export const inicioDia = (fecha: string, offsetMin: number): number => numeroDia(fecha) * DIA - offsetMin * 60;
