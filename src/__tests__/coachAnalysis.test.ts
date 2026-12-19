import { describe, it, expect } from 'vitest';
import { analyzeTraining, buildSessions, pickFocus, esSesionHyrox, SESSION_FOCUSES, formatSeriesHoy, type HistoryRow, type ExerciseRow } from '../coachAnalysis';

const DAY = 86400;
const NOW = 1_800_000_000;

const exercises: ExerciseRow[] = [
  { ExerciciId: 1, Nom: 'Press Banca', PR: 100, GrupMuscular1: 1, GrupMuscular2: 4 },
  { ExerciciId: 2, Nom: 'Sentadilla', PR: 140, GrupMuscular1: 9 },
  { ExerciciId: 3, Nom: 'Press Inclinado', PR: 70, GrupMuscular1: 1 },
  { ExerciciId: 4, Nom: 'Curl Femoral', PR: 0, GrupMuscular1: 11 },
];
const muscleGroups = [
  { GrupMuscularId: 1, Nom: 'Pectoral' },
  { GrupMuscularId: 4, Nom: 'Triceps' },
  { GrupMuscularId: 9, Nom: 'Quadriceps' },
  { GrupMuscularId: 11, Nom: 'Femoral' },
];

function row(entrenoId: number, daysAgo: number, exId: number, kg: number, reps: number): HistoryRow {
  return { EntrenoId: entrenoId, Nom: `E${entrenoId}`, Data: NOW - daysAgo * DAY, ExerciciId: exId, NomExercici: null, Kg: kg, Reps: reps };
}

describe('buildSessions', () => {
  it('drops warm-up sets below 50% of the session max', () => {
    const [s] = buildSessions([row(1, 1, 1, 20, 10), row(1, 1, 1, 80, 8), row(1, 1, 1, 80, 8)]);
    expect(s.exercises.get(1)).toMatchObject([{ kg: 80, reps: 8 }, { kg: 80, reps: 8 }]);
  });

  it('orders sessions newest first', () => {
    const sessions = buildSessions([row(1, 10, 1, 80, 8), row(2, 2, 2, 100, 5)]);
    expect(sessions.map(s => s.entrenoId)).toEqual([2, 1]);
  });
});

describe('analyzeTraining', () => {
  const rows = [
    // Press banca estancado: mismo top set 4 sesiones
    row(1, 1, 1, 80, 8), row(2, 8, 1, 80, 8), row(3, 15, 1, 80, 8), row(4, 22, 1, 80, 8),
    // Sentadilla hace 30 días
    row(5, 30, 2, 120, 5),
  ];
  const result = analyzeTraining({ rows, exercises, muscleGroups, now: NOW });

  it('flags stagnant exercises', () => {
    expect(result.text).toMatch(/ESTANCADOS[^#]*Press Banca/);
  });

  it('lists unused exercises as rotation candidates', () => {
    const rotation = result.text.split('### CANDIDATOS DE ROTACIÓN')[1].split('###')[0];
    expect(rotation).toContain('Sentadilla (hace 30d)');
    expect(rotation).toContain('Press Inclinado (nunca usado)');
    expect(rotation).not.toContain('Press Banca');
  });

  it('ranks the most rested muscle groups first', () => {
    const fresh = result.text.split('### FRESCURA')[1].split('###')[0].trim().split('\n').slice(1);
    expect(fresh[0]).toContain('Femoral: nunca');
    expect(fresh[fresh.length - 1]).toMatch(/Pectoral|Triceps/);
  });

  it('only accepts catalog exercise ids', () => {
    expect([...result.validExerciseIds].sort()).toEqual([1, 2, 3, 4]);
  });

  it('rotates the session focus as sessions accumulate', () => {
    const a = analyzeTraining({ rows, exercises, muscleGroups, now: NOW }).focus.nom;
    const b = analyzeTraining({ rows: [...rows, row(6, 0, 3, 60, 10)], exercises, muscleGroups, now: NOW }).focus.nom;
    expect(a).not.toBe(b);
  });

  it('el catálogo incluye todos los ejercicios (también los nunca usados), sin estadísticas de uso', () => {
    const catalogo = result.text.split('### CATÁLOGO DE EJERCICIOS')[1];
    for (const ex of exercises) expect(catalogo).toContain(`- ${ex.ExerciciId}: ${ex.Nom}`);
    expect(catalogo).not.toMatch(/último hace|en 28d|nunca usado/);
  });

  it('las sesiones a partir de la 4.ª solo listan ejercicios, sin series', () => {
    const many = Array.from({ length: 9 }, (_, i) => row(100 + i, i + 1, 2, 100, 5));
    const text = analyzeTraining({ rows: many, exercises, muscleGroups, now: NOW }).text;
    const lines = text.split('### ÚLTIMAS SESIONES')[1].split('###')[0].trim().split('\n').slice(1);
    expect(lines).toHaveLength(9);
    expect(lines[2]).toContain('100kg×5');
    expect(lines[3]).not.toContain('kg×');
    expect(lines[3]).toContain('Sentadilla');
  });
});

describe('formatSeriesHoy', () => {
  it('compacta las series con lo necesario para editarlas', () => {
    const txt = formatSeriesHoy([
      { SerieId: 10, ExerciciId: 3, NomExercici: 'Press Banca', Kg: 80, Reps: 8, PR: 1, Completada: 1, DescansoSeg: 150 },
      { SerieId: 11, ExerciciId: 3, NomExercici: 'Press Banca', Kg: 80, Reps: 7, PR: 0, Completada: 0, DescansoSeg: 0 },
      { SerieId: 12, ExerciciId: 5, NomExercici: 'Curl', Kg: 14, Reps: 12, PR: 0, Completada: 0, DescansoSeg: null },
    ]);
    expect(txt).toContain('- serie 10: Press Banca (ej. 3) 80kg×8 · hecha · PR · descanso 150 s');
    expect(txt).toContain('- serie 11: Press Banca (ej. 3) 80kg×7 · sin descanso');
    expect(txt).toContain('- serie 12: Curl (ej. 5) 14kg×12');
    expect(txt).not.toContain('serie 12: Curl (ej. 5) 14kg×12 ·');
  });
  it('sin series', () => {
    expect(formatSeriesHoy([])).toBe('Ninguna todavía.');
  });
});

describe('enfoque del día (rotación)', () => {
  // 50 entrenos antiguos (el historial real se corta en 40) + sesiones recientes: el contador antiguo se atascaba
  const antiguos = Array.from({ length: 40 }, (_, i) => row(1000 + i, 60 + i, 1, 80, 8));
  const recientes = (n: number) => Array.from({ length: n }, (_, i) => row(2000 + i, i + 1, 1, 80, 8));
  const focusCon = (n: number) => analyzeTraining({ rows: [...recientes(n), ...antiguos], exercises, muscleGroups, now: NOW }).focus.nom;

  it('rota con cada sesión de fuerza de los últimos 28 días aunque el historial esté lleno', () => {
    const seq = [0, 1, 2, 3].map(focusCon);
    expect(new Set(seq.slice(0, 3)).size).toBe(3);
    expect(seq[3]).toBe(seq[0]);
  });

  it('no cuenta las sesiones Hyrox', () => {
    const hyrox: HistoryRow = { ...row(3000, 2, 1, 80, 8), Nom: 'Hyrox estaciones' };
    const sinHyrox = analyzeTraining({ rows: recientes(1), exercises, muscleGroups, now: NOW }).focus.nom;
    const conHyrox = analyzeTraining({ rows: [...recientes(1), hyrox], exercises, muscleGroups, now: NOW }).focus.nom;
    expect(conHyrox).toBe(sinHyrox);
    const metros: HistoryRow = { ...row(3001, 2, 1, 100, 50), Unitat: 'm' };
    const [sM] = buildSessions([metros]);
    expect(esSesionHyrox(sM)).toBe(true);
    expect(pickFocus([], NOW)).toBe(SESSION_FOCUSES[0]);
  });

  it('los ejercicios de las 2 últimas sesiones ignoran un Hyrox intercalado', () => {
    const hyrox: HistoryRow = { ...row(3000, 1, 2, 120, 5), Nom: 'Hyrox' };
    const torso = [row(10, 3, 1, 80, 8), row(11, 6, 3, 60, 10)];
    const text = analyzeTraining({ rows: [hyrox, ...torso], exercises, muscleGroups, now: NOW }).text;
    const usados = text.split('### EJERCICIOS DE LAS 2 ÚLTIMAS SESIONES')[1].split('###')[0];
    expect(usados).toContain('Press Banca');
    expect(usados).toContain('Press Inclinado');
    expect(usados).not.toContain('Sentadilla');
  });
});

describe('PROGRESIÓN POR EJERCICIO en el análisis', () => {
  it('incluye el bloque con último resultado y objetivo de hoy', () => {
    const rows = [row(1, 3, 1, 80, 8), row(1, 3, 1, 80, 8), row(2, 10, 1, 80, 7), row(2, 10, 1, 80, 7), row(3, 17, 1, 80, 6), row(3, 17, 1, 80, 6)];
    const text = analyzeTraining({ rows, exercises, muscleGroups, now: NOW }).text;
    const bloque = text.split('### PROGRESIÓN POR EJERCICIO')[1].split('###')[0];
    expect(bloque).toContain('Press Banca (ej. 1)');
    expect(bloque).toContain('HOY 2×82.5kg×6');
    expect(bloque).toContain('RIR objetivo 2');
  });
});
