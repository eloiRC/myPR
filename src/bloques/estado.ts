// Estado del bloque calculado en código (función pura): semana actual, sesiones hechas y pendientes, sesión sugerida para hoy,
// presupuesto de series, señales (fatiga, semana saltada, parón...) y cumplimiento. El modelo recibe estas cifras ya hechas.
// El volumen por grupo se cuenta IGUAL que en la portada y la revisión semanal (seriesPorGrupo, no ponderado).
import { diaLocal, indiceSemana } from '../resumen';
import { calcularProgresion, e1rm, seriesPorGrupo, type FilaSerie } from '../coachResumen';
import { diasEntre, finDeBloque, indiceSemanaDe, sumaDias, volumenSemana, type BloqueMeta, type PlanJson, type SemanaPlan, type SesionTipo, type TipoAjuste } from './plan';

export interface FilaBloque extends FilaSerie {
  rir?: number | null;
  /** kg y cantidad con que el coach creó la serie (null = serie manual) */
  planKg?: number | null;
  planReps?: number | null;
}
export interface AjusteEntreno { tipo: TipoAjuste | string; motivo?: string }
export interface EntrenoBloque {
  entrenoId: number;
  /** Segundos Unix */
  data: number;
  puntuacion?: number | null;
  blockId?: number | null;
  blockSemana?: number | null;
  blockSesion?: string | null;
  ajuste?: AjusteEntreno | null;
}
export interface EntradaEstado {
  plan: PlanJson;
  meta: BloqueMeta;
  bloqueId?: number;
  /** Series válidas desde el inicio del bloque (o 6 semanas atrás si es más) hasta ahora */
  filas: FilaBloque[];
  /** Entrenos de esas filas con sus datos de bloque */
  entrenos: EntrenoBloque[];
  /** Segundos Unix del último entreno de todo el historial (null = ninguno) */
  ultimoEntreno?: number | null;
  /** Ejercicios del catálogo: para avisar de ejes archivados o borrados */
  catalogo?: Map<number, { nombre: string; archivado: boolean }>;
  grupos?: Map<number, string>;
  /** Día local de hoy (YYYY-MM-DD) y desplazamiento UTC del cliente en minutos */
  hoy: string;
  tzOffsetMin: number;
}

export interface SesionHecha { entrenoId: number; fecha: string; sesion: string; inferida: boolean; ajuste: AjusteEntreno | null }
export interface SesionSugerida { clave: string; motivo: string; extra?: boolean }
/** Unidad de la marca de un eje: kg = 1RM estimado; carga = carga equivalente (tiempo o distancia con peso); reps/s/m = cantidad sin peso */
export type UnidadMarca = 'kg' | 'carga' | 'reps' | 's' | 'm';
export interface Cumplimiento {
  /** Semanas cerradas del bloque con su cumplimiento de sesiones */
  semanas: { n: number; hechas: number; previstas: number; pct: number; volumenPct: number | null; exceso: number[] }[];
  sesionesPct: number | null;
  volumenPct: number | null;
  ejes: { evaluados: number; cumplen: number; progresan: number; total: number; detalle: { exerciseId: number; e1rmInicio: number | null; e1rmAhora: number | null; sube: boolean | null; unidad?: UnidadMarca }[] };
}
export interface EstadoBloque {
  fase: 'previo' | 'en_curso' | 'terminado';
  idx: number;
  total: number;
  semana: SemanaPlan | null;
  proxima: SemanaPlan | null;
  diasQuedan: number;
  hechas: SesionHecha[];
  sesionesHechas: number;
  sesionesPrevistas: number;
  pendientes: string[];
  /** Pendientes que no caben en los días que quedan (con descanso entre grupos compartidos) */
  omitidas: string[];
  /** Ya hay un entreno hecho hoy (día local del usuario): la sesión sugerida es en realidad la siguiente, no la de hoy */
  hoyEntrenado: boolean;
  sugerida: SesionSugerida | null;
  alternativas: SesionSugerida[];
  noRecomendables: SesionSugerida[];
  /** Series de hoy por grupo (reparto de lo que falta de la semana entre las sesiones que quedan, máx. 10) */
  presupuesto: { grupoId: number; min: number; max: number }[];
  volumenSemana: { grupoId: number; hecho: number; min: number; max: number }[];
  /** Señales para el MODELO (nombran herramientas) */
  senales: string[];
  /** Las mismas señales redactadas para el usuario: sin herramientas ni instrucciones al modelo */
  senalesUsuario: string[];
  cumplimiento: Cumplimiento;
  /** Días desde el último entreno (null = nunca) */
  diasSinEntrenar: number | null;
  semanasSinEntrenos: number[];
  /** Ejes que ya no están disponibles (archivados o borrados) */
  ejesNoDisponibles: number[];
}

const DIA = 86400;
const MAX_SERIES_GRUPO_SESION = 10;
/** Solape mínimo (Jaccard) entre los grupos de un entreno y los de una sesión tipo para inferir cuál fue */
export const UMBRAL_JACCARD = 0.3;
const r1 = (n: number) => Math.round(n * 10) / 10;
const nombreG = (g: Map<number, string> | undefined, id: number) => g?.get(id) ?? `Grupo ${id}`;

const jaccard = (a: Set<number>, b: Set<number>) => {
  if (!a.size || !b.size) return 0;
  const inter = [...a].filter(x => b.has(x)).length;
  return inter / (a.size + b.size - inter);
};

/** Sesión tipo de un entreno: la marcada con mark_block_session o la inferida por solape de grupos (sin escribir nada) */
export function sesionDeEntreno(e: EntrenoBloque | undefined, grupos: Set<number>, sesiones: SesionTipo[], bloqueId?: number): { clave: string; inferida: boolean } {
  if (e?.blockSesion && (e.blockSesion === 'libre' || sesiones.some(s => s.clave === e.blockSesion)) && (e.blockId == null || bloqueId == null || e.blockId === bloqueId)) {
    return { clave: e.blockSesion, inferida: false };
  }
  let mejor = { clave: 'libre', j: 0 };
  for (const s of sesiones) {
    const j = jaccard(grupos, new Set(s.grupos));
    if (j >= UMBRAL_JACCARD && j > mejor.j) mejor = { clave: s.clave, j };
  }
  return { clave: mejor.clave, inferida: true };
}

interface Exposicion { entrenoId: number; fecha: number; sets: FilaBloque[] }
function exposicionesDe(filas: FilaBloque[], exerciseId: number): Exposicion[] {
  const m = new Map<number, Exposicion>();
  for (const f of filas) {
    if (f.ejercicioId !== exerciseId) continue;
    const x = m.get(f.entrenoId) ?? { entrenoId: f.entrenoId, fecha: f.data, sets: [] };
    x.sets.push(f);
    m.set(f.entrenoId, x);
  }
  return [...m.values()].sort((a, b) => b.fecha - a.fecha || b.entrenoId - a.entrenoId);
}
const mejorE1 = (e: Exposicion) => Math.max(0, ...e.sets.map(s => e1rm(s.kg, s.reps)));

/** Cumple una exposición de un eje: con kg ≥ PlanKg suma ≥ 95 % de las repeticiones prescritas, o el mejor e1RM alcanza el del objetivo */
export function cumpleExposicion(e: Exposicion | { sets: FilaBloque[] }): boolean | null {
  const plan = e.sets.filter(s => s.planKg != null && s.planReps != null);
  if (!plan.length) return null;
  const prescrito = plan.reduce((a, s) => a + (s.planReps ?? 0), 0);
  const hecho = e.sets.filter(s => plan.some(p => (s.kg >= (p.planKg ?? 0)))).reduce((a, s) => a + s.reps, 0);
  const objetivoE1 = Math.max(...plan.map(s => e1rm(s.planKg ?? 0, s.planReps ?? 0)));
  const mejor = Math.max(0, ...e.sets.map(s => e1rm(s.kg, s.reps)));
  return hecho >= 0.95 * prescrito || (objetivoE1 > 0 && mejor >= objetivoE1);
}

const EXCLUYEN_EJES = new Set(['menos_volumen', 'menos_tiempo', 'dolor']);

export function estadoBloque(e: EntradaEstado): EstadoBloque {
  const { plan, hoy, tzOffsetMin: off } = e;
  const semanas = plan.semanas;
  const total = semanas.length;
  const fin = finDeBloque(semanas);
  const fase: EstadoBloque['fase'] = hoy < semanas[0].lunes ? 'previo' : hoy > fin ? 'terminado' : 'en_curso';
  const idx = fase === 'en_curso' ? indiceSemanaDe(plan, hoy) : fase === 'previo' ? -1 : total;
  const semana = fase === 'en_curso' ? semanas[idx] : null;
  const proxima = fase === 'previo' ? semanas[0] : fase === 'en_curso' ? semanas[idx + 1] ?? null : null;
  const grupos = e.grupos;

  const diaDe = (seg: number) => diaLocal(seg, off);
  const infoEntreno = new Map(e.entrenos.map(x => [x.entrenoId, x]));
  const filasPorEntreno = new Map<number, FilaBloque[]>();
  for (const f of e.filas) filasPorEntreno.set(f.entrenoId, [...(filasPorEntreno.get(f.entrenoId) ?? []), f]);
  const entrenosDelBloque = [...filasPorEntreno.entries()].map(([id, fs]) => ({ id, data: fs[0].data, dia: diaDe(fs[0].data), fs }))
    .filter(x => x.dia >= semanas[0].lunes && x.dia <= fin)
    .sort((a, b) => a.data - b.data || a.id - b.id);
  const sesionDe = (id: number, fs: FilaBloque[]) => sesionDeEntreno(infoEntreno.get(id), new Set(fs.flatMap(f => f.grupos)), plan.sesiones, e.bloqueId);
  const enSemana = (i: number) => { const s = semanas[i]; return entrenosDelBloque.filter(x => x.dia >= s.lunes && x.dia < sumaDias(s.lunes, 7)); };

  // --- Esta semana ---
  const hechasSem = fase === 'en_curso' ? enSemana(idx) : [];
  const hechas: SesionHecha[] = hechasSem.map(x => {
    const s = sesionDe(x.id, x.fs);
    return { entrenoId: x.id, fecha: x.dia, sesion: s.clave, inferida: s.inferida, ajuste: infoEntreno.get(x.id)?.ajuste ?? null };
  });
  const diasSemana = plan.diasSemana;
  const hoyEntrenado = hechasSem.some(x => x.dia === hoy);
  const diasQuedan = fase === 'en_curso' ? diasEntre(hoy, sumaDias(semana!.lunes, 6)) + 1 : 0;

  // --- Frescura de los grupos (cualquier entreno cargado) ---
  const ultimoDia = new Map<number, string>();
  for (const f of e.filas) for (const g of f.grupos) { const d = diaDe(f.data); if (!ultimoDia.has(g) || d > ultimoDia.get(g)!) ultimoDia.set(g, d); }
  const diasDesde = (g: number) => (ultimoDia.has(g) ? diasEntre(ultimoDia.get(g)!, hoy) : Infinity);
  const principales = (s: SesionTipo) => s.grupos.slice(0, 2);
  const viable = (s: SesionTipo) => principales(s).every(g => diasDesde(g) >= 2);
  const sesionPor = (clave: string) => plan.sesiones.find(s => s.clave === clave)!;
  const frescura = (s: SesionTipo) => Math.min(...principales(s).map(diasDesde), Infinity);
  const comparte = (a: SesionTipo, b: SesionTipo) => principales(a).some(g => principales(b).includes(g));

  // --- Pendientes: sesiones en orden cíclico a continuación de la última hecha ---
  const claves = plan.sesiones.map(s => s.clave);
  const ultimaClave = [...entrenosDelBloque].reverse().map(x => sesionDe(x.id, x.fs).clave).find(c => claves.includes(c));
  const arranque = ultimaClave ? (claves.indexOf(ultimaClave) + 1) % claves.length : 0;
  const ciclo = (n: number) => Array.from({ length: n }, (_, i) => claves[(arranque + i) % claves.length]);
  const pendientes = fase === 'en_curso' ? ciclo(Math.max(0, diasSemana - hechasSem.length)) : [];

  // Cuántas caben en los días que quedan, con un día de descanso entre sesiones que comparten grupos principales
  let caben = 0;
  {
    let siguiente = hoyEntrenado ? 1 : 0;
    let prev: SesionTipo | null = null;
    for (const c of pendientes) {
      const s = sesionPor(c);
      const dia = prev && comparte(prev, s) ? siguiente + 1 : siguiente;
      if (dia > diasQuedan - 1) break;
      caben++;
      siguiente = dia + 1;
      prev = s;
    }
  }
  const omitidas = pendientes.slice(caben);

  // --- Sesión sugerida y alternativas ---
  const motivoDe = (s: SesionTipo, extra: string) => {
    const g = principales(s)[0];
    const d = g === undefined ? Infinity : diasDesde(g);
    const quien = g === undefined ? '' : d === Infinity ? `; sin datos de ${nombreG(grupos, g)}` : `; ${nombreG(grupos, g)} lleva ${d} ${d === 1 ? 'día' : 'días'} sin trabajar`;
    return `${extra}${quien}`;
  };
  let sugerida: SesionSugerida | null = null;
  const alternativas: SesionSugerida[] = [];
  const noRecomendables: SesionSugerida[] = [];
  if (fase === 'en_curso') {
    const unicas = [...new Set(pendientes)];
    const extra = !unicas.length;
    const candidatas = unicas.length ? unicas : [claves[arranque]];
    let elegida = candidatas.find(c => viable(sesionPor(c)));
    let motivo: string;
    if (elegida) motivo = motivoDe(sesionPor(elegida), extra ? `sesión extra (ya hiciste las ${diasSemana} de la semana)` : 'pendiente');
    else {
      elegida = [...candidatas].sort((a, b) => frescura(sesionPor(b)) - frescura(sesionPor(a)))[0];
      motivo = `todas las pendientes tocan grupos trabajados hace poco; la menos reciente`;
    }
    sugerida = { clave: elegida, motivo, ...(extra ? { extra: true } : {}) };
    const orden = [...unicas, ...claves.filter(c => !unicas.includes(c))].filter(c => c !== elegida);
    for (const c of orden) {
      const s = sesionPor(c);
      if (viable(s)) alternativas.push({ clave: c, motivo: motivoDe(s, unicas.includes(c) ? 'pendiente' : 'no pendiente esta semana') });
      else {
        const g = principales(s).find(x => diasDesde(x) < 2)!;
        noRecomendables.push({ clave: c, motivo: `${nombreG(grupos, g)} trabajado ${diasDesde(g) === 0 ? 'hoy' : 'ayer'}` });
      }
    }
  }

  // --- Volumen de la semana (mismo recuento que la revisión semanal) y presupuesto de hoy ---
  const volumenSem: EstadoBloque['volumenSemana'] = [];
  const presupuesto: EstadoBloque['presupuesto'] = [];
  if (fase === 'en_curso') {
    const w = indiceSemana(semana!.lunes);
    const hechoPorGrupo = seriesPorGrupo(e.filas.filter(f => indiceSemana(diaDe(f.data)) === w));
    const queQuedan = Math.max(1, caben);
    for (const [g, [min, max]] of Object.entries(volumenSemana(plan, semana!.n))) {
      const gid = Number(g);
      const hecho = hechoPorGrupo.get(gid)?.series ?? 0;
      volumenSem.push({ grupoId: gid, hecho, min, max });
      const x = Math.min(MAX_SERIES_GRUPO_SESION, Math.max(0, max - hecho) / queQuedan);
      if (Math.ceil(x) >= 1) presupuesto.push({ grupoId: gid, min: Math.round(0.8 * x), max: Math.ceil(x) });
    }
  }

  // --- Entrenos de semanas cerradas ---
  const cerradas = semanas.map((s, i) => ({ s, i })).filter(({ s }) => sumaDias(s.lunes, 6) < hoy);
  const semanasSinEntrenos = cerradas.filter(({ i }) => enSemana(i).length === 0).map(({ s }) => s.n);

  // --- Señales ---
  const senales: string[] = [];
  const senalesUsuario: string[] = [];
  const sen = (modelo: string, usuario: string) => { senales.push(modelo); senalesUsuario.push(usuario); };
  const ejesPlan = plan.sesiones.flatMap(s => s.ejes.map(x => ({ ...x, sesion: s })));
  const nombreEje = (id: number) => e.catalogo?.get(id)?.nombre ?? `ejercicio ${id}`;
  const diasSinEntrenar = e.ultimoEntreno ? Math.max(0, diasEntre(diaDe(e.ultimoEntreno), hoy)) : null;

  // Fatiga acumulada -> valorar una descarga
  if (fase === 'en_curso' && !['descarga', 'puesta_a_punto', 'competicion'].includes(semana!.tipo)) {
    let puntos = 0;
    const causas: string[] = [];
    const bajan = ejesPlan.filter(x => {
      const ex = exposicionesDe(e.filas, x.exerciseId);
      if (ex.length < 2) return false;
      const [ult, ...ant] = ex;
      const previas = ant.filter(a => ult.fecha - a.fecha <= 10 * DIA).slice(0, 3);
      return previas.length > 0 && mejorE1(ult) <= 0.95 * Math.max(...previas.map(mejorE1));
    });
    if (bajan.length >= 2) { puntos += 2; causas.push(`${bajan.length} ejes bajan`); }
    const ultimos3 = [...filasPorEntreno.entries()].map(([id, fs]) => ({ id, data: fs[0].data })).sort((a, b) => b.data - a.data).slice(0, 3);
    const malos = ultimos3.map(x => infoEntreno.get(x.id)?.puntuacion).filter((p): p is number => typeof p === 'number' && p <= 2);
    if (malos.length) { puntos += malos.length; causas.push(`puntuaciones ${malos.join('/')}/5`); }
    const ult2 = ultimos3.slice(0, 2).map(x => x.id);
    const rirs = e.filas.filter(f => ult2.includes(f.entrenoId) && typeof f.rir === 'number').map(f => f.rir as number);
    if (rirs.length >= 4 && rirs.reduce((a, b) => a + b, 0) / rirs.length <= semana!.rir - 2) { puntos += 1; causas.push('RIR muy por debajo del objetivo'); }
    const limite = sumaDias(hoy, -14);
    const ajustes = e.entrenos.filter(x => diaDe(x.data) >= limite && x.ajuste && (x.ajuste.tipo === 'menos_volumen' || x.ajuste.tipo === 'dolor')).length;
    if (ajustes >= 2) { puntos += 1; causas.push(`${ajustes} sesiones adaptadas`); }
    const ultimaDescarga = semanas.map((s, i) => ({ s, i })).filter(({ s, i }) => i < idx && s.tipo === 'descarga').map(({ i }) => i).pop();
    const desdeDescarga = idx - (ultimaDescarga === undefined ? 0 : ultimaDescarga + 1);
    if (desdeDescarga >= 5) { puntos += 1; causas.push(`${desdeDescarga} semanas sin descarga`); }
    if (puntos >= 3) sen(`SEÑAL: fatiga acumulada (${causas.join(', ')}). Valora proponer descarga (propose_block_change descargaAhora).`, `Fatiga acumulada (${causas.join(', ')}): quizá convenga una semana de descarga.`);
  }
  // Semana saltada
  if (fase === 'en_curso' && idx > 0 && semanasSinEntrenos.includes(semanas[idx - 1].n)) {
    sen(`SEÑAL: la semana ${semanas[idx - 1].n} no tuvo entrenos. Opciones: repetirla (desplazarSemanas 1) o seguir.`, `La semana ${semanas[idx - 1].n} no tuvo entrenos: puedes repetirla o seguir con el plan.`);
  }
  // Parón
  if (diasSinEntrenar !== null && diasSinEntrenar >= 14 && fase !== 'terminado') {
    sen(`SEÑAL: vuelta tras ${diasSinEntrenar} días sin entrenar: hoy cargas −${diasSinEntrenar >= 28 ? 20 : 10} % y RIR 3-4.${diasSinEntrenar >= 28 ? ' Valora cerrar el bloque y empezar uno de reentrada.' : ''}`, `Vuelves tras ${diasSinEntrenar} días sin entrenar: hoy las cargas bajan un ${diasSinEntrenar >= 28 ? 20 : 10} %.${diasSinEntrenar >= 28 ? ' Quizá convenga empezar un bloque de reentrada.' : ''}`);
  }
  // Progresión rápida
  if (fase === 'en_curso') {
    const rapidos = ejesPlan.filter(x => {
      const ex = exposicionesDe(e.filas, x.exerciseId).slice(0, 2);
      if (ex.length < 2) return false;
      return ex.every(z => {
        const top = Math.max(...z.sets.map(s => s.kg));
        const sT = z.sets.filter(s => s.kg === top);
        const r = sT.map(s => s.rir).filter((v): v is number => typeof v === 'number');
        return r.length > 0 && sT.every(s => s.reps >= x.repsMax) && r.reduce((a, b) => a + b, 0) / r.length >= semana!.rir + 2;
      });
    });
    if (rapidos.length >= 2) { const n = rapidos.slice(0, 3).map(x => nombreEje(x.exerciseId)).join(' y '); sen(`SEÑAL: progresa más rápido de lo previsto en ${n}.`, `Progresas más rápido de lo previsto en ${n}.`); }
  }
  // Sustitución repetida por dolor
  for (const s of plan.sesiones) {
    const delTipo = entrenosDelBloque.filter(x => sesionDe(x.id, x.fs).clave === s.clave).slice(-2);
    if (delTipo.length < 2) continue;
    for (const x of s.ejes) {
      if (delTipo.every(z => infoEntreno.get(z.id)?.ajuste?.tipo === 'dolor' && !z.fs.some(f => f.ejercicioId === x.exerciseId))) {
        sen(`SEÑAL: ${nombreEje(x.exerciseId)} sustituido ${delTipo.length} veces por dolor; valora cambiar el eje.`, `${nombreEje(x.exerciseId)} se ha sustituido ${delTipo.length} veces por dolor: quizá convenga cambiar ese ejercicio del plan.`);
      }
    }
  }
  // Ejes no disponibles
  const ejesNoDisponibles = e.catalogo ? [...new Set(ejesPlan.map(x => x.exerciseId))].filter(id => !e.catalogo!.has(id) || e.catalogo!.get(id)!.archivado) : [];
  if (ejesNoDisponibles.length) { const n = ejesNoDisponibles.map(nombreEje).join(', '); const d = ejesNoDisponibles.length === 1 ? 'ya no está disponible (archivado o borrado)' : 'ya no están disponibles (archivados o borrados)'; sen(`SEÑAL: ${n} ${d}: propón un sustituto.`, `${n} ${d}: hay que sustituirlo en el plan.`); }
  // Fin de bloque
  if (fase === 'terminado') sen('SEÑAL: el bloque ha terminado: propón el siguiente (propose_block).', 'El bloque ha terminado: es buen momento para planificar el siguiente.');
  else if (fase === 'en_curso' && idx === total - 1) sen(`SEÑAL: última semana del bloque (termina el ${fin}): ve preparando el siguiente.`, `Última semana del bloque (termina el ${fin}).`);

  return {
    fase, idx, total, semana, proxima, diasQuedan, hechas, sesionesHechas: hechasSem.length, sesionesPrevistas: diasSemana,
    pendientes, omitidas, hoyEntrenado, sugerida, alternativas, noRecomendables, presupuesto, volumenSemana: volumenSem, senales, senalesUsuario,
    cumplimiento: cumplimientoDe(e, cerradas.map(c => c.i), enSemana, entrenosDelBloque, infoEntreno, diaDe, ejesPlan, idx, fase),
    diasSinEntrenar, semanasSinEntrenos, ejesNoDisponibles,
  };
}

const SEMANAS_LIGERAS = new Set<string>(['descarga', 'puesta_a_punto', 'competicion']);
/** Umbral de «mejora»: al menos 0,5 de la unidad (kg, reps, s, m) y 0,5 % sobre el inicio; por debajo es ruido (evita «+0,1 kg (+0 %)») */
export const MEJORA_MIN_ABS = 0.5;
export const MEJORA_MIN_PCT = 0.5;
export function esMejora(ini: number, ahora: number): boolean {
  const d = ahora - ini;
  return d >= MEJORA_MIN_ABS && (ini <= 0 || (d / ini) * 100 >= MEJORA_MIN_PCT);
}

/** Cumplimiento (al vuelo): sesiones, volumen frente a su rango y ejes que cumplen lo prescrito. Nunca una nota única. */
function cumplimientoDe(
  e: EntradaEstado, cerradas: number[], enSemana: (i: number) => { id: number; fs: FilaBloque[] }[],
  entrenosDelBloque: { id: number; data: number; dia: string; fs: FilaBloque[] }[], info: Map<number, EntrenoBloque>, diaDe: (s: number) => string,
  ejesPlan: { exerciseId: number }[], idx: number, fase: EstadoBloque['fase'],
): Cumplimiento {
  const { plan } = e;
  const semanas = cerradas.map(i => {
    const s = plan.semanas[i];
    const hechas = enSemana(i).length;
    const previstas = plan.diasSemana;
    const w = indiceSemana(s.lunes);
    const hechoG = seriesPorGrupo(e.filas.filter(f => indiceSemana(diaDe(f.data)) === w));
    const objetivo = Object.entries(volumenSemana(plan, s.n));
    const puntos: number[] = objetivo.map(([g, [min]]) => {
      const h = hechoG.get(Number(g))?.series ?? 0;
      return min <= 0 ? 1 : h >= 0.8 * min ? 1 : h >= 0.5 * min ? 0.5 : 0;
    });
    const exceso = objetivo.filter(([g, [, max]]) => (hechoG.get(Number(g))?.series ?? 0) > 1.25 * max).map(([g]) => Number(g));
    return { n: s.n, hechas, previstas, pct: Math.round((Math.min(hechas, previstas) / previstas) * 100), volumenPct: puntos.length ? Math.round((puntos.reduce((a, b) => a + b, 0) / puntos.length) * 100) : null, exceso };
  });
  const media = (v: (number | null)[]) => { const x = v.filter((n): n is number => n !== null); return x.length ? Math.round(x.reduce((a, b) => a + b, 0) / x.length) : null; };

  // Ejes: exposiciones con lo prescrito, sin las sesiones adaptadas
  let evaluados = 0; let cumplen = 0;
  for (const x of entrenosDelBloque) {
    if (info.get(x.id)?.ajuste && EXCLUYEN_EJES.has(String(info.get(x.id)!.ajuste!.tipo))) continue;
    const ids = new Set(ejesPlan.map(z => z.exerciseId));
    const porEje = new Map<number, FilaBloque[]>();
    for (const f of x.fs) if (ids.has(f.ejercicioId)) porEje.set(f.ejercicioId, [...(porEje.get(f.ejercicioId) ?? []), f]);
    for (const sets of porEje.values()) {
      const c = cumpleExposicion({ sets });
      if (c === null) continue;
      evaluados++;
      if (c) cumplen++;
    }
  }
  // e1RM de cada eje al inicio del bloque frente a ahora
  const detalle: Cumplimiento['ejes']['detalle'] = [];
  if (e.filas.length && fase !== 'previo') {
    const semanasVentana = Math.min(52, Math.max(1, (fase === 'terminado' ? plan.semanas.length : idx + 1) + 6));
    const hastaLunes = fase === 'terminado' ? plan.semanas[plan.semanas.length - 1].lunes : plan.semanas[idx].lunes;
    const prog = calcularProgresion(e.filas, hastaLunes, semanasVentana, e.tzOffsetMin);
    for (const x of [...new Set(ejesPlan.map(z => z.exerciseId))]) {
      const p = prog.find(q => q.ejercicioId === x);
      // Las semanas de descarga, puesta a punto y competición bajan la carga a propósito: no sirven de «ahora» (ni de inicio)
      const tipoDe = new Map(plan.semanas.map(w => [w.lunes, w.tipo as string]));
      const pts = p?.puntos.filter(q => q.lunes >= plan.semanas[0].lunes && !SEMANAS_LIGERAS.has(tipoDe.get(q.lunes) ?? '')) ?? [];
      const primero = pts[0]; const ultimo = pts[pts.length - 1];
      const ini = primero ? primero.valor : null; const ahora = ultimo ? ultimo.valor : null;
      // La marca sale de valorSerie: con peso (kg > 0) 1RM (reps) o carga equivalente (tiempo/distancia); a 0 kg, la cantidad (reps, s, m).
      // Si el primer y el último punto no miden lo mismo (0 kg → con lastre) no son comparables: sube = null.
      const conPeso = (q: { kg: number }) => !!p?.usaPes && q.kg > 0;
      const unidad: UnidadMarca | undefined = p && ultimo ? (conPeso(ultimo) ? (p.unitat === 'reps' ? 'kg' : 'carga') : p.unitat) : undefined;
      const comparable = !!primero && !!ultimo && pts.length >= 2 && conPeso(primero) === conPeso(ultimo);
      detalle.push({ exerciseId: x, e1rmInicio: ini, e1rmAhora: ahora, sube: comparable && ini !== null && ahora !== null ? esMejora(ini, ahora) : null, ...(unidad ? { unidad } : {}) });
    }
  }
  return {
    semanas,
    sesionesPct: media(semanas.map(s => s.pct)),
    volumenPct: media(semanas.map(s => s.volumenPct)),
    ejes: { evaluados, cumplen, progresan: detalle.filter(d => d.sube).length, total: detalle.length, detalle },
  };
}

/** Texto del volumen: hecho / objetivo, p. ej. «6/10-12» */
export const fmtVolumen = (hecho: number, min: number, max: number) => `${hecho}/${min === max ? min : `${min}-${max}`}`;
export { r1 as redondea1 };
