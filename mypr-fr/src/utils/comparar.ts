// Tipos, normalizadores y textos de la página Comparar (docs/DISENO-estadisticas-comparar.md §4 y §5.7). Puro: sin DOM ni reloj.
// Los normalizadores toleran campos ausentes o desconocidos (Worker más nuevo o más antiguo) y nunca lanzan.

export type RolRelacion = 'invita' | 'acepta';
export type EstadoRelacion = 'invitada' | 'por_confirmar' | 'activa';

export interface Relacion {
  id: string;
  estado: EstadoRelacion;
  rol: RolRelacion;
  /** null mientras la relación está solo invitada */
  apodo: string | null;
  misMarcas: boolean;
  marcasActivas: boolean;
  /** Milisegundos desde la época; null si ya está activa */
  caducaEn: number | null;
}
export interface EstadoComparar { apodo: string | null; relaciones: Relacion[] }

export type Ganador = 'yo' | 'otro' | 'empate' | null;
/** `recorte`: 'inicio' = el servidor retrasó el INICIO hasta la primera semana en común (§4.5); 'maximo' = se limitó a 156 semanas */
export interface Periodo { desde: string; hasta: string; semanas: number; recortado: boolean; recorte: 'inicio' | 'maximo' | null }
export interface PersonaConstancia { cumplidas: number; racha: number; actual: number; porSemana: boolean[] }
export interface Constancia { minDias: number; ganador: Ganador; motivo: 'semanas' | 'racha'; yo: PersonaConstancia; otro: PersonaConstancia }
export interface Duracion { mediaSeg: number | null; totalSeg: number | null; medidas: number }
export interface PersonaRitmo { sesiones: number; series: number; duracion: Duracion | null }
export interface Ritmo { yo: PersonaRitmo; otro: PersonaRitmo }
export interface PersonaHora { n: number; manana: number | null; tarde: number | null; noche: number | null }
export interface Extras {
  volumen: { yo: { mediaSemanaKg: number; totalKg: number }; otro: { mediaSemanaKg: number; totalKg: number } };
  hora: { yo: PersonaHora; otro: PersonaHora };
  records: { yo: number; otro: number };
}
export interface Zona { id: string; nombre: string; yo: number; otro: number }
export interface Marca { kg: number | null; cantidad: number; mejora: number | null }
export interface EjercicioComun { nombre: string; unitat: string; usaPes: boolean; mejor: 'yo' | 'otro' | 'igual'; yo: Marca; otro: Marca }
export interface Ejercicios { activo: boolean; motivo: 'yo' | 'otro' | null; total: number; lista: EjercicioComun[] }
export interface Juntos { sesiones: number; series: number; semanasALaVez: number }
export interface Comparacion {
  otroApodo: string;
  /** null = aún no hay una semana completa en común */
  periodo: Periodo | null;
  disponibleDesde: string | null;
  constancia: Constancia | null;
  ritmo: Ritmo | null;
  extras: Extras | null;
  zonas: Zona[];
  ejercicios: Ejercicios | null;
  juntos: Juntos | null;
}

/* ----------------------------- Normalizadores ----------------------------- */

const esObj = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, def = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : def);
const numONull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const txt = (v: unknown, def = ''): string => (typeof v === 'string' ? v : def);

/** Las marcas de tiempo del servidor pueden venir en segundos o en milisegundos */
export const aMilisegundos = (v: unknown): number | null => {
  const n = numONull(v);
  if (n === null || n <= 0) return null;
  return n < 1e11 ? n * 1000 : n;
};

export function normalizarEstado(raw: unknown): EstadoComparar | null {
  if (!esObj(raw)) return null;
  const relaciones: Relacion[] = [];
  for (const r of Array.isArray(raw.relaciones) ? raw.relaciones : []) {
    if (!esObj(r) || typeof r.id !== 'string') continue;
    if (r.estado !== 'invitada' && r.estado !== 'por_confirmar' && r.estado !== 'activa') continue;
    relaciones.push({
      id: r.id, estado: r.estado, rol: r.rol === 'acepta' ? 'acepta' : 'invita',
      apodo: typeof r.apodo === 'string' && r.apodo ? r.apodo : null,
      misMarcas: r.misMarcas !== false, marcasActivas: r.marcasActivas === true, caducaEn: aMilisegundos(r.caducaEn),
    });
  }
  return { apodo: typeof raw.apodo === 'string' && raw.apodo ? raw.apodo : null, relaciones };
}

const persona = (p: unknown): PersonaConstancia => {
  const o = esObj(p) ? p : {};
  return { cumplidas: num(o.cumplidas), racha: num(o.racha), actual: num(o.actual), porSemana: Array.isArray(o.porSemana) ? o.porSemana.map((x: unknown) => x === true) : [] };
};
const duracion = (d: unknown): Duracion | null => (esObj(d) ? { mediaSeg: numONull(d.mediaSeg), totalSeg: numONull(d.totalSeg), medidas: num(d.medidas) } : null);
const ritmoDe = (p: unknown): PersonaRitmo => {
  const o = esObj(p) ? p : {};
  return { sesiones: num(o.sesiones), series: num(o.series), duracion: duracion(o.duracion) };
};
const vol = (v: unknown) => { const o = esObj(v) ? v : {}; return { mediaSemanaKg: Math.max(0, num(o.mediaSemanaKg)), totalKg: Math.max(0, num(o.totalKg)) }; };
const horaP = (v: unknown): PersonaHora => { const o = esObj(v) ? v : {}; return { n: num(o.n), manana: numONull(o.manana), tarde: numONull(o.tarde), noche: numONull(o.noche) }; };
const marca = (m: unknown): Marca => {
  const o = esObj(m) ? m : {};
  return { kg: numONull(o.kg), cantidad: num(o.cantidad), mejora: numONull(o.mejora) };
};

export function normalizarComparacion(raw: unknown): Comparacion | null {
  if (!esObj(raw)) return null;
  const p = esObj(raw.periodo) && typeof raw.periodo.desde === 'string' && typeof raw.periodo.hasta === 'string'
    ? { desde: raw.periodo.desde, hasta: raw.periodo.hasta, semanas: num(raw.periodo.semanas), recortado: raw.periodo.recortado === true, recorte: raw.periodo.recorte === 'maximo' ? 'maximo' as const : raw.periodo.recorte === 'inicio' || raw.periodo.recortado === true ? 'inicio' as const : null } : null;
  const c = esObj(raw.constancia) ? raw.constancia : null;
  const e = esObj(raw.ejercicios) ? raw.ejercicios : null;
  const j = esObj(raw.juntos) ? raw.juntos : null;
  const r = esObj(raw.ritmo) ? raw.ritmo : null;
  return {
    otroApodo: txt(esObj(raw.otro) ? raw.otro.apodo : '', 'La otra persona') || 'La otra persona',
    periodo: p,
    disponibleDesde: typeof raw.disponibleDesde === 'string' ? raw.disponibleDesde : null,
    constancia: p && c ? {
      minDias: num(c.minDias, 2), ganador: c.ganador === 'yo' || c.ganador === 'otro' || c.ganador === 'empate' ? c.ganador : null,
      motivo: c.motivo === 'racha' ? 'racha' : 'semanas', yo: persona(c.yo), otro: persona(c.otro),
    } : null,
    ritmo: p && r ? { yo: ritmoDe(r.yo), otro: ritmoDe(r.otro) } : null,
    extras: p && esObj(raw.extras) ? {
      volumen: { yo: vol(esObj(raw.extras.volumen) ? raw.extras.volumen.yo : null), otro: vol(esObj(raw.extras.volumen) ? raw.extras.volumen.otro : null) },
      hora: { yo: horaP(esObj(raw.extras.hora) ? raw.extras.hora.yo : null), otro: horaP(esObj(raw.extras.hora) ? raw.extras.hora.otro : null) },
      records: { yo: Math.max(0, num(esObj(raw.extras.records) ? raw.extras.records.yo : 0)), otro: Math.max(0, num(esObj(raw.extras.records) ? raw.extras.records.otro : 0)) },
    } : null,
    zonas: p && Array.isArray(raw.zonas) ? raw.zonas.filter(esObj).map((z) => ({ id: txt(z.id), nombre: txt(z.nombre), yo: Math.max(0, num(z.yo)), otro: Math.max(0, num(z.otro)) })).filter((z) => z.id) : [],
    ejercicios: p && e ? {
      activo: e.activo !== false, motivo: e.motivo === 'yo' || e.motivo === 'otro' ? e.motivo : null, total: num(e.total),
      lista: (Array.isArray(e.lista) ? e.lista : []).filter(esObj).map((x) => ({
        nombre: txt(x.nombre), unitat: txt(x.unitat, 'reps'), usaPes: x.usaPes !== false,
        mejor: x.mejor === 'yo' || x.mejor === 'otro' ? x.mejor : 'igual', yo: marca(x.yo), otro: marca(x.otro),
      })).filter((x) => x.nombre).slice(0, 30),
    } : null,
    juntos: p && j ? { sesiones: num(j.sesiones), series: num(j.series), semanasALaVez: num(j.semanasALaVez) } : null,
  };
}

/* ----------------------------- Código e invitación ----------------------------- */

export const ALFABETO_CODIGO = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';

/** Mayúsculas y solo letras o números: acepta minúsculas, espacios y guiones */
export const normalizarCodigo = (s: string): string => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
/** El código real tiene 10 caracteres del alfabeto sin ambiguos */
export const codigoValido = (s: string): boolean => { const c = normalizarCodigo(s); return c.length === 10 && [...c].every((ch) => ALFABETO_CODIGO.includes(ch)); };
/** XXXX-XXXX-XX (lo que se escribe hasta ahora, sin rellenar) */
export const formatearCodigo = (s: string): string => { const c = normalizarCodigo(s).slice(0, 10); return [c.slice(0, 4), c.slice(4, 8), c.slice(8)].filter(Boolean).join('-'); };

/** Mensaje de validación del apodo (2 a 20 caracteres, sin caracteres invisibles) o null si vale. Misma regla que el Worker. */
export function errorApodo(bruto: string): string | null {
  const s = bruto.normalize('NFC').trim();
  if ([...s].length < 2) return 'El apodo necesita al menos 2 caracteres.';
  if ([...s].length > 20) return 'El apodo admite como máximo 20 caracteres.';
  if (/[\p{C}\p{Zl}\p{Zp}\u115F\u1160\u3164\uFFA0\u2800\u034F\uFE00-\uFE0F]/u.test(s) || /\p{M}{3,}/u.test(s)) return 'El apodo tiene caracteres que no se pueden usar.';
  if (/\p{Script=Latin}/u.test(s) && /[\p{Script=Cyrillic}\p{Script=Greek}]/u.test(s)) return 'No mezcles alfabetos distintos en el apodo.';
  if (!/[\p{L}\p{N}]/u.test(s)) return 'El apodo debe tener alguna letra o número.';
  return null;
}
export const limpiarApodo = (s: string): string => s.normalize('NFC').trim();

const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
/** «jue 24 dic, 18:40» en la hora del dispositivo */
export function textoCaducidad(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${DIAS[d.getDay()]} ${d.getDate()} ${MESES[d.getMonth()]}, ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/* ----------------------------- Cifras ----------------------------- */

const fmt = (n: number, dec: number): string => n.toLocaleString('es-ES', { minimumFractionDigits: 0, maximumFractionDigits: dec, useGrouping: 'always' as unknown as boolean });
/** Cifra con coma decimal y hasta `dec` decimales */
export const formatoNumero = fmt;
/** Cifra con un decimal; un valor positivo menor que 0,1 se escribe «<0,1» para que no parezca 0 */
export const textoCifra = (v: number): string => (v > 0 && v < 0.05 ? '<0,1' : fmt(v, 1));
/** Media por semana con un decimal (incluye las semanas en blanco) */
export const porSemana = (total: number, semanas: number): number => (semanas > 0 ? Math.round((total / semanas) * 10) / 10 : 0);

export const MIN_SESIONES_DURACION = 3;
/** Duración visible solo con 3 sesiones medidas o más; si no, null («Sin datos suficientes») */
export function duracionVisible(p: PersonaRitmo): { media: number; total: number; aproximada: boolean } | null {
  const d = p.duracion;
  if (!d || d.medidas < MIN_SESIONES_DURACION || d.mediaSeg === null || d.totalSeg === null) return null;
  // Con menos del 80 % de sesiones medidas el total es un mínimo
  return { media: d.mediaSeg, total: d.totalSeg, aproximada: p.sesiones > 0 && d.medidas / p.sesiones < 0.8 };
}
/** 3720 → «62 min»; 4000 s → «1 h 7 min» desde 2 h, «38 h» */
export function textoDuracionMedia(seg: number): string {
  const min = Math.round(seg / 60);
  if (min < 120) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}
export function textoDuracionTotal(seg: number): string {
  const h = seg / 3600;
  if (h < 2) return `${Math.round(seg / 60)} min`;
  return `${fmt(Math.round(h * (h < 10 ? 10 : 1)) / (h < 10 ? 10 : 1), 1)} h`;
}

/* ----------------------------- Constancia (§4.6, §4.9) ----------------------------- */

export const SEMANAS_MINIMAS_VEREDICTO = 4;
/** A partir de aquí la tira de celdas se sustituye por una barra «41 de 52» */
export const MAX_CELDAS = 26;

const plural = (n: number, uno: string, varios: string) => (n === 1 ? uno : varios);

export interface VeredictoConstancia { titular: string; detalle: string | null; ganador: Ganador }
/**
 * Se nombra a quien va por delante, nunca a quien va por detrás. Con una diferencia grande (el doble o más) no hay cifra en el titular.
 * Sin 4 semanas en común no hay veredicto.
 */
export function veredictoConstancia(c: Constancia, apodoOtro: string): VeredictoConstancia {
  const semanas = Math.max(c.yo.porSemana.length, c.otro.porSemana.length);
  if (semanas < SEMANAS_MINIMAS_VEREDICTO || c.ganador === null) {
    return { titular: 'Aún sin veredicto', detalle: `Con ${SEMANAS_MINIMAS_VEREDICTO} semanas en común diremos quién es más constante. Hasta ahora: ${semanas} ${plural(semanas, 'semana', 'semanas')}.`, ganador: null };
  }
  if (c.ganador === 'empate') return { titular: 'Vais iguales', detalle: null, ganador: 'empate' };
  const yoGana = c.ganador === 'yo';
  const delante = yoGana ? c.yo : c.otro;
  const detras = yoGana ? c.otro : c.yo;
  if (c.motivo === 'racha' || delante.cumplidas === detras.cumplidas) {
    return { titular: yoGana ? 'Tú, por la racha más larga' : `${apodoOtro}, por la racha más larga`, detalle: 'Habéis cumplido las mismas semanas.', ganador: c.ganador };
  }
  const dif = delante.cumplidas - detras.cumplidas;
  if (delante.cumplidas >= detras.cumplidas * 2) {
    return { titular: yoGana ? 'Llevas más semanas cumplidas' : `${apodoOtro} lleva más semanas cumplidas`, detalle: null, ganador: c.ganador };
  }
  const por = dif === 1 ? 'por una semana' : `por ${dif} semanas`;
  return { titular: yoGana ? `Tú, ${por}` : `${apodoOtro}, ${por}`, detalle: null, ganador: c.ganador };
}

/** Lunes de cada semana del período (para la tabla de semanas). `desde` es un lunes. */
export function lunesDeSemanas(desde: string, n: number): string[] {
  const base = Date.parse(`${desde}T00:00:00Z`);
  return Array.from({ length: n }, (_, i) => new Date(base + i * 7 * 86_400_000).toISOString().slice(0, 10));
}
/** Semanas en las que ambos cumplieron, calculado en el cliente solo para comprobar el contrato en pruebas */
export const semanasALaVez = (c: Constancia): number => c.yo.porSemana.reduce((n, v, i) => n + (v && c.otro.porSemana[i] ? 1 : 0), 0);

/* ----------------------------- Zonas (§4.6, §4.8) ----------------------------- */

export const ZONAS_RADAR: readonly { id: string; nombre: string; corto: string[] }[] = [
  { id: 'pecho', nombre: 'Pecho', corto: ['Pecho'] },
  { id: 'hombros', nombre: 'Hombros', corto: ['Hombros'] },
  { id: 'brazos', nombre: 'Brazos', corto: ['Brazos'] },
  { id: 'core', nombre: 'Core', corto: ['Core'] },
  { id: 'cuadriceps', nombre: 'Cuádriceps', corto: ['Cuádriceps'] },
  { id: 'gemelos', nombre: 'Gemelos', corto: ['Gemelos'] },
  { id: 'femoral_gluteo', nombre: 'Femoral y glúteo', corto: ['Femoral', 'y glúteo'] },
  { id: 'espalda', nombre: 'Espalda', corto: ['Espalda'] },
];

export type ModoZonas = 'series' | 'reparto';
export interface FilaZona { id: string; nombre: string; corto: string[]; yo: number; otro: number }

/** Las ocho zonas fijas, en orden. Una zona ausente vale 0. «otros» queda fuera del radar. */
export function valoresZonas(zonas: readonly Zona[], modo: ModoZonas, semanas: number): FilaZona[] {
  const por = new Map(zonas.map((z) => [z.id, z]));
  const base = ZONAS_RADAR.map((z) => ({ id: z.id, nombre: por.get(z.id)?.nombre || z.nombre, corto: [...z.corto], yo: por.get(z.id)?.yo ?? 0, otro: por.get(z.id)?.otro ?? 0 }));
  if (modo === 'series') return base.map((f) => ({ ...f, yo: semanas > 0 ? f.yo / semanas : 0, otro: semanas > 0 ? f.otro / semanas : 0 }));
  const ty = base.reduce((n, f) => n + f.yo, 0);
  const to = base.reduce((n, f) => n + f.otro, 0);
  const pct = (v: number, t: number) => (t > 0 ? (v / t) * 100 : 0);
  return base.map((f) => ({ ...f, yo: pct(f.yo, ty), otro: pct(f.otro, to) }));
}

/** Otros: series de grupos que no encajan en las ocho zonas (solo en la tabla) */
export const zonaOtros = (zonas: readonly Zona[]): Zona | null => zonas.find((z) => z.id === 'otros') ?? null;
export const sumaZonas = (filas: readonly FilaZona[], quien: 'yo' | 'otro'): number => filas.reduce((n, f) => n + f[quien], 0);

/** Texto para `role="img"`: dónde más diferencia hay, con las cifras de cada persona */
export function resumenRadar(filas: readonly FilaZona[], modo: ModoZonas, apodoOtro: string): string {
  const intro = modo === 'series' ? 'Series por semana y zona.' : 'Reparto del trabajo por zona, en porcentaje.';
  const hayYo = sumaZonas(filas, 'yo') > 0;
  const hayOtro = sumaZonas(filas, 'otro') > 0;
  if (!hayYo && !hayOtro) return `${intro} Sin series en el período.`;
  if (!hayYo) return `${intro} Tú no tienes series en el período; se dibuja solo ${apodoOtro}.`;
  if (!hayOtro) return `${intro} ${apodoOtro} no tiene series en el período; se dibuja solo lo tuyo.`;
  const sufijo = modo === 'reparto' ? ' %' : '';
  let mejor = filas[0];
  for (const f of filas) if (Math.abs(f.yo - f.otro) > Math.abs(mejor.yo - mejor.otro)) mejor = f;
  if (mejor.yo === mejor.otro) return `${intro} Vais igual en todas las zonas.`;
  return `${intro} Donde más diferencia hay: ${mejor.nombre.toLowerCase()}, tú ${textoCifra(mejor.yo)}${sufijo} y ${apodoOtro} ${textoCifra(mejor.otro)}${sufijo}.`;
}

/* ----------------------------- Ejercicios (§4.6) ----------------------------- */

const UNIDAD: Record<string, string> = { reps: 'reps', s: 's', m: 'm' };
const unidadDe = (unitat: string) => UNIDAD[unitat] ?? unitat;

/** «82,5 kg × 6», «45 s», «12 reps» */
export function textoMarca(e: EjercicioComun, m: Marca): string {
  const u = unidadDe(e.unitat);
  if (e.usaPes && m.kg !== null) return `${fmt(m.kg, 2)} kg × ${fmt(m.cantidad, 2)}${u === 'reps' ? '' : ` ${u}`}`;
  return `${fmt(m.cantidad, 2)} ${u}`;
}
/** «+2,5 kg» (con peso) o «+3 reps»; null si no hay marca previa */
export function textoMejora(e: EjercicioComun, m: Marca): string | null {
  if (m.mejora === null) return null;
  if (m.mejora <= 0) return 'Sin marca nueva';
  return `+${fmt(m.mejora, 2)} ${e.usaPes && m.kg !== null ? 'kg' : unidadDe(e.unitat)}`;
}
