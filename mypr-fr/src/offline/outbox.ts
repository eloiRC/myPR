// Operaciones de la cola y reglas de fusión (coalescing). Todo puro: no toca IndexedDB.
//
// Reglas al encolar (solo sobre operaciones `pending`: lo que ya está en vuelo o en conflicto no se toca;
// y las que FUSIONAN o ANULAN un alta/un toggle exigen además `attempts === 0`: una operación que ya salió una vez
// pudo aplicarse en el servidor aunque la respuesta se perdiera, así que lo nuevo se encola DESPUÉS, no se funde):
//  - editarEntreno + editarEntreno (mismo entreno)  -> una sola, gana lo último.
//  - editarSerie sobre una serie cuya alta está pendiente -> se funde en el alta (no se encola).
//  - editarSerie + editarSerie                       -> una sola, gana la última.
//  - marcar + marcar (misma serie)                   -> una sola; si el valor final es el previo, se anula.
//  - crearSerie + borrarSerie (alta aún sin enviar)  -> ninguna se envía (y las operaciones de esa serie se quitan).
//  - crearEntreno + borrarEntreno (sin enviar)       -> ninguna se envía (y las de sus series).
//  - borrarEntreno / borrarSerie quitan las ediciones pendientes del mismo objetivo.
//  - fijarOrdenSeries sustituye al anterior del mismo entreno y va al final (después de las altas).
// El borrado con «deshacer» lleva `noAntesDe` en el futuro: se encola tal cual (para poder deshacerlo) y la
// compactación (`planCompactarVencidos`) aplica la cancelación cuando vence.
import type { MapaIds, NuevaOperacion, Operacion, OpBorrarEntreno, OpBorrarSerie, OpCrearEntreno, OpCrearSerie, OpEditarEntreno, OpEditarSerie, OpFijarOrden, OpMarcarSerie } from './tipos';
import { esIdLocal, nuevoIdOperacion } from './ids';

/** Margen para «deshacer» un borrado */
export const RETARDO_DESHACER_MS = 6000;

export function crearOperacion(n: NuevaOperacion, ahora: number): Operacion {
  return { ...(n as any), id: nuevoIdOperacion(), createdAt: ahora, attempts: 0, state: 'pending' } as Operacion;
}

export interface Plan {
  /** seq de operaciones a quitar */
  borrar: number[];
  /** operaciones existentes modificadas (con seq) */
  poner: Operacion[];
  /** operación nueva a añadir al final; null si se ha fundido o anulado */
  anadir: Operacion | null;
}

export interface Canon { entreno(id: number): number; serie(id: number): number }
export const canonDe = (mapa: MapaIds): Canon => ({
  entreno: id => mapa.entrenos[String(id)] ?? id,
  serie: id => mapa.series[String(id)] ?? id,
});

const pendiente = (o: Operacion) => o.state === 'pending';
/** Nunca ha salido: solo entonces se puede fundir o anular sin riesgo de que el servidor ya la aplicara (respuesta perdida) */
const nuncaEnviada = (o: Operacion) => o.state === 'pending' && o.attempts === 0;

/** Operaciones (de cualquier tipo) que tienen como objetivo la serie dada, sin contar su alta */
const sobreSerie = (o: Operacion, id: number, c: Canon) =>
  (o.kind === 'editarSerie' || o.kind === 'borrarSerie' || o.kind === 'marcarSerieCompletada') && c.serie(o.serieId) === c.serie(id);

const altaDeSerie = (o: Operacion, id: number, c: Canon): o is OpCrearSerie =>
  o.kind === 'crearSerie' && c.serie(o.localId) === c.serie(id);

const altaDeEntreno = (o: Operacion, id: number, c: Canon): o is OpCrearEntreno =>
  o.kind === 'crearEntreno' && c.entreno(o.localId) === c.entreno(id);

/** Operaciones que pertenecen a un entreno (series incluidas), sin contar su alta */
const delEntreno = (o: Operacion, id: number, c: Canon) =>
  o.kind !== 'crearEntreno' && c.entreno(o.entrenoId) === c.entreno(id);

function sacarDeOrden(ops: Operacion[], serieId: number, c: Canon, plan: Plan, excluidos: Set<number>) {
  for (const o of ops) {
    if (o.kind !== 'fijarOrdenSeries' || !pendiente(o) || excluidos.has(o.seq!)) continue;
    const resto = o.serieIds.filter(s => c.serie(s) !== c.serie(serieId));
    if (resto.length !== o.serieIds.length) plan.poner.push({ ...o, serieIds: resto });
  }
}

/** Cancelación de un borrado de serie: devuelve true si la alta pendiente se anula (no hace falta enviar nada) */
function planBorradoSerie(ops: Operacion[], n: OpBorrarSerie, c: Canon, plan: Plan): void {
  const alta = ops.find(o => altaDeSerie(o, n.serieId, c));
  const altaAnulable = !!alta && nuncaEnviada(alta);
  const quitar = new Set<number>();
  for (const o of ops) {
    // Los conflictos de este objetivo también sobran: el borrado los supera
    if (!(pendiente(o) || o.state === 'conflict') || o.seq === undefined) continue;
    if (sobreSerie(o, n.serieId, c) && o.kind !== 'borrarSerie') quitar.add(o.seq);
    if (altaAnulable && o === alta) quitar.add(o.seq);
  }
  plan.borrar.push(...quitar);
  sacarDeOrden(ops, n.serieId, c, plan, quitar);
  const yaBorrando = ops.some(o => o.kind === 'borrarSerie' && pendiente(o) && c.serie(o.serieId) === c.serie(n.serieId) && o.seq !== (n as any).seq);
  plan.anadir = altaAnulable || yaBorrando ? null : n;
}

function planBorradoEntreno(ops: Operacion[], n: OpBorrarEntreno, c: Canon, plan: Plan): void {
  const alta = ops.find(o => altaDeEntreno(o, n.entrenoId, c));
  const relacionadas = ops.filter(o => delEntreno(o, n.entrenoId, c) && o.seq !== (n as any).seq && o.kind !== 'borrarEntreno');
  // El alta solo se puede anular si nada de lo relacionado está ya en vuelo o en conflicto
  const altaAnulable = !!alta && nuncaEnviada(alta) && relacionadas.every(nuncaEnviada);
  for (const o of relacionadas) if (pendiente(o) && o.seq !== undefined) plan.borrar.push(o.seq);
  if (altaAnulable && alta!.seq !== undefined) plan.borrar.push(alta!.seq);
  const yaBorrando = ops.some(o => o.kind === 'borrarEntreno' && pendiente(o) && c.entreno(o.entrenoId) === c.entreno(n.entrenoId) && o.seq !== (n as any).seq);
  plan.anadir = altaAnulable || yaBorrando ? null : n;
}

const estaVencida = (o: Operacion, ahora: number) => o.noAntesDe === undefined || o.noAntesDe <= ahora;

const mismoObjetivo = (o: Operacion, n: Operacion, c: Canon): boolean => {
  if (o.kind !== n.kind) return false;
  if (o.kind === 'editarEntreno' || o.kind === 'fijarOrdenSeries') return c.entreno((n as OpEditarEntreno).entrenoId) === c.entreno(o.entrenoId);
  if (o.kind === 'editarSerie' || o.kind === 'marcarSerieCompletada') return c.serie((n as OpEditarSerie).serieId) === c.serie(o.serieId);
  return false;
};

/**
 * Decide qué hacer con una operación nueva dado el contenido actual de la cola.
 * Además, una edición/toggle/orden nueva sobre un objetivo que tiene una operación del mismo tipo EN CONFLICTO la sustituye
 * (si no, «Reintentar» el conflicto antiguo pisaría el valor nuevo).
 */
export function planificarEncolado(ops: Operacion[], nueva: Operacion, mapa: MapaIds, ahora: number): Plan {
  const c = canonDe(mapa);
  const plan = planificarBase(ops, nueva, mapa, ahora);
  const superados = ops.filter(o => o.state === 'conflict' && o.seq !== undefined && !plan.borrar.includes(o.seq) && mismoObjetivo(o, nueva, c));
  if (superados.length) {
    const seqs = new Set(superados.map(o => o.seq!));
    plan.borrar.push(...seqs);
    plan.poner = plan.poner.filter(o => o.seq === undefined || !seqs.has(o.seq));
  }
  return plan;
}

function planificarBase(ops: Operacion[], nueva: Operacion, mapa: MapaIds, ahora: number): Plan {
  const c = canonDe(mapa);
  const plan: Plan = { borrar: [], poner: [], anadir: nueva };

  switch (nueva.kind) {
    case 'crearEntreno':
    case 'crearSerie':
      return plan;

    case 'editarEntreno': {
      const prev = ops.find((o): o is OpEditarEntreno => o.kind === 'editarEntreno' && pendiente(o) && c.entreno(o.entrenoId) === c.entreno(nueva.entrenoId));
      if (prev) {
        plan.poner.push({ ...prev, nom: nueva.nom ?? prev.nom, descripcio: nueva.descripcio, puntuacio: nueva.puntuacio });
        plan.anadir = null;
      }
      return plan;
    }

    case 'borrarEntreno':
      if (!estaVencida(nueva, ahora)) return plan; // con «deshacer»: se compacta al vencer
      planBorradoEntreno(ops, nueva, c, plan);
      return plan;

    case 'borrarSerie':
      if (!estaVencida(nueva, ahora)) return plan;
      planBorradoSerie(ops, nueva, c, plan);
      return plan;

    case 'editarSerie': {
      const alta = ops.find(o => altaDeSerie(o, nueva.serieId, c));
      // `descansoSeg` ausente = no tocar (null = borrar): se conserva el valor de la operación a la que se funde
      const descanso = (antes: number | null | undefined) => (nueva.descansoSeg !== undefined ? nueva.descansoSeg : antes);
      if (alta && nuncaEnviada(alta)) {
        const a = alta as OpCrearSerie;
        plan.poner.push({ ...a, exerciciId: nueva.exerciciId, kg: nueva.kg, reps: nueva.reps, descansoSeg: descanso(a.descansoSeg) });
        plan.anadir = null;
        return plan;
      }
      if (alta && alta.state === 'conflict') {
        // Corregir un alta en conflicto: se funde en ella, vuelve a la cola y revive lo que dependía de ella
        const a = alta as OpCrearSerie;
        plan.poner.push({ ...a, exerciciId: nueva.exerciciId, kg: nueva.kg, reps: nueva.reps, descansoSeg: descanso(a.descansoSeg), state: 'pending', lastError: undefined, fallos5xx: 0, bloqueadaPor: undefined });
        for (const d of ops) if (d.state === 'conflict' && d.bloqueadaPor === a.id) plan.poner.push({ ...d, state: 'pending', lastError: undefined, bloqueadaPor: undefined });
        plan.anadir = null;
        return plan;
      }
      const prev = ops.find((o): o is OpEditarSerie => o.kind === 'editarSerie' && pendiente(o) && c.serie(o.serieId) === c.serie(nueva.serieId));
      if (prev) {
        plan.poner.push({ ...prev, exerciciId: nueva.exerciciId, kg: nueva.kg, reps: nueva.reps, descansoSeg: descanso(prev.descansoSeg) });
        plan.anadir = null;
      }
      return plan;
    }

    case 'marcarSerieCompletada': {
      const prev = ops.find((o): o is OpMarcarSerie => o.kind === 'marcarSerieCompletada' && pendiente(o) && c.serie(o.serieId) === c.serie(nueva.serieId));
      if (prev) {
        plan.anadir = null;
        // Solo se anula si el primer toggle nunca salió; si pudo aplicarse, el valor final se manda igualmente
        if (prev.completada && !nueva.completada && prev.previa === false && nuncaEnviada(prev)) plan.borrar.push(prev.seq!);
        else {
          // La hora de la última marca gana; desmarcar la elimina (marcar, desmarcar y marcar deja la hora del último marcar)
          const { fetaEl: _antigua, ...resto } = prev;
          const fetaEl = nueva.completada ? (nueva.fetaEl ?? prev.fetaEl) : undefined;
          plan.poner.push({ ...resto, completada: nueva.completada, ...(nueva.rir !== undefined ? { rir: nueva.rir } : {}), ...(fetaEl !== undefined ? { fetaEl } : {}) });
        }
        return plan;
      }
      const alta = ops.find(o => altaDeSerie(o, nueva.serieId, c));
      if (alta && pendiente(alta) && nueva.previa === undefined) plan.anadir = { ...nueva, previa: false };
      return plan;
    }

    case 'fijarOrdenSeries': {
      for (const o of ops) {
        if (o.kind === 'fijarOrdenSeries' && pendiente(o) && c.entreno(o.entrenoId) === c.entreno(nueva.entrenoId) && o.seq !== undefined) plan.borrar.push(o.seq);
      }
      return plan;
    }
  }
}

/**
 * Compactación de borrados que acaban de vencer: si el alta del objetivo sigue sin enviarse, se cancela todo.
 * Devuelve un plan (puede estar vacío) a aplicar sobre la cola.
 */
export function planCompactarVencidos(ops: Operacion[], mapa: MapaIds, ahora: number): Plan {
  const c = canonDe(mapa);
  const total: Plan = { borrar: [], poner: [], anadir: null };
  let trabajo = ops.slice();
  for (const b of ops) {
    if (!pendiente(b) || b.noAntesDe === undefined || b.noAntesDe > ahora) continue;
    if (b.kind !== 'borrarSerie' && b.kind !== 'borrarEntreno') continue;
    const p: Plan = { borrar: [], poner: [], anadir: null };
    if (b.kind === 'borrarSerie') planBorradoSerie(trabajo, b, c, p);
    else planBorradoEntreno(trabajo, b, c, p);
    // `anadir` = null significa que el borrado es innecesario: se quita junto con lo demás
    if (p.anadir === null && b.seq !== undefined) p.borrar.push(b.seq);
    if (!p.borrar.length && !p.poner.length) continue;
    total.borrar.push(...p.borrar);
    total.poner.push(...p.poner);
    const quitadas = new Set(p.borrar);
    trabajo = trabajo.filter(o => o.seq === undefined || !quitadas.has(o.seq));
    for (const m of p.poner) trabajo = trabajo.map(o => (o.seq === m.seq ? m : o));
  }
  total.borrar = [...new Set(total.borrar)];
  return total;
}

/**
 * ¿Hay una operación posterior (pendiente o en vuelo) que ya supera a esta (en conflicto) sobre el mismo objetivo?
 * Si la hay, «reintentar» no debe reenviarla: pisaría un valor más reciente.
 */
export function superadaPorPosterior(ops: Operacion[], o: Operacion, mapa: MapaIds): boolean {
  if (o.seq === undefined) return false;
  const c = canonDe(mapa);
  const post = ops.filter(x => x.seq !== undefined && x.seq > o.seq! && x.state !== 'conflict');
  if (o.kind === 'editarEntreno') return post.some(x => (x.kind === 'editarEntreno' || x.kind === 'borrarEntreno') && c.entreno(x.entrenoId) === c.entreno(o.entrenoId));
  if (o.kind === 'editarSerie' || o.kind === 'marcarSerieCompletada') {
    return post.some(x => (x.kind === o.kind || x.kind === 'borrarSerie') && c.serie((x as OpEditarSerie).serieId) === c.serie(o.serieId));
  }
  return false;
}

/** Aplica un plan a una lista en memoria (para pruebas y para calcular el estado resultante) */
export function aplicarPlan(ops: Operacion[], plan: Plan): Operacion[] {
  const quitar = new Set(plan.borrar);
  const poner = new Map(plan.poner.map(o => [o.seq, o]));
  const res = ops.filter(o => !quitar.has(o.seq!)).map(o => poner.get(o.seq) ?? o);
  if (plan.anadir) res.push(plan.anadir);
  return res;
}

// ---------- Dependencias ----------

export interface Creacion { tipo: 'entreno' | 'serie'; localId: number }

export function creacionDe(o: Operacion): Creacion | null {
  if (o.kind === 'crearEntreno') return { tipo: 'entreno', localId: o.localId };
  if (o.kind === 'crearSerie') return { tipo: 'serie', localId: o.localId };
  return null;
}

/** Ids locales (negativos) que la operación necesita ya resueltos para poder enviarse (fijarOrden filtra sus series al enviar) */
export function referenciasLocales(o: Operacion): { entrenos: number[]; series: number[] } {
  const entrenos: number[] = [];
  const series: number[] = [];
  if (o.kind !== 'crearEntreno' && esIdLocal(o.entrenoId)) entrenos.push(o.entrenoId);
  if (o.kind === 'editarSerie' || o.kind === 'borrarSerie' || o.kind === 'marcarSerieCompletada') {
    if (esIdLocal(o.serieId)) series.push(o.serieId);
  }
  return { entrenos, series };
}

/** Operación de la cola que crea el id local dado (o undefined si no hay) */
export function creadorDe(ops: Operacion[], tipo: 'entreno' | 'serie', localId: number): Operacion | undefined {
  return ops.find(o => { const c = creacionDe(o); return c !== null && c.tipo === tipo && c.localId === localId; });
}

/** Operaciones posteriores que dependen de la creación `localId` (para descartar o bloquear en cascada) */
export function dependientesDe(ops: Operacion[], creador: Operacion): Operacion[] {
  const c = creacionDe(creador);
  if (!c) return [];
  return ops.filter(o => {
    if (o === creador || o.id === creador.id) return false;
    const r = referenciasLocales(o);
    return c.tipo === 'entreno' ? r.entrenos.includes(c.localId) : r.series.includes(c.localId);
  });
}

export type { OpFijarOrden };

// ---------- Constructores de altas (generan clientId e id local) ----------
import { nuevoClientId, nuevoIdLocal } from './ids';

export function nuevaAltaEntreno(opciones: { dataSeg?: number; nomLocal?: string; ahoraMs?: number } = {}): NuevaOperacion & { kind: 'crearEntreno' } {
  const ahora = opciones.ahoraMs ?? Date.now();
  return { kind: 'crearEntreno', clientId: nuevoClientId(), localId: nuevoIdLocal(ahora), data: opciones.dataSeg ?? Math.floor(ahora / 1000), nomLocal: opciones.nomLocal };
}

export function nuevaAltaSerie(datos: { entrenoId: number; exerciciId: number; kg: number; reps: number; descansoSeg?: number | null; dataSeg?: number; ahoraMs?: number }): NuevaOperacion & { kind: 'crearSerie' } {
  const ahora = datos.ahoraMs ?? Date.now();
  return { kind: 'crearSerie', clientId: nuevoClientId(), localId: nuevoIdLocal(ahora), entrenoId: datos.entrenoId, exerciciId: datos.exerciciId, kg: datos.kg, reps: datos.reps, descansoSeg: datos.descansoSeg ?? null, data: datos.dataSeg ?? Math.floor(ahora / 1000) };
}
