// SOLO DESARROLLO: simula el Worker de Comparar (A3) con el contrato de docs/DISENO-estadisticas-comparar.md §5.7.
// Estado únicamente en memoria (se pierde al recargar). Se activa con `?sim=<escenario>`; nunca se importa en producción
// (services/comparar.ts lo carga detrás de `import.meta.env.DEV`).
// Escenarios: inicio (sin nadie; el flujo completo funciona: «Marta» usa tu código a los 4 s y confirma a los 4 s de que la aceptes),
// activa, varias, dispar, iguales, ceros, sinsemana, sincomunes, marcasyo, marcasotra, pocas, doble, largo, recortado, pocosdatos, e404, e503, ered, uso (429 en datos).
import { ApiError } from './api';
import { fechaLocal, sumarDias, ultimoDomingoCerrado, ampliarASemanas, ultimasSemanas, MAX_SEMANAS_COMPARAR } from '../utils/rango';
import { errorApodo } from '../utils/comparar';
import { escenarioSimulado } from './compararSimuladoFlag';

interface RelSim { apagadoEn?: number; id: string; estado: 'invitada' | 'por_confirmar' | 'activa'; rol: 'invita' | 'acepta'; apodo: string | null; misMarcas: boolean; otraMarcas: boolean; codigo?: string; caducaEn: number | null; creadaEn: number }

const HORA = 3_600_000;
const DEMORA_MS = 4000;
let miApodo: string | null = null;
let rels: RelSim[] | null = null;
let contador = 0;

const ahora = () => Date.now();
// Imita el contrato REAL del Worker (src/comparar): status + `motivo` estable (+ `reintentarEnSeg` en 429)
const err = (status: number, msg: string, motivo: string | null = null, reintentarEnSeg: number | null = null) => new ApiError(status === 401 ? 'auth' : 'http', msg, status, true, motivo, reintentarEnSeg);
const esc = () => escenarioSimulado() ?? 'inicio';

function iniciar(): RelSim[] {
  if (rels) return rels;
  const e = esc();
  rels = [];
  const activa = (apodo: string, marcasYo = true, marcasOtra = true): RelSim => ({ apagadoEn: marcasYo ? undefined : ahora(), id: `sim-rel-${apodo.toLowerCase()}`, estado: 'activa', rol: 'invita', apodo, misMarcas: marcasYo, otraMarcas: marcasOtra, caducaEn: null, creadaEn: ahora() });
  if (e === 'inicio' || e === '1' || e === 'e503') return rels;
  miApodo = 'Eloi';
  rels.push(activa('Marta', e !== 'marcasyo', e !== 'marcasotra'));
  if (e === 'varias') rels.push(activa('Pau'));
  return rels;
}

/** «Marta» actúa sola: usa el código a los 4 s y, si tú aceptaste su código, lo confirma a los 4 s */
function avanzar(): void {
  for (const r of iniciar()) {
    if (r.estado === 'invitada' && ahora() - r.creadaEn > DEMORA_MS) { r.estado = 'por_confirmar'; r.apodo = 'Marta'; r.caducaEn = ahora() + 7 * 24 * HORA; r.codigo = undefined; }
    else if (r.estado === 'por_confirmar' && r.rol === 'acepta' && ahora() - r.creadaEn > DEMORA_MS) { r.estado = 'activa'; r.caducaEn = null; }
  }
}

function buscar(id: unknown): RelSim {
  const r = iniciar().find((x) => x.id === id);
  if (!r) throw err(404, 'No encontrado');
  return r;
}

const salidaRel = (r: RelSim) => ({ id: r.id, estado: r.estado, rol: r.rol, apodo: r.estado === 'invitada' ? null : r.apodo, misMarcas: r.misMarcas, marcasActivas: r.misMarcas && r.otraMarcas, caducaEn: r.caducaEn });

// El Worker valida el apodo con zod: un apodo no válido es un 400 genérico
function apodoValido(a: unknown): void { if (typeof a !== 'string' || errorApodo(a) !== null) throw err(400, 'Petición no válida'); }

function codigoAleatorio(): string {
  const a = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';
  return Array.from({ length: 10 }, () => a[Math.floor(Math.random() * a.length)]).join('');
}

/** Entrada única: misma forma que `apiFetch('/api/comparar/<ruta>')` */
export async function simular(ruta: string, c: Record<string, unknown>): Promise<unknown> {
  await new Promise((r) => setTimeout(r, 250));
  const e = esc();
  if (e === 'ered') throw new ApiError('red', 'Sin conexión con el servidor.');
  if (e === 'e503') throw err(503, 'Comparar aún no está disponible');
  avanzar();
  const lista = iniciar();
  switch (ruta) {
    case 'estado': return { v: 1, apodo: miApodo, relaciones: lista.map(salidaRel) };
    case 'perfil': apodoValido(c.apodo); miApodo = String(c.apodo); return { apodo: miApodo };
    case 'invitar': {
      if (lista.filter((r) => r.estado === 'invitada').length >= 3) throw err(409, 'Ya tienes 3 códigos abiertos. Anula alguno para crear otro.', 'limite_abiertos');
      apodoValido(c.apodo);
      miApodo = String(c.apodo);
      const r: RelSim = { id: `sim-rel-${++contador}-${Math.random().toString(36).slice(2, 8)}`, estado: 'invitada', rol: 'invita', apodo: null, misMarcas: c.marcas !== false, otraMarcas: true, codigo: codigoAleatorio(), caducaEn: ahora() + 72 * HORA, creadaEn: ahora() };
      lista.push(r);
      return { id: r.id, codigo: r.codigo!.replace(/^(.{4})(.{4})(.{2})$/, '$1-$2-$3'), caducaEn: r.caducaEn };
    }
    case 'codigo': case 'aceptar': {
      const cod = String(c.codigo).toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (lista.some((r) => r.codigo === cod)) throw err(409, 'Ese código es tuyo: envíaselo a la otra persona', 'propio');
      if (cod.length !== 10 || cod.startsWith('MALO')) throw err(404, 'Ese código no vale o ha caducado. Pide uno nuevo', 'invalido');
      if (ruta === 'codigo') return { apodo: 'Marta', caducaEn: ahora() + 24 * HORA };
      if (lista.some((r) => r.apodo === 'Marta' && r.estado !== 'invitada')) throw err(409, 'Ya os estáis comparando', 'pareja');
      apodoValido(c.apodo);
      miApodo = String(c.apodo);
      const r: RelSim = { id: `sim-rel-${++contador}-${Math.random().toString(36).slice(2, 8)}`, estado: 'por_confirmar', rol: 'acepta', apodo: 'Marta', misMarcas: c.marcas !== false, otraMarcas: true, caducaEn: ahora() + 7 * 24 * HORA, creadaEn: ahora() };
      lista.push(r);
      return { id: r.id, estado: 'por_confirmar' };
    }
    case 'confirmar': {
      const r = buscar(c.id);
      if (r.rol !== 'invita') throw err(403, 'Solo puede confirmar quien envió el código');
      if (r.estado === 'activa') return { id: r.id, estado: 'activa' }; // ya activa: 200, como el Worker
      if (r.estado !== 'por_confirmar') throw err(409, 'No hay nada que confirmar', 'estado');
      r.estado = 'activa'; r.caducaEn = null;
      return { id: r.id, estado: 'activa' };
    }
    // Apagar es inmediato; volver a encender exige 24 h desde que se apagó (409 marcas_espera)
    case 'ajustes': {
      const r = buscar(c.id);
      if (c.marcas === true && !r.misMarcas && r.apagadoEn && ahora() - r.apagadoEn < 24 * HORA) throw err(409, 'Podrás volver a compartir tus marcas pasadas 24 horas desde que las desactivaste.', 'marcas_espera', Math.ceil((24 * HORA - (ahora() - r.apagadoEn)) / 1000));
      if (c.marcas !== true && r.misMarcas) r.apagadoEn = ahora();
      r.misMarcas = c.marcas === true; return { id: r.id, misMarcas: r.misMarcas, marcasActivas: r.misMarcas && r.otraMarcas }; }
    // Como el Worker real: la segunda llamada (o terminar algo ajeno o inexistente) da 404
    case 'terminar': { const i = lista.findIndex((r) => r.id === c.id); if (i < 0) throw err(404, 'No encontrado'); lista.splice(i, 1); return { ok: true }; }
    case 'datos': return datos(buscar(c.id), c);
    default: throw err(404, 'No encontrado');
  }
}

/* ----------------------------- Datos de ejemplo ----------------------------- */

const ZONAS = [['pecho', 'Pecho'], ['hombros', 'Hombros'], ['brazos', 'Brazos'], ['core', 'Core'], ['cuadriceps', 'Cuádriceps'], ['gemelos', 'Gemelos'], ['femoral_gluteo', 'Femoral y glúteo'], ['espalda', 'Espalda']] as const;

function datos(r: RelSim, c: Record<string, unknown>): unknown {
  const e = esc();
  if (e === 'e404') throw err(404, 'No encontrado');
  if (e === 'uso') throw err(429, 'Demasiadas consultas seguidas. Espera unos minutos.', 'uso', 600);
  const hoy = fechaLocal();
  if (r.estado !== 'activa') throw err(404, 'No encontrado');
  const apodo = r.apodo ?? 'Marta';
  if (e === 'sinsemana') return { v: 1, otro: { apodo }, periodo: null, disponibleDesde: sumarDias(ultimoDomingoCerrado(hoy), 8), constancia: null, ritmo: null, extras: null, zonas: null, ejercicios: null, juntos: null };

  // Período
  let n: number; let desde: string; let hasta: string;
  if (typeof c.desde === 'string' && typeof c.hasta === 'string') {
    const a = ampliarASemanas(c.desde, c.hasta, hoy);
    if (!a) throw err(400, 'Rango no válido');
    ({ desde, hasta, semanas: n } = a);
  } else {
    const sem = c.semanas === null ? MAX_SEMANAS_COMPARAR : Number(c.semanas) || 12;
    const u = ultimasSemanas(e === 'largo' && sem < 52 ? 52 : sem, hoy);
    ({ desde, hasta, semanas: n } = u);
  }
  let recorte: 'inicio' | 'maximo' | null = null;
  if (e === 'recortado' && n > 6) { n = 6; desde = sumarDias(hasta, -(6 * 7 - 1)); recorte = 'inicio'; }
  if (n >= MAX_SEMANAS_COMPARAR) recorte = recorte ?? null;
  if (e === 'pocas') { n = 3; desde = sumarDias(hasta, -(3 * 7 - 1)); }

  const semYo = Array.from({ length: n }, (_, i) => (i * 7 + 3) % 10 < 7);
  let semOtro = Array.from({ length: n }, (_, i) => (i * 5 + 1) % 10 < 8);
  if (e === 'doble') { for (let i = 0; i < n; i++) semYo[i] = i % 5 === 0; semOtro = semOtro.map(() => true); }
  if (e === 'iguales') semOtro = [...semYo];
  const cum = (a: boolean[]) => a.filter(Boolean).length;
  const racha = (a: boolean[]) => { let m = 0, k = 0; for (const v of a) { k = v ? k + 1 : 0; m = Math.max(m, k); } return m; };
  const cy = cum(semYo); const co = cum(semOtro);
  const ganador = n < 4 ? null : cy === co ? (racha(semYo) === racha(semOtro) ? 'empate' : racha(semYo) > racha(semOtro) ? 'yo' : 'otro') : cy > co ? 'yo' : 'otro';

  const sesY = Math.round(n * 3.1); const sesO = e === 'ceros' ? 0 : Math.round(n * 2.8);
  const durOk = e !== 'pocosdatos';
  const zonas = ZONAS.map(([id, nombre], i) => {
    let yo = Math.round(n * (3 + ((i * 5) % 9)));
    let otro = Math.round(n * (2 + ((i * 7) % 8)));
    if (e === 'dispar') { yo = i === 7 ? n * 40 : i === 0 ? n * 2 : 0; otro = i === 7 ? n * 3 : i === 5 ? n * 12 : 1; }
    if (e === 'iguales') otro = yo;
    if (e === 'ceros') otro = 0;
    return { id, nombre, yo, otro };
  });
  const lista = [
    { nombre: 'Press Banca', unitat: 'reps', usaPes: true, mejor: 'yo', yo: { kg: 82.5, cantidad: 6, mejora: 2.5 }, otro: { kg: 55, cantidad: 8, mejora: 5 } },
    { nombre: 'Sentadilla', unitat: 'reps', usaPes: true, mejor: 'otro', yo: { kg: 100, cantidad: 5, mejora: null }, otro: { kg: 110, cantidad: 3, mejora: 10 } },
    { nombre: 'Dominadas', unitat: 'reps', usaPes: false, mejor: 'igual', yo: { kg: 0, cantidad: 10, mejora: 1 }, otro: { kg: 0, cantidad: 10, mejora: 0 } },
    { nombre: 'Plancha', unitat: 's', usaPes: false, mejor: 'otro', yo: { kg: 0, cantidad: 60, mejora: 5 }, otro: { kg: 0, cantidad: 90, mejora: 15 } },
    { nombre: 'Peso muerto rumano con barra', unitat: 'reps', usaPes: true, mejor: 'yo', yo: { kg: 120, cantidad: 8, mejora: 7.5 }, otro: { kg: 90, cantidad: 8, mejora: 2.5 } },
    { nombre: 'Remo con barra', unitat: 'reps', usaPes: true, mejor: 'yo', yo: { kg: 70, cantidad: 8, mejora: 0 }, otro: { kg: 45, cantidad: 10, mejora: 2.5 } },
  ];
  const activo = r.misMarcas && r.otraMarcas;
  const sinComunes = e === 'sincomunes';
  return {
    v: 1,
    otro: { apodo },
    periodo: { desde, hasta, semanas: n, recortado: recorte !== null, recorte },
    constancia: { minDias: 2, ganador, motivo: cy === co ? 'racha' : 'semanas', yo: { cumplidas: cy, racha: racha(semYo), actual: racha(semYo.slice(-4)), porSemana: semYo }, otro: { cumplidas: co, racha: racha(semOtro), actual: racha(semOtro), porSemana: semOtro } },
    extras: {
      volumen: { yo: { mediaSemanaKg: 9800, totalKg: Math.round(n * 9.8) * 1000 }, otro: { mediaSemanaKg: 7400, totalKg: Math.round(n * 7.4) * 1000 } },
      hora: { yo: { n: sesY, manana: 20, tarde: 35, noche: 45 }, otro: { n: sesO, manana: 70, tarde: 30, noche: 0 } },
      records: { yo: Math.round(n * 0.7), otro: Math.round(n * 0.4) },
    },
    ritmo: {
      yo: { sesiones: sesY, series: Math.round(n * 52), duracion: durOk ? { mediaSeg: 3600, totalSeg: Math.round((sesY * 3720) / 1800) * 1800, medidas: sesY } : { mediaSeg: null, totalSeg: null, medidas: 2 } },
      otro: { sesiones: sesO, series: e === 'ceros' ? 0 : Math.round(n * 47), duracion: durOk ? { mediaSeg: 2700, totalSeg: Math.round((sesO * 2880 * 0.7) / 1800) * 1800, medidas: Math.round(sesO * 0.7) } : { mediaSeg: null, totalSeg: null, medidas: 1 } },
    },
    zonas,
    ejercicios: !activo ? { activo: false, total: 0, lista: [], motivo: r.misMarcas ? 'otro' : 'yo' }
      : sinComunes ? { activo: true, total: 0, lista: [] } : { activo: true, total: lista.length, lista },
    juntos: { sesiones: sesY + sesO, series: Math.round(n * 52) + (e === 'ceros' ? 0 : Math.round(n * 47)), semanasALaVez: semYo.filter((v, i) => v && semOtro[i]).length },
  };
}
