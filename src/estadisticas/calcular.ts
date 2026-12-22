// POST /api/getEstadisticas y /api/getRecords (docs/DISENO-estadisticas-comparar.md §5.2, §5.3). Solo lectura, todo por UserId.
import { medidaDe, type Medida } from '../medidas';
import { calcularRacha, MIN_DIAS_SEMANA_RACHA } from '../resumen';
import { diaLocal, fechaDeNumero, inicioDia, lunesDeNumero, numeroDia } from './fechas';
import {
  previaDesdeFilas, recordsEnRango, recordsHistoricos, type Marca, type PrimeraMarca, type RecordRango,
} from './records';
import { consultar, construirSesiones, leerFechasSesion, leerFilas, r1, SQL_MARCA_PREVIA, type Sesion } from './sesiones';

export const VERSION_ESTADISTICAS = 1;
/** Semanas del calendario que se devuelven como mínimo (la de `hasta` incluida) */
const SEMANAS_CALENDARIO = 12;
/** Sesiones medidas necesarias para dar una duración media */
const MIN_SESIONES_MEDIDAS = 3;
const MIN_FECHA = '2000-01-01';

export interface PeticionEstadisticas { desde: string | null; hasta: string; tzOffsetMin: number }

interface InfoEjercicio extends Medida { nombre: string; archivado: boolean; grupos: number[] }

async function leerEjercicios(db: any, userId: number, gruposExistentes: Set<number>): Promise<Map<number, InfoEjercicio>> {
  const filas = await consultar(db, `SELECT ExerciciId AS id, Nom AS nombre, Archivat AS archivado, Unitat, UsaPes,
    GrupMuscular1 AS g1, GrupMuscular2 AS g2, GrupMuscular3 AS g3, GrupMuscular4 AS g4, GrupMuscular5 AS g5
    FROM Exercici WHERE UserId = ?`, userId);
  const out = new Map<number, InfoEjercicio>();
  for (const r of filas) {
    const grupos: number[] = [];
    for (const g of [r.g1, r.g2, r.g3, r.g4, r.g5]) {
      if (g != null && gruposExistentes.has(Number(g)) && !grupos.includes(Number(g))) grupos.push(Number(g));
    }
    out.set(Number(r.id), { ...medidaDe(r), nombre: String(r.nombre ?? ''), archivado: Number(r.archivado ?? 0) !== 0, grupos });
  }
  return out;
}

const medidasDe = (e: Map<number, InfoEjercicio>) => new Map<number, Medida>([...e].map(([id, i]) => [id, { unitat: i.unitat, usaPes: i.usaPes }]));

function sumar(sesiones: Sesion[], desde: string, hasta: string) {
  const dias = new Set<string>();
  let n = 0; let series = 0; let carga = 0;
  for (const s of sesiones) {
    if (s.fecha < desde || s.fecha > hasta) continue;
    n += 1; series += s.series; carga += s.carga; dias.add(s.fecha);
  }
  return { sesiones: n, dias: dias.size, series, volumenKg: r1(carga) };
}

export async function calcularEstadisticas(db: any, userId: number, ahoraSeg: number, req: PeticionEstadisticas) {
  const off = req.tzOffsetMin;
  const hoy = diaLocal(ahoraSeg, off);
  const inicioHoy = inicioDia(hoy, off);
  const finHoy = inicioDia(fechaDeNumero(numeroDia(hoy) + 1), off);
  const hasta = req.hasta > hoy ? hoy : req.hasta;
  const todo = req.desde === null;

  // Días con sesión de todo el historial: racha y primera sesión
  const fechas = await leerFechasSesion(db, userId, inicioHoy, finHoy, off);
  const primeraSesion = fechas.length ? fechas.reduce((a, b) => (a < b ? a : b)) : null;
  const racha = { ...calcularRacha(fechas, hoy), minDias: MIN_DIAS_SEMANA_RACHA };

  let desde = todo ? (primeraSesion ?? hasta) : (req.desde! > hasta ? hasta : req.desde!);
  if (desde < MIN_FECHA) desde = MIN_FECHA;
  if (desde > hasta) desde = hasta;
  const nDesde = numeroDia(desde);
  const nHasta = numeroDia(hasta);
  const dias = nHasta - nDesde + 1;

  // Período anterior de igual longitud: no existe en «Todo» ni si empieza antes de la primera sesión
  const prevDesde = fechaDeNumero(nDesde - dias);
  const prevHasta = fechaDeNumero(nDesde - 1);
  const hayAnterior = !todo && primeraSesion !== null && prevDesde >= primeraSesion;

  // Calendario: las semanas del rango, y al menos las 12 que terminan en la semana de `hasta`
  const diasDesde = fechaDeNumero(Math.min(lunesDeNumero(nDesde), lunesDeNumero(nHasta) - (SEMANAS_CALENDARIO - 1) * 7));
  const detalleDesde = hayAnterior && prevDesde < diasDesde ? prevDesde : diasDesde;
  const detalleDesdeSeg = inicioDia(detalleDesde, off);

  // El detalle llega hasta el domingo de la semana de hasta (con hoy de tope): así `dias` trae también los días del calendario
  // posteriores a hasta. B2 debe pintar «sin información» fuera de [diasDesde, fin de esa semana].
  const finDetalle = Math.min(lunesDeNumero(nHasta) + 6, numeroDia(hoy));
  const filas = await leerFilas(db, userId, detalleDesdeSeg, inicioDia(fechaDeNumero(finDetalle + 1), off));
  const sesiones = construirSesiones(filas, hoy, off);

  const nombresGrupo = new Map<number, string>();
  for (const g of await consultar(db, 'SELECT GrupMuscularId AS id, Nom AS nombre FROM GrupMuscular')) nombresGrupo.set(Number(g.id), String(g.nombre));
  const info = await leerEjercicios(db, userId, new Set(nombresGrupo.keys()));
  const medidas = medidasDe(info);

  // Mejor marca anterior al detalle (para distinguir récord de primera marca). «Todo» y cuentas sin historial previo no la necesitan.
  const hayPrevio = primeraSesion !== null && primeraSesion < detalleDesde;
  const previa = hayPrevio
    ? previaDesdeFilas(await consultar(db, SQL_MARCA_PREVIA, userId, detalleDesdeSeg), medidas)
    : new Map<number, Marca>();
  const rec = recordsEnRango(sesiones, medidas, previa, desde, hasta);
  // Un ejercicio borrado no tiene página a la que enlazar: sigue en `ejercicios` pero no en récords
  const records = rec.records.filter((r) => info.has(r.ejercicioId));
  const primeras = rec.primeras.filter((p) => info.has(p.ejercicioId));

  // Totales del rango, por día, por ejercicio y por grupo
  const enRango = sesiones.filter((s) => s.fecha >= desde && s.fecha <= hasta);
  const porDia = new Map<string, { fecha: string; entrenos: number; series: number; cargaTotal: number }>();
  const porEj = new Map<number, { sesiones: number; series: number; carga: number }>();
  let medidas_ = 0; let totalSeg = 0;
  for (const s of sesiones) {
    if (s.fecha >= diasDesde) {
      const d = porDia.get(s.fecha) ?? { fecha: s.fecha, entrenos: 0, series: 0, cargaTotal: 0 };
      d.entrenos += 1; d.series += s.series; d.cargaTotal += s.carga;
      porDia.set(s.fecha, d);
    }
  }
  for (const s of enRango) {
    if (s.duracionSeg != null) { medidas_ += 1; totalSeg += s.duracionSeg; }
    for (const l of s.lineas) {
      const e = porEj.get(l.ejercicioId) ?? { sesiones: 0, series: 0, carga: 0 };
      e.sesiones += 1; e.series += l.series; e.carga += l.carga;
      porEj.set(l.ejercicioId, e);
    }
  }
  const porGrupo = new Map<number, { series: number; carga: number }>();
  for (const [id, e] of porEj) {
    for (const g of info.get(id)?.grupos ?? []) {
      const x = porGrupo.get(g) ?? { series: 0, carga: 0 };
      x.series += e.series; x.carga += e.carga;
      porGrupo.set(g, x);
    }
  }

  const totales = sumar(sesiones, desde, hasta);
  const nombreDe = (id: number) => info.get(id)?.nombre ?? 'Ejercicio eliminado';
  const ejerciciosUsados = new Set<number>([...porEj.keys(), ...records.map((r) => r.ejercicioId), ...primeras.map((p) => p.ejercicioId)]);

  // Último récord anterior al rango: solo si no hay ninguno dentro y el rango no es «Todo»
  let ultimoRecordPrevio: { ejercicioId: number; fecha: string; nombre: string } | null = null;
  if (!todo && records.length === 0 && primeraSesion !== null && primeraSesion < desde) {
    const todas = construirSesiones(await leerFilas(db, userId, 0, inicioDia(desde, off)), hoy, off);
    const ult = recordsEnRango(todas, medidas, new Map(), MIN_FECHA, fechaDeNumero(nDesde - 1)).records[0];
    if (ult) ultimoRecordPrevio = { ejercicioId: ult.ejercicioId, fecha: ult.fecha, nombre: nombreDe(ult.ejercicioId) };
  }

  return {
    v: VERSION_ESTADISTICAS,
    hoy,
    rango: { desde, hasta, dias },
    primeraSesion,
    totales: {
      ...totales,
      duracion: {
        mediaSeg: medidas_ >= MIN_SESIONES_MEDIDAS ? Math.round(totalSeg / medidas_) : null,
        totalSeg, medidas: medidas_,
      },
    },
    anterior: hayAnterior ? sumar(sesiones, prevDesde, prevHasta) : null,
    racha,
    dias: [...porDia.values()].sort((a, b) => (a.fecha < b.fecha ? -1 : 1)).map((d) => ({ ...d, cargaTotal: r1(d.cargaTotal) })),
    diasDesde,
    grupos: [...porGrupo.entries()]
      .map(([grupoId, g]) => ({ grupoId, nombre: nombresGrupo.get(grupoId)!, series: g.series, volumenKg: r1(g.carga) }))
      .sort((a, b) => b.series - a.series || (a.nombre < b.nombre ? -1 : a.nombre > b.nombre ? 1 : 0)),
    ejercicios: [...ejerciciosUsados].sort((a, b) => a - b).map((id) => {
      const i = info.get(id);
      const e = porEj.get(id) ?? { sesiones: 0, series: 0, carga: 0 };
      return {
        ejercicioId: id, nombre: nombreDe(id), archivado: i?.archivado ?? false,
        unitat: i?.unitat ?? 'reps', usaPes: i?.usaPes ?? true, grupos: i?.grupos ?? [],
        sesiones: e.sesiones, series: e.series, volumenKg: r1(e.carga),
      };
    }),
    records: records satisfies RecordRango[],
    primeras: primeras satisfies PrimeraMarca[],
    ultimoRecordPrevio,
  };
}

/** Marca vigente de cada ejercicio de todo el historial y el día en que se alcanzó por primera vez (incluye archivados). */
export async function calcularRecords(db: any, userId: number, ahoraSeg: number, offsetMin: number) {
  const hoy = diaLocal(ahoraSeg, offsetMin);
  const finHoy = inicioDia(fechaDeNumero(numeroDia(hoy) + 1), offsetMin);
  const sesiones = construirSesiones(await leerFilas(db, userId, 0, finHoy), hoy, offsetMin);
  const nombres = new Set<number>();
  for (const g of await consultar(db, 'SELECT GrupMuscularId AS id FROM GrupMuscular')) nombres.add(Number(g.id));
  const info = await leerEjercicios(db, userId, nombres);
  const lista = recordsHistoricos(sesiones, medidasDe(info))
    .filter((r) => info.has(r.ejercicioId))
    .map((r) => {
      const i = info.get(r.ejercicioId)!;
      return { ejercicioId: r.ejercicioId, nombre: i.nombre, archivado: i.archivado, unitat: i.unitat, usaPes: i.usaPes, marca: r.marca, fecha: r.fecha };
    })
    .sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : a.nombre.localeCompare(b.nombre, 'es')));
  return { v: VERSION_ESTADISTICAS, records: lista };
}
