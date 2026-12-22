// Modelo de lectura: «instantánea del servidor + cola aplicada encima». Nunca se sustituye a ciegas.
// Todo son funciones puras sobre datos (sin IndexedDB, sin red): la cola y las vistas las llaman.
import { cargaDe, marcaDe, medidaDe } from '../utils/medidas';
import { resumenParaGuardar } from '../utils/constancia';
import { canonDe } from './outbox';
import type { EjercicioRow, EntrenoRow, KindSnapshot, MapaIds, Operacion, SerieRow, Snapshot } from './tipos';

export const DIAS_SNAPSHOT = 60;

// ---------- Posible récord ----------

/** Marca de una serie para comparar con Exercici.PR: kg si el ejercicio usa peso, y si no la cantidad. */
export function marcaSerie(serie: { Kg?: number | null; Reps?: number | null }, ejercicio: EjercicioRow | undefined | null): number {
  return marcaDe(serie, medidaDe(ejercicio as any));
}

/** «Posible récord» offline: la marca supera el PR guardado (se confirma con la respuesta del servidor). */
export function posibleRecord(ejercicio: EjercicioRow | undefined | null, serie: { Kg?: number | null; Reps?: number | null }, prActual?: number): boolean {
  const marca = marcaSerie(serie, ejercicio);
  const pr = prActual ?? (Number(ejercicio?.PR) > 0 ? Number(ejercicio!.PR) : 0);
  return marca > 0 && marca > pr;
}

// ---------- Vista: instantánea + cola ----------

export interface Vista {
  entrenos: EntrenoRow[];
  series: SerieRow[];
}

const aSegundos = (t: number) => (t > 1e11 ? Math.floor(t / 1000) : t);
const redondear = (n: number) => Math.round(n * 10) / 10;

function recalcularCarga(e: EntrenoRow | undefined, delta: number) {
  if (e) e.CargaTotal = Math.max(0, redondear((Number(e.CargaTotal) || 0) + delta));
}

/**
 * Aplica sobre una copia de la instantánea las operaciones de la cola que no están en conflicto.
 * Los ids locales (negativos) aparecen tal cual; lo ya resuelto en el servidor se muestra con su id real.
 */
export function aplicarCola(snapshot: Snapshot, ops: Operacion[], mapa: MapaIds, userId: number = 0): Vista {
  const c = canonDe(mapa);
  const entrenos = snapshot.entrenos.map(e => ({ ...e }));
  let series = snapshot.series.map(s => ({ ...s }));
  const ejercicio = (id: number) => snapshot.ejercicios.find(e => e.ExerciciId === id);
  const prCorriente = new Map<number, number>();
  // Como el servidor: el récord es el máximo entre Exercici.PR (que puede ir desfasado) y la mejor marca de las series conocidas
  const maxSnap = new Map<number, number>();
  for (const s of snapshot.series) {
    const m = marcaSerie(s, ejercicio(s.ExerciciId));
    if (m > (maxSnap.get(s.ExerciciId) ?? 0)) maxSnap.set(s.ExerciciId, m);
  }
  const prDe = (exId: number) => prCorriente.get(exId) ?? Math.max(Number(ejercicio(exId)?.PR) > 0 ? Number(ejercicio(exId)!.PR) : 0, maxSnap.get(exId) ?? 0);
  const buscarEntreno = (id: number) => {
    const k = c.entreno(id);
    return entrenos.find(e => e.EntrenoId === k || e.EntrenoId === id);
  };
  const buscarSerie = (id: number) => {
    const k = c.serie(id);
    return series.find(s => s.SerieId === k || s.SerieId === id);
  };
  const marcarPr = (s: SerieRow) => {
    if (posibleRecord(ejercicio(s.ExerciciId), s, prDe(s.ExerciciId))) {
      s.PosibleRecord = true;
      prCorriente.set(s.ExerciciId, marcaSerie(s, ejercicio(s.ExerciciId)));
    } else delete s.PosibleRecord;
  };

  for (const o of ops) {
    if (o.state === 'conflict') continue;
    switch (o.kind) {
      case 'crearEntreno': {
        const real = mapa.entrenos[String(o.localId)];
        if (real !== undefined && entrenos.some(e => e.EntrenoId === real)) break; // ya confirmado
        entrenos.push({ EntrenoId: o.localId, UserId: userId, Data: o.data, CargaTotal: 0, Nom: o.nomLocal ?? 'Entreno', Descripcio: null, Puntuacio: null, Pendiente: true });
        break;
      }
      case 'editarEntreno': {
        const e = buscarEntreno(o.entrenoId);
        if (!e) break;
        if (o.nom !== undefined) e.Nom = o.nom;
        e.Descripcio = o.descripcio;
        e.Puntuacio = o.puntuacio;
        e.Pendiente = true;
        break;
      }
      case 'borrarEntreno': {
        const e = buscarEntreno(o.entrenoId);
        if (!e) break;
        const id = e.EntrenoId;
        const i = entrenos.indexOf(e);
        entrenos.splice(i, 1);
        series = series.filter(s => s.EntrenoId !== id);
        break;
      }
      case 'crearSerie': {
        const real = mapa.series[String(o.localId)];
        if (real !== undefined && series.some(s => s.SerieId === real)) break;
        const e = buscarEntreno(o.entrenoId);
        const entrenoId = e ? e.EntrenoId : c.entreno(o.entrenoId);
        const carga = cargaDe(o.kg, o.reps, medidaDe(ejercicio(o.exerciciId) as any));
        const s: SerieRow = { SerieId: o.localId, UserId: userId, EntrenoId: entrenoId, ExerciciId: o.exerciciId, Kg: o.kg, Reps: o.reps, Carga: carga, PR: false, Completada: 0, DescansoSeg: o.descansoSeg ?? null, Data: o.data, Pendiente: true };
        marcarPr(s);
        series.push(s);
        recalcularCarga(e, carga);
        break;
      }
      case 'editarSerie': {
        const s = buscarSerie(o.serieId);
        if (!s) break;
        const nueva = cargaDe(o.kg, o.reps, medidaDe(ejercicio(o.exerciciId) as any));
        recalcularCarga(buscarEntreno(s.EntrenoId), nueva - (Number(s.Carga) || 0));
        Object.assign(s, { ExerciciId: o.exerciciId, Kg: o.kg, Reps: o.reps, Carga: nueva, Pendiente: true });
        if (o.descansoSeg !== undefined) s.DescansoSeg = o.descansoSeg; // ausente = no tocar
        marcarPr(s);
        break;
      }
      case 'borrarSerie': {
        const s = buscarSerie(o.serieId);
        if (!s) break;
        recalcularCarga(buscarEntreno(s.EntrenoId), -(Number(s.Carga) || 0));
        series = series.filter(x => x !== s);
        break;
      }
      case 'marcarSerieCompletada': {
        const s = buscarSerie(o.serieId);
        if (s) { s.Completada = o.completada ? 1 : 0; if (o.rir !== undefined) s.Rir = o.rir; s.Pendiente = true; }
        break;
      }
      case 'fijarOrdenSeries': {
        const e = buscarEntreno(o.entrenoId);
        if (!e) break;
        series = reordenar(series, e.EntrenoId, o.serieIds.map(id => buscarSerie(id)?.SerieId).filter((x): x is number => x !== undefined));
        break;
      }
    }
  }
  return { entrenos, series };
}

/** Deja las series del entreno en el orden de `ids` (las no listadas, al final y en su orden) sin tocar el resto. */
function reordenar(series: SerieRow[], entrenoId: number, ids: number[]): SerieRow[] {
  const suyas = series.filter(s => s.EntrenoId === entrenoId);
  const pos = new Map(ids.map((id, i) => [id, i]));
  const ordenadas = suyas.slice().sort((a, b) => (pos.get(a.SerieId) ?? 1e9) - (pos.get(b.SerieId) ?? 1e9));
  let k = 0;
  return series.map(s => (s.EntrenoId === entrenoId ? ordenadas[k++] : s));
}

/** Lista de entrenos (más reciente primero) con la cola aplicada. `desde`/`hasta` en segundos Unix. */
export function listaEntrenos(vista: Vista, rango?: { desde?: number; hasta?: number }): EntrenoRow[] {
  return vista.entrenos
    .filter(e => (rango?.desde === undefined || e.Data >= rango.desde) && (rango?.hasta === undefined || e.Data <= rango.hasta))
    .sort((a, b) => b.Data - a.Data || b.EntrenoId - a.EntrenoId);
}

/** Detalle de un entreno por id real o local (si ya se resolvió, el local se traduce al real). */
export function detalleEntreno(vista: Vista, id: number, mapa: MapaIds): { entreno: EntrenoRow; series: SerieRow[] } | null {
  const k = canonDe(mapa).entreno(id);
  const entreno = vista.entrenos.find(e => e.EntrenoId === k) ?? vista.entrenos.find(e => e.EntrenoId === id);
  if (!entreno) return null;
  return { entreno, series: vista.series.filter(s => s.EntrenoId === entreno.EntrenoId) };
}

// ---------- Lecturas del servidor → instantánea ----------

export type RespuestaServidor =
  | { tipo: 'ejercicios'; datos: EjercicioRow[] }
  | { tipo: 'grupos'; datos: Snapshot['grupos'] }
  | { tipo: 'ajustes'; datos: unknown }
  | { tipo: 'resumen'; datos: unknown }
  /** getEntrenos: lista de un rango [desde, hasta] (segundos). Sustituye a lo que había en ese rango. */
  | { tipo: 'entrenos'; datos: EntrenoRow[]; desde: number; hasta: number }
  /** getEntreno: un entreno con todas sus series */
  | { tipo: 'entreno'; entreno: EntrenoRow; series: SerieRow[] };

/**
 * Fusiona una lectura fresca del servidor en la instantánea (no toca la cola: las operaciones pendientes
 * se siguen aplicando encima con `aplicarCola`). Devuelve una instantánea nueva y las partes modificadas.
 */
export function aplicarRespuestaServidor(snapshot: Snapshot, resp: RespuestaServidor, ahoraSeg: number = Math.floor(Date.now() / 1000)): { snapshot: Snapshot; sucias: KindSnapshot[] } {
  const s: Snapshot = { ...snapshot };
  switch (resp.tipo) {
    case 'ejercicios': s.ejercicios = resp.datos.slice(); return { snapshot: s, sucias: ['ejercicios'] };
    case 'grupos': s.grupos = resp.datos.slice(); return { snapshot: s, sucias: ['grupos'] };
    case 'ajustes': s.ajustes = resp.datos; return { snapshot: s, sucias: ['ajustes'] };
    // Defensa en profundidad: del resumen nunca se guarda el apodo de la otra persona de Comparar
    case 'resumen': s.resumen = resp.datos && typeof resp.datos === 'object' ? resumenParaGuardar(resp.datos as any) : resp.datos; return { snapshot: s, sucias: ['resumen'] };
    case 'entrenos': {
      const dentro = (e: EntrenoRow) => e.Data >= resp.desde && e.Data <= resp.hasta;
      const quitados = new Set(snapshot.entrenos.filter(dentro).map(e => e.EntrenoId));
      const nuevos = new Set(resp.datos.map(e => e.EntrenoId));
      s.entrenos = [...snapshot.entrenos.filter(e => !dentro(e)), ...resp.datos.map(e => ({ ...e }))];
      // Series: se conservan las de entrenos que siguen existiendo; se tiran las de los que han desaparecido
      s.series = snapshot.series.filter(x => !quitados.has(x.EntrenoId) || nuevos.has(x.EntrenoId));
      return podar({ snapshot: s, sucias: ['entrenos'] }, ahoraSeg);
    }
    case 'entreno': {
      const id = resp.entreno.EntrenoId;
      s.entrenos = [...snapshot.entrenos.filter(e => e.EntrenoId !== id), { ...resp.entreno }];
      s.series = [...snapshot.series.filter(x => x.EntrenoId !== id), ...resp.series.map(x => ({ ...x }))];
      s.detalle = { ...(snapshot.detalle ?? {}), [String(id)]: ahoraSeg };
      return { snapshot: s, sucias: ['entrenos'] };
    }
  }
}

function podar(r: { snapshot: Snapshot; sucias: KindSnapshot[] }, ahoraSeg: number) {
  return { snapshot: podarSnapshot(r.snapshot, ahoraSeg), sucias: r.sucias };
}

/** Quita lo anterior a los últimos 60 días (y las series huérfanas). */
export function podarSnapshot(snapshot: Snapshot, ahoraSeg: number, dias: number = DIAS_SNAPSHOT): Snapshot {
  const limite = ahoraSeg - dias * 86400;
  const entrenos = snapshot.entrenos.filter(e => e.Data >= limite);
  const ids = new Set(entrenos.map(e => e.EntrenoId));
  const detalle = Object.fromEntries(Object.entries(snapshot.detalle ?? {}).filter(([k]) => ids.has(Number(k))));
  return { ...snapshot, entrenos, series: snapshot.series.filter(x => ids.has(x.EntrenoId)), detalle };
}

// ---------- Operación confirmada por el servidor → instantánea ----------

/** Id devuelto por el servidor para un alta: entero positivo (si no, la respuesta no sirve para resolver el id local) */
export function idServidorValido(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v > 0;
}

/** Sube el PR del ejercicio en la instantánea tras un `newPr` confirmado (para que el «posible récord» siguiente compare bien) */
function subirPr(snapshot: Snapshot, exerciciId: number, kg: number, reps: number) {
  const ex = snapshot.ejercicios.find(e => e.ExerciciId === exerciciId);
  if (!ex) return;
  const m = marcaSerie({ Kg: kg, Reps: reps }, ex);
  if (m > (Number(ex.PR) || 0)) ex.PR = m;
}

/**
 * Refleja en la instantánea (y en el mapa de ids) una operación que el servidor acaba de aceptar.
 * `resp` es el cuerpo de la respuesta 2xx; para un 404 de un borrado se pasa `{}`.
 * Muta `snapshot` y `mapa`. Devuelve true si cambió el contenido de `entrenos`.
 */
export function aplicarOpConfirmada(snapshot: Snapshot, mapa: MapaIds, op: Operacion, resp: any, userId: number = 0): boolean {
  const c = canonDe(mapa);
  const r = resp ?? {};
  const buscarEntreno = (id: number) => snapshot.entrenos.find(e => e.EntrenoId === c.entreno(id) || e.EntrenoId === id);
  const buscarSerie = (id: number) => snapshot.series.find(s => s.SerieId === c.serie(id) || s.SerieId === id);
  const ejercicio = (id: number) => snapshot.ejercicios.find(e => e.ExerciciId === id);
  const fijarCarga = (e: EntrenoRow | undefined, valor: unknown, delta: number) => {
    if (!e) return;
    if (typeof valor === 'number' && Number.isFinite(valor)) e.CargaTotal = valor;
    else recalcularCarga(e, delta);
  };

  switch (op.kind) {
    case 'crearEntreno': {
      const id = r.entrenoId;
      if (!idServidorValido(id)) return false;
      mapa.entrenos[String(op.localId)] = id;
      // Recién creado: sus series son las de la cola, así que «0 series» ya es fiable
      snapshot.detalle = { ...(snapshot.detalle ?? {}), [String(id)]: Math.floor(Date.now() / 1000) };
      if (!snapshot.entrenos.some(e => e.EntrenoId === id)) {
        snapshot.entrenos.push({ EntrenoId: id, UserId: userId, Data: r.dataInici ? aSegundos(Number(r.dataInici)) : op.data, CargaTotal: 0, Nom: op.nomLocal ?? 'Entreno', Descripcio: null, Puntuacio: null });
      }
      return true;
    }
    case 'editarEntreno': {
      const e = buscarEntreno(op.entrenoId);
      if (e) { if (op.nom !== undefined) e.Nom = op.nom; e.Descripcio = op.descripcio; e.Puntuacio = op.puntuacio; }
      return !!e;
    }
    case 'borrarEntreno': {
      const e = buscarEntreno(op.entrenoId);
      if (!e) return false;
      snapshot.entrenos = snapshot.entrenos.filter(x => x !== e);
      snapshot.series = snapshot.series.filter(s => s.EntrenoId !== e.EntrenoId);
      return true;
    }
    case 'crearSerie': {
      const id = r.serieId;
      if (!idServidorValido(id)) return false;
      mapa.series[String(op.localId)] = id;
      const e = buscarEntreno(op.entrenoId);
      const entrenoId = e ? e.EntrenoId : c.entreno(op.entrenoId);
      if (!snapshot.series.some(s => s.SerieId === id)) {
        const carga = cargaDe(op.kg, op.reps, medidaDe(ejercicio(op.exerciciId) as any));
        const orden = snapshot.series.filter(s => s.EntrenoId === entrenoId).length + 1;
        snapshot.series.push({ SerieId: id, UserId: userId, EntrenoId: entrenoId, ExerciciId: op.exerciciId, Kg: op.kg, Reps: op.reps, Carga: carga, PR: !!r.newPr, Completada: 0, DescansoSeg: op.descansoSeg ?? null, Data: op.data, Orden: orden });
        fijarCarga(e, r.cargaTotal, carga);
      } else {
        fijarCarga(e, r.cargaTotal, 0);
      }
      if (r.newPr === true) subirPr(snapshot, op.exerciciId, op.kg, op.reps);
      return true;
    }
    case 'editarSerie': {
      const s = buscarSerie(op.serieId);
      if (!s) return false;
      const carga = cargaDe(op.kg, op.reps, medidaDe(ejercicio(op.exerciciId) as any));
      const e = buscarEntreno(s.EntrenoId);
      const delta = carga - (Number(s.Carga) || 0);
      Object.assign(s, { ExerciciId: op.exerciciId, Kg: op.kg, Reps: op.reps, Carga: carga });
      if (op.descansoSeg !== undefined) s.DescansoSeg = op.descansoSeg; // ausente = no tocar
      if (r.newPr === true) { s.PR = true; subirPr(snapshot, op.exerciciId, op.kg, op.reps); }
      fijarCarga(e, r.cargaTotal, delta);
      return true;
    }
    case 'borrarSerie': {
      const s = buscarSerie(op.serieId);
      if (!s) return false;
      const e = buscarEntreno(s.EntrenoId);
      snapshot.series = snapshot.series.filter(x => x !== s);
      fijarCarga(e, r.cargaTotal, -(Number(s.Carga) || 0));
      return true;
    }
    case 'marcarSerieCompletada': {
      const s = buscarSerie(op.serieId);
      if (s) { s.Completada = op.completada ? 1 : 0; if (op.rir !== undefined) s.Rir = op.rir; }
      return !!s;
    }
    case 'fijarOrdenSeries': {
      const e = buscarEntreno(op.entrenoId);
      if (!e) return false;
      const ids = Array.isArray(r.orden) && r.orden.length
        ? (r.orden as { serieId: number; orden: number }[]).slice().sort((a, b) => a.orden - b.orden).map(x => x.serieId)
        : op.serieIds.map(id => c.serie(id));
      snapshot.series = reordenar(snapshot.series, e.EntrenoId, ids);
      return true;
    }
  }
}
