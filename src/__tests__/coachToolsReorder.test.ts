import { describe, it, expect, beforeEach } from 'vitest';
import { crearD1 } from './helpers/d1Fake';
import { executeTool, TOOL_DEFS, TERMINAL_TOOLS, type ToolContext } from '../coachTools';

let db: any;
const TABLA = 'CREATE TABLE Series (SerieId INTEGER PRIMARY KEY AUTOINCREMENT, UserId INTEGER, EntrenoId INTEGER, ExerciciId INTEGER, Kg REAL, Reps INTEGER, Orden INTEGER)';
/** Inserta series [ejercicio, orden] de un usuario/entreno, en ese orden de SerieId (orden null = sin Orden) */
const poner = (userId: number, entrenoId: number, series: Array<[number, number | null]>) =>
  series.forEach(([ej, orden]) => db._db.exec(`INSERT INTO Series (UserId, EntrenoId, ExerciciId, Kg, Reps, Orden) VALUES (${userId}, ${entrenoId}, ${ej}, 50, 8, ${orden ?? 'NULL'})`));
// Entreno 1: sentadilla(1) x2, press(2) x2, remo(3) x1; Orden = posición. Una serie del usuario 2 en el mismo EntrenoId no se toca.
beforeEach(() => {
  db = crearD1([TABLA]);
  poner(1, 1, [[1, 1], [1, 2], [2, 3], [2, 4], [3, 5]]);
  poner(2, 1, [[1, 6]]);
});
const ctx = (entrenoId = 1, userId = 1): ToolContext => ({
  db, userId, entrenoId, modo: 'entreno', validExerciseIds: new Set([1, 2, 3]), validMuscleGroupIds: new Set([1]),
  state: { workoutUpdated: false }, deps: {} as any,
});
const orden = (userId = 1, entrenoId = 1) => (db._db.prepare('SELECT ExerciciId FROM Series WHERE UserId = ? AND EntrenoId = ? ORDER BY Orden').all(userId, entrenoId) as any[]).map(r => r.ExerciciId);
const ordenes = (userId = 1, entrenoId = 1) => (db._db.prepare('SELECT Orden FROM Series WHERE UserId = ? AND EntrenoId = ? ORDER BY SerieId').all(userId, entrenoId) as any[]).map(r => r.Orden);

describe('reorder_exercises', () => {
  it('está definida, es terminal y no se ofrece en el plan', async () => {
    expect(TOOL_DEFS.some(t => t.name === 'reorder_exercises')).toBe(true);
    expect(TERMINAL_TOOLS.has('reorder_exercises')).toBe(true);
    const r = await executeTool({ ...ctx(), modo: 'plan' }, 'reorder_exercises', { exerciseIds: [3] });
    expect(r.isError).toBe(true);
  });
  it('coloca primero lo pedido y el resto conserva su orden; las series siguen juntas', async () => {
    const c = ctx();
    const r = await executeTool(c, 'reorder_exercises', { exerciseIds: [3] });
    expect(r.isError).toBe(false);
    expect(orden()).toEqual([3, 1, 1, 2, 2]);
    expect(c.state.workoutUpdated).toBe(true);
    await executeTool(c, 'reorder_exercises', { exerciseIds: [2, 3] });
    expect(orden()).toEqual([2, 2, 3, 1, 1]);
  });
  it('no deshace la intercalación del resto: 1,2,1,2,3 con [3] -> 3,1,2,1,2', async () => {
    db._db.exec('DELETE FROM Series WHERE UserId = 1');
    poner(1, 1, [[1, 1], [2, 2], [1, 3], [2, 4], [3, 5]]);
    await executeTool(ctx(), 'reorder_exercises', { exerciseIds: [3] });
    expect(orden()).toEqual([3, 1, 2, 1, 2]);
  });
  it('rechaza ejercicios que no están en el entreno sin cambiar nada', async () => {
    const c = ctx();
    const r = await executeTool(c, 'reorder_exercises', { exerciseIds: [3, 99] });
    expect(r.isError).toBe(true);
    expect(orden()).toEqual([1, 1, 2, 2, 3]);
    expect(c.state.workoutUpdated).toBe(false);
  });
  it('si el orden ya es el pedido no escribe ni marca cambios', async () => {
    const c = ctx();
    const r = await executeTool(c, 'reorder_exercises', { exerciseIds: [1, 2] });
    expect(JSON.parse(r.content).reordered).toBe(false);
    expect(c.state.workoutUpdated).toBe(false);
  });
  it('no toca las series de otro usuario ni de otro entreno', async () => {
    poner(1, 2, [[1, 1], [3, 2]]);
    await executeTool(ctx(), 'reorder_exercises', { exerciseIds: [3] });
    expect(ordenes(2, 1)).toEqual([6]);
    expect(orden(1, 2)).toEqual([1, 3]);
  });
  it('con Orden nulo se ordena por SerieId y se numera de 1 a n', async () => {
    db._db.exec('DELETE FROM Series WHERE UserId = 1');
    poner(1, 1, [[1, null], [2, null], [3, null], [2, null]]);
    await executeTool(ctx(), 'reorder_exercises', { exerciseIds: [3] });
    expect(orden()).toEqual([3, 1, 2, 2]);
    expect(ordenes()).toEqual([2, 3, 1, 4]);
  });
  it('con Orden duplicado desempata por SerieId (resultado determinista) y renumera', async () => {
    db._db.exec('DELETE FROM Series WHERE UserId = 1');
    poner(1, 1, [[1, 5], [2, 5], [3, 5]]);
    await executeTool(ctx(), 'reorder_exercises', { exerciseIds: [2] });
    expect(orden()).toEqual([2, 1, 3]);
    expect(ordenes()).toEqual([2, 1, 3]);
  });
  it('mezcla de Orden nulo y con valor: el nulo cuenta como su SerieId', async () => {
    db._db.exec('DELETE FROM Series WHERE UserId = 1');
    poner(1, 1, [[1, null], [2, 1], [3, null]]); // el nulo toma su SerieId como posición: 1.ª y 3.ª quedan detrás de la 2.ª
    const r = await executeTool(ctx(), 'reorder_exercises', { exerciseIds: [1] });
    expect(JSON.parse(r.content).orden).toEqual([1, 2, 3]);
    expect(orden()).toEqual([1, 2, 3]);
  });
  it('un entreno ajeno (de otro usuario) se trata como inexistente: error y nada cambia', async () => {
    db._db.exec('DELETE FROM Series WHERE UserId = 2');
    poner(2, 7, [[1, 1], [2, 2]]);
    const c = ctx(7, 1); // el usuario 1 apunta al entreno 7, que es del usuario 2
    const r = await executeTool(c, 'reorder_exercises', { exerciseIds: [2] });
    expect(r.isError).toBe(true);
    expect(c.state.workoutUpdated).toBe(false);
    expect(orden(2, 7)).toEqual([1, 2]);
  });
});
