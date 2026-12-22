// POST /api/comparar/datos (docs/DISENO-estadisticas-comparar.md §4.5, §4.6, §5.7). Solo agregados de SEMANAS CERRADAS
// (lunes a domingo, hasta el último domingo pasado) y, en ejercicios, solo los que hacen las dos personas.
// Usa las mismas funciones que Estadísticas (`leerFilas`, `construirSesiones`, `recordsEnRango`/`marcaDe`) para contar igual.
// La autorización la hace `relacionDe` ANTES de llamar aquí: este módulo recibe ya el UserId de la otra persona
// y no devuelve nunca ids, correos, fechas de días concretos ni nombres de ejercicios no comunes.
import { normalizeExerciseName } from '../coachTools';
import { medidaDe, type Medida } from '../medidas';
import { MIN_DIAS_SEMANA_RACHA } from '../resumen';
import { diaLocal, fechaDeNumero, inicioDia, lunesDeNumero, numeroDia } from '../estadisticas/fechas';
import { marcaDe, previaDesdeFilas, recordsEnRango, type Marca } from '../estadisticas/records';
import { consultar, construirSesiones, leerFilas, SQL_MARCA_PREVIA, type Sesion } from '../estadisticas/sesiones';
import { ZONA_OTROS, ZONAS, zonaDeGrupo } from './zonas';

export const VERSION_COMPARAR = 1;

/** Huso de la app (una sola zona). Comparar IGNORA el `tzOffsetMin` del cliente: ver `offsetMadridMin`. */
export const ZONA_COMPARAR = 'Europe/Madrid';

/**
 * Desfase UTC (minutos, positivo al este) de Europe/Madrid en un instante, con el horario de verano real (+60 / +120).
 * Lo decide el SERVIDOR: si lo eligiera quien consulta, moviendo la medianoche de la otra persona podría deducir la hora
 * exacta de sus entrenos y ver la semana en curso. La app tiene un solo huso; como en el resto de la app, se aplica el desfase
 * de hoy a todo el período (un entreno a menos de una hora de la medianoche en el otro horario puede caer en el día contiguo).
 */
export function offsetMadridMin(ms: number): number {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: ZONA_COMPARAR, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ms));
  const g = (t: string) => Number(p.find((x) => x.type === t)!.value);
  const comoUtc = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second'));
  return Math.round((comoUtc - Math.floor(ms / 1000) * 1000) / 60000);
}

/** Redondeos de duración: restando dos consultas no se puede sacar la duración exacta de una sesión. */
export const REDONDEO_MEDIA_SEG = 300;
export const REDONDEO_TOTAL_SEG = 1800;
export const TOPE_SEMANAS = 156;
export const MIN_SEMANAS_VEREDICTO = 4;
export const MIN_SESIONES_COMUN = 2;
export const MIN_SESIONES_MEDIDAS = 3;
export const MAX_EJERCICIOS_COMUNES = 30;
export const MIN_SESIONES_HORA = 3;
/** Volumen: la media semanal se redondea a 100 kg y el total a 1 t (no se puede deducir una sesión restando consultas). */
export const REDONDEO_VOL_SEMANA_KG = 100;
export const REDONDEO_VOL_TOTAL_KG = 1000;

export type PeticionDatos =
  | { semanas: 4 | 12 | 52 | null; tzOffsetMin: number }
  | { desde: string; hasta: string; tzOffsetMin: number };

export interface Participante { userId: number; marcas: boolean }

interface InfoEjercicio extends Medida { nombre: string; zonas: string[] }

async function leerEjercicios(db: any, userId: number, zonaDeGrupoId: Map<number, string>): Promise<Map<number, InfoEjercicio>> {
  const filas = await consultar(db, `SELECT ExerciciId AS id, Nom AS nombre, Unitat, UsaPes,
    GrupMuscular1 AS g1, GrupMuscular2 AS g2, GrupMuscular3 AS g3, GrupMuscular4 AS g4, GrupMuscular5 AS g5
    FROM Exercici WHERE UserId = ?`, userId);
  const out = new Map<number, InfoEjercicio>();
  for (const r of filas) {
    const zonas = new Set<string>();
    for (const g of [r.g1, r.g2, r.g3, r.g4, r.g5]) {
      const z = g == null ? undefined : zonaDeGrupoId.get(Number(g));
      if (z) zonas.add(z);
    }
    out.set(Number(r.id), { ...medidaDe(r), nombre: String(r.nombre ?? ''), zonas: [...zonas] });
  }
  return out;
}

const valorMarca = (m: Medida, x: Marca) => (m.usaPes ? x.kg : x.cantidad);
/** ¿a es mejor que b? Con peso: más kg y, a igual peso, más cantidad. Sin peso: más cantidad. */
const mejorQue = (m: Medida, a: Marca, b: Marca) => (m.usaPes ? a.kg > b.kg || (a.kg === b.kg && a.cantidad > b.cantidad) : a.cantidad > b.cantidad);
const r2 = (v: number) => Math.round(v * 100) / 100;

interface Comun { nombre: string; idMin: number; medida: Medida; sesiones: Set<number>; mejor: Marca | null; previa: Marca | null }

/** Mejor marca anterior al período de los ejercicios de `claves` (solo se pide si hay ejercicios comunes). */
async function cargarPrevias(db: any, userId: number, d: DatosPersona, claves: Set<string>): Promise<void> {
  const previas = previaDesdeFilas(await consultar(db, SQL_MARCA_PREVIA, userId, d.desdeSeg), new Map([...d.info].map(([id, i]) => [id, { unitat: i.unitat, usaPes: i.usaPes }])));
  for (const [id, marca] of previas) {
    const e = d.info.get(id);
    if (!e) continue;
    const clave = `${normalizeExerciseName(e.nombre)}|${e.unitat}|${e.usaPes ? 1 : 0}`;
    const c = claves.has(clave) ? d.comunes.get(clave) : undefined;
    if (c && (!c.previa || mejorQue(c.medida, marca, c.previa))) c.previa = marca;
  }
}

interface DatosPersona {
  info: Map<number, InfoEjercicio>;
  desdeSeg: number;
  sesiones: number;
  series: number;
  porSemana: boolean[];
  cumplidas: number;
  racha: number;
  medidas: number;
  totalSeg: number;
  zonas: Map<string, number>;
  comunes: Map<string, Comun>;
  volumenKg: number;
  records: number;
  rachaActual: number;
  hora: { manana: number; tarde: number; noche: number };
}

async function datosPersona(
  db: any, userId: number, conMarcas: boolean, hoy: string, off: number, nIni: number, semanas: number,
  zonaDeGrupoId: Map<number, string>,
): Promise<DatosPersona> {
  const desdeSeg = inicioDia(fechaDeNumero(nIni), off);
  const filas = await leerFilas(db, userId, desdeSeg, inicioDia(fechaDeNumero(nIni + semanas * 7), off));
  const sesiones: Sesion[] = construirSesiones(filas, hoy, off);
  const info = await leerEjercicios(db, userId, zonaDeGrupoId);

  const diasPorSemana: Set<string>[] = Array.from({ length: semanas }, () => new Set<string>());
  const zonas = new Map<string, number>();
  const comunes = new Map<string, Comun>();
  let series = 0; let medidas = 0; let totalSeg = 0; let volumenKg = 0;
  const hora = { manana: 0, tarde: 0, noche: 0 };
  for (const s of sesiones) {
    const w = Math.floor((numeroDia(s.fecha) - nIni) / 7);
    if (w < 0 || w >= semanas) continue;
    diasPorSemana[w].add(s.fecha);
    series += s.series;
    volumenKg += s.carga;
    if (s.inicioSeg != null) {
      const h = Math.floor((((s.inicioSeg + off * 60) % 86400) + 86400) % 86400 / 3600);
      if (h < 12) hora.manana += 1; else if (h < 19) hora.tarde += 1; else hora.noche += 1;
    }
    if (s.duracionSeg != null) { medidas += 1; totalSeg += s.duracionSeg; }
    for (const l of s.lineas) {
      const e = info.get(l.ejercicioId);
      if (!e) continue;
      for (const z of e.zonas) zonas.set(z, (zonas.get(z) ?? 0) + l.series);
      if (!conMarcas) continue;
      const norm = normalizeExerciseName(e.nombre);
      if (!norm) continue;
      const clave = `${norm}|${e.unitat}|${e.usaPes ? 1 : 0}`;
      let c = comunes.get(clave);
      if (!c) { c = { nombre: e.nombre, idMin: l.ejercicioId, medida: { unitat: e.unitat, usaPes: e.usaPes }, sesiones: new Set(), mejor: null, previa: null }; comunes.set(clave, c); }
      if (l.ejercicioId < c.idMin) { c.idMin = l.ejercicioId; c.nombre = e.nombre; }
      c.sesiones.add(s.entrenoId);
      const marca = marcaDe(l.topPeso, l.topCant, c.medida);
      if (marca && (!c.mejor || mejorQue(c.medida, marca, c.mejor))) c.mejor = marca;
    }
  }
  const porSemana = diasPorSemana.map((d) => d.size >= MIN_DIAS_SEMANA_RACHA);
  let racha = 0; let corrida = 0;
  for (const ok of porSemana) { corrida = ok ? corrida + 1 : 0; if (corrida > racha) racha = corrida; }
  const rachaActual = corrida; // semanas seguidas cumplidas hasta la última cerrada
  // Récords del período: superar la mejor marca anterior (también la previa al período); la primera vez no cuenta
  const medidasEj = new Map([...info].map(([id, i]) => [id, { unitat: i.unitat, usaPes: i.usaPes }]));
  const previa = previaDesdeFilas(await consultar(db, SQL_MARCA_PREVIA, userId, desdeSeg), medidasEj);
  const rec = recordsEnRango(sesiones, medidasEj, previa, fechaDeNumero(nIni), fechaDeNumero(nIni + semanas * 7 - 1));
  const records = rec.records.filter((r) => info.has(r.ejercicioId)).reduce((n, r) => n + r.veces, 0);
  return {
    info, desdeSeg,
    sesiones: sesiones.filter((s) => { const w = Math.floor((numeroDia(s.fecha) - nIni) / 7); return w >= 0 && w < semanas; }).length,
    series, porSemana, cumplidas: porSemana.filter(Boolean).length, racha, medidas, totalSeg, zonas, comunes, volumenKg, records, rachaActual, hora,
  };
}

const volumen = (d: DatosPersona, semanas: number) => ({
  mediaSemanaKg: Math.round(d.volumenKg / semanas / REDONDEO_VOL_SEMANA_KG) * REDONDEO_VOL_SEMANA_KG,
  totalKg: Math.round(d.volumenKg / REDONDEO_VOL_TOTAL_KG) * REDONDEO_VOL_TOTAL_KG,
});
/** Reparto por franja (porcentajes enteros que suman 100); sin 3 sesiones con hora real no se enseña. */
const horaDe = (d: DatosPersona) => {
  const n = d.hora.manana + d.hora.tarde + d.hora.noche;
  if (n < MIN_SESIONES_HORA) return { n, manana: null, tarde: null, noche: null };
  const m = Math.round((d.hora.manana / n) * 100); const t = Math.round((d.hora.tarde / n) * 100);
  return { n, manana: m, tarde: t, noche: Math.max(0, 100 - m - t) };
};

const duracion = (d: DatosPersona) => d.medidas >= MIN_SESIONES_MEDIDAS
  ? { mediaSeg: Math.round(d.totalSeg / d.medidas / REDONDEO_MEDIA_SEG) * REDONDEO_MEDIA_SEG, totalSeg: Math.round(d.totalSeg / REDONDEO_TOTAL_SEG) * REDONDEO_TOTAL_SEG, medidas: d.medidas }
  : { mediaSeg: null, totalSeg: null, medidas: d.medidas };

function lado(c: Comun) {
  const m = c.medida;
  const mejora = c.mejor && c.previa ? Math.max(0, r2(valorMarca(m, c.mejor) - valorMarca(m, c.previa))) : null;
  return { kg: c.mejor?.kg ?? 0, cantidad: c.mejor?.cantidad ?? 0, mejora };
}

/**
 * `yo` es quien consulta; `otro`, la otra parte de la relación YA AUTORIZADA. `marcasYo`/`marcasOtro` son los ajustes de cada lado.
 * `apodoOtro` es lo único que se revela de la otra cuenta fuera de los agregados.
 */
export async function calcularComparacion(
  db: any, yo: Participante, otro: Participante, apodoOtro: string | null, ahoraSeg: number, req: PeticionDatos,
) {
  const off = offsetMadridMin(ahoraSeg * 1000); // el desfase del cliente (`req.tzOffsetMin`) se ignora a propósito
  const hoy = diaLocal(ahoraSeg, off);
  const nHoy = numeroDia(hoy);
  const inicioHoy = inicioDia(hoy, off);
  const finHoy = inicioDia(fechaDeNumero(nHoy + 1), off);
  // Último lunes cerrado: la semana en curso nunca entra, ni siquiera un domingo (el día aún no ha terminado)
  const lunesFin = lunesDeNumero(nHoy) - 7;

  const primera = async (userId: number) => {
    // Misma regla de sesión que Estadísticas (SQL_FECHAS_SESION), pero leyendo solo la primera fila
    const f = await db.prepare(
      `SELECT E.Data AS data FROM Entreno E WHERE E.UserId = ? AND E.Data < ?
         AND EXISTS (SELECT 1 FROM Series S WHERE S.UserId = E.UserId AND S.EntrenoId = E.EntrenoId AND (S.Completada = 1 OR E.Data < ?))
       ORDER BY E.Data LIMIT 1`,
    ).bind(userId, finHoy, inicioHoy).first();
    return f ? numeroDia(diaLocal(Number(f.data), off)) : null;
  };
  const [primeraYo, primeraOtro] = [await primera(yo.userId), await primera(otro.userId)];

  // Período pedido, ampliado a semanas completas
  let nIni: number;
  let nFin = lunesFin;
  if ('semanas' in req) {
    nIni = lunesFin - ((req.semanas ?? TOPE_SEMANAS) - 1) * 7;
  } else {
    nIni = lunesDeNumero(numeroDia(req.desde));
    nFin = Math.min(lunesDeNumero(numeroDia(req.hasta)), lunesFin);
  }
  let recorte: 'maximo' | 'inicio' | null = null;
  if (nFin >= nIni && (nFin - nIni) / 7 + 1 > TOPE_SEMANAS) { nIni = nFin - (TOPE_SEMANAS - 1) * 7; recorte = 'maximo'; }

  // Inicio justo: como pronto, el primer lunes igual o posterior a la primera sesión de quien empezó más tarde
  let primeraComun: number | null = null;
  if (primeraYo !== null && primeraOtro !== null) {
    const m = Math.max(primeraYo, primeraOtro);
    const lunes = lunesDeNumero(m);
    primeraComun = lunes === m ? m : lunes + 7;
    if (nIni < primeraComun) { nIni = primeraComun; recorte = 'inicio'; }
  }

  const vacio = () => ({
    v: VERSION_COMPARAR, otro: { apodo: apodoOtro }, periodo: null,
    disponibleDesde: primeraComun !== null && primeraComun + 7 > nHoy ? fechaDeNumero(primeraComun + 7) : null,
    constancia: null, ritmo: null, extras: null, zonas: null, ejercicios: null, juntos: null,
  });
  if (primeraComun === null || nIni > nFin) return vacio();

  const semanas = (nFin - nIni) / 7 + 1;
  const zonaDeGrupoId = new Map<number, string>();
  for (const g of await consultar(db, 'SELECT GrupMuscularId AS id, Nom AS nombre FROM GrupMuscular')) zonaDeGrupoId.set(Number(g.id), zonaDeGrupo(String(g.nombre ?? '')));

  const marcasActivas = yo.marcas && otro.marcas;
  const dYo = await datosPersona(db, yo.userId, marcasActivas, hoy, off, nIni, semanas, zonaDeGrupoId);
  const dOtro = await datosPersona(db, otro.userId, marcasActivas, hoy, off, nIni, semanas, zonaDeGrupoId);

  // Constancia: más semanas cumplidas; desempate por la racha más larga del período
  let ganador: 'yo' | 'otro' | 'empate' | null = null;
  let motivo: 'semanas' | 'racha' | null = null;
  if (semanas >= MIN_SEMANAS_VEREDICTO) {
    if (dYo.cumplidas !== dOtro.cumplidas) { ganador = dYo.cumplidas > dOtro.cumplidas ? 'yo' : 'otro'; motivo = 'semanas'; }
    else if (dYo.racha !== dOtro.racha) { ganador = dYo.racha > dOtro.racha ? 'yo' : 'otro'; motivo = 'racha'; }
    else ganador = 'empate';
  }

  const zonas = [...ZONAS.map((z) => ({ id: z.id, nombre: z.nombre })), ...(dYo.zonas.has(ZONA_OTROS.id) || dOtro.zonas.has(ZONA_OTROS.id) ? [{ id: ZONA_OTROS.id, nombre: ZONA_OTROS.nombre }] : [])]
    .map((z) => ({ ...z, yo: dYo.zonas.get(z.id) ?? 0, otro: dOtro.zonas.get(z.id) ?? 0 }));

  let ejercicios: Record<string, unknown>;
  if (!marcasActivas) {
    ejercicios = { activo: false, motivo: yo.marcas ? 'otro' : 'yo', total: 0, lista: [] };
  } else {
    const aptas = [...dYo.comunes.keys()].filter((k) => dYo.comunes.get(k)!.sesiones.size >= MIN_SESIONES_COMUN && (dOtro.comunes.get(k)?.sesiones.size ?? 0) >= MIN_SESIONES_COMUN);
    if (aptas.length) { await cargarPrevias(db, yo.userId, dYo, new Set(aptas)); await cargarPrevias(db, otro.userId, dOtro, new Set(aptas)); }
    const lista = [...dYo.comunes.entries()]
      .filter(([clave, c]) => c.sesiones.size >= MIN_SESIONES_COMUN && (dOtro.comunes.get(clave)?.sesiones.size ?? 0) >= MIN_SESIONES_COMUN && c.mejor && dOtro.comunes.get(clave)!.mejor)
      .map(([clave, c]) => {
        const o = dOtro.comunes.get(clave)!;
        const m = c.medida;
        return {
          orden: Math.min(c.sesiones.size, o.sesiones.size),
          // Siempre el nombre de quien consulta, nunca la variante escrita por la otra persona
          fila: { nombre: c.nombre, unitat: m.unitat, usaPes: m.usaPes, mejor: mejorQue(m, c.mejor!, o.mejor!) ? 'yo' : mejorQue(m, o.mejor!, c.mejor!) ? 'otro' : 'igual', yo: lado(c), otro: lado(o) },
        };
      })
      .sort((a, b) => b.orden - a.orden || a.fila.nombre.localeCompare(b.fila.nombre, 'es'));
    ejercicios = { activo: true, total: lista.length, lista: lista.slice(0, MAX_EJERCICIOS_COMUNES).map((x) => x.fila) };
  }

  let aLaVez = 0;
  for (let i = 0; i < semanas; i++) if (dYo.porSemana[i] && dOtro.porSemana[i]) aLaVez += 1;

  return {
    v: VERSION_COMPARAR,
    otro: { apodo: apodoOtro },
    periodo: { desde: fechaDeNumero(nIni), hasta: fechaDeNumero(nFin + 6), semanas, recortado: recorte !== null, recorte },
    disponibleDesde: null,
    constancia: {
      minDias: MIN_DIAS_SEMANA_RACHA, ganador, motivo,
      yo: { cumplidas: dYo.cumplidas, racha: dYo.racha, actual: dYo.rachaActual, porSemana: dYo.porSemana },
      otro: { cumplidas: dOtro.cumplidas, racha: dOtro.racha, actual: dOtro.rachaActual, porSemana: dOtro.porSemana },
    },
    ritmo: {
      yo: { sesiones: dYo.sesiones, series: dYo.series, duracion: duracion(dYo) },
      otro: { sesiones: dOtro.sesiones, series: dOtro.series, duracion: duracion(dOtro) },
    },
    extras: {
      volumen: { yo: volumen(dYo, semanas), otro: volumen(dOtro, semanas) },
      hora: { yo: horaDe(dYo), otro: horaDe(dOtro) },
      records: { yo: dYo.records, otro: dOtro.records },
    },
    zonas,
    ejercicios,
    juntos: { sesiones: dYo.sesiones + dOtro.sesiones, series: dYo.series + dOtro.series, semanasALaVez: aLaVez },
  };
}
