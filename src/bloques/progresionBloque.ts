// Objetivo de hoy de cada eje del bloque: adaptador sobre la doble progresión de progresion.ts.
// Impone el rango del eje (continuidad), el incremento del eje o el de la memoria y el RIR de la semana, y aplica el tipo de
// semana (intensificación, descarga, puesta a punto, competición), la reentrada y la vuelta tras un parón.
// Función pura: el modelo recibe estas cifras ya hechas y solo decide y justifica.
import { objetivoHoy, fmtSeries, RIR_POR_DEFECTO, type Exposicion, type Incrementos, type SerieExp, type TipoObjetivo } from '../progresion';
import type { Medida } from '../medidas';
import type { Eje, SemanaPlan } from './plan';

export interface OpcionesDia {
  /** Incrementos guardados en la memoria del coach */
  incrementos?: Incrementos;
  /** Días sin entrenar (≥14: cargas −10 %, ≥28: −20 %) */
  paronDias?: number | null;
  /** Primera semana de un bloque de reentrada: cargas −15 % y RIR 4 */
  reentrada?: boolean;
}

export type TipoObjetivoEje = TipoObjetivo | 'descarga' | 'puesta_a_punto' | 'competicion' | 'fija' | 'calibrar';

export interface ObjetivosEje {
  rango: { min: number; max: number } | null;
  rirObjetivo: number;
  /** Series objetivo de hoy (vacío = sin historial: calibrar) */
  normal: SerieExp[];
  /** Mismas cargas que la última vez, una serie menos (mín. 2) y RIR +1 */
  cansado: SerieExp[];
  rirCansado: number;
  /** Poco tiempo: las mismas series (los accesorios van en superserie y el tope de series lo fija la sesión) */
  pocoTiempo: SerieExp[];
  tipo: TipoObjetivoEje;
  /** RIR muy por encima del objetivo en el techo: la carga sube dos incrementos */
  dobleIncremento: boolean;
  incremento: number;
  ultima: Exposicion | null;
  rirMedio: number | null;
  aviso: string | null;
  /** Línea lista para el contexto del modelo */
  texto: string;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const redondea = (kg: number, paso: number, tope?: number) => {
  const p = paso > 0 ? paso : 2.5;
  const r = r2(Math.round(kg / p) * p);
  return tope !== undefined && r >= tope ? r2(Math.max(0, tope - p)) : r;
};
const maxKg = (sets: SerieExp[]) => Math.max(...sets.map(s => s.kg));
const clona = (s: SerieExp[]): SerieExp[] => s.map(x => ({ kg: x.kg, reps: x.reps }));
const fmtRir = (n: number | null) => (n === null ? '—' : String(Math.round(n * 10) / 10).replace('.', ','));

/** Rango del eje en esta semana: en intensificación baja 2 repeticiones (mínimo 3) */
export function rangoDeSemana(eje: Pick<Eje, 'repsMin' | 'repsMax'>, tipo: SemanaPlan['tipo'], medida: Medida): { min: number; max: number } | null {
  if (medida.unitat !== 'reps') return null;
  if (tipo !== 'intensificacion') return { min: eje.repsMin, max: eje.repsMax };
  const max = Math.max(3, eje.repsMax - 2);
  return { min: Math.min(max, Math.max(3, eje.repsMin - 2)), max };
}

export function objetivosDelDia(
  eje: Eje, nombre: string, medida: Medida, exposiciones: Exposicion[], semana: Pick<SemanaPlan, 'tipo' | 'rir' | 'factorVolumen'>, opts: OpcionesDia = {},
): ObjetivosEje {
  const rirSemana = opts.reentrada ? Math.max(semana.rir, 4) : semana.rir;
  const rango = rangoDeSemana(eje, semana.tipo, medida);
  const o = objetivoHoy(exposiciones, medida, nombre, opts.incrementos ?? {}, { ...(rango ? { rango } : {}), incrementoKg: eje.incrementoKg, rirObjetivo: semana.rir });
  const ultima = o.ultima;
  const inc = o.incremento;
  const base = { rango, rirObjetivo: rirSemana, rirCansado: rirSemana + 1, incremento: inc, ultima, rirMedio: o.rirMedio, aviso: o.aviso };

  if (!ultima) {
    return { ...base, normal: [], cansado: [], pocoTiempo: [], tipo: 'calibrar', dobleIncremento: false, texto: `- ${nombre} (ej. ${eje.exerciseId}) · ${rango ? `${rango.min}-${rango.max}` : 'sin rango'} · sin historial: calibra con una carga conservadora (RIR 3) y avísalo` };
  }

  let tipo: TipoObjetivoEje = o.tipo;
  let normal = clona(o.objetivo);
  let doble = false;
  const usaCarga = medida.usaPes && maxKg(ultima.sets) > 0;
  const topKg = maxKg(ultima.sets);
  const n = ultima.sets.length;

  if (eje.progresion === 'fija') {
    tipo = 'fija';
    normal = clona(ultima.sets);
  } else if (semana.tipo === 'descarga' || semana.tipo === 'puesta_a_punto') {
    // Misma carga que la última vez y la mitad de las series (descarga y puesta a punto con la intensidad mantenida)
    tipo = semana.tipo;
    const m = Math.min(n, Math.max(2, Math.ceil(n * semana.factorVolumen)));
    normal = clona(ultima.sets).slice(0, m);
  } else if (semana.tipo === 'competicion') {
    // Solo activación (opinión práctica): pocas series, carga ligera
    tipo = 'competicion';
    const m = Math.min(n, 2);
    normal = ultima.sets.slice(0, m).map(s => ({ kg: usaCarga ? redondea(s.kg * 0.7, inc || 2.5, s.kg) : s.kg, reps: medida.unitat === 'reps' ? Math.min(s.reps, eje.repsMin) : s.reps }));
  } else {
    if (semana.tipo === 'intensificacion' && usaCarga && medida.unitat === 'reps' && rango) {
      const repsUlt = Math.max(...ultima.sets.filter(s => s.kg === topKg).map(s => s.reps));
      if (repsUlt > rango.max) {
        // Se viene de un rango de más repeticiones: misma 1RM estimada con menos repeticiones y la carga recalculada
        const e1 = topKg * (1 + (repsUlt + (o.rirMedio ?? RIR_POR_DEFECTO)) / 30);
        const kgNuevo = Math.max(topKg, redondea(e1 / (1 + (rango.max + rirSemana) / 30), inc || 2.5));
        normal = ultima.sets.map(s => (s.kg === topKg ? { kg: kgNuevo, reps: rango.max } : { kg: s.kg, reps: Math.min(s.reps, rango.max) }));
        tipo = 'subir_carga';
      }
    }
    if (tipo === 'subir_carga' && usaCarga && inc > 0 && o.rirMedio !== null && o.rirMedio >= rirSemana + 2 && semana.tipo !== 'intensificacion') {
      // Tope del rango con mucho margen (RIR ≥ objetivo + 2): doble incremento
      const topNuevo = maxKg(normal);
      normal = normal.map(s => (s.kg === topNuevo ? { kg: r2(s.kg + inc), reps: s.reps } : s));
      doble = true;
    }
    if (opts.reentrada && usaCarga) {
      normal = normal.map(s => ({ kg: redondea(s.kg * 0.85, inc || 2.5, s.kg), reps: s.reps }));
    } else if ((opts.paronDias ?? 0) >= 14 && usaCarga) {
      const f = (opts.paronDias ?? 0) >= 28 ? 0.8 : 0.9;
      normal = normal.map(s => ({ kg: redondea(s.kg * f, inc || 2.5, s.kg), reps: s.reps }));
    }
  }

  // Variante «cansado»: misma carga que la última vez, una serie menos (mínimo 2) y RIR +1. En semanas ya ligeras no cambia.
  const ligera = tipo === 'descarga' || tipo === 'puesta_a_punto' || tipo === 'competicion' || tipo === 'fija';
  const sets0 = clona(ultima.sets);
  const cansado = ligera ? clona(normal) : sets0.slice(0, Math.max(Math.min(2, sets0.length), sets0.length - 1));

  const hoyTop = normal.length ? maxKg(normal) : 0;
  const pistaCarga = usaCarga && inc > 0 && !ligera && !doble
    ? ` · si sale con RIR ≥ ${rirSemana + 2} → ${r2(hoyTop + 2 * inc)} kg`
    : '';
  const etiqueta = tipo === 'descarga' ? ' · DESCARGA: misma carga, menos series'
    : tipo === 'puesta_a_punto' ? ' · PUESTA A PUNTO: misma carga, menos series'
    : tipo === 'competicion' ? ' · ACTIVACIÓN (opinión práctica)'
    : tipo === 'fija' ? ' · FIJO (no progresa salvo que el usuario lo pida)'
    : doble ? ' · DOBLE INCREMENTO (RIR muy alto)'
    : '';
  const ajuste = opts.reentrada ? ' · REENTRADA −15 %' : (opts.paronDias ?? 0) >= 14 ? ` · VUELTA TRAS ${opts.paronDias} DÍAS: carga reducida` : '';
  const rangoTxt = rango ? `${rango.min}-${rango.max}` : 'sin rango';
  const texto = `- ${nombre} (ej. ${eje.exerciseId}) · ${rangoTxt} · última ${fmtSeries(ultima.sets, medida)} (RIR ${fmtRir(o.rirMedio)}) → HOY ${fmtSeries(normal, medida)}${pistaCarga}${etiqueta}${ajuste}${o.aviso && !ligera ? ` · ATENCIÓN: ${o.aviso}` : ''}`;
  return { ...base, normal, cansado, pocoTiempo: clona(normal), tipo, dobleIncremento: doble, texto };
}
