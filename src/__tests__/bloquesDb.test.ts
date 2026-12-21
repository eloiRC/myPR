import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { crearBd, propuestaValida, sentenciasMigracion, HOY, AHORA } from './helpers/bloques';
import { esquemaCon0019, esquemaCon0020, esquemaCon0021 } from './helpers/esquema';
import { crearD1 } from './helpers/d1Fake';
import {
  cargarBloque, crearPropuesta, confirmarPropuesta, descartarPropuesta, leerPropuesta, leerBloqueActivo, marcarSesion, historialCambios,
  cargarDatosEstado, CADUCIDAD_PROPUESTA_S, type NuevaPropuesta,
} from '../bloques/db';
import { cargarContextoBloque } from '../bloques/contexto';
import { MAX_PROPUESTAS_DIA } from '../bloques/plan';

let db: any;
beforeEach(() => { db = crearBd(); });

const nueva = async (extra: Partial<NuevaPropuesta> = {}, userId = 1) => {
  const prop = await propuestaValida(db, {}, userId);
  const r = await crearPropuesta(db, { userId, blockId: null, tipo: 'crear', baseVersion: null, propuesta: prop, resumen: 'Resumen', motivo: 'm', avisos: [], jobId: 'job-1', nowSec: AHORA, ...extra });
  if (!r.ok) throw new Error(r.error);
  return r.proposalId;
};
const activar = async (userId = 1) => {
  const id = await nueva({ userId }, userId);
  const r = await confirmarPropuesta(db, { userId, proposalId: id, via: 'boton', nowSec: AHORA });
  if (!r.ok) throw new Error(r.error);
  return id;
};

describe('migraciones 0020, 0021 y 0022', () => {
  it('0020 es idempotente (aplicada dos veces)', () => {
    const d = crearD1([...esquemaCon0019(), ...sentenciasMigracion('0020_bloques.sql'), ...sentenciasMigracion('0020_bloques.sql')]);
    expect(d._db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name IN ('TrainingBlock','BlockProposal')").get().n).toBe(2);
  });
  it('0021 añade las columnas y no rompe filas anteriores', () => {
    const d = crearD1(esquemaCon0020());
    d._db.exec("INSERT INTO Entreno (UserId, Data) VALUES (1, 1); INSERT INTO Series (UserId, EntrenoId, ExerciciId, Kg, Reps) VALUES (1, 1, 1, 50, 5)");
    for (const s of sentenciasMigracion('0021_entreno_bloque.sql')) d._db.exec(s);
    const e = d._db.prepare('SELECT BlockId, BlockSemana, BlockSesion, BlockAjuste FROM Entreno').get();
    const s = d._db.prepare('SELECT PlanKg, PlanReps FROM Series').get();
    expect(Object.values(e)).toEqual([null, null, null, null]);
    expect(Object.values(s)).toEqual([null, null]);
  });
  it('0022 añade Users.LlmModelPlan (NULL = automático) sin tocar las filas existentes, y no se puede aplicar dos veces', () => {
    const d = crearD1(esquemaCon0021());
    d._db.exec("INSERT INTO Users (UserId, Email, Password, LlmModel) VALUES (13, 'a@b.com', 'x', 'claude-haiku-5-5')");
    const sentencias = sentenciasMigracion('0022_users_llm_model_plan.sql');
    expect(sentencias).toHaveLength(1);
    for (const s of sentencias) d._db.exec(s);
    expect(d._db.prepare('SELECT LlmModel, LlmModelPlan FROM Users WHERE UserId = 13').get()).toEqual({ LlmModel: 'claude-haiku-5-5', LlmModelPlan: null });
    expect(() => d._db.exec(sentencias[0])).toThrow(/duplicate column/i);
  });
  it('los comentarios de las migraciones no llevan punto y coma ni apóstrofos', () => {
    for (const f of ['0020_bloques.sql', '0021_entreno_bloque.sql', '0022_users_llm_model_plan.sql']) {
      const lineas = readFileSync(new URL(`../../migrations/${f}`, import.meta.url), 'utf8').split('\n');
      for (const l of lineas) {
        const i = l.indexOf('--');
        if (i >= 0) { expect(l.slice(i)).not.toContain(';'); expect(l.slice(i)).not.toContain("'"); }
      }
    }
  });
  it('un solo bloque activo por usuario (índice único parcial)', async () => {
    await activar();
    expect(() => db._db.exec(`INSERT INTO TrainingBlock (UserId, Estado, Nombre, Objetivo, FechaInicio, FechaFin, DiasSemana, PlanJson, CreatedAt, UpdatedAt) VALUES (1,'activo','x','mixto','2027-01-04','2027-01-31',2,'{}',1,1)`)).toThrow();
    // otro usuario sí puede
    db._db.exec(`INSERT INTO TrainingBlock (UserId, Estado, Nombre, Objetivo, FechaInicio, FechaFin, DiasSemana, PlanJson, CreatedAt, UpdatedAt) VALUES (2,'activo','x','mixto','2027-01-04','2027-01-31',2,'{}',1,1)`);
  });
});

describe('propuestas', () => {
  it('una nueva supera a la pendiente anterior', async () => {
    const a = await nueva();
    const b = await nueva({ jobId: 'job-2' });
    expect((await leerPropuesta(db, 1, a))!.estado).toBe('superada');
    expect((await leerPropuesta(db, 1, b))!.estado).toBe('pendiente');
  });
  it('tope diario', async () => {
    for (let i = 0; i < MAX_PROPUESTAS_DIA; i++) await nueva();
    const prop = await propuestaValida(db);
    const r = await crearPropuesta(db, { userId: 1, blockId: null, tipo: 'crear', baseVersion: null, propuesta: prop, resumen: 'r', motivo: null, avisos: [], jobId: null, nowSec: AHORA });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('máximo');
    // 24 h después vuelve a permitir
    const luego = await crearPropuesta(db, { userId: 1, blockId: null, tipo: 'crear', baseVersion: null, propuesta: prop, resumen: 'r', motivo: null, avisos: [], jobId: null, nowSec: AHORA + 90000 });
    expect(luego.ok).toBe(true);
  });
  it('confirmar con el botón activa el bloque y es idempotente', async () => {
    const id = await nueva();
    const r = await confirmarPropuesta(db, { userId: 1, proposalId: id, via: 'boton', nowSec: AHORA });
    expect(r).toMatchObject({ ok: true, aplicada: true, yaAplicada: false, tipo: 'crear' });
    const b = await leerBloqueActivo(db, 1);
    expect(b?.nombre).toBe('Base');
    expect(b?.version).toBe(1);
    expect(b?.plan.semanas).toHaveLength(4);
    const otra = await confirmarPropuesta(db, { userId: 1, proposalId: id, via: 'boton', nowSec: AHORA });
    expect(otra).toMatchObject({ ok: true, yaAplicada: true });
    expect(db._db.prepare('SELECT COUNT(*) AS n FROM TrainingBlock').get().n).toBe(1);
  });
  it('la confirmación desde el chat se rechaza en el mismo job que creó la propuesta', async () => {
    const id = await nueva({ jobId: 'job-9' });
    const r = await confirmarPropuesta(db, { userId: 1, proposalId: id, via: { jobId: 'job-9' }, nowSec: AHORA });
    expect(r.ok).toBe(false);
    if (!r.ok) { expect(r.status).toBe(409); expect(r.error).toContain('se creó en esta misma respuesta'); }
    expect((await leerPropuesta(db, 1, id))!.estado).toBe('pendiente');
    const ok = await confirmarPropuesta(db, { userId: 1, proposalId: id, via: { jobId: 'job-10' }, nowSec: AHORA });
    expect(ok.ok).toBe(true);
  });
  it('un usuario no puede confirmar ni descartar propuestas de otro', async () => {
    const id = await nueva();
    expect(await confirmarPropuesta(db, { userId: 2, proposalId: id, via: 'boton', nowSec: AHORA })).toMatchObject({ ok: false, status: 404 });
    expect(await descartarPropuesta(db, { userId: 2, proposalId: id, nowSec: AHORA })).toMatchObject({ ok: false, status: 404 });
    expect(await leerBloqueActivo(db, 2)).toBeNull();
    expect((await leerPropuesta(db, 1, id))!.estado).toBe('pendiente');
  });
  it('caduca a los 7 días y no se puede aplicar', async () => {
    const id = await nueva();
    const r = await confirmarPropuesta(db, { userId: 1, proposalId: id, via: 'boton', nowSec: AHORA + CADUCIDAD_PROPUESTA_S + 10 });
    expect(r).toMatchObject({ ok: false, status: 409 });
    expect((await leerPropuesta(db, 1, id))!.estado).toBe('caducada');
  });
  it('descartar es idempotente y una descartada no se aplica', async () => {
    const id = await nueva();
    expect(await descartarPropuesta(db, { userId: 1, proposalId: id, nowSec: AHORA })).toMatchObject({ ok: true, descartada: true });
    expect(await descartarPropuesta(db, { userId: 1, proposalId: id, nowSec: AHORA })).toMatchObject({ ok: true, estado: 'descartada' });
    expect(await confirmarPropuesta(db, { userId: 1, proposalId: id, via: 'boton', nowSec: AHORA })).toMatchObject({ ok: false, status: 409 });
  });
  it('un bloque nuevo sustituye al activo y recorta su fin', async () => {
    await activar();
    const prop = await propuestaValida(db, { fechaInicio: '2027-01-18', nombre: 'Segundo' });
    const id = await nueva({ propuesta: prop, jobId: 'x' });
    expect((await confirmarPropuesta(db, { userId: 1, proposalId: id, via: 'boton', nowSec: AHORA })).ok).toBe(true);
    const filas = db._db.prepare('SELECT Nombre, Estado, MotivoCierre, FechaFin FROM TrainingBlock ORDER BY BlockId').all();
    expect(filas[0]).toMatchObject({ Nombre: 'Base', Estado: 'completado', MotivoCierre: 'sustituido', FechaFin: '2027-01-17' });
    expect(filas[1]).toMatchObject({ Nombre: 'Segundo', Estado: 'activo' });
  });
  it('cambiar: BaseVersion obsoleta se rechaza y la correcta sube la versión', async () => {
    await activar();
    const b = (await leerBloqueActivo(db, 1))!;
    const plan = { ...b.plan, diasSemana: 3 };
    const meta = { nombre: b.nombre, objetivo: b.objetivo, fechaInicio: b.fechaInicio, fechaFin: b.fechaFin, diasSemana: 3, fechaCompeticion: null, categoriaCompeticion: null };
    const viejo = await nueva({ blockId: b.blockId, tipo: 'cambiar', baseVersion: 0, propuesta: { meta, plan } });
    const r = await confirmarPropuesta(db, { userId: 1, proposalId: viejo, via: 'boton', nowSec: AHORA });
    expect(r).toMatchObject({ ok: false, status: 409 });
    if (!r.ok) expect(r.error).toBe('El bloque cambió desde la propuesta; vuelve a proponer el cambio.');
    const bueno = await nueva({ blockId: b.blockId, tipo: 'cambiar', baseVersion: 1, propuesta: { meta, plan } });
    expect((await confirmarPropuesta(db, { userId: 1, proposalId: bueno, via: 'boton', nowSec: AHORA })).ok).toBe(true);
    const n = (await leerBloqueActivo(db, 1))!;
    expect(n.version).toBe(2);
    expect(n.diasSemana).toBe(3);
    expect((await historialCambios(db, 1, n.blockId)).length).toBeGreaterThanOrEqual(1);
  });
  it('un bloque nuevo el mismo lunes que el anterior no deja FechaFin < FechaInicio', async () => {
    await activar();
    const id = await nueva({ propuesta: await propuestaValida(db, { nombre: 'Mismo lunes' }), jobId: 'y' });
    await confirmarPropuesta(db, { userId: 1, proposalId: id, via: 'boton', nowSec: AHORA });
    const f = db._db.prepare('SELECT FechaInicio, FechaFin FROM TrainingBlock ORDER BY BlockId').all();
    expect(f[0].FechaFin >= f[0].FechaInicio).toBe(true);
  });
  it('cambiar: si el bloque ya no está en la versión esperada, la propuesta no queda aplicada (409)', async () => {
    await activar();
    const b = (await leerBloqueActivo(db, 1))!;
    const meta = { nombre: b.nombre, objetivo: b.objetivo, fechaInicio: b.fechaInicio, fechaFin: b.fechaFin, diasSemana: 3, fechaCompeticion: null, categoriaCompeticion: null };
    const id = await nueva({ blockId: b.blockId, tipo: 'cambiar', baseVersion: 1, propuesta: { meta, plan: { ...b.plan, diasSemana: 3 } } });
    // El bloque se cierra justo después de la lectura de la propuesta
    const real = db.prepare.bind(db);
    let cerrado = false;
    const carrera = { ...db, prepare: (q: string) => { if (!cerrado && /^SELECT \* FROM TrainingBlock WHERE UserId = \? AND BlockId/.test(q)) { cerrado = true; db._db.exec("UPDATE TrainingBlock SET Estado = 'completado'"); const st = real(q); return st; } return real(q); }, batch: db.batch.bind(db) };
    const r = await confirmarPropuesta(carrera, { userId: 1, proposalId: id, via: 'boton', nowSec: AHORA });
    expect(r.ok).toBe(false);
    expect((await leerPropuesta(db, 1, id))!.estado).toBe('pendiente');
  });
  it('cerrar completa el bloque', async () => {
    await activar();
    const b = (await leerBloqueActivo(db, 1))!;
    const id = await nueva({ blockId: b.blockId, tipo: 'cerrar', baseVersion: 1, propuesta: null });
    expect((await confirmarPropuesta(db, { userId: 1, proposalId: id, via: 'boton', nowSec: AHORA })).ok).toBe(true);
    expect(await leerBloqueActivo(db, 1)).toBeNull();
    expect(db._db.prepare('SELECT Estado, MotivoCierre FROM TrainingBlock').get()).toMatchObject({ Estado: 'completado', MotivoCierre: 'cerrado' });
  });
});

describe('cargarBloque sin escrituras innecesarias (M4)', () => {
  it('sin bloque ni propuesta no hace ningún UPDATE', async () => {
    const sqls: string[] = [];
    const espia = { ...db, prepare: (q: string) => { sqls.push(q); return db.prepare(q); } };
    await cargarBloque(espia, 1, HOY, AHORA);
    expect(sqls.filter(q => /^\s*(update|insert|delete)/i.test(q))).toEqual([]);
  });
});

describe('cargarBloque', () => {
  it('cierra el bloque 14 días después de su fin y caduca propuestas viejas', async () => {
    await activar();
    const vivo = await cargarBloque(db, 1, '2027-02-10', AHORA);
    expect(vivo.bloque).not.toBeNull();
    const tarde = await cargarBloque(db, 1, '2027-02-20', AHORA);
    expect(tarde.bloque).toBeNull();
    expect(db._db.prepare('SELECT Estado, MotivoCierre FROM TrainingBlock').get()).toMatchObject({ Estado: 'completado', MotivoCierre: 'terminado' });
    const p = await nueva();
    await cargarBloque(db, 1, HOY, AHORA + CADUCIDAD_PROPUESTA_S + 100);
    expect((await leerPropuesta(db, 1, p))!.estado).toBe('caducada');
  });
  it('sin migración 0020 devuelve disponible: false sin lanzar', async () => {
    const sin = crearD1(esquemaCon0019());
    const r = await cargarBloque(sin, 1, HOY, AHORA);
    expect(r).toEqual({ disponible: false, bloque: null, propuesta: null });
    const c = await cargarContextoBloque(sin, 1, { hoy: HOY, tzOffsetMin: 0, nowSec: AHORA });
    expect(c.disponible).toBe(false);
  });
});

describe('entrenos del bloque', () => {
  it('marcarSesion solo toca el entreno del usuario', async () => {
    await activar();
    db._db.exec('INSERT INTO Entreno (EntrenoId, UserId, Data) VALUES (1, 1, 100), (2, 2, 100)');
    expect(await marcarSesion(db, { userId: 1, entrenoId: 2, blockId: 1, semana: 1, sesion: 'T', ajuste: null })).toBe(false);
    expect(await marcarSesion(db, { userId: 1, entrenoId: 1, blockId: 1, semana: 1, sesion: 'T', ajuste: { tipo: 'dolor', motivo: 'hombro' } })).toBe(true);
    expect(db._db.prepare('SELECT BlockSesion, BlockAjuste FROM Entreno WHERE EntrenoId = 1').get()).toMatchObject({ BlockSesion: 'T', BlockAjuste: '{"tipo":"dolor","motivo":"hombro"}' });
    expect(db._db.prepare('SELECT BlockSesion FROM Entreno WHERE EntrenoId = 2').get().BlockSesion).toBeNull();
  });
  it('cargarDatosEstado lee Rir y PlanKg, excluye el entreno abierto y no mezcla usuarios', async () => {
    db._db.exec(`INSERT INTO Entreno (EntrenoId, UserId, Data, Puntuacio) VALUES (1, 1, ${AHORA - 86400}, 4), (2, 1, ${AHORA}, NULL), (3, 2, ${AHORA}, NULL);
      INSERT INTO Series (UserId, EntrenoId, ExerciciId, Kg, Reps, Data, Carga, Completada, Rir, PlanKg, PlanReps) VALUES (1, 1, 1, 80, 8, ${AHORA}, 640, 1, 2, 80, 8), (1, 2, 1, 80, 8, ${AHORA}, 640, 1, NULL, NULL, NULL), (2, 3, 10, 50, 8, ${AHORA}, 400, 1, NULL, NULL, NULL)`);
    const d = await cargarDatosEstado(db, 1, { desdeDia: '2026-12-01', tzOffsetMin: 0, excluirEntrenoId: 2 });
    expect(d.filas).toHaveLength(1);
    expect(d.filas[0]).toMatchObject({ rir: 2, planKg: 80, planReps: 8, entrenoId: 1 });
    expect(d.entrenos.map(e => e.entrenoId)).toEqual([1]);
    const todo = await cargarDatosEstado(db, 1, { desdeDia: '2026-12-01', tzOffsetMin: 0 });
    expect(todo.filas).toHaveLength(2);
  });
  describe('cargarDatosEstado: hoy solo cuentan las series marcadas (un entreno recién preparado no es «ya entrenado»)', () => {
    // «Ahora» fijo: 2026-12-30 10:00 UTC (las 12:00 locales en UTC+2); no depende del reloj real
    const AHORA_FIJO = Date.parse('2026-12-30T10:00:00Z') / 1000;
    beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(AHORA_FIJO * 1000); });
    afterEach(() => { vi.useRealTimers(); });
    const ids = async (tz: number) => (await cargarDatosEstado(db, 1, { desdeDia: '2020-01-01', tzOffsetMin: tz })).filas.map(f => f.entrenoId).sort((x, y) => x - y);
    const entrenoConSerie = (id: number, data: number, completada: 0 | 1) => db._db.exec(`INSERT INTO Entreno (EntrenoId, UserId, Data) VALUES (${id}, 1, ${data});
      INSERT INTO Series (UserId, EntrenoId, ExerciciId, Kg, Reps, Data, Carga, Completada) VALUES (1, ${id}, 1, 80, 8, ${data}, 640, ${completada})`);

    it('sin nada marcado el de hoy no cuenta; uno de días atrás sin marcas sigue valiendo; al marcar uno cuenta', async () => {
      entrenoConSerie(901, AHORA_FIJO, 0);
      entrenoConSerie(902, AHORA_FIJO - 3 * 86400, 0);
      expect(await ids(0)).toEqual([902]);
      db._db.exec('UPDATE Series SET Completada = 1 WHERE EntrenoId = 901');
      expect(await ids(0)).toEqual([901, 902]);
    });
    it('con zona horaria distinta de 0 el límite es la medianoche local (UTC+2: 22:00 UTC del día anterior)', async () => {
      const medianoche = Date.parse('2026-12-29T22:00:00Z') / 1000; // 00:00 local del 30 con UTC+2
      entrenoConSerie(911, medianoche, 0);      // justo a medianoche local, sin marcar: es de hoy y no cuenta
      entrenoConSerie(912, medianoche - 1, 0);  // un segundo antes: es de ayer y cuenta aunque no esté marcado
      entrenoConSerie(913, medianoche, 1);      // a medianoche local con una serie hecha: cuenta
      expect(await ids(120)).toEqual([912, 913]);
      // Con UTC-5 «hoy» empieza a las 05:00 UTC del 30 (antes de las 10:00 UTC): el de 22:00 UTC del 29 ya es de ayer
      expect(await ids(-300)).toEqual([911, 912, 913]);
    });
  });
  it('cargarDatosEstado funciona sin las columnas de las migraciones 0019-0021', async () => {
    const viejo = crearD1(esquemaCon0019().slice(0, 5));
    viejo._db.exec(SEMILLA_SIMPLE);
    const d = await cargarDatosEstado(viejo, 1, { desdeDia: '2026-12-01', tzOffsetMin: 0 });
    expect(d.filas).toHaveLength(1);
    expect(d.filas[0].rir).toBeNull();
  });
});

const SEMILLA_SIMPLE = `INSERT INTO GrupMuscular (GrupMuscularId, Nom) VALUES (1, 'Pectoral');
  INSERT INTO Exercici (ExerciciId, Nom, UserId, GrupMuscular1) VALUES (1, 'Press', 1, 1);
  INSERT INTO Entreno (EntrenoId, UserId, Data) VALUES (1, 1, ${AHORA});
  INSERT INTO Series (UserId, EntrenoId, ExerciciId, Kg, Reps, Data, Carga, Completada) VALUES (1, 1, 1, 80, 8, ${AHORA}, 640, 1)`;
