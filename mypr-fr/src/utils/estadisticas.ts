// Lógica pura de la página Estadísticas: contrato de /api/getEstadisticas, caché local, calendario, récords y grupos.
// Sin reloj ni DOM (el «hoy» y el almacenamiento llegan por parámetro). Ver docs/DISENO-estadisticas-comparar.md §3 y §5.2.
import { claveRango, diasEntre, domingoDe, esFechaValida, esPreset, fechaCorta, lunesDe, type Rango, type SeleccionRango } from './rango';
import { formatoToneladas } from './constancia';
import { textoCantidad, textoRecord, type Medida, type Unitat } from './medidas';

/* ----------------------------- Contrato §5.2 ----------------------------- */

export interface Marca { kg: number; cantidad: number }
export interface TotalesEstadisticas {
  sesiones: number; dias: number; series: number; volumenKg: number;
  duracion: { mediaSeg: number | null; totalSeg: number; medidas: number };
}
export interface AnteriorEstadisticas { sesiones: number; dias: number; series: number; volumenKg: number }
export interface DiaEstadisticas { fecha: string; entrenos: number; series: number; cargaTotal: number }
export interface GrupoEstadisticas { grupoId: number; nombre: string; series: number; volumenKg: number }
export interface EjercicioEstadisticas {
  ejercicioId: number; nombre: string; archivado: boolean; unitat: Unitat; usaPes: boolean; grupos: number[];
  sesiones: number; series: number; volumenKg: number;
}
export interface RecordEstadisticas { ejercicioId: number; fecha: string; veces: number; marca: Marca; previa: Marca | null }
export interface PrimeraMarcaEstadisticas { ejercicioId: number; fecha: string; marca: Marca }
export interface RespEstadisticas {
  v: number;
  hoy: string;
  rango: { desde: string; hasta: string; dias: number };
  primeraSesion: string | null;
  totales: TotalesEstadisticas;
  anterior: AnteriorEstadisticas | null;
  racha: { actual: number; mejor: number; minDias: number };
  dias: DiaEstadisticas[];
  diasDesde: string;
  grupos: GrupoEstadisticas[];
  ejercicios: EjercicioEstadisticas[];
  records: RecordEstadisticas[];
  primeras: PrimeraMarcaEstadisticas[];
  ultimoRecordPrevio: { ejercicioId: number; fecha: string; nombre?: string } | null;
}
export interface RecordSiempre {
  ejercicioId: number; nombre: string; archivado: boolean; unitat: Unitat; usaPes: boolean; marca: Marca; fecha: string;
}
export interface RespRecords { v: number; records: RecordSiempre[] }

/** Cuerpo de POST /api/getEstadisticas */
export interface PeticionEstadisticas { desde: string | null; hasta: string; tzOffsetMin: number }

const esObjeto = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const esNumero = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** Comprobación de forma de lo imprescindible. Una respuesta que no la cumple se trata como error (y nunca llega a la caché). */
export function esRespuestaEstadisticas(x: unknown): x is RespEstadisticas {
  if (!esObjeto(x)) return false;
  const t = x.totales;
  const r = x.rango;
  return esObjeto(t) && esNumero(t.sesiones) && esNumero(t.series) && esNumero(t.volumenKg) && esNumero(t.dias) && esObjeto(t.duracion)
    && esObjeto(r) && typeof r.desde === 'string' && typeof r.hasta === 'string' && esNumero(r.dias) && typeof x.hoy === 'string'
    && esObjeto(x.racha) && esNumero(x.racha.actual) && esNumero(x.racha.mejor)
    && Array.isArray(x.dias) && Array.isArray(x.grupos) && Array.isArray(x.ejercicios) && Array.isArray(x.records) && Array.isArray(x.primeras);
}

/**
 * Valida y rellena lo opcional (§5.8: versiones desfasadas): duración sin datos, `anterior`/`primeraSesion`/`ultimoRecordPrevio` nulos
 * y `diasDesde` igual al inicio del rango. Devuelve null si falta algo imprescindible.
 */
export function normalizarEstadisticas(x: unknown): RespEstadisticas | null {
  if (!esRespuestaEstadisticas(x)) return null;
  const d = x.totales.duracion as Partial<TotalesEstadisticas['duracion']>;
  return {
    ...x,
    totales: { ...x.totales, duracion: { mediaSeg: esNumero(d.mediaSeg) ? d.mediaSeg : null, totalSeg: esNumero(d.totalSeg) ? d.totalSeg : 0, medidas: esNumero(d.medidas) ? d.medidas : 0 } },
    anterior: esObjeto(x.anterior) ? x.anterior : null,
    primeraSesion: typeof x.primeraSesion === 'string' ? x.primeraSesion : null,
    diasDesde: typeof x.diasDesde === 'string' ? x.diasDesde : x.rango.desde,
    ultimoRecordPrevio: esObjeto(x.ultimoRecordPrevio) ? x.ultimoRecordPrevio : null,
  };
}
export function esRespuestaRecords(x: unknown): x is RespRecords {
  return esObjeto(x) && Array.isArray(x.records);
}

export function peticionDeRango(r: Rango, tzOffsetMin: number): PeticionEstadisticas {
  return { desde: r.desde, hasta: r.hasta, tzOffsetMin };
}

/* ----------------------------- Cifras ----------------------------- */

/** «+2 que antes» / «−8 que antes» / «Igual que antes» */
export function diferenciaTexto(actual: number, anterior: number): string {
  const d = actual - anterior;
  if (d === 0) return 'Igual que antes';
  return `${d > 0 ? '+' : '−'}${Math.abs(d)} que antes`;
}
/** Igual con toneladas: «+4,1 t que antes». Menos de 0,05 t de diferencia cuenta como igual. */
export function diferenciaToneladasTexto(actualKg: number, anteriorKg: number): string {
  const d = Math.round((actualKg - anteriorKg) / 100) / 10;
  if (d === 0) return 'Igual que antes';
  return `${d > 0 ? '+' : '−'}${formatoToneladas(Math.abs(d))} t que antes`;
}
/** Valor del marcador de volumen: toneladas con un decimal y punto (SegDisplay lo pinta con coma en el texto accesible) */
/** A partir de 1.000 t no se enseña el decimal (cabe en el marcador a 360 px) */
export const toneladasDisplay = (kg: number): string => (kg >= 1_000_000 ? String(Math.round(kg / 1000)) : (Math.round(kg / 100) / 10).toFixed(1));
export const toneladasTexto = (kg: number): string => `${formatoToneladas(kg / 1000)} toneladas`;
export const minutosDe = (seg: number): number => Math.max(1, Math.round(seg / 60));

/** «12 de 14 medidas» (cobertura del tiempo medio) */
export const textoCobertura = (medidas: number, sesiones: number): string => `${medidas} de ${sesiones} ${sesiones === 1 ? 'medida' : 'medidas'}`;
/** Con menos de 3 sesiones medidas no hay media, pero se dice cuántas hay: «2 de 14 medidas: hacen falta 3» */
export const textoCoberturaInsuficiente = (medidas: number, sesiones: number, minimo = 3): string => `${textoCobertura(medidas, sesiones)}: hacen falta ${minimo}`;

/** Anuncio único al cambiar de rango: «Últimos 90 días: 38 sesiones, 590 series» */
export function anuncioDeRango(nombre: string, t: Pick<TotalesEstadisticas, 'sesiones' | 'series'>): string {
  return `${nombre}: ${t.sesiones} ${t.sesiones === 1 ? 'sesión' : 'sesiones'}, ${t.series} ${t.series === 1 ? 'serie' : 'series'}`;
}
export function nombreSeleccion(s: SeleccionRango, rango: Rango, hoy: string): string {
  const nombres: Record<string, string> = { '7d': 'Últimos 7 días', '30d': 'Últimos 30 días', '90d': 'Últimos 90 días', '1a': 'Último año', todo: 'Todo el historial' };
  if (s.preset !== 'personalizado') return nombres[s.preset];
  const a = rango.desde ? rango.desde.slice(0, 4) !== hoy.slice(0, 4) || rango.hasta.slice(0, 4) !== hoy.slice(0, 4) : false;
  return `${fechaCorta(rango.desde ?? rango.hasta, a)} a ${fechaCorta(rango.hasta, a)}`;
}

/* ----------------------------- Calendario ----------------------------- */

export interface PlanCalendario {
  /** Una vista por año natural, con «Año anterior / siguiente» */
  anual: boolean;
  /** Columnas (semanas) de la vista no anual */
  semanas: number;
  /** Último día de la vista no anual (el rango, no hoy) */
  fin: string;
  /** Primer día del rango del calendario (para «Todo», la primera sesión) */
  desde: string;
  /** Celdas fijas con desplazamiento horizontal (17 a 53 semanas) */
  ancho: boolean;
}

/** Semanas (columnas) que ocupa un rango, de lunes a domingo */
export const semanasDeRango = (desde: string, hasta: string): number => diasEntre(lunesDe(desde), domingoDe(hasta)) / 7;

/** §3.4: hasta 12 semanas → 12 columnas; 13-16 → las necesarias; 17-53 → celdas fijas con scroll; más o «Todo» → un año por vista */
export function planCalendario(rango: Rango, primeraSesion: string | null): PlanCalendario {
  const desde = rango.desde ?? primeraSesion ?? rango.hasta;
  const n = semanasDeRango(desde, rango.hasta);
  const anual = rango.desde === null || n > 53;
  return { anual, semanas: anual ? 53 : Math.max(12, n), fin: rango.hasta, desde, ancho: !anual && n >= 17 };
}

/** Primer año navegable en la vista anual: el de la primera sesión si es posterior al inicio del rango */
export function anioMinimo(desde: string, primeraSesion: string | null): number {
  const d = primeraSesion && primeraSesion > desde ? primeraSesion : desde;
  return Number(d.slice(0, 4));
}
/** Año a mostrar tras moverse `d` años, siempre dentro de [min, max] */
export const moverAnio = (anio: number, d: number, min: number, max: number): number => Math.min(max, Math.max(min, anio + d));

/**
 * Días que cubre la respuesta (§5.2): de `diasDesde` al domingo de la semana de `hasta` (sin pasar de hoy).
 * Fuera de ahí el servidor no envía nada: un día sin entreno y un día sin información no son lo mismo.
 */
export function cubiertoDe(r: Pick<RespEstadisticas, 'diasDesde' | 'rango' | 'hoy'>): { desde: string; hasta: string } {
  const fin = domingoDe(r.rango.hasta);
  return { desde: r.diasDesde, hasta: fin < r.hoy ? fin : r.hoy };
}

/* ----------------------------- Caché local ----------------------------- */

export const PREFIJO_CACHE = 'mypr_estadisticas:';
export const MAX_COPIAS = 6;

export interface Copia { guardadoEn: number; datos: RespEstadisticas }
type Almacen = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

export const claveCache = (userId: string, clave: string): string => `${PREFIJO_CACHE}${userId}:${clave}`;
export const claveDeSeleccion = (s: SeleccionRango): string => claveRango(s);

export function leerCopia(userId: string, clave: string, almacen: Almacen): Copia | null {
  try {
    const bruto = almacen.getItem(claveCache(userId, clave));
    if (!bruto) return null;
    const c = JSON.parse(bruto) as Partial<Copia> | null;
    const datos = c && esNumero(c.guardadoEn) ? normalizarEstadisticas(c.datos) : null;
    if (!c || !datos) return null;
    return { guardadoEn: c.guardadoEn as number, datos };
  } catch { return null; }
}

/** Rangos guardados de este usuario, del más reciente al más antiguo */
export function copiasGuardadas(userId: string, almacen: Almacen): { clave: string; guardadoEn: number }[] {
  const prefijo = `${PREFIJO_CACHE}${userId}:`;
  const salida: { clave: string; guardadoEn: number }[] = [];
  try {
    for (let i = 0; i < almacen.length; i++) {
      const k = almacen.key(i);
      if (!k || !k.startsWith(prefijo)) continue;
      let t = 0;
      try { t = Number((JSON.parse(almacen.getItem(k) ?? 'null') as { guardadoEn?: number } | null)?.guardadoEn) || 0; } catch { /* copia corrupta: la más antigua */ }
      salida.push({ clave: k.slice(prefijo.length), guardadoEn: t });
    }
  } catch { /* sin almacenamiento */ }
  return salida.sort((a, b) => b.guardadoEn - a.guardadoEn);
}

/**
 * Guarda la copia y deja solo los `MAX_COPIAS` rangos más recientes. Devuelve false si el almacenamiento está lleno
 * (la pantalla sigue con los datos en memoria).
 */
export function guardarCopia(userId: string, clave: string, datos: RespEstadisticas, ahora: number, almacen: Almacen): boolean {
  const k = claveCache(userId, clave);
  const valor = JSON.stringify({ guardadoEn: ahora, datos } satisfies Copia);
  const podar = () => {
    const lista = copiasGuardadas(userId, almacen).filter((c) => c.clave !== clave);
    for (const c of lista.slice(MAX_COPIAS - 1)) { try { almacen.removeItem(claveCache(userId, c.clave)); } catch { /* ignora */ } }
  };
  try {
    podar();
    almacen.setItem(k, valor);
    return true;
  } catch {
    // Lleno: se libera la copia más antigua y se reintenta una vez
    try {
      const mas = copiasGuardadas(userId, almacen).filter((c) => c.clave !== clave).pop();
      if (mas) almacen.removeItem(claveCache(userId, mas.clave));
      almacen.setItem(k, valor);
      return true;
    } catch { return false; }
  }
}

/** Clave de la caché → selección (para ofrecer los rangos guardados sin red). Null si no se reconoce. */
export function seleccionDeClave(clave: string): SeleccionRango | null {
  if (esPreset(clave)) return { preset: clave };
  const m = /^(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})$/.exec(clave);
  if (m && esFechaValida(m[1]) && esFechaValida(m[2]) && m[1] <= m[2]) return { preset: 'personalizado', desde: m[1], hasta: m[2] };
  return null;
}

/** «Actualizado el 19 dic, 18:40» (hora local del dispositivo) */
export function textoActualizado(ms: number, hoy: string): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  const f = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  return `Actualizado el ${fechaCorta(f, f.slice(0, 4) !== hoy.slice(0, 4))}, ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/* ----------------------------- Récords ----------------------------- */

export type TipoMedida = 'peso' | 'reps' | 'tiempo' | 'distancia';
export const ETIQUETA_TIPO: Record<TipoMedida, string> = { peso: 'Peso', reps: 'Reps', tiempo: 'Tiempo', distancia: 'Distancia' };
const ORDEN_TIPOS: TipoMedida[] = ['peso', 'reps', 'tiempo', 'distancia'];

export const medidaDeEj = (e: { unitat: Unitat; usaPes: boolean }): Medida => ({ unitat: e.unitat, usaPes: e.usaPes });
export function tipoDeMedida(m: Medida): TipoMedida {
  if (m.usaPes) return 'peso';
  return m.unitat === 's' ? 'tiempo' : m.unitat === 'm' ? 'distancia' : 'reps';
}
/** Medidas presentes (en orden fijo); el filtro solo se ofrece si hay más de una */
export const tiposPresentes = (tipos: TipoMedida[]): TipoMedida[] => ORDEN_TIPOS.filter((t) => tipos.includes(t));

const kgTexto = (kg: number) => String(Math.round(kg * 100) / 100).replace('.', ',');
/** «100 kg × 5», «1:45 min», «40 kg × 30 m» */
export const textoMarca = (marca: Marca, m: Medida): string => textoRecord(marca.kg, marca.cantidad, m);

/** Mejora respecto a la marca previa: «+5 kg», «+15 s». Vacío si no hay marca previa o no mejoró. */
export function mejoraTexto(marca: Marca, previa: Marca | null, m: Medida): string {
  if (!previa) return '';
  if (m.usaPes) {
    const d = Math.round((marca.kg - previa.kg) * 100) / 100;
    return d > 0 ? `+${kgTexto(d)} kg` : '';
  }
  const d = marca.cantidad - previa.cantidad;
  return d > 0 ? `+${textoCantidad(d, m.unitat)}` : '';
}

export interface FilaRecord {
  ejercicioId: number; nombre: string; archivado: boolean; tipo: TipoMedida;
  marca: string; fecha: string; detalle: string; accesible: string;
}

/** Filas de «En estas fechas»: el último récord de cada ejercicio, el más reciente primero */
export function filasRecordsRango(resp: Pick<RespEstadisticas, 'records' | 'ejercicios'>, hoy: string): FilaRecord[] {
  const porId = new Map(resp.ejercicios.map((e) => [e.ejercicioId, e]));
  const filas: FilaRecord[] = [];
  for (const r of resp.records) {
    const e = porId.get(r.ejercicioId);
    const m: Medida = e ? medidaDeEj(e) : { unitat: 'reps', usaPes: true };
    const marca = textoMarca(r.marca, m);
    const mejora = mejoraTexto(r.marca, r.previa, m);
    const partes = [fechaCorta(r.fecha, r.fecha.slice(0, 4) !== hoy.slice(0, 4))];
    if (mejora) partes.push(mejora);
    if (r.veces > 1) partes.push(`${r.veces} veces`);
    const nombre = e?.nombre ?? 'Ejercicio eliminado';
    filas.push({
      ejercicioId: r.ejercicioId, nombre, archivado: e?.archivado ?? false, tipo: tipoDeMedida(m), marca, fecha: r.fecha,
      detalle: partes.join(' · '), accesible: `${nombre}: ${marca}, ${partes.join(', ')}`,
    });
  }
  return filas.sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : a.nombre.localeCompare(b.nombre, 'es')));
}

/** Filas de «Siempre»: marca vigente de cada ejercicio, la más reciente primero */
export function filasRecordsSiempre(records: RecordSiempre[], hoy: string): FilaRecord[] {
  return records.map((r) => {
    const m = medidaDeEj(r);
    const marca = textoMarca(r.marca, m);
    const detalle = `Desde ${fechaCorta(r.fecha, r.fecha.slice(0, 4) !== hoy.slice(0, 4))}`;
    return {
      ejercicioId: r.ejercicioId, nombre: r.nombre, archivado: r.archivado, tipo: tipoDeMedida(m), marca, fecha: r.fecha,
      detalle, accesible: `${r.nombre}: ${marca}, ${detalle.toLowerCase()}${r.archivado ? ', archivado' : ''}`,
    };
  }).sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : a.nombre.localeCompare(b.nombre, 'es')));
}

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export function filtrarFilas(filas: FilaRecord[], tipo: TipoMedida | 'todos', texto: string): FilaRecord[] {
  const q = sinTildes(texto.trim());
  return filas.filter((f) => (tipo === 'todos' || f.tipo === tipo) && (!q || sinTildes(f.nombre).includes(q)));
}

/** «Hip thrust, Remo y 2 más» */
export function textoPrimeras(nombres: string[], max = 3): string {
  if (nombres.length <= max) return nombres.length > 1 ? `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}` : nombres.join('');
  return `${nombres.slice(0, max).join(', ')} y ${nombres.length - max} más`;
}

/* ----------------------------- Grupos ----------------------------- */

export type ModoGrupos = 'series' | 'volumen';
/** «21,4 T»; con menos de 50 kg, «<0,1 T» (no «0,0 T») */
export const textoToneladasCorto = (kg: number): string => (kg > 0 && kg < 50 ? '<0,1 T' : `${formatoToneladas(kg / 1000)} T`);

/** Grupos ordenados por el modo. En volumen se quitan los de 0 kg. */
export function gruposPorModo<G extends { nombre: string; series: number; volumenKg?: number }>(grupos: G[], modo: ModoGrupos): G[] {
  const kg = (g: G) => g.volumenKg ?? 0;
  const lista = modo === 'volumen' ? grupos.filter((g) => kg(g) > 0) : [...grupos];
  const valor = (g: G) => (modo === 'volumen' ? kg(g) : g.series);
  return lista.sort((a, b) => valor(b) - valor(a) || a.nombre.localeCompare(b.nombre, 'es'));
}

/** Ejercicios de un grupo con su valor en el modo (una serie cuenta en cada grupo de su ejercicio) */
export function ejerciciosDeGrupo(ejercicios: EjercicioEstadisticas[], grupoId: number, modo: ModoGrupos): { ejercicioId: number; nombre: string; valor: number }[] {
  return ejercicios
    .filter((e) => e.grupos.includes(grupoId) && (modo === 'series' ? e.series : e.volumenKg) > 0)
    .map((e) => ({ ejercicioId: e.ejercicioId, nombre: e.nombre, valor: modo === 'series' ? e.series : e.volumenKg }))
    .sort((a, b) => b.valor - a.valor || a.nombre.localeCompare(b.nombre, 'es'));
}

/** Media semanal redondeada, solo con 14 días o más: «11 por semana» (null si no procede) */
export function mediaSemanalTexto(valor: number, dias: number, modo: ModoGrupos): string | null {
  if (dias < 14 || valor <= 0) return null;
  const m = valor / (dias / 7);
  return modo === 'volumen' ? `${formatoToneladas(m / 1000)} T por semana` : `${Math.max(1, Math.round(m))} por semana`;
}
