import { describe, it, expect, beforeEach } from 'vitest';
import { crearBd, propuestaValida, entradaBloque, HOY } from './helpers/bloques';
import { executeTool, TOOL_DEFS, TERMINAL_TOOLS, MENSAJE_SIN_ENTRENO, type ToolContext } from '../coachTools';
import { phaseForTool } from '../chatJobs';
import { confirmarPropuesta, leerBloqueActivo, leerPropuestaPendiente } from '../bloques/db';

let db: any;
const ctxDe = (extra: Partial<ToolContext> = {}): ToolContext => ({
  db, userId: 1, entrenoId: 0, validExerciseIds: new Set([1, 2, 3, 4]), validMuscleGroupIds: new Set([1, 2, 3, 4, 5]), archivedExerciseIds: new Set(),
  state: { workoutUpdated: false }, jobId: 'job-A', modo: 'plan', tzOffsetMin: 0, hoy: HOY,
  deps: { addSerie: async () => ({ serieId: 1, newPr: false, cargaTotal: 0 }), checkPr: async () => ({}), updateCargaTotal: async () => ({ results: [{ CargaTotal: 0 }] }) },
  ...extra,
});
const json = (r: { content: string }) => JSON.parse(r.content);

beforeEach(() => { db = crearBd(); });

describe('definiciones', () => {
  it('las 5 herramientas van al final, en orden, y TERMINAL_TOOLS las trata bien', () => {
    expect(TOOL_DEFS.slice(-5).map(t => t.name)).toEqual(['get_block', 'propose_block', 'propose_block_change', 'confirm_block_proposal', 'mark_block_session']);
    for (const n of ['propose_block', 'propose_block_change', 'confirm_block_proposal', 'mark_block_session']) expect(TERMINAL_TOOLS.has(n)).toBe(true);
    expect(TERMINAL_TOOLS.has('get_block')).toBe(false);
    for (const t of TOOL_DEFS.slice(-5)) expect((t.parameters as any).additionalProperties).toBe(false);
  });
  it('etiquetas de fase', () => {
    expect(phaseForTool('propose_block', {})).toBe('Preparando el bloque…');
    expect(phaseForTool('propose_block_change', {})).toBe('Preparando el cambio…');
    expect(phaseForTool('confirm_block_proposal', {})).toBe('Aplicando el plan…');
    expect(phaseForTool('get_block', {})).toBe('Consultando el plan…');
  });
});

describe('propose_block', () => {
  it('crea una propuesta pendiente con el job y no activa nada', async () => {
    const ctx = ctxDe();
    const r = await executeTool(ctx, 'propose_block', entradaBloque());
    expect(r.isError).toBe(false);
    const o = json(r);
    expect(o.proposalId).toBeGreaterThan(0);
    expect(o.tipo).toBe('crear');
    expect(o.resumen).toContain('Base');
    expect(o.siguientePaso).toContain('NO llames a confirm_block_proposal');
    expect(ctx.state.workoutUpdated).toBe(true);
    expect(ctx.state.propuestasCreadas).toBe(1);
    const p = await leerPropuestaPendiente(db, 1);
    expect(p?.jobId).toBe('job-A');
    expect(await leerBloqueActivo(db, 1)).toBeNull();
  });
  it('si falla la validación devuelve TODOS los errores y no guarda nada', async () => {
    const ctx = ctxDe();
    const r = await executeTool(ctx, 'propose_block', { ...entradaBloque(), semanas: 10, diasSemana: 0 });
    expect(r.isError).toBe(true);
    expect(r.content).toContain('semanas 10');
    expect(r.content).toContain('diasSemana 0');
    expect(ctx.state.propuestasFallidas).toBe(1);
    expect(await leerPropuestaPendiente(db, 1)).toBeNull();
    const malo = await executeTool(ctx, 'propose_block', { nombre: 'x' });
    expect(malo.isError).toBe(true);
    expect(ctx.state.propuestasFallidas).toBe(2);
  });
  it('un ejercicio de otro usuario no es válido', async () => {
    const e = entradaBloque();
    e.sesiones[0].ejes[0].exerciseId = 10;
    const r = await executeTool(ctxDe(), 'propose_block', e);
    expect(r.isError).toBe(true);
    expect(r.content).toContain('10');
  });
  it('avisa si ya hay un bloque activo', async () => {
    const ctx = ctxDe();
    const id = json(await executeTool(ctx, 'propose_block', entradaBloque())).proposalId;
    await confirmarPropuesta(db, { userId: 1, proposalId: id, via: 'boton', nowSec: Math.floor(Date.now() / 1000) });
    const r = json(await executeTool(ctxDe({ jobId: 'job-B' }), 'propose_block', entradaBloque({ nombre: 'Otro' })));
    expect(r.avisos.join(' ')).toContain('Ya hay un bloque activo');
  });
});

describe('confirm_block_proposal', () => {
  it('rechaza la propuesta creada en el mismo job y acepta la de un job anterior', async () => {
    const id = json(await executeTool(ctxDe({ jobId: 'job-A' }), 'propose_block', entradaBloque())).proposalId;
    const mismo = await executeTool(ctxDe({ jobId: 'job-A' }), 'confirm_block_proposal', { proposalId: id });
    expect(mismo.isError).toBe(true);
    expect(mismo.content).toContain('se creó en esta misma respuesta');
    expect(await leerBloqueActivo(db, 1)).toBeNull();
    const otro = await executeTool(ctxDe({ jobId: 'job-B' }), 'confirm_block_proposal', { proposalId: id });
    expect(otro.isError).toBe(false);
    expect(json(otro)).toMatchObject({ aplicada: true, tipo: 'crear' });
    expect((await leerBloqueActivo(db, 1))?.nombre).toBe('Base');
  });
  it('no confirma propuestas de otro usuario', async () => {
    const id = json(await executeTool(ctxDe({ jobId: 'job-A' }), 'propose_block', entradaBloque())).proposalId;
    const r = await executeTool(ctxDe({ userId: 2, jobId: 'job-C' }), 'confirm_block_proposal', { proposalId: id });
    expect(r.isError).toBe(true);
    expect(await leerBloqueActivo(db, 1)).toBeNull();
  });
});

describe('propose_block_change, get_block y mark_block_session', () => {
  const activar = async () => {
    const id = json(await executeTool(ctxDe({ jobId: 'job-A' }), 'propose_block', entradaBloque())).proposalId;
    await confirmarPropuesta(db, { userId: 1, proposalId: id, via: 'boton', nowSec: Math.floor(Date.now() / 1000) });
  };
  it('sin bloque activo: error claro y get_block lo dice', async () => {
    const r = await executeTool(ctxDe(), 'propose_block_change', { motivo: 'm', descargaAhora: true });
    expect(r.isError).toBe(true);
    expect(r.content).toContain('No hay bloque activo');
    const g = json(await executeTool(ctxDe(), 'get_block', {}));
    expect(g.bloque).toBeNull();
  });
  it('propone un cambio con la versión base y get_block lee el plan', async () => {
    await activar();
    const ctx = ctxDe({ jobId: 'job-B', hoy: '2027-01-13' });
    const r = await executeTool(ctx, 'propose_block_change', { motivo: 'Cansado', descargaAhora: true });
    expect(r.isError).toBe(false);
    const p = await leerPropuestaPendiente(db, 1);
    expect(p).toMatchObject({ tipo: 'cambiar', baseVersion: 1 });
    expect(p?.propuesta?.plan.semanas.filter(s => s.tipo === 'descarga').length).toBeGreaterThanOrEqual(2);
    const g = json(await executeTool(ctxDe({ hoy: '2027-01-13' }), 'get_block', { incluir: 'todo' }));
    expect(g.bloque.nombre).toBe('Base');
    expect(g.bloque.semanas).toHaveLength(4);
    expect(g.propuestaPendiente.tipo).toBe('cambiar');
  });
  it('cerrar el bloque se propone aparte', async () => {
    await activar();
    const r = await executeTool(ctxDe({ jobId: 'job-B', hoy: '2027-01-13' }), 'propose_block_change', { motivo: 'Fin', cerrar: true });
    expect(r.isError).toBe(false);
    expect(json(r).tipo).toBe('cerrar');
  });
  it('mark_block_session enlaza el entreno, valida la clave y se rechaza en modo plan', async () => {
    await activar();
    db._db.exec('INSERT INTO Entreno (EntrenoId, UserId, Data) VALUES (1, 1, 100)');
    const ctx = ctxDe({ modo: 'entreno', entrenoId: 1, hoy: '2027-01-05' });
    const ok = await executeTool(ctx, 'mark_block_session', { sesion: 'T', ajusteTipo: 'dolor', ajusteMotivo: 'hombro' });
    expect(ok.isError).toBe(false);
    expect(json(ok)).toMatchObject({ semana: 1, sesion: 'T' });
    expect(db._db.prepare('SELECT BlockSesion, BlockSemana FROM Entreno WHERE EntrenoId = 1').get()).toMatchObject({ BlockSesion: 'T', BlockSemana: 1 });
    const mal = await executeTool(ctx, 'mark_block_session', { sesion: 'Z' });
    expect(mal.isError).toBe(true);
    const libre = await executeTool(ctx, 'mark_block_session', { sesion: 'libre' });
    expect(libre.isError).toBe(false);
    const plan = await executeTool(ctxDe({ modo: 'plan', entrenoId: 0 }), 'mark_block_session', { sesion: 'T' });
    expect(plan.isError).toBe(true);
    expect(plan.content).toContain(MENSAJE_SIN_ENTRENO);
  });
  it('en modo plan se rechazan las herramientas del entreno', async () => {
    const ctx = ctxDe();
    for (const [n, a] of [['add_sets', { sets: [{ exerciseId: 1, kg: 50, reps: 5 }] }], ['edit_set', { serieId: 1, reps: 5 }], ['delete_set', { serieId: 1 }], ['update_workout', { name: 'x' }], ['set_exercise_rest', { exerciseId: 1, restSec: 90 }]] as const) {
      const r = await executeTool(ctx, n, a);
      expect(r.isError).toBe(true);
      expect(r.content).toContain(MENSAJE_SIN_ENTRENO);
    }
  });
});

describe('edit_set y PlanKg/PlanReps', () => {
  it('editar kg o reps no toca lo prescrito y la respuesta incluye rir', async () => {
    db._db.exec(`INSERT INTO Entreno (EntrenoId, UserId, Data) VALUES (1, 1, 100);
      INSERT INTO Series (SerieId, UserId, EntrenoId, ExerciciId, Kg, Reps, Carga, Data, Rir, PlanKg, PlanReps) VALUES (5, 1, 1, 1, 80, 8, 640, 100, 2, 80, 8)`);
    const ctx = ctxDe({ modo: 'entreno', entrenoId: 1 });
    const r = await executeTool(ctx, 'edit_set', { serieId: 5, kg: 77.5, reps: 7 });
    expect(r.isError).toBe(false);
    expect(json(r).rir).toBe(2);
    const fila = db._db.prepare('SELECT Kg, Reps, Rir, PlanKg, PlanReps FROM Series WHERE SerieId = 5').get();
    expect(fila).toMatchObject({ Kg: 77.5, Reps: 7, Rir: 2, PlanKg: 80, PlanReps: 8 });
    const r2 = await executeTool(ctx, 'edit_set', { serieId: 5, rir: 0 });
    expect(json(r2).rir).toBe(0);
    expect(db._db.prepare('SELECT PlanKg FROM Series WHERE SerieId = 5').get().PlanKg).toBe(80);
  });
});
