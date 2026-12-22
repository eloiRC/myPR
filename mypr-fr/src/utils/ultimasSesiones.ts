// «Últimas sesiones» del detalle de un ejercicio: forma de la respuesta de /api/getUltimasSesiones y texto de cada serie.
import { textoCantidad, type Medida } from './medidas';

export interface SerieSesion { kg: number; reps: number; rir: number | null; pr: boolean }
export interface SesionEjercicio { entrenoId: number; data: number; nombre: string; series: SerieSesion[] }

const coma = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');

/** «80 × 8», «20 × 45 s», «25 m», «12 reps»: con peso va delante; sin unidad solo cuando «peso × repeticiones» se sobreentiende */
export function textoSerieSesion(s: Pick<SerieSesion, 'kg' | 'reps'>, m: Medida): string {
  const cantidad = m.usaPes && m.unitat === 'reps' ? String(s.reps) : textoCantidad(s.reps, m.unitat);
  return m.usaPes ? `${coma(s.kg)} × ${cantidad}` : cantidad;
}

/** Qué significan las dos cifras («kg × reps»); vacío cuando cada serie ya lleva su unidad */
export function leyendaSeries(m: Medida): string {
  if (!m.usaPes) return '';
  return m.unitat === 'reps' ? 'kg × reps' : 'kg × cantidad';
}

/** Valida la respuesta; `null` si no tiene la forma esperada */
export function sesionesDeRespuesta(x: unknown): SesionEjercicio[] | null {
  const lista = (x as { sesiones?: unknown } | null)?.sesiones;
  if (!Array.isArray(lista)) return null;
  return lista.filter((s): s is SesionEjercicio => !!s && typeof s.entrenoId === 'number' && Array.isArray(s.series));
}
