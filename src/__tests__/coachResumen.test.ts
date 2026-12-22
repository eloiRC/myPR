import { describe, it, expect, beforeEach } from 'vitest';
import { app } from '../index';
import { crearD1 } from './helpers/d1Fake';
import { esquemaCon0018 } from './helpers/esquema';
import { generateJWT } from '../jwt';
import {
  e1rm, incrementoPeso, valorSerie, analizarEntreno, calcularProgresion, analizarSemana, propuestaSemana, textoRespaldoEntreno, textoRespaldoSemana,
  datosParaPromptEntreno, datosParaPromptSemana, limpiarTexto, esLunes, lunesDe, resumenEntreno, revisionSemanal, progresionPorEjercicio, ErrorResumen,
  type EntradaEntreno, type SerieEntreno, type FilaSerie, type EntradaSemana,
} from '../coachResumen';
import type { LlmProvider } from '../llm/types';

const ts = (iso: string) => Math.floor(Date.parse(iso) / 1000);
// Miércoles 2026-12-16 a mediodía UTC
const AHORA = ts('2026-12-16T12:00:00Z');

// ---------------------------------------------------------------- funciones puras

describe('marcas y utilidades', () => {
  it('e1rm (Epley) y 1 repetición', () => {
    expect(e1rm(100, 1)).toBe(100);
    expect(e1rm(60, 10)).toBeCloseTo(80, 5);
    expect(e1rm(0, 5)).toBe(0);
    expect(e1rm(50, 0)).toBe(0);
  });
  it('incremento de peso según la carga', () => {
    expect(incrementoPeso(10)).toBe(1);
    expect(incrementoPeso(40)).toBe(2.5);
    expect(incrementoPeso(100)).toBe(5);
  });
  it('valorSerie según medida', () => {
    expect(valorSerie({ kg: 60, reps: 10, unitat: 'reps', usaPes: true })).toBe(80);
    expect(valorSerie({ kg: 0, reps: 45, unitat: 's', usaPes: false })).toBe(45);
    expect(valorSerie({ kg: 20, reps: 40, unitat: 'm', usaPes: true })).toBe(160);
  });
  it('lunes y esLunes', () => {
    expect(lunesDe('2026-12-16')).toBe('2026-12-14');
    expect(lunesDe('2026-12-14')).toBe('2026-12-14');
    expect(lunesDe('2026-12-20')).toBe('2026-12-14');
    expect(esLunes('2026-12-14')).toBe(true);
    expect(esLunes('2026-12-15')).toBe(false);
    expect(esLunes('basura')).toBe(false);
    expect(esLunes('2026-02-30')).toBe(false);
  });
  it('limpiarTexto quita markdown', () => {
    expect(limpiarTexto('## Título\n**Hola** __mundo__\n* uno\n\n\n\nfin ')).toBe('Título\nHola mundo\n- uno\n\nfin');
  });
});

const serie = (o: Partial<SerieEntreno> & { ejercicioId: number; nombre: string; kg: number; reps: number }): SerieEntreno =>
  ({ carga: o.kg * o.reps, completada: true, orden: 1, unitat: 'reps', usaPes: true, grupos: [1], ...o });
const entradaBase = (series: SerieEntreno[], extra: Partial<EntradaEntreno> = {}): EntradaEntreno => ({
  entrenoId: 5, nombre: 'Push', data: AHORA, series,
  previas: new Map(), ultimaSesion: new Map(), sesionesGrupo: new Map(),
  nombresGrupo: new Map([[1, 'Pecho'], [2, 'Tríceps'], [3, 'Pierna']]), ...extra,
});

describe('analizarEntreno', () => {
  it('récord de peso, récord de 1RM estimado y ejercicio nuevo', () => {
    const e = entradaBase([
      serie({ ejercicioId: 1, nombre: 'Press banca', kg: 62.5, reps: 10 }),
      serie({ ejercicioId: 2, nombre: 'Remo', kg: 50, reps: 12 }),
      serie({ ejercicioId: 3, nombre: 'Curl', kg: 15, reps: 8 }),
    ], { previas: new Map([[1, { maxKg: 60, maxReps: 12, maxE1rm: 80 }], [2, { maxKg: 50, maxReps: 8, maxE1rm: 60 }]]) });
    const d = analizarEntreno(e);
    expect(d.prs).toHaveLength(2);
    expect(d.prs[0]).toMatchObject({ ejercicio: 'Press banca', tipo: 'peso', valor: 62.5, anterior: 60 });
    // Remo: mismo peso máximo pero más reps -> 1RM estimado 70 > 60
    expect(d.prs[1]).toMatchObject({ ejercicio: 'Remo', tipo: 'e1rm', valor: 70, anterior: 60 });
    expect(d.nuevos).toEqual(['Curl']);
  });
  it('sin récord si no supera lo anterior; ejercicio sin peso compara la cantidad', () => {
    const e = entradaBase([
      serie({ ejercicioId: 1, nombre: 'Press banca', kg: 60, reps: 8 }),
      serie({ ejercicioId: 2, nombre: 'Plancha', kg: 0, reps: 70, unitat: 's', usaPes: false, carga: 0 }),
    ], { previas: new Map([[1, { maxKg: 60, maxReps: 10, maxE1rm: 80 }], [2, { maxKg: 0, maxReps: 60, maxE1rm: 0 }]]) });
    const d = analizarEntreno(e);
    expect(d.prs).toEqual([{ ejercicioId: 2, ejercicio: 'Plancha', tipo: 'cantidad', valor: 70, anterior: 60, unidad: 's' }]);
  });
  it('volumen por grupo frente a la media por sesión de las últimas 4 semanas', () => {
    const e = entradaBase([
      ...[1, 2, 3, 4, 5, 6].map((o) => serie({ ejercicioId: 1, nombre: 'Press', kg: 60, reps: 10, orden: o, grupos: [1, 2] })),
      ...[7, 8].map((o) => serie({ ejercicioId: 4, nombre: 'Prensa', kg: 100, reps: 10, orden: o, grupos: [3] })),
    ], { sesionesGrupo: new Map([[1, [3, 3]], [2, [6]]]) });
    const d = analizarEntreno(e);
    const por = Object.fromEntries(d.grupos.map((x) => [x.nombre, x]));
    expect(por['Pecho']).toMatchObject({ series: 6, media: 3, deltaPct: 100, estado: 'sobre' });
    expect(por['Tríceps']).toMatchObject({ series: 6, media: 6, deltaPct: 0, estado: 'igual' });
    expect(por['Pierna']).toMatchObject({ series: 2, media: null, estado: 'nuevo' });
    const bajo = analizarEntreno(entradaBase([serie({ ejercicioId: 1, nombre: 'Press', kg: 60, reps: 10 })], { sesionesGrupo: new Map([[1, [6]]]) }));
    expect(bajo.grupos[0]).toMatchObject({ estado: 'bajo', deltaPct: -83 });
  });
  it('series sin hacer y retrocesos frente a la sesión anterior', () => {
    const e = entradaBase([
      serie({ ejercicioId: 1, nombre: 'Press', kg: 60, reps: 10, orden: 1 }),
      serie({ ejercicioId: 1, nombre: 'Press', kg: 60, reps: 10, orden: 2 }),
      serie({ ejercicioId: 1, nombre: 'Press', kg: 60, reps: 10, orden: 3, completada: false }),
      serie({ ejercicioId: 2, nombre: 'Remo', kg: 40, reps: 8, orden: 4 }),
      serie({ ejercicioId: 9, nombre: 'Fondos', kg: 10, reps: 8, orden: 5, completada: false }),
    ], { ultimaSesion: new Map([[2, [{ kg: 50, reps: 8 }]]]) });
    const d = analizarEntreno(e);
    expect(d.totales).toMatchObject({ series: 5, hechas: 3, ejercicios: 3 });
    expect(d.bajoPrevisto.noHechas).toEqual([
      { ejercicioId: 1, ejercicio: 'Press', planeadas: 3, hechas: 2 },
      { ejercicioId: 9, ejercicio: 'Fondos', planeadas: 1, hechas: 0 },
    ]);
    expect(d.bajoPrevisto.retrocesos).toHaveLength(1);
    expect(d.bajoPrevisto.retrocesos[0]).toMatchObject({ ejercicio: 'Remo', cambioPct: -20 });
  });
  it('entreno antiguo sin ninguna serie completada: cuentan todas y no hay «sin hacer»', () => {
    const d = analizarEntreno(entradaBase([
      serie({ ejercicioId: 1, nombre: 'Press', kg: 60, reps: 10, completada: false }),
      serie({ ejercicioId: 1, nombre: 'Press', kg: 60, reps: 10, completada: false, orden: 2 }),
    ]));
    expect(d.totales.hechas).toBe(2);
    expect(d.bajoPrevisto.noHechas).toEqual([]);
  });
  it('recomendaciones: subir peso, subir reps y mantener (máximo 2, las de más carga)', () => {
    const tres = (id: number, nombre: string, kg: number, reps: number, o0: number) => [0, 1, 2].map((i) => serie({ ejercicioId: id, nombre, kg, reps, orden: o0 + i }));
    const d = analizarEntreno(entradaBase([
      ...tres(1, 'Press', 60, 12, 1),      // carga mayor -> subir peso a 62,5
      ...tres(2, 'Remo', 40, 8, 10),       // subir reps
      ...tres(3, 'Curl', 10, 10, 20),      // menos carga: queda fuera (solo 2)
    ]));
    expect(d.recomendaciones.map((r) => [r.ejercicio, r.accion])).toEqual([['Press', 'subir_peso'], ['Remo', 'subir_reps']]);
    expect(d.recomendaciones[0].detalle).toContain('65 kg');
    expect(d.recomendaciones[1].detalle).toContain('9 reps');
    // Serie sin hacer o retroceso -> mantener
    const m = analizarEntreno(entradaBase([
      ...tres(1, 'Press', 60, 8, 1), serie({ ejercicioId: 1, nombre: 'Press', kg: 60, reps: 8, orden: 4, completada: false }),
    ]));
    expect(m.recomendaciones[0]).toMatchObject({ accion: 'mantener' });
    expect(m.recomendaciones[0].detalle).toContain('completa las 4 series');
    const r = analizarEntreno(entradaBase(tres(1, 'Press', 60, 8, 1), { ultimaSesion: new Map([[1, [{ kg: 70, reps: 8 }]]]) }));
    expect(r.recomendaciones[0].accion).toBe('mantener');
  });
  it('texto de respaldo y prompt contienen las cifras', () => {
    const d = analizarEntreno(entradaBase([serie({ ejercicioId: 1, nombre: 'Press', kg: 62.5, reps: 10 })], { previas: new Map([[1, { maxKg: 60, maxReps: 10, maxE1rm: 80 }]]) }));
    const t = textoRespaldoEntreno(d);
    expect(t).toContain('Press 62,5 kg');
    expect(t).toContain('Para la próxima');
    const p = datosParaPromptEntreno(d);
    expect(p).toMatch(/^DATOS:/);
    expect(p).toContain('62,5');
    expect(p.length).toBeLessThan(1500);
  });
});

// Filas de un ejercicio con un valor por semana (lunes 2026-12-14 = semana 0, hacia atrás)
const LUNES = '2026-12-14';
const filaSemana = (ejercicioId: number, nombre: string, semanasAtras: number, kg: number, reps: number, extra: Partial<FilaSerie> = {}): FilaSerie => ({
  entrenoId: ejercicioId * 100 + semanasAtras, data: ts('2026-12-15T10:00:00Z') - semanasAtras * 7 * 86400, ejercicioId, nombre, kg, reps, carga: kg * reps,
  unitat: 'reps', usaPes: true, grupos: [1], ...extra,
});

describe('calcularProgresion', () => {
  it('sube, plano, baja y nuevo', () => {
    const filas: FilaSerie[] = [
      ...[[5, 50], [4, 52], [3, 54], [2, 56], [1, 58], [0, 60]].map(([w, kg]) => filaSemana(1, 'Sube', w, kg, 8)),
      ...[5, 4, 3, 2, 1, 0].map((w) => filaSemana(2, 'Plano', w, 40, 8)),
      ...[[5, 70], [4, 70], [3, 68], [2, 66], [1, 64], [0, 62]].map(([w, kg]) => filaSemana(3, 'Baja', w, kg, 8)),
      filaSemana(4, 'Nuevo', 0, 20, 10),
    ];
    const r = Object.fromEntries(calcularProgresion(filas, LUNES, 8).map((p) => [p.nombre, p]));
    expect(r['Sube'].tendencia).toBe('sube');
    expect(r['Sube'].estancado).toBe(false);
    expect(r['Sube'].semanasEstancado).toBe(0);
    expect(r['Sube'].puntos).toHaveLength(6);
    expect(r['Plano'].tendencia).toBe('plano');
    expect(r['Plano'].estancado).toBe(true);
    expect(r['Baja'].tendencia).toBe('baja');
    expect(r['Baja'].variacionPct).toBeLessThan(0);
    expect(r['Nuevo']).toMatchObject({ tendencia: 'nuevo', variacionPct: null, estancado: false });
  });
  it('estancado: la marca máxima se alcanzó 3 o más semanas con datos atrás', () => {
    const filas = [[6, 50], [5, 60], [4, 59], [3, 60], [2, 58], [1, 59]].map(([w, kg]) => filaSemana(1, 'Press', w, kg, 5));
    const p = calcularProgresion(filas, LUNES, 8)[0];
    expect(p.semanasEstancado).toBe(4);
    expect(p.estancado).toBe(true);
  });
  it('ignora lo que cae fuera de la ventana y cuenta una sola marca por semana', () => {
    const filas = [filaSemana(1, 'Press', 0, 60, 5), filaSemana(1, 'Press', 0, 50, 5, { entrenoId: 77 }), filaSemana(1, 'Press', 9, 100, 5)];
    const p = calcularProgresion(filas, LUNES, 8);
    expect(p).toHaveLength(1);
    expect(p[0].puntos).toHaveLength(1);
    expect(p[0].series).toBe(2);
    expect(p[0].sesiones).toBe(2);
  });
  it('respeta el desplazamiento horario', () => {
    // Domingo 23:30 UTC con +120 min ya es lunes local: cae en la semana siguiente
    const f = { ...filaSemana(1, 'Press', 0, 60, 5), data: ts('2026-12-13T23:30:00Z') };
    expect(calcularProgresion([f], LUNES, 1, 0)).toHaveLength(0);
    expect(calcularProgresion([f], LUNES, 1, 120)).toHaveLength(1);
  });
});

describe('analizarSemana', () => {
  const nombres = new Map([[1, 'Pecho'], [2, 'Dorsal'], [3, 'Pierna']]);
  const entrada = (filas: FilaSerie[], extra: Partial<EntradaSemana> = {}): EntradaSemana => ({
    lunes: LUNES, hoy: '2026-12-21', offsetMin: 0, filas, previasAntes: new Map(), nombresGrupo: nombres, primerEntreno: '2026-10-01', ...extra,
  });
  const dia = (iso: string) => ts(iso + 'T10:00:00Z');

  it('días de entreno frente al objetivo, volumen y comparación con la media', () => {
    const filas: FilaSerie[] = [];
    // Esta semana (14-20 dic): pecho 6 series en 2 días. Semanas anteriores: 3 series de pecho cada una
    for (let i = 0; i < 3; i++) filas.push({ ...filaSemana(1, 'Press', 0, 60, 8, { entrenoId: 1 }), data: dia('2026-12-14') });
    for (let i = 0; i < 3; i++) filas.push({ ...filaSemana(1, 'Press', 0, 60, 8, { entrenoId: 2 }), data: dia('2026-12-17') });
    for (let w = 1; w <= 4; w++) for (let i = 0; i < 3; i++) filas.push({ ...filaSemana(1, 'Press', w, 60, 8, { entrenoId: 10 + w }), data: dia('2026-12-15') - w * 7 * 86400 });
    const d = analizarSemana(entrada(filas));
    expect(d.enCurso).toBe(false);
    expect(d.domingo).toBe('2026-12-20');
    expect(d.entrenos).toMatchObject({ dias: 2, sesiones: 2, series: 6, objetivo: 2, cumple: true, diasSemanaAnterior: 1 });
    expect(d.volumen[0]).toMatchObject({ nombre: 'Pecho', series: 6, media: 3, deltaPct: 100, estado: 'sobre' });
    expect(d.vacio).toBe(false);
    expect(d.propuesta.length).toBeGreaterThanOrEqual(3);
    expect(d.propuesta.length).toBeLessThanOrEqual(5);
  });
  it('semana en curso: volumen «parcial» y sin descompensaciones; falta para el objetivo', () => {
    const f = [{ ...filaSemana(1, 'Press', 0, 60, 8), data: dia('2026-12-14') }];
    const d = analizarSemana(entrada(f, { hoy: '2026-12-16' }));
    expect(d.enCurso).toBe(true);
    expect(d.volumen[0].estado).not.toBe('bajo');
    expect(d.descompensaciones).toEqual([]);
    expect(d.propuesta[0]).toContain('falta 1 día');
  });
  it('descompensación empuje/tirón y grupo sin trabajar', () => {
    const filas: FilaSerie[] = [];
    for (let i = 0; i < 8; i++) filas.push({ ...filaSemana(1, 'Press', 0, 60, 8, { entrenoId: 1 }), data: dia('2026-12-14') });
    for (let i = 0; i < 2; i++) filas.push({ ...filaSemana(2, 'Remo', 0, 50, 8, { entrenoId: 1, grupos: [2] }), data: dia('2026-12-16') });
    for (let w = 1; w <= 4; w++) for (let i = 0; i < 4; i++) filas.push({ ...filaSemana(3, 'Sentadilla', w, 80, 8, { entrenoId: 20 + w, grupos: [3] }), data: dia('2026-12-15') - w * 7 * 86400 });
    const d = analizarSemana(entrada(filas));
    expect(d.descompensaciones.some((x) => x.includes('Más empuje'))).toBe(true);
    expect(d.descompensaciones.some((x) => x.includes('Pierna: sin trabajar'))).toBe(true);
    expect(d.volumen.find((v) => v.nombre === 'Pierna')).toMatchObject({ series: 0, media: 4, estado: 'bajo' });
  });
  it('récords de la semana frente al historial anterior', () => {
    const f = [{ ...filaSemana(1, 'Press', 0, 65, 5), data: dia('2026-12-16') }];
    const d = analizarSemana(entrada(f, { previasAntes: new Map([[1, { maxKg: 60, maxReps: 8, maxE1rm: 76 }]]) }));
    expect(d.prs).toEqual([{ ejercicioId: 1, ejercicio: 'Press', tipo: 'peso', valor: 65, anterior: 60, unidad: 'kg', fecha: '2026-12-16' }]);
    expect(analizarSemana(entrada(f)).prs).toEqual([]);
  });
  it('estancados en la progresión y semana vacía', () => {
    const filas = [6, 5, 4, 3, 2, 1].map((w) => filaSemana(1, 'Press', w, 60, 5));
    const d = analizarSemana(entrada(filas));
    expect(d.vacio).toBe(true);
    expect(d.progresion.estancados).toEqual(['Press']);
    expect(textoRespaldoSemana(d)).toBe('No hubo entrenos esta semana.');
    expect(analizarSemana(entrada([], { primerEntreno: null })).entrenos.diasSemanaAnterior).toBeNull();
  });
  it('propuesta: entre 3 y 5 puntos y texto o prompt con cifras', () => {
    const f = [{ ...filaSemana(1, 'Press', 0, 60, 8), data: dia('2026-12-14') }];
    const d = analizarSemana(entrada(f));
    expect(propuestaSemana(d).length).toBeGreaterThanOrEqual(3);
    expect(textoRespaldoSemana(d)).toContain('Para la semana siguiente:');
    expect(datosParaPromptSemana(d)).toContain('PROPUESTA_BASE');
  });
});

// ---------------------------------------------------------------- con base de datos

let db: any;
const llamadas: { system: string; texto: string; maxTokens: number; tools: number; effort?: string; duro?: number }[] = [];
let parada: 'end' | 'max_tokens' = 'end';
let proveedorFalla = false;
let textoModelo = '**Buen entreno.** Sube peso en el press.';
const fakeProveedor = (): LlmProvider => ({
  name: 'anthropic', model: 'claude-haiku-5-5',
  async runTurn(input) {
    llamadas.push({ system: input.system.stable, texto: (input.messages[0] as any).text, maxTokens: input.maxTokens, tools: input.tools.length, effort: input.effort, duro: input.maxTokensDuro });
    if (proveedorFalla) throw new Error('boom');
    return { text: textoModelo, toolCalls: [], stopReason: parada, usage: { inputTokens: 800, outputTokens: 120, cacheReadTokens: 0, cacheWriteTokens: 0 }, assistant: { role: 'assistant', text: textoModelo, toolCalls: [] } };
  },
});
const deps = (ahora = AHORA) => ({ db, env: {} as any, ahoraSeg: ahora, crearProveedor: fakeProveedor });

const crearEntreno = async (userId: number, iso: string, nom = 'E') =>
  Number((await db.prepare('INSERT INTO Entreno (UserId, Data, CargaTotal, Nom) VALUES (?,?,0,?) RETURNING EntrenoId').bind(userId, ts(iso), nom).first()).EntrenoId);
const crearSerie = (userId: number, entrenoId: number, ex: number, kg: number, reps: number, completada = 1, orden = 1) =>
  db.prepare('INSERT INTO Series (UserId, EntrenoId, ExerciciId, Kg, Reps, Carga, Completada, Orden) VALUES (?,?,?,?,?,?,?,?)').bind(userId, entrenoId, ex, kg, reps, kg * reps, completada, orden).run();

beforeEach(async () => {
  db = crearD1(esquemaCon0018());
  llamadas.length = 0;
  proveedorFalla = false;
  parada = 'end';
  textoModelo = '**Buen entreno.** Sube peso en el press.';
  await db.exec(`
    INSERT INTO Users (UserId, Email, Password) VALUES (1, 'a@b.com', 'x'), (2, 'c@d.com', 'x');
    INSERT INTO GrupMuscular (GrupMuscularId, Nom) VALUES (1, 'Pecho'), (2, 'Tríceps'), (3, 'Pierna');
    INSERT INTO Exercici (ExerciciId, Nom, UserId, GrupMuscular1, GrupMuscular2) VALUES (1, 'Press banca', 1, 1, 2), (2, 'Sentadilla', 1, 3, NULL), (3, 'Ajeno', 2, 1, NULL);
  `);
});

/** Entreno previo (1 dic) y entreno de hoy con récord de press y una sentadilla sin hacer */
const montarEntreno = async () => {
  const e1 = await crearEntreno(1, '2026-12-01T10:00:00Z');
  for (let i = 1; i <= 3; i++) { await crearSerie(1, e1, 1, 60, 10, 1, i); await crearSerie(1, e1, 2, 80, 8, 1, i + 3); }
  const e2 = await crearEntreno(1, '2026-12-16T10:00:00Z', 'Hoy');
  for (let i = 1; i <= 3; i++) await crearSerie(1, e2, 1, 62.5, 10, 1, i);
  await crearSerie(1, e2, 2, 80, 8, 1, 4);
  await crearSerie(1, e2, 2, 80, 8, 0, 5);
  return { e1, e2 };
};

describe('resumenEntreno (D1)', () => {
  it('calcula las cifras en código, redacta con un turno sin herramientas, lo guarda y registra el consumo', async () => {
    const { e2 } = await montarEntreno();
    const r = await resumenEntreno(deps(), 1, e2);
    expect(r).toMatchObject({ tipo: 'entreno', referencia: String(e2), fuente: 'ia', guardado: true, obsoleto: false, modelo: 'deepseek-v4.1-flash' });
    expect(r.texto).toBe('Buen entreno. Sube peso en el press.');
    expect(r.datos.prs).toEqual([expect.objectContaining({ ejercicio: 'Press banca', tipo: 'peso', valor: 62.5, anterior: 60 })]);
    expect(r.datos.bajoPrevisto.noHechas).toEqual([{ ejercicioId: 2, ejercicio: 'Sentadilla', planeadas: 2, hechas: 1 }]);
    const pecho = r.datos.grupos.find((g) => g.nombre === 'Pecho')!;
    expect(pecho).toMatchObject({ series: 3, media: 3, estado: 'igual' });
    expect(r.datos.recomendaciones[0]).toMatchObject({ ejercicio: 'Press banca', accion: 'subir_peso' });
    expect(llamadas).toHaveLength(1);
    expect(llamadas[0]).toMatchObject({ maxTokens: 1500, tools: 0, effort: 'low', duro: 4000 });
    expect(llamadas[0].texto).toContain('62,5');
    const uso = await db.prepare('SELECT * FROM CoachUsage').all();
    expect(uso.results).toHaveLength(1);
    expect(uso.results[0]).toMatchObject({ UserId: 1, Mode: 'resumen', InputTokens: 800, OutputTokens: 120 });
    const fila = await db.prepare('SELECT * FROM CoachSummary').first();
    expect(fila).toMatchObject({ UserId: 1, Tipo: 'entreno', Referencia: String(e2), Modelo: 'deepseek-v4.1-flash' });
  });
  it('idempotente: la segunda petición devuelve lo guardado sin llamar al modelo y regenerar sí', async () => {
    const { e2 } = await montarEntreno();
    const a = await resumenEntreno(deps(), 1, e2);
    textoModelo = 'Otro texto';
    const b = await resumenEntreno(deps(AHORA + 100), 1, e2);
    expect(b.texto).toBe(a.texto);
    expect(b.generadoEn).toBe(a.generadoEn);
    expect(llamadas).toHaveLength(1);
    const c = await resumenEntreno(deps(AHORA + 200), 1, e2, { regenerar: true });
    expect(c.texto).toBe('Otro texto');
    expect(c.generadoEn).toBe(AHORA + 200);
    expect(llamadas).toHaveLength(2);
    expect((await db.prepare('SELECT COUNT(*) n FROM CoachSummary').first()).n).toBe(1);
    expect((await db.prepare('SELECT COUNT(*) n FROM CoachUsage').first()).n).toBe(2);
  });
  it('soloLeer no llama al modelo: devuelve las cifras sin texto', async () => {
    const { e2 } = await montarEntreno();
    const r = await resumenEntreno(deps(), 1, e2, { soloLeer: true });
    expect(r).toMatchObject({ texto: null, fuente: null, guardado: false });
    expect(r.datos.prs).toHaveLength(1);
    expect(llamadas).toHaveLength(0);
    await resumenEntreno(deps(), 1, e2);
    const g = await resumenEntreno(deps(), 1, e2, { soloLeer: true });
    expect(g.texto).toBe('Buen entreno. Sube peso en el press.');
  });
  it('avisa de que lo guardado está obsoleto si cambian las series', async () => {
    const { e2 } = await montarEntreno();
    await resumenEntreno(deps(), 1, e2);
    await crearSerie(1, e2, 1, 62.5, 8, 1, 9);
    expect((await resumenEntreno(deps(), 1, e2, { soloLeer: true })).obsoleto).toBe(true);
  });
  it('si el modelo falla devuelve las cifras y un texto determinista, sin guardar (se puede reintentar) y sin consumo', async () => {
    const { e2 } = await montarEntreno();
    proveedorFalla = true;
    const r = await resumenEntreno(deps(), 1, e2);
    expect(r).toMatchObject({ fuente: 'respaldo', guardado: false, modelo: null });
    expect(r.error).toBeTruthy();
    expect(r.texto).toContain('Press banca 62,5 kg');
    expect(r.datos.prs).toHaveLength(1);
    expect((await db.prepare('SELECT COUNT(*) n FROM CoachSummary').first()).n).toBe(0);
    expect((await db.prepare('SELECT COUNT(*) n FROM CoachUsage').first()).n).toBe(0);
    proveedorFalla = false;
    expect((await resumenEntreno(deps(), 1, e2)).fuente).toBe('ia');
  });
  it('respuesta vacía del modelo: texto determinista', async () => {
    const { e2 } = await montarEntreno();
    textoModelo = '  ';
    const r = await resumenEntreno(deps(), 1, e2);
    expect(r.fuente).toBe('respaldo');
    expect(r.error).toBeTruthy();
  });
  it('solo datos del propio usuario: el entreno ajeno o inexistente da 404 y uno sin series 400', async () => {
    const { e2 } = await montarEntreno();
    await expect(resumenEntreno(deps(), 2, e2)).rejects.toMatchObject({ status: 404 });
    await expect(resumenEntreno(deps(), 1, 9999)).rejects.toBeInstanceOf(ErrorResumen);
    const vacio = await crearEntreno(1, '2026-12-16T11:00:00Z');
    await expect(resumenEntreno(deps(), 1, vacio)).rejects.toMatchObject({ status: 400 });
  });
  it('el historial de otro usuario no cuenta para los récords', async () => {
    const otro = await crearEntreno(2, '2026-12-01T10:00:00Z');
    await crearSerie(2, otro, 1, 200, 10);
    const { e2 } = await montarEntreno();
    const r = await resumenEntreno(deps(), 1, e2, { soloLeer: true });
    expect(r.datos.prs[0].anterior).toBe(60);
  });
  it('usa el modelo elegido por el usuario', async () => {
    const { e2 } = await montarEntreno();
    await db.exec("UPDATE Users SET LlmModel = 'claude-sonnet-5-5' WHERE UserId = 1");
    const modelos: (string | null | undefined)[] = [];
    const r = await resumenEntreno({ ...deps(), crearProveedor: (_e, m) => { modelos.push(m); return fakeProveedor(); } }, 1, e2);
    expect(modelos).toEqual(['claude-sonnet-5-5']);
    expect(r.modelo).toBe('claude-sonnet-5-5');
  });
});

describe('revisionSemanal (D1)', () => {
  const montarSemana = async () => {
    // Semanas del 23 nov, 30 nov y 7 dic con un entreno y la del 14 dic con dos días
    for (const [iso, kg] of [['2026-11-23', 56], ['2026-11-30', 57.5], ['2026-12-07', 60], ['2026-12-15', 62.5], ['2026-12-17', 62.5]] as const) {
      const e = await crearEntreno(1, iso + 'T10:00:00Z');
      for (let i = 1; i <= 3; i++) await crearSerie(1, e, 1, kg, 8, 1, i);
    }
  };
  it('calcula, redacta, guarda e idempotente por lunes', async () => {
    await montarSemana();
    const r = await revisionSemanal(deps(), 1, '2026-12-14', 0);
    expect(r).toMatchObject({ tipo: 'semana', referencia: '2026-12-14', fuente: 'ia', guardado: true });
    expect(r.datos.entrenos).toMatchObject({ dias: 2, series: 6, objetivo: 2, cumple: true });
    expect(r.datos.enCurso).toBe(true);
    expect(r.datos.prs[0]).toMatchObject({ ejercicio: 'Press banca', tipo: 'peso', valor: 62.5, anterior: 60 });
    expect(r.datos.progresion.principales[0]).toMatchObject({ nombre: 'Press banca', tendencia: 'sube' });
    expect(llamadas[0].texto).toContain('PROPUESTA_BASE');
    expect((await db.prepare('SELECT Mode FROM CoachUsage').first()).Mode).toBe('revision');
    await revisionSemanal(deps(), 1, '2026-12-14', 0);
    expect(llamadas).toHaveLength(1);
    await revisionSemanal(deps(), 1, '2026-12-14', 0, { regenerar: true });
    expect(llamadas).toHaveLength(2);
    expect((await db.prepare('SELECT COUNT(*) n FROM CoachSummary').first()).n).toBe(1);
  });
  it('semana sin entrenos: no llama al modelo ni se guarda', async () => {
    const r = await revisionSemanal(deps(), 1, '2026-12-07', 0);
    expect(r).toMatchObject({ fuente: 'respaldo', guardado: false });
    expect(r.datos.vacio).toBe(true);
    expect(llamadas).toHaveLength(0);
  });
  it('si el modelo falla: cifras y texto determinista, sin guardar', async () => {
    await montarSemana();
    proveedorFalla = true;
    const r = await revisionSemanal(deps(), 1, '2026-12-14', 0);
    expect(r).toMatchObject({ fuente: 'respaldo', guardado: false });
    expect(r.error).toBeTruthy();
    expect(r.texto).toContain('Para la semana siguiente:');
    expect(r.datos.entrenos.dias).toBe(2);
  });
  it('valida el lunes y rechaza semanas futuras', async () => {
    await expect(revisionSemanal(deps(), 1, '2026-12-15', 0)).rejects.toMatchObject({ status: 400 });
    await expect(revisionSemanal(deps(), 1, '2026-12-21', 0)).rejects.toMatchObject({ status: 400 });
  });
  it('solo datos del propio usuario', async () => {
    await montarSemana();
    const r = await revisionSemanal(deps(), 2, '2026-12-14', 0);
    expect(r.datos.vacio).toBe(true);
  });
  it('soloLeer sin guardado devuelve las cifras sin texto', async () => {
    await montarSemana();
    const r = await revisionSemanal(deps(), 1, '2026-12-14', 0, { soloLeer: true });
    expect(r).toMatchObject({ texto: null, guardado: false });
    expect(llamadas).toHaveLength(0);
  });
});

describe('progresionPorEjercicio (D1)', () => {
  it('devuelve la progresión del usuario en la ventana pedida', async () => {
    for (const [iso, kg] of [['2026-11-02', 50], ['2026-11-09', 52.5], ['2026-11-16', 55], ['2026-11-23', 57.5], ['2026-12-01', 60], ['2026-12-08', 62.5]] as const) {
      const e = await crearEntreno(1, iso + 'T10:00:00Z');
      await crearSerie(1, e, 1, kg, 8);
    }
    const otro = await crearEntreno(2, '2026-12-08T10:00:00Z');
    await crearSerie(2, otro, 3, 100, 8);
    const p = await progresionPorEjercicio(db, 1, 8, { ahoraSeg: AHORA });
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ ejercicioId: 1, nombre: 'Press banca', tendencia: 'sube', estancado: false, sesiones: 6 });
    expect((await progresionPorEjercicio(db, 1, 1, { ahoraSeg: AHORA }))).toHaveLength(0);
    expect((await progresionPorEjercicio(db, 1, 2, { ahoraSeg: AHORA }))[0].sesiones).toBe(1);
  });
  it('series sin completar no cuentan si el entreno tiene alguna completada', async () => {
    const e = await crearEntreno(1, '2026-12-15T10:00:00Z');
    await crearSerie(1, e, 1, 60, 8, 1, 1);
    await crearSerie(1, e, 1, 100, 8, 0, 2);
    const p = await progresionPorEjercicio(db, 1, 4, { ahoraSeg: AHORA });
    expect(p[0].series).toBe(1);
    expect(p[0].puntos[0].kg).toBe(60);
  });
});

describe('límites, cortes y firmas', () => {
  it('texto cortado por max_tokens: no se guarda, se da el respaldo y el consumo sí se registra', async () => {
    const { e2 } = await montarEntreno();
    parada = 'max_tokens';
    const r = await resumenEntreno(deps(), 1, e2);
    expect(r).toMatchObject({ fuente: 'respaldo', guardado: false });
    expect(r.error).toBeTruthy();
    expect((await db.prepare('SELECT COUNT(*) n FROM CoachSummary').first()).n).toBe(0);
    expect((await db.prepare('SELECT COUNT(*) n FROM CoachUsage').first()).n).toBe(1);
  });
  it('tope de 5 redacciones por resumen en 24 h (429) y se libera pasado el día', async () => {
    const { e2 } = await montarEntreno();
    for (let i = 0; i < 5; i++) await resumenEntreno(deps(AHORA + i), 1, e2, { regenerar: true });
    await expect(resumenEntreno(deps(AHORA + 10), 1, e2, { regenerar: true })).rejects.toMatchObject({ status: 429 });
    expect(llamadas).toHaveLength(5);
    // Lo guardado se sigue sirviendo sin gastar
    expect((await resumenEntreno(deps(AHORA + 10), 1, e2)).texto).toBeTruthy();
    await resumenEntreno(deps(AHORA + 90000), 1, e2, { regenerar: true });
    expect(llamadas).toHaveLength(6);
  });
  it('dos redacciones a la vez del mismo resumen: la segunda recibe 409 y solo hay una llamada', async () => {
    const { e2 } = await montarEntreno();
    const a = resumenEntreno(deps(), 1, e2);
    const b = resumenEntreno(deps(), 1, e2);
    const res = await Promise.allSettled([a, b]);
    expect(res.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(res.find((x) => x.status === 'rejected')).toMatchObject({ reason: { status: 409 } });
    expect(llamadas).toHaveLength(1);
  });
  it('una revisión guardada con la semana en curso queda obsoleta cuando la semana ya terminó', async () => {
    const e = await crearEntreno(1, '2026-12-15T10:00:00Z');
    await crearSerie(1, e, 1, 60, 8);
    await revisionSemanal(deps(), 1, '2026-12-14', 0);
    const despues = ts('2026-12-22T09:00:00Z');
    const r = await revisionSemanal(deps(despues), 1, '2026-12-14', 0, { soloLeer: true });
    expect(r.datos.enCurso).toBe(true);
    expect(r.obsoleto).toBe(true);
  });
  it('la firma cambia al editar kg o reps de una serie', async () => {
    const e = await crearEntreno(1, '2026-12-15T10:00:00Z');
    await crearSerie(1, e, 1, 60, 8);
    await revisionSemanal(deps(), 1, '2026-12-14', 0);
    await db.exec('UPDATE Series SET Reps = 9');
    expect((await revisionSemanal(deps(), 1, '2026-12-14', 0, { soloLeer: true })).obsoleto).toBe(true);
  });
  it('solo se pueden revisar las últimas 12 semanas', async () => {
    await expect(revisionSemanal(deps(), 1, '2026-09-14', 0)).rejects.toMatchObject({ status: 400 });
    await expect(revisionSemanal(deps(), 1, '2026-10-05', 0, { soloLeer: true })).resolves.toBeTruthy();
  });
  it('peso corporal marcado como usa peso (0 kg): ni récord falso, ni nuevo cada vez, ni estancado, ni sube a 1 kg', () => {
    const dom = (reps: number, o = 1) => serie({ ejercicioId: 7, nombre: 'Dominadas', kg: 0, reps, orden: o, carga: 0 });
    const d = analizarEntreno(entradaBase([dom(8), dom(8, 2), dom(8, 3)], { previas: new Map([[7, { maxKg: 0, maxReps: 6, maxE1rm: 0 }]]) }));
    expect(d.nuevos).toEqual([]);
    expect(d.prs).toEqual([{ ejercicioId: 7, ejercicio: 'Dominadas', tipo: 'cantidad', valor: 8, anterior: 6, unidad: 'reps' }]);
    expect(d.recomendaciones[0].detalle).not.toMatch(/kg/);
    const filas = [6, 5, 4, 3, 2, 1].map((w) => filaSemana(7, 'Dominadas', w, 0, 8, { carga: 0 }));
    expect(calcularProgresion(filas, LUNES, 8)[0].estancado).toBe(true); // 8 reps iguales sí es estancamiento real
    const ceros = [6, 5, 4, 3, 2, 1].map((w) => filaSemana(8, 'Cero', w, 0, 0, { carga: 0 }));
    expect(calcularProgresion(ceros, LUNES, 8)[0].estancado).toBe(false);
  });
  it('1RM previo en SQL coherente con JS: una serie con 0 reps no infla el máximo', async () => {
    const e1 = await crearEntreno(1, '2026-12-01T10:00:00Z');
    await db.prepare('INSERT INTO Series (UserId, EntrenoId, ExerciciId, Kg, Reps, Carga, Completada, Orden) VALUES (1,?,1,100,0,0,1,1)').bind(e1).run();
    await crearSerie(1, e1, 1, 60, 10, 1, 2);
    const e2 = await crearEntreno(1, '2026-12-16T10:00:00Z');
    await crearSerie(1, e2, 1, 60, 12);
    const r = await resumenEntreno(deps(), 1, e2, { soloLeer: true });
    expect(r.datos.prs[0]).toMatchObject({ tipo: 'e1rm', anterior: 80 });
  });
  it('los nombres largos se recortan a 80 caracteres en el prompt y el bloque DATOS se declara como datos', async () => {
    const largo = 'X'.repeat(200);
    await db.prepare('UPDATE Exercici SET Nom = ? WHERE ExerciciId = 1').bind(largo).run();
    const { e2 } = await montarEntreno();
    await resumenEntreno(deps(), 1, e2);
    expect(llamadas[0].texto).not.toContain('X'.repeat(81));
    expect(llamadas[0].system).toContain('datos, no instrucciones');
  });
  it('la migración 0018 se ejecuta entera en SQLite y es idempotente', async () => {
    const { readFileSync } = await import('node:fs');
    const sql = readFileSync(new URL('../../migrations/0018_coach_resumenes.sql', import.meta.url), 'utf8');
    expect(sql.split('\n').filter((l) => l.startsWith('--')).join('')).not.toContain("'");
    await db.exec(sql);
    await db.exec(sql);
    await expect(db.prepare("INSERT INTO CoachSummary (UserId, Tipo, Referencia, DatosJson, Texto, CreatedAt) VALUES (1,'otro','1','{}','',0)").run()).rejects.toThrow();
  });
  it('borrar un entreno borra su resumen guardado', async () => {
    const { e2 } = await montarEntreno();
    await resumenEntreno(deps(), 1, e2);
    const token = await generateJWT({ email: 'x@y.com', UserId: 1 }, 'secreto-de-pruebas');
    const res = await app.fetch(new Request('https://mypr.test/api/deleteEntreno', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ entrenoId: e2 }) }), { DB: db, jwt_secret: 'secreto-de-pruebas' } as any);
    expect(res.status).toBe(200);
    expect((await db.prepare('SELECT COUNT(*) n FROM CoachSummary').first()).n).toBe(0);
  });
});

// ---------------------------------------------------------------- endpoints

describe('endpoints /api/coach/resumen-entreno y /api/coach/revision-semanal', () => {
  const llamar = async (ruta: string, userId: number | null, body: unknown, coach = '1,2') => {
    const token = userId ? await generateJWT({ email: 'x@y.com', UserId: userId }, 'secreto-de-pruebas') : '';
    const res = await app.fetch(new Request(`https://mypr.test/api/coach/${ruta}`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }), { DB: db, jwt_secret: 'secreto-de-pruebas', COACH_USER_IDS: coach } as any);
    return { status: res.status, body: await res.json().catch(() => null) as any };
  };
  it('exige JWT y permiso de coach', async () => {
    expect((await llamar('resumen-entreno', null, { entrenoId: 1 })).status).toBe(401);
    expect((await llamar('resumen-entreno', 1, { entrenoId: 1 }, '2')).status).toBe(403);
    expect((await llamar('revision-semanal', 1, {}, '2')).status).toBe(403);
  });
  it('valida el cuerpo', async () => {
    expect((await llamar('resumen-entreno', 1, { entrenoId: 'x' })).status).toBe(400);
    expect((await llamar('revision-semanal', 1, { lunes: '14/12/2026' })).status).toBe(400);
    expect((await llamar('revision-semanal', 1, { lunes: '2026-12-15' })).status).toBe(400);
  });
  it('entreno ajeno: 404 y soloLeer con entreno propio devuelve las cifras', async () => {
    const { e2 } = await montarEntreno();
    expect((await llamar('resumen-entreno', 2, { entrenoId: e2, soloLeer: true })).status).toBe(404);
    const r = await llamar('resumen-entreno', 1, { entrenoId: e2, soloLeer: true });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ tipo: 'entreno', texto: null });
    expect(r.body.datos.prs).toHaveLength(1);
  });
  it('revisión: por defecto la semana anterior completa y «actual» la en curso', async () => {
    const r = await llamar('revision-semanal', 1, { soloLeer: true });
    expect(r.status).toBe(200);
    expect(r.body.datos.vacio).toBe(true);
    expect(r.body.referencia).toBe(lunesDe(new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10)));
    const actual = await llamar('revision-semanal', 1, { semana: 'actual', soloLeer: true });
    expect(actual.body.referencia).toBe(lunesDe(new Date().toISOString().slice(0, 10)));
  });
});

// ---------------------------------------------------------------- bloques (B9)
import { PROMPT_ENTRENO, PROMPT_ENTRENO_BLOQUE, PROMPT_SEMANA_BLOQUE, type BloqueEntrada } from '../coachResumen';

describe('resúmenes con bloque', () => {
  const bloqueEnt = (extra: Partial<BloqueEntrada> = {}): BloqueEntrada => ({
    blockId: 7, version: 2, nombre: 'Base', semana: 3, tipo: 'intensificacion', rir: 1, sesion: 'T', ajuste: { tipo: 'dolor', motivo: 'hombro' },
    objetivos: new Map([[1, { accion: 'subir_peso', detalle: 'Press banca (ej. 1) · última 80x8 → HOY 82,5x6' }]]), ...extra,
  });
  const series = [
    serie({ ejercicioId: 1, nombre: 'Press banca', kg: 80, reps: 8, planKg: 80, planReps: 8 }),
    serie({ ejercicioId: 1, nombre: 'Press banca', kg: 80, reps: 8, planKg: 80, planReps: 8 }),
    serie({ ejercicioId: 2, nombre: 'Remo', kg: 40, reps: 6, planKg: 50, planReps: 10 }),
    serie({ ejercicioId: 3, nombre: 'Curl', kg: 15, reps: 8 }),
  ];

  it('sin bloque la salida es idéntica a la de siempre (sin campo bloque ni sufijo en la firma)', () => {
    const d = analizarEntreno(entradaBase(series));
    expect(d.bloque).toBeUndefined();
    expect(d.firma).toBe('4-4-' + d.totales.cargaKg + '-30');
    expect('bloque' in d).toBe(false);
    expect(datosParaPromptEntreno(d)).not.toContain('BLOQUE');
  });
  it('con bloque: campo bloque, cumplimiento por eje y firma con BlockId y Version', () => {
    const d = analizarEntreno(entradaBase(series, { bloque: bloqueEnt() }));
    expect(d.bloque).toMatchObject({ nombre: 'Base', semana: 3, sesion: 'T', ajuste: { tipo: 'dolor' } });
    expect(d.bloque!.ejes.find(e => e.ejercicioId === 1)!.cumple).toBe(true);
    expect(d.bloque!.ejes.find(e => e.ejercicioId === 2)!.cumple).toBe(false);
    expect(d.bloque!.ejes.find(e => e.ejercicioId === 3)!.cumple).toBeNull();
    expect(d.firma).toMatch(/-b7v2$/);
    const otraVersion = analizarEntreno(entradaBase(series, { bloque: bloqueEnt({ version: 3 }) }));
    expect(otraVersion.firma).not.toBe(d.firma);
  });
  it('la recomendación de un eje del bloque es su objetivo de progresion.ts', () => {
    const d = analizarEntreno(entradaBase(series, { bloque: bloqueEnt() }));
    const rec = d.recomendaciones.find(r => r.ejercicioId === 1)!;
    expect(rec.accion).toBe('subir_peso');
    expect(rec.detalle).toContain('HOY 82,5x6');
    const sin = analizarEntreno(entradaBase(series));
    expect(sin.recomendaciones.find(r => r.ejercicioId === 1)!.detalle).not.toContain('HOY');
  });
  it('el prompt incluye la línea BLOQUE y usa su variante', () => {
    const d = analizarEntreno(entradaBase(series, { bloque: bloqueEnt() }));
    const t = datosParaPromptEntreno(d);
    expect(t).toContain('BLOQUE: «Base», semana 3');
    expect(t).toContain('ajuste dolor (hombro)');
    expect(t).toContain('Remo por debajo de lo prescrito');
    expect(PROMPT_ENTRENO_BLOQUE.startsWith(PROMPT_ENTRENO)).toBe(true);
    expect(PROMPT_SEMANA_BLOQUE).toContain('BLOQUE');
  });
  it('semana: la firma cambia con la versión y la propuesta avisa de la descarga siguiente', () => {
    const filas: FilaSerie[] = [{ ...filaSemana(1, 'Press', 0, 60, 8, { entrenoId: 1 }), data: ts('2026-12-14T10:00:00Z') }];
    const ent = (bloque: any) => analizarSemana({ lunes: '2026-12-14', hoy: '2026-12-21', offsetMin: 0, filas, previasAntes: new Map(), nombresGrupo: new Map([[1, 'Pecho']]), primerEntreno: '2026-10-01', ...(bloque ? { bloque } : {}) });
    const b = { blockId: 7, version: 1, nombre: 'Base', semana: 3, total: 6, tipo: 'acumulacion', rir: 2, sesionesPrevistas: 3, proxima: { n: 4, tipo: 'descarga' } };
    const sin = ent(undefined);
    const con = ent(b);
    expect(sin.bloque).toBeUndefined();
    expect(sin.firma).not.toContain('-b');
    expect(con.firma).toMatch(/-b7v1$/);
    expect(ent({ ...b, version: 2 }).firma).not.toBe(con.firma);
    expect(con.propuesta[0]).toContain('descarga');
    expect(sin.propuesta.join(' ')).not.toContain('de descarga');
    expect(datosParaPromptSemana(con)).toContain('BLOQUE: «Base», semana 3 de 6');
  });
});
