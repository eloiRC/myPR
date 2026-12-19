import { describe, it, expect } from 'vitest';
import { renderMemoryBlock, type MemoryRow } from '../coachMemory';
import { analyzeTraining } from '../coachAnalysis';
import { COACH_PERSONA, buildVolatileContext } from '../coachPrompt';

const NOW = Math.floor(Date.UTC(2026, 9, 23) / 1000);
const DAY = 86400;
const mem = (over: Partial<MemoryRow>): MemoryRow => ({
  MemoryId: 1, UserId: 1, Kind: 'nota', Text: 'texto', Status: 'activa', CreatedAt: NOW, UpdatedAt: NOW, ...over,
});

describe('renderMemoryBlock', () => {
  it('estado vacío', () => {
    expect(renderMemoryBlock([], NOW)).toContain('Sin memorias');
  });

  it('muestra id, tipo, fecha y texto', () => {
    const out = renderMemoryBlock([mem({ MemoryId: 7, Kind: 'objetivo', Text: 'Press banca 100kg', CreatedAt: NOW - 10 * DAY })], NOW);
    expect(out.startsWith('MEMORIA DEL USUARIO')).toBe(true);
    expect(out).toContain('[id 7]');
    expect(out).toContain('objetivo');
    expect(out).toContain('2026-10-13');
    expect(out).toContain('Press banca 100kg');
    expect(out).not.toContain('REVISAR');
  });

  it('marca para revisar las lesiones activas de más de 3 días', () => {
    const viejo = renderMemoryBlock([mem({ Kind: 'lesion', Text: 'Hombro', CreatedAt: NOW - 5 * DAY })], NOW);
    expect(viejo).toContain('REVISAR');
    const reciente = renderMemoryBlock([mem({ Kind: 'lesion', Text: 'Hombro', CreatedAt: NOW - 1 * DAY })], NOW);
    expect(reciente).not.toContain('REVISAR');
  });

  it('inyecta como máximo 40 memorias', () => {
    const many = Array.from({ length: 60 }, (_, i) => mem({ MemoryId: i + 1 }));
    expect(renderMemoryBlock(many, NOW).split('\n').filter(l => l.startsWith('- ')).length).toBe(40);
  });
});

describe('prompt estable vs volátil', () => {
  it('el bloque estable no contiene datos por petición ni formatos antiguos', () => {
    expect(COACH_PERSONA).not.toMatch(/json_plan|TITULO_AUTO/i);
    expect(COACH_PERSONA).toContain('Nunca muestres IDs de ejercicio al usuario');
    expect(COACH_PERSONA).toContain('add_sets');
    expect(COACH_PERSONA).toContain('delete_set');
    expect(COACH_PERSONA).not.toMatch(/\d{1,2}\/\d{1,2}\/\d{4}/); // sin fechas
  });

  it('el volátil lleva fecha, memoria, grupos musculares y análisis', () => {
    const v = buildVolatileContext({
      dateLabel: '23/10/2026', nowSec: NOW, entreno: { EntrenoId: 5, Nom: 'Entreno #3' }, seriesToday: '[]',
      memories: [mem({ MemoryId: 2, Kind: 'lesion', Text: 'Rodilla' })],
      muscleGroups: [{ GrupMuscularId: 4, Nom: 'Pecho' }], analysisText: 'ANALISIS',
    });
    expect(v).toContain('23/10/2026');
    expect(v).toContain('MEMORIA DEL USUARIO');
    expect(v).toContain('- 4: Pecho');
    expect(v).toContain('ANALISIS');
    expect(v).not.toContain('INSTRUCCIONES PERSONALIZADAS');
    expect(v).toContain('Nombre automático: Sí');
  });
});

describe('descansos en el prompt', () => {
  it('COACH_PERSONA define las reglas de descanso', () => {
    expect(COACH_PERSONA).toContain('set_exercise_rest');
    expect(COACH_PERSONA).toContain('restSec');
    expect(COACH_PERSONA).toMatch(/FUERZA ~150-240 s/);
    expect(COACH_PERSONA).toMatch(/HIPERTROFIA ~60-120 s/);
    expect(COACH_PERSONA).toMatch(/METABÓLICO ~30-60 s/);
    expect(COACH_PERSONA).toContain('NUNCA cambies el ajuste global');
  });

  const base = {
    dateLabel: '23/10/2026', nowSec: NOW, entreno: { EntrenoId: 5, Nom: 'Entreno #3' }, memories: [],
    muscleGroups: [{ GrupMuscularId: 4, Nom: 'Pecho' }], analysisText: 'A',
  };

  it('el contexto volátil incluye el descanso global y el auto-inicio', () => {
    const v = buildVolatileContext({ ...base, seriesToday: '[]', restTimer: { enabled: true, defaultSec: 120, autoStart: false } });
    expect(v).toContain('Temporizador: activado');
    expect(v).toContain('Descanso global por defecto: 120 s');
    expect(v).toContain('Inicio automático al marcar una serie: no');
  });

  it('las series de hoy llevan su descanso (vienen en el JSON) y sin datos no rompe', () => {
    const v = buildVolatileContext({ ...base, seriesToday: JSON.stringify([{ SerieId: 1, DescansoSeg: 150 }]) });
    expect(v).toContain('"DescansoSeg":150');
    expect(v).toContain('Sin datos');
  });

  it('el catálogo muestra el descanso por defecto del ejercicio', () => {
    const a = analyzeTraining({
      rows: [], muscleGroups: [{ GrupMuscularId: 1, Nom: 'Espalda' }], now: NOW,
      exercises: [
        { ExerciciId: 1, Nom: 'Peso Muerto', PR: 0, DescansoSeg: 180, GrupMuscular1: 1 },
        { ExerciciId: 2, Nom: 'Remo', PR: 0, DescansoSeg: null, GrupMuscular1: 1 },
      ],
    });
    expect(a.text).toMatch(/- 1: Peso Muerto .*descanso 180 s/);
    expect(a.text).not.toMatch(/- 2: Remo .*descanso/);
  });
});

describe('progresión en el contexto y contradicciones del prompt', () => {
  it('el volátil lleva el bloque PROGRESIÓN POR EJERCICIO calculado', () => {
    const DAYS = 86400;
    const rows = [1, 2].flatMap(n => [
      { EntrenoId: n, Nom: 'T', Data: NOW - (n * 7) * DAYS, ExerciciId: 1, NomExercici: null, Kg: 80, Reps: 8 },
      { EntrenoId: n, Nom: 'T', Data: NOW - (n * 7) * DAYS, ExerciciId: 1, NomExercici: null, Kg: 80, Reps: 8 },
    ]);
    const analysis = analyzeTraining({ rows, exercises: [{ ExerciciId: 1, Nom: 'Press Banca', PR: 0, GrupMuscular1: 4 }], muscleGroups: [{ GrupMuscularId: 4, Nom: 'Pecho' }], now: NOW });
    const v = buildVolatileContext({ dateLabel: 'x', nowSec: NOW, entreno: { EntrenoId: 5, Nom: 'Entreno #3' }, seriesToday: '', memories: [], muscleGroups: [], analysisText: analysis.text });
    expect(v).toContain('PROGRESIÓN POR EJERCICIO');
    expect(v).toContain('HOY ');
    expect(v).toContain('Press Banca (ej. 1)');
  });
  it('el prompt ya no manda variedad obligatoria ni "no repite"', () => {
    expect(COACH_PERSONA).not.toContain('VARIEDAD OBLIGATORIA');
    expect(COACH_PERSONA).not.toContain('NO repite');
    expect(COACH_PERSONA).toContain('PROGRESIÓN Y CONTINUIDAD');
    expect(COACH_PERSONA).toContain('get_exercise_history');
  });
});

// ---------------------------------------------------------------- bloques (B7)
import { renderPlanActivo, renderParaHoy, renderPuntoDePartida, renderPropuestaPendiente } from '../coachPrompt';
import { TOOL_DEFS } from '../coachTools';
import { estadoBloque } from '../bloques/estado';
import { normalizarPropuesta, proposeBlockInput } from '../bloques/plan';
import { objetivosDelDia } from '../bloques/progresionBloque';
import { MEDIDA_DEFECTO } from '../medidas';
import type { ContextoBloque } from '../bloques/contexto';
import type { BloqueFila, PropuestaFila } from '../bloques/db';

describe('prompt con bloques', () => {
  const catalogo = new Map([
    [1, { id: 1, nombre: 'Press banca', unitat: 'reps' as const, usaPes: true, archivado: false, grupos: [1] }],
    [2, { id: 2, nombre: 'Remo polea', unitat: 'reps' as const, usaPes: true, archivado: false, grupos: [3] }],
    [3, { id: 3, nombre: 'Sentadilla', unitat: 'reps' as const, usaPes: true, archivado: false, grupos: [4] }],
  ]);
  const grupos = new Map([[1, 'Pectoral'], [3, 'Dorsales'], [4, 'Cuádriceps']]);
  const r = normalizarPropuesta(proposeBlockInput.parse({
    nombre: 'Base Hyrox', objetivo: 'hipertrofia', semanas: 6, diasSemana: 3, motivo: 'm', fechaInicio: '2027-01-04',
    sesiones: [
      { clave: 'T', nombre: 'Torso', grupos: [1, 3], ejes: [{ exerciseId: 1, repsMin: 6, repsMax: 8 }, { exerciseId: 2, repsMin: 8, repsMax: 12 }] },
      { clave: 'P', nombre: 'Pierna', grupos: [4], ejes: [{ exerciseId: 3, repsMin: 6, repsMax: 8 }] },
    ],
  }), { hoy: '2026-12-30', catalogo, grupos, medias: new Map() });
  if (!r.ok) throw new Error('plan');
  const bloque = { blockId: 1, userId: 1, estado: 'activo', plan: r.plan, version: 1, motivoCierre: null, createdAt: 1, updatedAt: 1, closedAt: null, ...r.meta } as BloqueFila;
  const HOY = '2027-01-13';
  const estado = estadoBloque({ plan: r.plan, meta: r.meta, bloqueId: 1, filas: [], entrenos: [], ultimoEntreno: null, grupos, hoy: HOY, tzOffsetMin: 0 });
  const ctx = (propuesta: PropuestaFila | null = null): ContextoBloque => {
    const objetivos = new Map();
    const ejercicios = new Map([...catalogo].map(([id, e]) => [id, { nombre: e.nombre, archivado: false, medida: MEDIDA_DEFECTO }]));
    for (const s of r.plan.sesiones) for (const e of s.ejes) objetivos.set(e.exerciseId, objetivosDelDia(e, ejercicios.get(e.exerciseId)!.nombre, MEDIDA_DEFECTO, [{ fecha: NOW - DAY * 5, sets: [{ kg: 60, reps: 8, rir: 2 }, { kg: 60, reps: 8, rir: 2 }, { kg: 60, reps: 7, rir: 2 }] }], estado.semana!));
    return { disponible: true, bloque, propuesta, estado, semanaObjetivo: estado.semana, objetivos, ejercicios, grupos };
  };

  it('el prompt estable explica los bloques y sigue sin fechas ni nombres de ejercicio', () => {
    expect(COACH_PERSONA).toContain('PLANIFICACIÓN POR BLOQUES');
    expect(COACH_PERSONA).toContain('CREAR UN BLOQUE');
    expect(COACH_PERSONA).toContain('mark_block_session');
    expect(COACH_PERSONA).not.toMatch(/\d{1,2}\/\d{1,2}\/\d{4}/);
    expect(COACH_PERSONA).not.toMatch(/\b20\d{2}-\d{2}-\d{2}\b/);
    expect(COACH_PERSONA).not.toMatch(/Press banca|Sentadilla trasera|Peso muerto rumano/);
    // todas las herramientas de bloques están descritas
    for (const t of TOOL_DEFS.slice(-5)) expect(COACH_PERSONA).toContain(t.name);
  });
  it('sin bloque: una sola línea', () => {
    const t = renderPlanActivo({ ...ctx(), bloque: null, estado: null }, HOY);
    expect(t.split('\n')[0]).toContain('PLAN ACTIVO: ninguno');
    expect(renderPlanActivo({ ...ctx(), disponible: false, bloque: null, estado: null }, HOY)).toBe('');
  });
  it('PLAN ACTIVO y PARA HOY: formato y tamaño (≤ ~600 tokens)', () => {
    const plan = renderPlanActivo(ctx(), HOY);
    const hoy = renderParaHoy(ctx());
    expect(plan).toContain('PLAN ACTIVO');
    expect(plan).toContain('«Base Hyrox»');
    expect(plan).toContain('semana 2 de 6');
    expect(plan).toContain('Volumen semanal (hecho / objetivo)');
    expect(plan).toContain('Propuesta pendiente: ninguna');
    expect(hoy).toContain('### PARA HOY');
    expect(hoy).toContain('Sesión sugerida: Torso [T]');
    expect(hoy).toContain('Press banca');
    expect(hoy).toContain('Variante CANSADO');
    expect((plan + '\n' + hoy).length / 3.3).toBeLessThanOrEqual(600);
  });
  it('la propuesta pendiente se repite con su id', () => {
    const p = { proposalId: 12, userId: 1, blockId: 1, tipo: 'cambiar', baseVersion: 1, propuesta: null, resumen: 'Semana 4: acumulación -> descarga', motivo: 'm', avisos: ['Aviso'], estado: 'pendiente', jobId: 'j', resueltaPor: null, createdAt: 1, resolvedAt: null } as PropuestaFila;
    const t = renderPropuestaPendiente(p);
    expect(t).toContain('PROPUESTA PENDIENTE #12');
    expect(t).toContain('confirm_block_proposal');
    expect(renderPlanActivo(ctx(p), HOY)).toContain('#12');
  });
  it('modo plan: situación sin entreno y bloques de texto antes de la memoria', () => {
    const v = buildVolatileContext({
      dateLabel: '4/1/2027', nowSec: NOW, modo: 'plan', memories: [], muscleGroups: [{ GrupMuscularId: 1, Nom: 'Pectoral' }], analysisText: 'A',
      bloques: [renderPlanActivo(ctx(), HOY), renderPuntoDePartida({ hoy: HOY, catalogo, grupos, medias: new Map([[1, 8]]), recientes: [...catalogo.values()] }, 2.5)],
    });
    expect(v).toContain('Modo: plan (no hay entreno abierto)');
    expect(v).not.toContain('Entrenando:');
    expect(v).toContain('PUNTO DE PARTIDA');
    expect(v).toContain('1: Press banca [Pectoral]');
    expect(v.indexOf('PLAN ACTIVO')).toBeLessThan(v.indexOf('MEMORIA DEL USUARIO'));
  });
  it('el modo entreno sin bloques es el de siempre', () => {
    const v = buildVolatileContext({ dateLabel: '23/10/2026', nowSec: NOW, entreno: { EntrenoId: 5, Nom: 'Entreno #3' }, seriesToday: '[]', memories: [], muscleGroups: [], analysisText: 'A' });
    expect(v).toContain('Entrenando: Entreno #3 (ID: 5)');
    expect(v).not.toContain('PLAN ACTIVO');
  });
  it('analyzeTraining con bloque omite el ENFOQUE ORIENTATIVO', () => {
    const base = { rows: [], exercises: [], muscleGroups: [], now: NOW };
    expect(analyzeTraining(base).text).toContain('ENFOQUE ORIENTATIVO');
    expect(analyzeTraining({ ...base, conBloque: true }).text).not.toContain('ENFOQUE ORIENTATIVO');
  });
});
