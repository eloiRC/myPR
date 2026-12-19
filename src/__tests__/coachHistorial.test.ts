import { describe, it, expect, beforeEach } from 'vitest';
import { crearD1 } from './helpers/d1Fake';
import { esquemaCon0018 } from './helpers/esquema';
import { executeTool, TERMINAL_TOOLS, type ToolContext } from '../coachTools';

let db: any;
const DAY = 86400;
const NOW = Math.floor(Date.now() / 1000);

function ctx(userId = 1, entrenoId = 99): ToolContext {
  return { db, userId, entrenoId, validExerciseIds: new Set(), validMuscleGroupIds: new Set(), deps: {} as any, state: { workoutUpdated: false } };
}
async function entreno(userId: number, id: number, dias: number, ...series: [number, number, number][]) {
  await db.prepare('INSERT INTO Entreno (EntrenoId, UserId, Data, Nom) VALUES (?,?,?,?)').bind(id, userId, NOW - dias * DAY, `E${id}`).run();
  for (const [ex, kg, reps] of series) await db.prepare('INSERT INTO Series (UserId, EntrenoId, ExerciciId, Kg, Reps, Completada) VALUES (?,?,?,?,?,1)').bind(userId, id, ex, kg, reps).run();
}

beforeEach(async () => {
  db = crearD1(esquemaCon0018());
  await db.prepare("INSERT INTO Exercici (ExerciciId, Nom, UserId, GrupMuscular1) VALUES (1,'Press Banca',1,5),(2,'Press Inclinado',1,5),(3,'Remo Polea',1,6),(4,'Press Banca',2,5)").run();
  await entreno(1, 10, 3, [1, 80, 8], [1, 80, 8]);
  await entreno(1, 11, 10, [1, 80, 7], [1, 80, 7]);
  await entreno(1, 12, 17, [1, 80, 6], [3, 50, 10]);
  await entreno(1, 99, 0, [1, 80, 8]); // entreno actual: se excluye
  await entreno(2, 20, 2, [4, 200, 1]);
});

describe('herramientas de lectura', () => {
  it('no son terminales (el modelo debe seguir hablando después)', () => {
    expect(TERMINAL_TOOLS.has('get_exercise_history')).toBe(false);
    expect(TERMINAL_TOOLS.has('search_exercises')).toBe(false);
  });

  it('get_exercise_history: sesiones recientes sin el entreno actual, sin datos de otro usuario, con objetivo de hoy', async () => {
    const r = await executeTool(ctx(), 'get_exercise_history', { name: 'press de banca', sessions: 2 });
    expect(r.isError).toBe(false);
    const d = JSON.parse(r.content);
    expect(d.exerciseId).toBe(1);
    expect(d.sessions).toHaveLength(2);
    expect(d.sessions[0]).toMatchObject({ daysAgo: 3, sets: '2×80kg×8' });
    expect(JSON.stringify(d)).not.toContain('200kg');
    expect(d.todayTarget.sets).toContain('82.5kg');
  });

  it('get_exercise_history: nombre desconocido y ambiguo', async () => {
    expect((await executeTool(ctx(), 'get_exercise_history', { name: 'sentadilla' })).isError).toBe(true);
    const amb = await executeTool(ctx(), 'get_exercise_history', { name: 'press' });
    expect(amb.isError).toBe(true);
    expect(amb.content).toMatch(/ambiguo/);
  });

  it('search_exercises: por nombre y por grupo, solo del usuario', async () => {
    const r = JSON.parse((await executeTool(ctx(), 'search_exercises', { query: 'press' })).content);
    expect(r.results.map((x: any) => x.exerciseId).sort()).toEqual([1, 2]);
    const g = JSON.parse((await executeTool(ctx(), 'search_exercises', { muscleGroupId: 6 })).content);
    expect(g.results.map((x: any) => x.name)).toEqual(['Remo Polea']);
    expect((await executeTool(ctx(), 'search_exercises', {})).isError).toBe(true);
  });
});
