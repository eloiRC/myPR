import { describe, it, expect } from 'vitest';
import { estadoBloque, sesionDeEntreno, cumpleExposicion, type FilaBloque, type EntrenoBloque } from '../bloques/estado';
import { normalizarPropuesta, proposeBlockInput, sumaDias, type EjercicioCat, type PlanJson, type BloqueMeta } from '../bloques/plan';
import { analizarSemana, type FilaSerie } from '../coachResumen';
import { numeroDia } from '../resumen';

const DIA = 86400;
const catalogo = new Map<number, EjercicioCat>([
  [1, { id: 1, nombre: 'Press banca', unitat: 'reps', usaPes: true, archivado: false, grupos: [1, 2] }],
  [2, { id: 2, nombre: 'Remo polea', unitat: 'reps', usaPes: true, archivado: false, grupos: [3] }],
  [3, { id: 3, nombre: 'Sentadilla', unitat: 'reps', usaPes: true, archivado: false, grupos: [4] }],
  [4, { id: 4, nombre: 'Peso muerto rumano', unitat: 'reps', usaPes: true, archivado: false, grupos: [5] }],
]);
const grupos = new Map<number, string>([[1, 'Pectoral'], [2, 'Hombros'], [3, 'Dorsales'], [4, 'Cuádriceps'], [5, 'Femoral']]);

function bloque(dias = 3, semanas = 6): { plan: PlanJson; meta: BloqueMeta } {
  const r = normalizarPropuesta(proposeBlockInput.parse({
    nombre: 'Base', objetivo: 'hipertrofia', semanas, diasSemana: dias, motivo: 'm', fechaInicio: '2027-01-04',
    sesiones: [
      { clave: 'T', nombre: 'Torso', grupos: [1, 3], ejes: [{ exerciseId: 1, repsMin: 6, repsMax: 8 }, { exerciseId: 2, repsMin: 8, repsMax: 12 }] },
      { clave: 'P', nombre: 'Pierna', grupos: [4, 5], ejes: [{ exerciseId: 3, repsMin: 6, repsMax: 8 }, { exerciseId: 4, repsMin: 8, repsMax: 10 }] },
    ],
  }), { hoy: '2026-12-30', catalogo, grupos, medias: new Map() });
  if (!r.ok) throw new Error(r.errores.join('\n'));
  return { plan: r.plan, meta: r.meta };
}
/** Segundos Unix del mediodía UTC de un día */
const ts = (dia: string) => numeroDia(dia) * DIA + 12 * 3600;
let nextEntreno = 1;
function entrenoDe(dia: string, ejs: number[], opts: Partial<EntrenoBloque> = {}): { filas: FilaBloque[]; entreno: EntrenoBloque } {
  const id = nextEntreno++;
  const filas: FilaBloque[] = ejs.flatMap(e => [0, 1, 2].map(() => ({
    entrenoId: id, data: ts(dia), ejercicioId: e, nombre: catalogo.get(e)!.nombre, kg: 60, reps: 8, carga: 480, unitat: 'reps' as const, usaPes: true,
    grupos: catalogo.get(e)!.grupos, archivado: false, rir: 2,
  })));
  return { filas, entreno: { entrenoId: id, data: ts(dia), ...opts } };
}
function estado(hoy: string, hechos: { filas: FilaBloque[]; entreno: EntrenoBloque }[] = [], b = bloque(), extra: any = {}) {
  return estadoBloque({
    plan: b.plan, meta: b.meta, bloqueId: 7, filas: hechos.flatMap(h => h.filas), entrenos: hechos.map(h => h.entreno),
    ultimoEntreno: hechos.length ? Math.max(...hechos.map(h => h.entreno.data)) : null,
    catalogo: new Map([...catalogo].map(([id, e]) => [id, { nombre: e.nombre, archivado: e.archivado }])), grupos, hoy, tzOffsetMin: 0, ...extra,
  });
}

describe('estadoBloque', () => {
  it('antes de empezar y después de terminar', () => {
    expect(estado('2026-12-30').fase).toBe('previo');
    const fin = estado('2027-03-01');
    expect(fin.fase).toBe('terminado');
    expect(fin.senales.join(' ')).toContain('propose_block');
  });
  it('semana actual, sesión sugerida y presupuesto al inicio', () => {
    const e = estado('2027-01-05');
    expect(e.fase).toBe('en_curso');
    expect(e.semana?.n).toBe(1);
    expect(e.sugerida?.clave).toBe('T');
    expect(e.pendientes).toHaveLength(3);
    expect(e.volumenSemana.length).toBeGreaterThan(0);
    expect(e.presupuesto.every(p => p.max <= 10 && p.min <= p.max)).toBe(true);
  });
  it('tras hacer Torso ayer, hoy se sugiere Pierna y Torso no es recomendable', () => {
    const t = entrenoDe('2027-01-05', [1, 2], { blockSesion: 'T', blockId: 7 });
    const e = estado('2027-01-06', [t]);
    expect(e.sesionesHechas).toBe(1);
    expect(e.sugerida?.clave).toBe('P');
    expect(e.noRecomendables.map(n => n.clave)).toContain('T');
  });
  it('hoyEntrenado: true si ya hay un entreno hoy (la sugerida es «el siguiente»), false si fue ayer', () => {
    const t = entrenoDe('2027-01-05', [1, 2], { blockSesion: 'T', blockId: 7 });
    expect(estado('2027-01-05', [t]).hoyEntrenado).toBe(true);
    expect(estado('2027-01-05', [t]).sugerida?.clave).toBe('P');
    expect(estado('2027-01-06', [t]).hoyEntrenado).toBe(false);
    expect(estado('2027-01-05').hoyEntrenado).toBe(false);
  });
  it('hoyEntrenado con zona horaria: el día es el local (entreno a medianoche local y a un segundo de ella)', () => {
    // Entreno de Torso con la marca a una hora UTC concreta; «hoy» es el 2027-01-05 local
    const a = (utc: string) => { const t = entrenoDe('2027-01-05', [1, 2], { blockSesion: 'T', blockId: 7 }); const data = Date.parse(utc) / 1000; t.filas.forEach(f => { f.data = data; }); t.entreno.data = data; return t; };
    // UTC+2: 00:00 local del 5 = 22:00 UTC del 4
    expect(estado('2027-01-05', [a('2027-01-04T22:00:00Z')], bloque(), { tzOffsetMin: 120 }).hoyEntrenado).toBe(true);
    expect(estado('2027-01-05', [a('2027-01-04T21:59:59Z')], bloque(), { tzOffsetMin: 120 }).hoyEntrenado).toBe(false);
    // Sin zona, esa misma marca es del día 4 UTC
    expect(estado('2027-01-05', [a('2027-01-04T22:00:00Z')], bloque(), { tzOffsetMin: 0 }).hoyEntrenado).toBe(false);
    // UTC-5: 23:59 local del 5 = 04:59 UTC del 6; la medianoche local del 6 ya es otro día
    expect(estado('2027-01-05', [a('2027-01-06T04:59:00Z')], bloque(), { tzOffsetMin: -300 }).hoyEntrenado).toBe(true);
    expect(estado('2027-01-05', [a('2027-01-06T05:00:00Z')], bloque(), { tzOffsetMin: -300 }).hoyEntrenado).toBe(false);
  });
  it('infiere la sesión por solape de grupos cuando no está marcada', () => {
    expect(sesionDeEntreno({ entrenoId: 1, data: 0 }, new Set([1, 3]), bloque().plan.sesiones).clave).toBe('T');
    expect(sesionDeEntreno({ entrenoId: 1, data: 0 }, new Set([9]), bloque().plan.sesiones).clave).toBe('libre');
    expect(sesionDeEntreno({ entrenoId: 1, data: 0, blockSesion: 'P', blockId: 7 }, new Set([1, 3]), bloque().plan.sesiones, 7)).toEqual({ clave: 'P', inferida: false });
  });
  it('semana completa: la sesión de hoy es extra', () => {
    const hechos = [entrenoDe('2027-01-04', [1, 2]), entrenoDe('2027-01-05', [3, 4]), entrenoDe('2027-01-07', [1, 2])];
    const e = estado('2027-01-09', hechos);
    expect(e.sesionesHechas).toBe(3);
    expect(e.sugerida?.extra).toBe(true);
  });
  it('semana saltada y parón generan señales', () => {
    const h = [entrenoDe('2027-01-04', [1, 2])];
    const e = estado('2027-01-27', h);
    expect(e.semanasSinEntrenos).toContain(2);
    const texto = e.senales.join(' ');
    expect(texto).toContain('no tuvo entrenos');
    expect(texto).toContain('días sin entrenar');
    expect(e.diasSinEntrenar).toBeGreaterThanOrEqual(14);
  });
  it('un eje archivado se avisa', () => {
    const b = bloque();
    const e = estado('2027-01-05', [], b, { catalogo: new Map([[1, { nombre: 'Press banca', archivado: true }]]) });
    expect(e.ejesNoDisponibles).toContain(1);
  });
  it('cumplimiento: sesiones y volumen de semanas cerradas', () => {
    const hechos = [entrenoDe('2027-01-04', [1, 2]), entrenoDe('2027-01-06', [3, 4])];
    const e = estado('2027-01-13', hechos);
    const c = e.cumplimiento.semanas[0];
    expect(c.n).toBe(1);
    expect(c.hechas).toBe(2);
    expect(c.pct).toBe(67);
  });
  it('el volumen por grupo coincide con el de analizarSemana', () => {
    const hechos = [entrenoDe('2027-01-04', [1, 2]), entrenoDe('2027-01-06', [3, 4]), entrenoDe('2027-01-08', [1, 3])];
    const e = estado('2027-01-09', hechos);
    const filas: FilaSerie[] = hechos.flatMap(h => h.filas) as any;
    const sem = analizarSemana({ lunes: '2027-01-04', hoy: '2027-01-09', offsetMin: 0, filas, previasAntes: new Map(), nombresGrupo: grupos, primerEntreno: '2027-01-04' });
    expect(e.volumenSemana.length).toBeGreaterThan(0);
    for (const v of e.volumenSemana) expect(v.hecho).toBe(sem.volumen.find(x => x.grupoId === v.grupoId)?.series ?? 0);
  });
  it('cumpleExposicion: prescrito hecho / no hecho / sin prescripción', () => {
    const mk = (kg: number, reps: number): FilaBloque => ({ entrenoId: 1, data: 0, ejercicioId: 1, nombre: 'x', kg, reps, carga: 0, unitat: 'reps', usaPes: true, grupos: [], archivado: false, planKg: 80, planReps: 8 });
    expect(cumpleExposicion({ sets: [mk(80, 8), mk(80, 8)] })).toBe(true);
    expect(cumpleExposicion({ sets: [mk(75, 6), mk(75, 6)] })).toBe(false);
    expect(cumpleExposicion({ sets: [{ ...mk(80, 8), planKg: null, planReps: null }] })).toBeNull();
  });
  it('sumaDias sigue siendo consistente con las semanas del plan', () => {
    const b = bloque();
    expect(b.plan.semanas[1].lunes).toBe(sumaDias(b.plan.semanas[0].lunes, 7));
  });
});
