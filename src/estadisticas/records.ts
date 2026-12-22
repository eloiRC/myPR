// Récords (docs/DISENO-estadisticas-comparar.md §3.5, §5.3). La marca de un ejercicio es la de la app (`columnaMarca`):
// kg si usa peso; si no, la cantidad (reps, segundos o metros). Récord = superar ESTRICTAMENTE la mejor marca de todas las
// sesiones anteriores (también las previas al rango); igualarla, o más repeticiones con el mismo peso, no cuenta.
// La primera vez que se hace un ejercicio es «primera marca», no récord.
import type { Medida } from '../medidas';
import { MEDIDA_DEFECTO } from '../medidas';
import { CODIGO_PESO, type LineaEjercicio, type Sesion } from './sesiones';

export interface Marca { kg: number; cantidad: number }

export interface RecordRango {
  ejercicioId: number;
  /** Fecha del último récord dentro del rango */
  fecha: string;
  /** Veces que se superó la marca dentro del rango */
  veces: number;
  marca: Marca;
  /** Mejor marca justo antes del primer récord del rango */
  previa: Marca;
}

export interface PrimeraMarca { ejercicioId: number; fecha: string; marca: Marca }

export interface RecordHistorico { ejercicioId: number; marca: Marca; fecha: string }

/** Marca (kg y cantidad) de una serie codificada (`topPeso`/`topCant`) según la medida; null si no hay marca válida. */
export function marcaDe(topPeso: number | null, topCant: number | null, m: Medida): Marca | null {
  if (m.usaPes) {
    if (topPeso == null) return null;
    const kg = Math.floor(topPeso / CODIGO_PESO) / 100;
    return kg > 0 ? { kg, cantidad: topPeso % CODIGO_PESO } : null;
  }
  return topCant != null && topCant > 0 ? { kg: 0, cantidad: topCant } : null;
}

const valor = (m: Medida, marca: Marca) => (m.usaPes ? marca.kg : marca.cantidad);
const medidaDeEj = (medidas: Map<number, Medida>, id: number) => medidas.get(id) ?? MEDIDA_DEFECTO;
const marcaLinea = (l: LineaEjercicio, m: Medida) => marcaDe(l.topPeso, l.topCant, m);

/** Mejor marca previa por ejercicio, desde las filas de `SQL_MARCA_PREVIA`. */
export function previaDesdeFilas(filas: { ejercicioId: number; topPeso: number | null; topCant: number | null }[], medidas: Map<number, Medida>): Map<number, Marca> {
  const out = new Map<number, Marca>();
  for (const f of filas) {
    const id = Number(f.ejercicioId);
    const marca = marcaDe(f.topPeso == null ? null : Number(f.topPeso), f.topCant == null ? null : Number(f.topCant), medidaDeEj(medidas, id));
    if (marca) out.set(id, marca);
  }
  return out;
}

/**
 * Récords y primeras marcas con fecha local en [desde, hasta]. `sesiones` debe estar ordenada (por `construirSesiones`) e
 * incluir todas las sesiones desde el inicio del detalle; `previa` trae la mejor marca anterior a ese inicio.
 */
export function recordsEnRango(
  sesiones: Sesion[], medidas: Map<number, Medida>, previa: Map<number, Marca>, desde: string, hasta: string,
): { records: RecordRango[]; primeras: PrimeraMarca[] } {
  const mejor = new Map(previa);
  const records = new Map<number, RecordRango>();
  const primeras: PrimeraMarca[] = [];
  for (const s of sesiones) {
    const dentro = s.fecha >= desde && s.fecha <= hasta;
    for (const l of s.lineas) {
      const m = medidaDeEj(medidas, l.ejercicioId);
      const marca = marcaLinea(l, m);
      if (!marca) continue;
      const antes = mejor.get(l.ejercicioId);
      if (!antes) {
        mejor.set(l.ejercicioId, marca);
        if (dentro) primeras.push({ ejercicioId: l.ejercicioId, fecha: s.fecha, marca });
      } else if (valor(m, marca) > valor(m, antes)) {
        mejor.set(l.ejercicioId, marca);
        if (dentro) {
          const r = records.get(l.ejercicioId);
          if (r) { r.fecha = s.fecha; r.veces += 1; r.marca = marca; }
          else records.set(l.ejercicioId, { ejercicioId: l.ejercicioId, fecha: s.fecha, veces: 1, marca, previa: antes });
        }
      }
    }
  }
  return {
    records: [...records.values()].sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : a.ejercicioId - b.ejercicioId)),
    primeras: primeras.sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : a.ejercicioId - b.ejercicioId)),
  };
}

/** Marca vigente de cada ejercicio y el día en que se alcanzó por primera vez (sesiones de todo el historial). */
export function recordsHistoricos(sesiones: Sesion[], medidas: Map<number, Medida>): RecordHistorico[] {
  const mejor = new Map<number, RecordHistorico>();
  for (const s of sesiones) {
    for (const l of s.lineas) {
      const m = medidaDeEj(medidas, l.ejercicioId);
      const marca = marcaLinea(l, m);
      if (!marca) continue;
      const antes = mejor.get(l.ejercicioId);
      if (!antes || valor(m, marca) > valor(m, antes.marca)) mejor.set(l.ejercicioId, { ejercicioId: l.ejercicioId, marca, fecha: s.fecha });
    }
  }
  return [...mejor.values()];
}
