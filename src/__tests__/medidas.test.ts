import { describe, it, expect } from 'vitest';
import {
  cargaDe, columnaMarca, medidaDe, normalizarUnitat, repsEquivalentes, sqlCarga, textoCantidad, validarSerie,
  SEGUNDOS_POR_REP, METROS_POR_REP, MEDIDA_DEFECTO, LIMITE_CANTIDAD as LIMITE_CANTIDAD_SERVIDOR,
} from '../medidas';
import { fmtSerie, buildSessions, analyzeTraining, formatSeriesHoy, type HistoryRow } from '../coachAnalysis';
import { executeTool, type ToolContext } from '../coachTools';
import { COACH_EXERCISES_SQL } from '../coachSql';
import * as web from '../../mypr-fr/src/utils/medidas';

describe('medidas de una serie', () => {
  it('por defecto: repeticiones con peso', () => {
    expect(MEDIDA_DEFECTO).toEqual({ unitat: 'reps', usaPes: true });
    expect(medidaDe(null)).toEqual(MEDIDA_DEFECTO);
    expect(medidaDe({ Unitat: 'x', UsaPes: undefined })).toEqual(MEDIDA_DEFECTO);
    expect(medidaDe({ Unitat: 's', UsaPes: 0 })).toEqual({ unitat: 's', usaPes: false });
    expect(normalizarUnitat('m')).toBe('m');
    expect(normalizarUnitat('km')).toBe('reps');
  });

  it('la carga de tiempo y distancia se convierte en repeticiones equivalentes', () => {
    expect(cargaDe(100, 8, 'reps')).toBe(800);
    expect(cargaDe(100, 40, 's')).toBe(100 * (40 / SEGUNDOS_POR_REP)); // 40 s ≈ 10 reps
    expect(cargaDe(100, 50, 'm')).toBe(100 * (50 / METROS_POR_REP)); // 50 m ≈ 10 reps
    expect(cargaDe(22.5, 7, 's')).toBe(39.4);
    expect(repsEquivalentes(8, 'reps')).toBe(8);
  });

  it('la marca del récord es el peso si lo usa y la cantidad si no', () => {
    expect(columnaMarca({ unitat: 'm', usaPes: true })).toBe('Kg');
    expect(columnaMarca({ unitat: 's', usaPes: false })).toBe('Reps');
  });

  it('sqlCarga coincide con cargaDe', () => {
    expect(sqlCarga('reps')).toBe('ROUND(Kg * Reps, 1)');
    expect(sqlCarga('s')).toBe(`ROUND(Kg * Reps / ${SEGUNDOS_POR_REP}.0, 1)`);
    expect(sqlCarga('m')).toBe(`ROUND(Kg * Reps / ${METROS_POR_REP}.0, 1)`);
  });

  it('validarSerie según la medida', () => {
    const peso = { unitat: 'reps', usaPes: true } as const;
    expect(validarSerie(80, 8, peso)).toBeNull();
    expect(validarSerie(0, 8, peso)).toMatch(/mayor que 0/);
    expect(validarSerie(80, 0, peso)).toMatch(/entero/);
    expect(validarSerie(80, 8.5, peso)).toMatch(/entero/);
    expect(validarSerie(0, 60, { unitat: 's', usaPes: false })).toBeNull();
    expect(validarSerie(10, 60, { unitat: 's', usaPes: false })).toMatch(/no usa peso/);
    expect(validarSerie(0, 40, { unitat: 'm', usaPes: true })).toMatch(/mayor que 0/); // con peso, siempre kg > 0
    expect(validarSerie(100, 50, { unitat: 'm', usaPes: true })).toBeNull();
    expect(validarSerie(0, 7201, { unitat: 's', usaPes: false })).toMatch(/Máximo 7200/);
    expect(validarSerie(0, 2000, { unitat: 'm', usaPes: false })).toBeNull();
    expect(validarSerie(2000, 5, peso)).toMatch(/Peso no válido/);
  });

  it('textoCantidad', () => {
    expect(textoCantidad(8, 'reps')).toBe('8 reps');
    expect(textoCantidad(45, 's')).toBe('45 s');
    expect(textoCantidad(90, 's')).toBe('1:30');
    expect(textoCantidad(125, 's')).toBe('2:05');
    expect(textoCantidad(25, 'm')).toBe('25 m');
  });
});

describe('el entrenador entiende segundos y metros', () => {
  it('fmtSerie y series de hoy', () => {
    expect(fmtSerie(80, 8, { unitat: 'reps', usaPes: true })).toBe('80kg×8');
    expect(fmtSerie(0, 12, { unitat: 'reps', usaPes: false })).toBe('12 reps sin peso');
    expect(fmtSerie(0, 60, { unitat: 's', usaPes: false })).toBe('60s');
    expect(fmtSerie(20, 45, { unitat: 's', usaPes: true })).toBe('20kg×45s');
    expect(fmtSerie(100, 25, { unitat: 'm', usaPes: true })).toBe('100kg×25m');
    const txt = formatSeriesHoy([
      { SerieId: 1, ExerciciId: 5, NomExercici: 'Plancha', Kg: 0, Reps: 60, Unitat: 's', UsaPes: 0, Completada: 1 },
      { SerieId: 2, ExerciciId: 6, NomExercici: 'Empuje de trineo', Kg: 100, Reps: 25, Unitat: 'm', UsaPes: 1 },
    ]);
    expect(txt).toContain('Plancha (ej. 5) 60s');
    expect(txt).toContain('Empuje de trineo (ej. 6) 100kg×25m');
  });

  it('el catálogo indica la medida y el récord en su unidad', () => {
    const NOW = 1_800_000_000;
    const a = analyzeTraining({
      rows: [],
      exercises: [
        { ExerciciId: 1, Nom: 'Press banca', PR: 100 },
        { ExerciciId: 2, Nom: 'Plancha', PR: 90, Unitat: 's', UsaPes: 0 },
        { ExerciciId: 3, Nom: 'Trineo', PR: 150, Unitat: 'm', UsaPes: 1 },
      ],
      muscleGroups: [],
      now: NOW,
    });
    expect(a.text).toContain('- 1: Press banca [sin grupo] · PR 100 kg');
    expect(a.text).toContain('- 2: Plancha [sin grupo] · segundos, sin peso · PR 90 s');
    expect(a.text).toContain('- 3: Trineo [sin grupo] · metros · PR 150 kg');
  });

  it('el progreso de un ejercicio sin peso se mide por la cantidad', () => {
    const NOW = 1_800_000_000, DAY = 86400;
    const r = (e: number, d: number, reps: number): HistoryRow => ({ EntrenoId: e, Nom: `E${e}`, Data: NOW - d * DAY, ExerciciId: 2, NomExercici: 'Plancha', Kg: 0, Reps: reps, Unitat: 's', UsaPes: 0 });
    const [s] = buildSessions([r(1, 1, 60), r(1, 1, 60)]);
    expect(s.exercises.get(2)).toMatchObject([{ kg: 0, reps: 60, medida: { unitat: 's', usaPes: false } }, { reps: 60 }]);
    const a = analyzeTraining({
      rows: [r(4, 1, 60), r(3, 8, 60), r(2, 15, 60), r(1, 22, 60)],
      exercises: [{ ExerciciId: 2, Nom: 'Plancha', PR: 60, Unitat: 's', UsaPes: 0 }],
      muscleGroups: [], now: NOW,
    });
    expect(a.text).toContain('Plancha (3 semanas sin mejorar');
  });
});

describe('herramientas con segundos y metros', () => {
  const mk = (rows: any[]) => {
    const calls: any[] = [];
    const db = { prepare: (sql: string) => ({ bind: (...a: any[]) => ({ all: async () => ({ results: rows }), run: async () => ({ meta: { changes: 1, last_row_id: 9 } }), first: async () => null }) }) };
    const ctx = {
      db, userId: 1, entrenoId: 1, validExerciseIds: new Set([1, 2]), validMuscleGroupIds: new Set([1]), archivedExerciseIds: new Set<number>(),
      deps: { addSerie: async (...a: any[]) => { calls.push(a); return { serieId: 5, newPr: false, cargaTotal: 1 }; } } as any,
      state: { workoutUpdated: false },
    } as unknown as ToolContext;
    return { ctx, calls };
  };
  const filas = [{ ExerciciId: 1, Unitat: 'reps', UsaPes: 1 }, { ExerciciId: 2, Unitat: 's', UsaPes: 0 }];

  it('add_sets en un ejercicio sin peso guarda kg 0 aunque llegue un kg de relleno (como el 1 kg del historial)', async () => {
    const { ctx, calls } = mk(filas);
    const ok = await executeTool(ctx, 'add_sets', { sets: [{ exerciseId: 2, kg: 0, reps: 60 }, { exerciseId: 2, kg: 1, reps: 90 }] });
    expect(ok.isError).toBe(false);
    // 5.º argumento: rir (sin él, undefined); 6.º: lo prescrito (PlanKg/PlanReps)
    expect(calls).toEqual([[2, 0, 60, null, undefined, { planKg: 0, planReps: 60 }], [2, 0, 90, null, undefined, { planKg: 0, planReps: 90 }]]);
  });

  it('edit_set solo de reps sobre una serie antigua con Kg 1 de un ejercicio sin peso funciona y guarda kg 0', async () => {
    const binds: any[][] = [];
    const db = { prepare: (sql: string) => ({ bind: (...a: any[]) => { binds.push([sql, ...a]); return {
      all: async () => ({ results: [{ ExerciciId: 2, Unitat: 's', UsaPes: 0 }] }),
      first: async () => ({ SerieId: 9, ExerciciId: 2, Kg: 1, Reps: 60, DescansoSeg: null }),
      run: async () => ({ meta: { changes: 1 } }),
    }; } }) };
    const ctx = { db, userId: 1, entrenoId: 1, validExerciseIds: new Set([2]), validMuscleGroupIds: new Set<number>(), archivedExerciseIds: new Set<number>(),
      deps: { checkPr: async () => ({}), updateCargaTotal: async () => ({ results: [{ CargaTotal: 0 }] }) } as any, state: { workoutUpdated: false } } as unknown as ToolContext;
    const r = await executeTool(ctx, 'edit_set', { serieId: 9, reps: 75 });
    expect(r.isError).toBe(false);
    const upd = binds.find(b => String(b[0]).startsWith('UPDATE Series SET ExerciciId'))!;
    expect(upd.slice(1, 5)).toEqual([2, 0, 75, 0]); // ejercicio, kg 0, reps, carga 0
  });

  it('create_exercise guarda unidad y uso de peso', async () => {
    const binds: any[][] = [];
    const db = { prepare: (sql: string) => ({ bind: (...a: any[]) => { binds.push([sql, ...a]); return { all: async () => ({ results: [] }), run: async () => ({ meta: { changes: 1, last_row_id: 77 } }) }; } }) };
    const ctx = { db, userId: 1, entrenoId: 1, validExerciseIds: new Set<number>(), validMuscleGroupIds: new Set([1]), deps: {} as any, state: { workoutUpdated: false } } as unknown as ToolContext;
    const r = await executeTool(ctx, 'create_exercise', { name: 'Farmer carry', muscleGroupIds: [1], unit: 'm', usesWeight: true });
    expect(r.isError).toBe(false);
    expect(JSON.parse(r.content)).toMatchObject({ exerciseId: 77, unit: 'm', usesWeight: true });
    const ins = binds.find(b => String(b[0]).startsWith('INSERT INTO Exercici'))!;
    expect(ins.slice(-2)).toEqual(['m', 1]);
  });
});

describe('consulta de ejercicios del entrenador', () => {
  it('incluye la medida de cada ejercicio', () => {
    expect(COACH_EXERCISES_SQL).toMatch(/\bUnitat\b/);
    expect(COACH_EXERCISES_SQL).toMatch(/\bUsaPes\b/);
  });
});

describe('paridad entre las medidas del servidor y las de la app', () => {
  it('mismas constantes y mismos resultados de carga y validación', () => {
    expect(web.SEGUNDOS_POR_REP).toBe(SEGUNDOS_POR_REP);
    expect(web.METROS_POR_REP).toBe(METROS_POR_REP);
    for (const u of ['reps', 's', 'm'] as const) {
      expect(web.LIMITE_CANTIDAD[u]).toBe(LIMITE_CANTIDAD_SERVIDOR[u]);
      for (const usaPes of [true, false]) {
        const m = { unitat: u, usaPes };
        for (const [kg, cant] of [[0, 10], [1, 10], [22.5, 7], [100, 50], [1000, 1], [1001, 1], [50, 0], [50, 7201], [50, 1001]] as const) {
          const srv = validarSerie(usaPes ? kg : 0, cant, m);
          const app = web.validarSerie(usaPes ? kg : 0, cant, m);
          expect(app === null).toBe(srv === null);
        }
        for (const [kg, cant] of [[100, 8], [22.5, 7], [60, 45], [160, 20]] as const) {
          expect(web.cargaDe(kg, cant, m)).toBe(usaPes ? cargaDe(kg, cant, u) : 0);
        }
      }
    }
  });
});
