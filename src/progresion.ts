// Progresión por ejercicio calculada en código (doble progresión). Función pura y testeable.
// El modelo recibe el «objetivo de hoy» ya hecho y solo decide y justifica; no hace la aritmética.
// No depende de coachAnalysis (que la usa): trabaja con «exposiciones» (una sesión de un ejercicio).

import type { Medida } from './medidas';

const DAY = 86400;

export interface SerieExp { kg: number; reps: number; /** RIR registrado (0-10); ausente = sin dato */ rir?: number | null }
/** Una sesión de un ejercicio: series de trabajo (sin aproximación), en orden */
export interface Exposicion { fecha: number; sets: SerieExp[] }

export type TipoEquipo = 'barra' | 'mancuerna' | 'polea' | 'maquina';
/** Incrementos de carga en kg guardados por el usuario (memoria del coach); lo que falte usa el valor por defecto */
export interface Incrementos {
  barra?: number;
  /** kg por mancuerna */
  mancuerna?: number;
  polea?: number;
  maquina?: number;
  /** El usuario anota la suma de las dos mancuernas (el incremento registrado es el doble) */
  mancuernasEnSuma?: boolean;
}

export const INCREMENTOS_DEFECTO: Required<Omit<Incrementos, 'mancuernasEnSuma'>> = { barra: 2.5, mancuerna: 2, polea: 2.5, maquina: 2.5 };
export const RIR_POR_DEFECTO = 2;
/** Un ejercicio cuenta como estancado si lleva al menos este número de semanas sin mejorar (más kg o más reps con el mismo kg) */
export const SEMANAS_ESTANCADO = 3;
export const RANGOS = [
  { min: 3, max: 6 }, { min: 6, max: 8 }, { min: 8, max: 12 }, { min: 12, max: 15 }, { min: 15, max: 20 },
] as const;

/**
 * subir_carga / subir_reps / subir_cantidad: doble progresión.
 * mantener: RIR 0 en la última sesión, no se sube la carga.
 * bajar_carga: ajuste de ~5 % de CARGA tras caer varias sesiones (no es la descarga de volumen).
 */
export type TipoObjetivo = 'sin_historial' | 'subir_carga' | 'subir_reps' | 'subir_cantidad' | 'mantener' | 'bajar_carga';

export interface ObjetivoHoy {
  tipo: TipoObjetivo;
  rango: { min: number; max: number } | null;
  /** Series objetivo (kg y cantidad); vacío si no hay historial */
  objetivo: SerieExp[];
  incremento: number;
  /** Semanas sin mejorar (null = no estancado) */
  estancadoSemanas: number | null;
  /** Aviso para el modelo: estancamiento, RIR... */
  aviso: string | null;
  ultima: Exposicion | null;
  /** RIR medio de las series con la carga máxima de la última sesión (null = sin dato) */
  rirMedio: number | null;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function tipoEquipo(nombre: string): TipoEquipo {
  const n = nombre.toLowerCase();
  if (/mancuerna|dumbbell|\bdb\b/.test(n)) return 'mancuerna';
  if (/polea|cable|jal[oó]n|face ?pull|pushdown|extensi[oó]n de tr[ií]ceps/.test(n)) return 'polea';
  if (/m[aá]quina|prensa|pec ?deck|smith|hack|multipower|hammer strength|curl femoral|extensi[oó]n de cu[aá]dr|aductor|abductor|gemelo/.test(n)) return 'maquina';
  return 'barra';
}

/** Incremento de carga (en el valor que anota el usuario) para un ejercicio */
export function incrementoDe(nombre: string, inc: Incrementos = {}): number {
  const eq = tipoEquipo(nombre);
  if (eq === 'mancuerna') {
    const porMancuerna = inc.mancuerna ?? INCREMENTOS_DEFECTO.mancuerna;
    return inc.mancuernasEnSuma ? porMancuerna * 2 : porMancuerna;
  }
  return inc[eq] ?? INCREMENTOS_DEFECTO[eq];
}

/**
 * Lee los incrementos que el usuario dejó en la memoria del coach. Formato canónico (el que pide el prompt):
 * «Incrementos: barra 2,5 kg; mancuerna 2 kg por mancuerna; polea 2,5 kg; máquina 2,5 kg; mancuernas anotadas por unidad|en suma».
 * También entiende frases libres: cada incremento se asigna a su propio equipo (partiendo por «y», comas y puntos y comas),
 * «discos de X kg» cuenta como un salto de 2·X (discos por lado) solo para la barra, y las negaciones («no la suma»)
 * dejan las mancuernas por unidad.
 */
export function incrementosDeMemoria(memorias: { Text: string }[]): Incrementos {
  const out: Incrementos = {};
  const claves: [keyof Omit<Incrementos, 'mancuernasEnSuma'>, RegExp][] = [
    ['mancuerna', /mancuerna/i], ['polea', /polea/i], ['maquina', /m[a\u00e1]quina/i], ['barra', /barra/i],
  ];
  for (const m of memorias) {
    const text = m.Text || '';
    if (/mancuerna/i.test(text)) {
      if (/\bno\b[^.;]*suma|por unidad|una mancuerna|cada mancuerna|por mancuerna cargada/i.test(text)) out.mancuernasEnSuma = false;
      else if (/\ben suma\b|la suma|suma de|las dos mancuernas|ambas mancuernas|peso total/i.test(text)) out.mancuernasEnSuma = true;
    }
    for (const frase of text.split(/[.\n]/)) {
      const esIncremento = /incremento|salto|subo|subir|microcarga|\+\s*\d/i.test(frase);
      for (const clausula of frase.split(/\s*(?:;|\sy\s|,\s)\s*/)) {
        const num = clausula.match(/(\d+(?:[.,]\d+)?)\s*kg/i);
        const v = num ? Number(num[1].replace(',', '.')) : NaN;
        if (!(v > 0 && v <= 20)) continue;
        if (/disco/i.test(clausula) && !/incremento|salto|subo|subir/i.test(clausula)) {
          out.barra = v * 2; // discos por lado: el salto real es el doble
          continue;
        }
        if (!esIncremento && !/disco/i.test(clausula)) continue;
        for (const [clave, re] of claves) if (re.test(clausula)) out[clave] = v;
      }
    }
  }
  return out;
}

const maxKg = (e: Exposicion) => Math.max(...e.sets.map(s => s.kg));
/** Series con la carga máxima de la sesión (los back-offs más ligeros no definen el rango) */
const seriesTop = (e: Exposicion) => e.sets.filter(s => s.kg === maxKg(e));
const repsTop = (e: Exposicion) => Math.max(...seriesTop(e).map(s => s.reps));

/** Rango por mediana (la de abajo con un número par) de las reps de las series top de las últimas 3 exposiciones */
export function rangoDe(exposiciones: Exposicion[]): { min: number; max: number } {
  const tops = exposiciones.slice(0, 3).map(repsTop).sort((a, b) => a - b);
  const mediana = tops.length ? tops[Math.floor((tops.length - 1) / 2)] : 10;
  if (mediana <= 5) return { ...RANGOS[0] };
  if (mediana <= 7) return { ...RANGOS[1] };
  if (mediana <= 11) return { ...RANGOS[2] };
  if (mediana <= 14) return { ...RANGOS[3] };
  return { ...RANGOS[4] };
}

/**
 * Rango estable: tras una subida de carga reciente (en las últimas 4 sesiones) se mantiene el rango con el que
 * se decidió la subida (las sesiones anteriores a ella), para que no se desplace por las reps bajas de la carga nueva.
 */
export function rangoEstable(exposiciones: Exposicion[]): { min: number; max: number } {
  const kg0 = maxKg(exposiciones[0]);
  const i = exposiciones.findIndex(e => maxKg(e) < kg0);
  if (i > 0 && i <= 4) return rangoDe(exposiciones.slice(i, i + 3));
  return rangoDe(exposiciones.slice(0, 3));
}

/**
 * Semanas sin mejorar (null = progresa o hay pocos datos). Una sesión «mejora» si sube la carga máxima o, con la misma carga
 * máxima, las reps con ella. Así una subida de carga cuenta como progreso aunque el e1RM baje.
 */
export function semanasEstancado(exposiciones: Exposicion[]): number | null {
  if (exposiciones.length < 3) return null;
  const cron = exposiciones.slice().reverse(); // de la más antigua a la más reciente
  let kgMax = -1;
  let repsDeKg = new Map<number, number>();
  let ultimaMejora = cron[0].fecha;
  for (const e of cron) {
    const kg = maxKg(e);
    const reps = repsTop(e);
    const mejora = kg > kgMax || (kg === kgMax && reps > (repsDeKg.get(kg) ?? 0)) || (kg < kgMax && reps > (repsDeKg.get(kg) ?? Infinity));
    if (mejora) ultimaMejora = e.fecha;
    kgMax = Math.max(kgMax, kg);
    repsDeKg.set(kg, Math.max(reps, repsDeKg.get(kg) ?? 0));
  }
  const semanas = Math.floor((exposiciones[0].fecha - ultimaMejora) / (7 * DAY));
  return semanas >= SEMANAS_ESTANCADO ? semanas : null;
}

/** Redondea al paso de carga del ejercicio y, al bajar, nunca por encima de la carga anterior */
const redondeaKg = (kg: number, paso: number, tope?: number) => {
  const p = paso > 0 ? paso : 2.5;
  const r = r2(Math.round(kg / p) * p);
  return tope !== undefined && r >= tope ? r2(tope - p) : r;
};

const rirMedioDe = (e: Exposicion): number | null => {
  const v = seriesTop(e).map(s => s.rir).filter((x): x is number => typeof x === 'number');
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};

/** Parámetros opcionales que un bloque impone a la doble progresión (sin ellos, el comportamiento es el de siempre) */
export interface OpcionesObjetivo {
  /** Rango de repeticiones impuesto (el del eje del bloque) en lugar de deducirlo del historial */
  rango?: { min: number; max: number };
  /** Incremento de carga fijo (kg del valor que anota el usuario) en lugar del que sale del tipo de equipo */
  incrementoKg?: number;
  /** RIR objetivo: con RIR medio por encima de este +1 el aviso dice que iba sobrado (por defecto RIR_POR_DEFECTO) */
  rirObjetivo?: number;
}

/**
 * Objetivo de hoy de un ejercicio con doble progresión.
 * @param exposiciones sesiones del ejercicio, la más reciente primero
 */
export function objetivoHoy(exposiciones: Exposicion[], medida: Medida, nombre: string, inc: Incrementos = {}, opts: OpcionesObjetivo = {}): ObjetivoHoy {
  const vacias = exposiciones.filter(e => e.sets.length > 0);
  const incremento = medida.usaPes ? (opts.incrementoKg !== undefined && opts.incrementoKg > 0 ? opts.incrementoKg : incrementoDe(nombre, inc)) : 0;
  if (!vacias.length) return { tipo: 'sin_historial', rango: null, objetivo: [], incremento, estancadoSemanas: null, aviso: null, ultima: null, rirMedio: null };

  const ultima = vacias[0];
  const estancado = semanasEstancado(vacias);
  const avisoEstanc = estancado !== null
    ? `estancado ${estancado} semanas: propón una variación del ejercicio o una descarga de volumen (misma carga, ~50 % de las series, una semana)`
    : null;
  const rirMedio = rirMedioDe(ultima);

  // Series de la última sesión; si abandonó una serie a medias, se completa hasta el número de series de la sesión anterior
  const sets = ultima.sets.slice();
  const prev = vacias[1];
  while (prev && sets.length < prev.sets.length) sets.push({ ...sets[sets.length - 1] });
  const topKg = maxKg(ultima);
  const base = { incremento, estancadoSemanas: estancado, ultima, rirMedio };

  // Ejercicios medidos en segundos o metros: la cantidad sube ~10 % en pasos de 5 (o, en su lugar, la carga o el tiempo)
  if (medida.unitat !== 'reps') {
    const paso = 5;
    const minCant = Math.min(...sets.map(s => s.reps));
    const subida = Math.max(paso, Math.round((minCant * 0.1) / paso) * paso);
    const objetivo = sets.map(s => ({ kg: s.kg, reps: s.reps === minCant ? s.reps + subida : s.reps }));
    return { ...base, tipo: 'subir_cantidad', rango: null, objetivo, aviso: avisoEstanc };
  }

  const rango = opts.rango ? { ...opts.rango } : rangoEstable(vacias);
  const topSets = seriesTop(ultima);
  const conCarga = medida.usaPes && topKg > 0;

  // Ajuste de carga (-5 %): solo si las 3 últimas sesiones fueron con la misma carga, las reps cayeron y las 2 últimas
  // quedan por debajo del mínimo del rango con el que se trabajaba. Una subida de carga normal nunca lo dispara.
  const tres = vacias.slice(0, 3);
  if (conCarga && tres.length === 3 && tres.every(e => maxKg(e) === topKg)) {
    const [m0, m1, m2] = tres.map(repsTop);
    const refAntiguo = opts.rango ? rango : rangoDe(vacias.slice(2, 5));
    const ref = refAntiguo.min > rango.min ? refAntiguo : rango;
    if (m0 <= m1 && m0 < m2 && m0 < ref.min && m1 < ref.min) {
      const kgNuevo = redondeaKg(topKg * 0.95, incremento, topKg);
      return { ...base, tipo: 'bajar_carga', rango: ref, objetivo: sets.map(s => ({ kg: kgNuevo, reps: ref.min })), aviso: 'las reps caen con la misma carga en 3 sesiones: baja ~5 % la carga y recupera reps' };
    }
  }

  const todoEnTecho = topSets.every(s => s.reps >= rango.max);
  if (todoEnTecho) {
    // Sin carga (peso corporal): no hay a qué subir carga; se propone carga extra o una variante más difícil
    if (!conCarga) {
      return { ...base, tipo: 'subir_reps', rango, objetivo: sets.map(s => ({ kg: 0, reps: s.reps + 1 })), incremento: 0, aviso: `techo del rango alcanzado sin carga: añade carga externa o una variante más difícil${avisoEstanc ? `; ${avisoEstanc}` : ''}` };
    }
    // Al fallo (RIR 0) no se sube carga aunque se haya llegado al techo
    if (rirMedio !== null && rirMedio <= 0) {
      return { ...base, tipo: 'mantener', rango, objetivo: sets.map(s => ({ kg: s.kg, reps: s.reps })), aviso: `RIR medio 0 (al fallo) con el techo alcanzado: repite la carga y busca más margen antes de subir${avisoEstanc ? `; ${avisoEstanc}` : ''}` };
    }
    return {
      ...base, tipo: 'subir_carga', rango,
      objetivo: sets.map(s => ({ kg: s.kg === topKg ? r2(topKg + incremento) : s.kg, reps: s.kg === topKg ? rango.min : s.reps })),
      aviso: avisoEstanc,
    };
  }

  // Mismas cargas y +1 rep en las series que no llegaron al techo (con tope en el techo)
  const objetivo = sets.map(s => ({ kg: s.kg, reps: s.reps >= rango.max && (s.kg === topKg || !medida.usaPes) ? s.reps : Math.min(rango.max, s.reps + 1) }));
  const umbralSobrado = (opts.rirObjetivo ?? RIR_POR_DEFECTO) + 1;
  const sobrado = rirMedio !== null && rirMedio >= umbralSobrado
    ? `RIR medio ${Math.round(rirMedio * 10) / 10} (≥${umbralSobrado}): iba sobrado; si hoy sale fácil, +2 reps o sube ${incremento || 'la'} kg`
    : null;
  return { ...base, tipo: 'subir_reps', rango, objetivo, aviso: [sobrado, avisoEstanc].filter(Boolean).join('; ') || null };
}

// ---------- Texto ----------

export function fmtCant(kg: number, cantidad: number, m: Medida): string {
  const u = m.unitat === 's' ? 's' : m.unitat === 'm' ? 'm' : '';
  if (!m.usaPes || kg === 0) return m.unitat === 'reps' ? `${cantidad} reps sin peso` : `${cantidad}${u}`;
  return `${kg}kg×${cantidad}${u}`;
}

/** Series agrupadas: 3×60kg×12 · 60kg×12, 60kg×11 */
export function fmtSeries(sets: SerieExp[], m: Medida): string {
  const out: string[] = [];
  let i = 0;
  while (i < sets.length) {
    let j = i;
    while (j + 1 < sets.length && sets[j + 1].kg === sets[i].kg && sets[j + 1].reps === sets[i].reps) j++;
    const n = j - i + 1;
    out.push(`${n > 1 ? n + '×' : ''}${fmtCant(sets[i].kg, sets[i].reps, m)}`);
    i = j + 1;
  }
  return out.join(', ');
}

const dias = (fecha: number, ahora: number) => Math.max(0, Math.floor((ahora - fecha) / DAY));

export interface EntradaProgresion {
  ejercicioId: number;
  nombre: string;
  medida: Medida;
  /** Más reciente primero */
  exposiciones: Exposicion[];
}

const ETIQUETA: Record<TipoObjetivo, string> = {
  subir_carga: 'sube carga',
  subir_reps: 'misma carga, +1 rep',
  subir_cantidad: 'sube la cantidad ~10 %',
  mantener: 'repite carga',
  bajar_carga: 'AJUSTA CARGA −5 %',
  sin_historial: '',
};

/** Línea (una sola) del bloque «PROGRESIÓN POR EJERCICIO»: último resultado y objetivo de hoy */
export function lineaProgresion(e: EntradaProgresion, ahora: number, inc: Incrementos = {}): string {
  const o = objetivoHoy(e.exposiciones, e.medida, e.nombre, inc);
  if (!o.ultima) return `- ${e.nombre} (ej. ${e.ejercicioId}): sin historial reciente`;
  const rir = o.rirMedio !== null ? ` RIR ${Math.round(o.rirMedio * 10) / 10}` : '';
  const nota = o.aviso ? ` · ATENCIÓN: ${o.aviso}` : '';
  return `- ${e.nombre} (ej. ${e.ejercicioId})${o.rango ? ` ${o.rango.min}-${o.rango.max}` : ''} · última hace ${dias(o.ultima.fecha, ahora)}d: ${fmtSeries(o.ultima.sets, e.medida)}${rir} → HOY ${fmtSeries(o.objetivo, e.medida)} (${ETIQUETA[o.tipo]})${nota}`;
}

/**
 * Bloque «PROGRESIÓN POR EJERCICIO»: ejercicios con alguna sesión en las últimas `semanas` semanas, los más recientes primero.
 * Una línea por ejercicio (≈6 KB como máximo con 25).
 */
export function bloqueProgresion(entradas: EntradaProgresion[], ahora: number, opts: { semanas?: number; max?: number; incrementos?: Incrementos } = {}): string {
  const semanas = opts.semanas ?? 12;
  const max = opts.max ?? 25;
  const recientes = entradas
    .filter(e => e.exposiciones.length && ahora - e.exposiciones[0].fecha <= semanas * 7 * DAY)
    .sort((a, b) => b.exposiciones[0].fecha - a.exposiciones[0].fecha)
    .slice(0, max);
  const cab = `RIR objetivo ${RIR_POR_DEFECTO} si no hay dato. Rangos estables entre sesiones. HOY = objetivo calculado: úsalo y explica en una línea si te apartas.`;
  if (!recientes.length) return `${cab}\nSin ejercicios con historial en las últimas ${semanas} semanas.`;
  return `${cab}\n${recientes.map(e => lineaProgresion(e, ahora, opts.incrementos)).join('\n')}`;
}
