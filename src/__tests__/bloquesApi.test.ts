import { describe, it, expect, beforeEach } from 'vitest';
import { app, procesarChatJob } from '../index';
import { crearBd, sentenciasMigracion, entradaBloque, SEMILLA_SQL } from './helpers/bloques';
import { esquemaCon0019, esquemaCon0021 } from './helpers/esquema';
import { crearD1 } from './helpers/d1Fake';
import { generateJWT } from '../jwt';
import { createOrGetJob, getJob, touchJob } from '../chatJobs';
import { EMPTY_USAGE, type LlmProvider, type LlmTurn, type LlmToolCall } from '../llm/types';

const SECRETO = 'secreto-de-pruebas';
const esquemaChat = (base: string[]) => [...base, ...['0002_create_chat_jobs.sql', '0003_create_coach_memory.sql', '0007_chat_jobs_phase.sql'].flatMap(sentenciasMigracion)];

let db: any;
let env: any;
let token: string;
const req = async (metodo: 'GET' | 'POST', ruta: string, body?: unknown, t = token) => {
  const res = await app.fetch(new Request('https://mypr.test' + ruta, {
    method: metodo, ...(body !== undefined ? { body: JSON.stringify(body) } : {}), headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` },
  }), env);
  const txt = await res.text();
  let json: any = txt; try { json = JSON.parse(txt); } catch { /* texto */ }
  return { status: res.status, body: json };
};

async function preparar(esquema: string[]) {
  db = crearD1(esquema);
  db._db.exec(SEMILLA_SQL);
  env = { DB: db, jwt_secret: SECRETO, COACH_USER_IDS: '1', OPENROUTER_API_KEY: 'o', ANTHROPIC_API_KEY: 'a' };
  token = await generateJWT({ email: 'a@b.com', UserId: 1 }, SECRETO);
}

/** Proveedor simulado: cada llamada a runTurn consume el siguiente turno del guion */
function proveedor(nombre: string, model: string, guion: { text?: string; calls?: Omit<LlmToolCall, 'id'>[]; error?: string }[]): LlmProvider & { llamadas: number; entradas: any[] } {
  let i = 0;
  const p: any = {
    name: nombre, model, llamadas: 0, entradas: [],
    async runTurn(input: unknown, onText: (d: string) => void): Promise<LlmTurn> {
      p.llamadas++;
      p.entradas.push(input);
      const t = guion[Math.min(i++, guion.length - 1)];
      if (t.error) throw new Error(t.error);
      const text = t.text ?? '';
      if (text) onText(text);
      const toolCalls = (t.calls ?? []).map((c, k) => ({ id: `c${i}-${k}`, ...c }));
      const usage = { ...EMPTY_USAGE, inputTokens: 1000, outputTokens: 200 };
      return { text, toolCalls, stopReason: toolCalls.length ? 'tool_use' : 'end', usage, assistant: { role: 'assistant', text, toolCalls } };
    },
  };
  return p;
}
const lanzar = async (payload: any, crearProveedor: any, requestId = 'req-1') => {
  const { id } = await createOrGetJob(db, 1, requestId);
  await procesarChatJob(id, 1, payload, env, { crearProveedor });
  return { id, job: await getJob(db, id, 1) };
};
const propuestas = () => db._db.prepare('SELECT * FROM BlockProposal ORDER BY ProposalId').all();

describe('GET /api/block y botones', () => {
  beforeEach(() => preparar(esquemaChat(esquemaCon0021())));

  it('exige coach: otro usuario recibe 403', async () => {
    const t2 = await generateJWT({ email: 'c@d.com', UserId: 2 }, SECRETO);
    expect((await req('GET', '/api/block', undefined, t2)).status).toBe(403);
    expect((await req('POST', '/api/block/proposal/confirm', { proposalId: 1 }, t2)).status).toBe(403);
    expect((await req('POST', '/api/block/proposal/discard', { proposalId: 1 }, t2)).status).toBe(403);
  });
  it('sin bloque: disponible true y bloque null', async () => {
    const r = await req('GET', '/api/block?tzOffsetMin=0');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ disponible: true, bloque: null, propuestaPendiente: null, cambios: [] });
  });
  it('ciclo completo: el coach propone, GET la ve pendiente, el botón la activa y GET devuelve el bloque', async () => {
    const guion = [{ text: 'Te propongo un bloque.', calls: [{ name: 'propose_block', args: entradaBloque({ fechaInicio: undefined }) }] }];
    const { job } = await lanzar({ message: 'crea un bloque', entrenoId: null, history: [], mode: 'plan', tzOffsetMin: 0 }, () => proveedor('openrouter', 'x', guion));
    expect(job?.status).toBe('done');
    expect(job?.workoutUpdated).toBe(true);
    const g1 = await req('GET', '/api/block');
    expect(g1.body.bloque).toBeNull();
    expect(g1.body.propuestaPendiente).toMatchObject({ tipo: 'crear' });
    expect(g1.body.propuestaPendiente.jobId).toBeTruthy();
    const id = g1.body.propuestaPendiente.proposalId;
    const c = await req('POST', '/api/block/proposal/confirm', { proposalId: id });
    expect(c.status).toBe(200);
    expect(c.body).toMatchObject({ ok: true, estado: 'aplicada', aplicada: true, tipo: 'crear' });
    const c2 = await req('POST', '/api/block/proposal/confirm', { proposalId: id });
    expect(c2.body).toMatchObject({ ok: true, yaAplicada: true });
    const g2 = await req('GET', '/api/block');
    expect(g2.body.bloque).toMatchObject({ nombre: 'Base', estado: 'activo', version: 1, totalSemanas: 4 });
    expect(g2.body.bloque.sesiones).toHaveLength(2);
    expect(g2.body.estaSemana).toBeTruthy();
    expect(g2.body.propuestaPendiente).toBeNull();
    expect(g2.body.cambios.length).toBe(1);
  });
  it('descartar y errores', async () => {
    await lanzar({ message: 'crea', entrenoId: null, history: [], mode: 'plan' }, () => proveedor('openrouter', 'x', [{ text: 'Vale.', calls: [{ name: 'propose_block', args: entradaBloque({ fechaInicio: undefined }) }] }]));
    const id = propuestas()[0].ProposalId;
    const d = await req('POST', '/api/block/proposal/discard', { proposalId: id });
    expect(d.body).toMatchObject({ ok: true, estado: 'descartada', descartada: true });
    expect((await req('POST', '/api/block/proposal/discard', { proposalId: id })).body).toMatchObject({ ok: true, estado: 'descartada' });
    expect((await req('POST', '/api/block/proposal/confirm', { proposalId: id })).status).toBe(409);
    expect((await req('POST', '/api/block/proposal/confirm', { proposalId: 999 })).status).toBe(404);
    expect((await req('POST', '/api/block/proposal/confirm', { proposalId: 'x' })).status).toBe(400);
  });
  it('la propuesta de un usuario no la ve ni la confirma otro', async () => {
    await lanzar({ message: 'crea', entrenoId: null, history: [], mode: 'plan' }, () => proveedor('openrouter', 'x', [{ text: 'Vale.', calls: [{ name: 'propose_block', args: entradaBloque({ fechaInicio: undefined }) }] }]));
    const id = propuestas()[0].ProposalId;
    env.COACH_USER_IDS = '1,2';
    const t2 = await generateJWT({ email: 'c@d.com', UserId: 2 }, SECRETO);
    expect((await req('GET', '/api/block', undefined, t2)).body.propuestaPendiente).toBeNull();
    expect((await req('POST', '/api/block/proposal/confirm', { proposalId: id }, t2)).status).toBe(404);
    expect((await req('POST', '/api/block/proposal/discard', { proposalId: id }, t2)).status).toBe(404);
  });
  it('modo plan registra el consumo con Mode = plan', async () => {
    await lanzar({ message: 'hola', entrenoId: null, history: [], mode: 'plan' }, () => proveedor('openrouter', 'x', [{ text: 'Hola.' }]));
    const f = db._db.prepare('SELECT Mode, Calls FROM CoachUsage').all();
    expect(f).toHaveLength(1);
    expect(f[0].Mode).toBe('plan');
  });
});

describe('sin migraciones 0020/0021', () => {
  beforeEach(() => preparar(esquemaChat(esquemaCon0019())));
  it('GET /api/block responde disponible: false', async () => {
    const r = await req('GET', '/api/block');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ disponible: false, bloque: null });
  });
  it('el chat de entreno sigue añadiendo series (sin PlanKg/PlanReps) y conserva el RIR', async () => {
    db._db.exec('INSERT INTO Entreno (EntrenoId, UserId, Data, Nom) VALUES (1, 1, 100, \'Entreno #1\')');
    const guion = [{ text: 'Añado.', calls: [{ name: 'add_sets', args: { sets: [{ exerciseId: 1, kg: 80, reps: 8, rir: 2 }] } }] }];
    const { job } = await lanzar({ message: 'añade press', entrenoId: 1, history: [] }, () => proveedor('openrouter', 'x', guion));
    expect(job?.status).toBe('done');
    const s = db._db.prepare('SELECT Kg, Reps, Rir FROM Series').all();
    expect(s).toEqual([{ Kg: 80, Reps: 8, Rir: 2 }]);
  });
  it('un job en modo plan responde que los bloques no están disponibles sin romper', async () => {
    const guion = [{ text: 'Intento.', calls: [{ name: 'propose_block', args: entradaBloque({ fechaInicio: undefined }) }] }, { text: 'Los bloques aún no están disponibles.' }];
    const { job } = await lanzar({ message: 'crea', entrenoId: null, history: [], mode: 'plan' }, () => proveedor('openrouter', 'x', guion));
    expect(job?.status).toBe('done');
  });
});

describe('add_sets guarda lo prescrito', () => {
  beforeEach(() => preparar(esquemaChat(esquemaCon0021())));
  it('PlanKg, PlanReps y Rir se guardan; una serie manual no los tiene', async () => {
    db._db.exec('INSERT INTO Entreno (EntrenoId, UserId, Data, Nom) VALUES (1, 1, 100, \'Entreno #1\')');
    const guion = [{ text: 'Añado.', calls: [{ name: 'add_sets', args: { sets: [{ exerciseId: 1, kg: 80, reps: 8, rir: 2 }, { exerciseId: 2, kg: 40, reps: 10 }] } }] }];
    await lanzar({ message: 'añade', entrenoId: 1, history: [] }, () => proveedor('openrouter', 'x', guion));
    const s = db._db.prepare('SELECT ExerciciId, Kg, Reps, Rir, PlanKg, PlanReps FROM Series ORDER BY SerieId').all();
    expect(s).toEqual([
      { ExerciciId: 1, Kg: 80, Reps: 8, Rir: 2, PlanKg: 80, PlanReps: 8 },
      { ExerciciId: 2, Kg: 40, Reps: 10, Rir: null, PlanKg: 40, PlanReps: 10 },
    ]);
    // Una serie creada por la app (novaSerie) no lleva prescripción
    const e = (await req('POST', '/api/novaSerie', { entrenoId: 1, exerciciId: 1, kg: 50, reps: 5 })).body.serieId;
    expect(db._db.prepare('SELECT PlanKg FROM Series WHERE SerieId = ?').get(e).PlanKg).toBeNull();
  });
});

describe('reintento con DeepSeek V4 Pro', () => {
  beforeEach(async () => {
    await preparar(esquemaChat(esquemaCon0021()));
    env.COACH_PLAN_PRO = 'off'; // estos tests cubren el respaldo Flash -> Pro (con Pro forzado no hay respaldo)
    db._db.exec("UPDATE Users SET LlmModel = 'deepseek-v4.1-flash' WHERE UserId = 1");
  });
  const valida = { text: 'Te propongo este bloque.', calls: [{ name: 'propose_block', args: entradaBloque({ fechaInicio: undefined }) }] };
  const payload = { message: 'crea un bloque', entrenoId: null, history: [], mode: 'plan' as const, tzOffsetMin: 0 };

  it('si el modelo barato no consigue una propuesta válida, reintenta una vez con Pro, registra ambos usos y avisa', async () => {
    const invalida = { text: 'Intento.', calls: [{ name: 'propose_block', args: { nombre: 'x' } }] };
    const flash = proveedor('openrouter', 'deepseek/flash', [invalida, { text: 'No me sale.' }]);
    const pro = proveedor('openrouter', 'deepseek/pro', [valida]);
    const usados: string[] = [];
    const { job } = await lanzar(payload, (_e: any, modelId: string) => { usados.push(modelId); return modelId === 'deepseek-v4-pro' ? pro : flash; });
    expect(usados).toEqual(['deepseek-v4.1-flash', 'deepseek-v4-pro']);
    expect(flash.llamadas).toBe(2);
    expect(pro.llamadas).toBe(1);
    expect(job?.status).toBe('done');
    expect(job?.fullText).toContain('Nota:');
    expect(job?.fullText).toContain('DeepSeek V4 Pro');
    expect(job?.fullText).not.toContain('No me sale');
    expect(propuestas().filter((p: any) => p.Estado === 'pendiente')).toHaveLength(1);
    const uso = db._db.prepare('SELECT ModelId, RequestId, Mode FROM CoachUsage ORDER BY ModelId').all();
    expect(uso.map((u: any) => u.ModelId)).toEqual(['deepseek-v4-pro', 'deepseek-v4.1-flash']);
    expect(uso.every((u: any) => u.Mode === 'plan')).toBe(true);
    expect(uso.find((u: any) => u.ModelId === 'deepseek-v4-pro').RequestId).toBe('req-1:pro');
    expect(uso.find((u: any) => u.ModelId === 'deepseek-v4.1-flash').RequestId).toBe('req-1');
  });
  it('un error del proveedor sin efectos también reintenta con Pro', async () => {
    const flash = proveedor('openrouter', 'deepseek/flash', [{ error: 'proveedor caído' }]);
    const pro = proveedor('openrouter', 'deepseek/pro', [valida]);
    const { job } = await lanzar(payload, (_e: any, m: string) => (m === 'deepseek-v4-pro' ? pro : flash));
    expect(job?.status).toBe('done');
    expect(job?.fullText).toContain('Nota:');
    expect(pro.llamadas).toBe(1);
  });
  it('si el modelo barato lo consigue a la primera, no hay reintento ni aviso', async () => {
    const flash = proveedor('openrouter', 'deepseek/flash', [valida]);
    const usados: string[] = [];
    const { job } = await lanzar(payload, (_e: any, m: string) => { usados.push(m); return flash; });
    expect(usados).toEqual(['deepseek-v4.1-flash']);
    expect(job?.fullText).not.toContain('Nota:');
    expect(db._db.prepare('SELECT COUNT(*) AS n FROM CoachUsage').get().n).toBe(1);
  });
  it('con otro modelo (o fuera del modo plan) nunca reintenta', async () => {
    db._db.exec("UPDATE Users SET LlmModel = 'claude-sonnet-5-5' WHERE UserId = 1");
    const malo = proveedor('anthropic', 'claude', [{ error: 'caído' }]);
    const usados: string[] = [];
    const { job } = await lanzar(payload, (_e: any, m: string) => { usados.push(m); return malo; });
    expect(usados).toEqual(['claude-sonnet-5-5']);
    expect(job?.status).toBe('error');
  });
  it('un error del flash DESPUÉS de crear una propuesta no reintenta (ya hubo efectos)', async () => {
    const flash = proveedor('openrouter', 'deepseek/flash', [valida, { error: 'caído' }]);
    // La propuesta es terminal: el job acaba bien con el primer modelo
    const { job } = await lanzar(payload, () => flash);
    expect(job?.status).toBe('done');
    expect(job?.fullText).not.toContain('Nota:');
  });
});

describe('ruta HTTP del chat del plan (C1)', () => {
  beforeEach(() => preparar(esquemaChat(esquemaCon0021())));
  it('POST /api/coach con mode plan y sin currentTraining devuelve jobId y encola mode plan', async () => {
    const enviados: any[] = [];
    env.COACH_QUEUE = { send: async (m: any) => { enviados.push(m); } };
    const r = await req('POST', '/api/coach', { message: 'crea un bloque', mode: 'plan', history: [], requestId: 'req-plan-1', tzOffsetMin: -60 });
    expect(r.status).toBe(200);
    expect(r.body.jobId).toBeTruthy();
    expect(enviados).toHaveLength(1);
    expect(enviados[0].payload).toMatchObject({ mode: 'plan', entrenoId: null, tzOffsetMin: -60 });
  });
  it('el modo entreno sigue exigiendo currentTraining', async () => {
    env.COACH_QUEUE = { send: async () => {} };
    expect((await req('POST', '/api/coach', { message: 'hola', history: [], requestId: 'r2' })).status).toBe(400);
    expect((await req('POST', '/api/coach', { message: 'hola', mode: 'entreno', history: [], requestId: 'r3' })).status).toBe(400);
  });
});

describe('el chat de entreno sin bloque no cambia (C2)', () => {
  const volatil = async (esquema: string[]) => {
    await preparar(esquemaChat(esquema));
    db._db.exec("INSERT INTO Entreno (EntrenoId, UserId, Data, Nom) VALUES (1, 1, 100, 'Entreno #1')");
    const p = proveedor('openrouter', 'x', [{ text: 'Hola.' }]);
    await lanzar({ message: 'hola', entrenoId: 1, history: [], tzOffsetMin: 0 }, () => p);
    return p.entradas[0].system.volatile as string;
  };
  it('mismo contexto con y sin migraciones y sin texto de plan', async () => {
    const con = await volatil(esquemaCon0021());
    const sin = await volatil(esquemaCon0019());
    expect(con).not.toContain('PLAN ACTIVO');
    expect(con).toBe(sin);
  });
  it('con una propuesta pendiente sí se ve para poder confirmarla', async () => {
    await preparar(esquemaChat(esquemaCon0021()));
    db._db.exec("INSERT INTO Entreno (EntrenoId, UserId, Data, Nom) VALUES (1, 1, 100, 'Entreno #1')");
    await lanzar({ message: 'crea', entrenoId: null, history: [], mode: 'plan' }, () => proveedor('openrouter', 'x', [{ text: 'Vale.', calls: [{ name: 'propose_block', args: entradaBloque({ fechaInicio: undefined }) }] }]), 'r-a');
    const p = proveedor('openrouter', 'x', [{ text: 'Hola.' }]);
    await lanzar({ message: 'sí', entrenoId: 1, history: [] }, () => p, 'r-b');
    expect(p.entradas[0].system.volatile).toContain('PROPUESTA PENDIENTE');
  });
});

describe('vista para el usuario (M2)', () => {
  beforeEach(() => preparar(esquemaChat(esquemaCon0021())));
  it('señales sin herramientas y objetivo de cada eje estructurado', async () => {
    await lanzar({ message: 'crea', entrenoId: null, history: [], mode: 'plan' }, () => proveedor('openrouter', 'x', [{ text: 'Vale.', calls: [{ name: 'propose_block', args: entradaBloque({ fechaInicio: undefined }) }] }]));
    await req('POST', '/api/block/proposal/confirm', { proposalId: propuestas()[0].ProposalId });
    // historial reciente de un eje y un parón
    db._db.exec(`INSERT INTO Entreno (EntrenoId, UserId, Data) VALUES (1, 1, ${Math.floor(Date.now() / 1000) - 86400 * 3});
      INSERT INTO Series (UserId, EntrenoId, ExerciciId, Kg, Reps, Data, Carga, Completada) VALUES (1,1,1,80,8,1,640,1),(1,1,1,80,8,1,640,1)`);
    const g = (await req('GET', '/api/block')).body;
    const txt = JSON.stringify(g);
    expect(txt).not.toMatch(/propose_block|SEÑAL:|confirm_block|ej\. \d/);
    if (g.hoyToca) {
      for (const e of g.hoyToca.ejes) {
        expect(e).not.toHaveProperty('objetivo');
        expect(Array.isArray(e.series)).toBe(true);
        expect(typeof e.rirObjetivo).toBe('number');
        expect(e.rango).toHaveProperty('min');
      }
      const press = g.hoyToca.ejes.find((e: any) => e.exerciseId === 1);
      if (press) expect(press.series.every((s: any) => typeof s.kg === 'number' && typeof s.reps === 'number')).toBe(true);
    }
  });
});

describe('reintento con Pro: alcance (M5)', () => {
  beforeEach(async () => { await preparar(esquemaChat(esquemaCon0021())); env.COACH_PLAN_PRO = 'off'; db._db.exec("UPDATE Users SET LlmModel = 'deepseek-v4.1-flash' WHERE UserId = 1"); });
  it('un error en un «hola» no reintenta con Pro', async () => {
    const usados: string[] = [];
    const { job } = await lanzar({ message: 'hola', entrenoId: null, history: [], mode: 'plan' }, (_e: any, m: string) => { usados.push(m); return proveedor('openrouter', 'x', [{ error: 'caído' }]); });
    expect(usados).toEqual(['deepseek-v4.1-flash']);
    expect(job?.status).toBe('error');
  });
  it('las respuestas rápidas del primer intento no pasan al segundo', async () => {
    const flash = proveedor('openrouter', 'f', [{ text: 'Intento.', calls: [{ name: 'suggest_replies', args: { options: ['Uno', 'Dos'] } }, { name: 'propose_block', args: { nombre: 'x' } }] }, { text: 'No me sale.' }]);
    const pro = proveedor('openrouter', 'p', [{ text: 'Bloque.', calls: [{ name: 'propose_block', args: entradaBloque({ fechaInicio: undefined }) }] }]);
    const { job } = await lanzar({ message: 'crea un bloque', entrenoId: null, history: [], mode: 'plan' }, (_e: any, m: string) => (m === 'deepseek-v4-pro' ? pro : flash));
    expect(job?.status).toBe('done');
    expect(job?.quickReplies ?? null).toBeNull();
  });
});

describe('crear el plan con Pro y razonamiento alto', () => {
  const valida = { text: 'Te propongo este bloque.', calls: [{ name: 'propose_block', args: entradaBloque({ fechaInicio: undefined }) }] };
  const payload = { message: 'crea un bloque', entrenoId: null, history: [], mode: 'plan' as const, tzOffsetMin: 0 };
  beforeEach(() => preparar(esquemaChat(esquemaCon0021())));

  it('usuario DeepSeek Flash: el modo plan va con Pro, esfuerzo alto y más tokens, sin nota de respaldo', async () => {
    db._db.exec("UPDATE Users SET LlmModel = 'deepseek-v4.1-flash' WHERE UserId = 1");
    const llamadas: any[] = [];
    const pro = proveedor('openrouter', 'deepseek/pro', [valida]);
    const { job } = await lanzar(payload, (_e: any, m: string, o: any) => { llamadas.push([m, o]); return pro; });
    expect(llamadas).toEqual([['deepseek-v4-pro', { effort: 'high' }]]);
    expect(pro.entradas[0].maxTokens).toBe(32000);
    expect(job?.status).toBe('done');
    expect(job?.fullText).not.toContain('Nota:');
    expect(db._db.prepare('SELECT ModelId FROM CoachUsage').all().map((u: any) => u.ModelId)).toEqual(['deepseek-v4-pro']);
  });
  it('el chat de entreno y los usuarios Haiku/Sonnet conservan su modelo', async () => {
    db._db.exec("UPDATE Users SET LlmModel = 'claude-sonnet-5-5' WHERE UserId = 1");
    const usados: any[] = [];
    await lanzar(payload, (_e: any, m: string, o: any) => { usados.push([m, o]); return proveedor('anthropic', 'x', [valida]); });
    expect(usados).toEqual([['claude-sonnet-5-5', undefined]]);
    db._db.exec("UPDATE Users SET LlmModel = 'deepseek-v4.1-flash' WHERE UserId = 1");
    const usados2: any[] = [];
    await lanzar({ ...payload, mode: undefined, entrenoId: 1 }, (_e: any, m: string) => { usados2.push(m); return proveedor('openrouter', 'x', [{ text: 'Hola' }]); }, 'r-b');
    expect(usados2).toEqual(['deepseek-v4.1-flash']);
  });
  it('COACH_PLAN_PRO=off lo desactiva', async () => {
    env.COACH_PLAN_PRO = 'off';
    db._db.exec("UPDATE Users SET LlmModel = 'deepseek-v4.1-flash' WHERE UserId = 1");
    const usados: string[] = [];
    await lanzar(payload, (_e: any, m: string) => { usados.push(m); return proveedor('openrouter', 'x', [valida]); });
    expect(usados).toEqual(['deepseek-v4.1-flash']);
  });
});

describe('Pro forzado: respaldo, latido, fases y warmup', () => {
  const valida = { text: 'Te propongo este bloque.', calls: [{ name: 'propose_block', args: entradaBloque({ fechaInicio: undefined }) }] };
  const invalida = { text: 'Intento.', calls: [{ name: 'propose_block', args: { nombre: 'x' } }] };
  const payload = { message: 'crea un bloque', entrenoId: null, history: [], mode: 'plan' as const, tzOffsetMin: 0 };
  beforeEach(async () => { await preparar(esquemaChat(esquemaCon0021())); db._db.exec("UPDATE Users SET LlmModel = 'deepseek-v4.1-flash' WHERE UserId = 1"); });

  it('si Pro falla sin efectos por error del proveedor, reintenta UNA vez con el modelo del usuario', async () => {
    const pro = proveedor('openrouter', 'p', [{ error: 'caído' }]);
    const flash = proveedor('openrouter', 'f', [valida]);
    const usados: string[] = [];
    const { job } = await lanzar(payload, (_e: any, m: string) => { usados.push(m); return m === 'deepseek-v4-pro' ? pro : flash; });
    expect(usados).toEqual(['deepseek-v4-pro', 'deepseek-v4.1-flash']);
    expect(job?.status).toBe('done');
    expect(job?.fullText).toContain('Nota:');
    const uso = db._db.prepare('SELECT ModelId, RequestId FROM CoachUsage ORDER BY ModelId').all();
    expect(uso.find((u: any) => u.ModelId === 'deepseek-v4.1-flash').RequestId).toBe('req-1:respaldo');
  });
  it('si Pro agota los intentos con propuestas inválidas, prueba con el modelo del usuario y el texto del primero no sobrevive', async () => {
    const pro = proveedor('openrouter', 'p', [invalida, { text: 'No me sale.' }]);
    const flash = proveedor('openrouter', 'f', [valida]);
    const { job } = await lanzar(payload, (_e: any, m: string) => (m === 'deepseek-v4-pro' ? pro : flash));
    expect(job?.fullText).not.toContain('No me sale');
    expect(propuestas().filter((p: any) => p.Estado === 'pendiente')).toHaveLength(1);
    expect(flash.llamadas).toBe(1);
  });
  it('si tampoco el respaldo puede, el job termina en error (sin bucle de reintentos)', async () => {
    const mal = proveedor('openrouter', 'p', [{ error: 'caído' }]);
    const { job } = await lanzar(payload, () => mal);
    expect(job?.status).toBe('error');
    expect(mal.llamadas).toBe(2);
  });
  it('el plazo cancela la llamada con Pro y pasa al respaldo; el respaldo no lleva señal', async () => {
    const señales: any[] = [];
    const pro: any = proveedor('openrouter', 'p', [valida]);
    pro.runTurn = async (input: any) => { señales.push(input.signal); throw new Error('abortado'); };
    const flash = proveedor('openrouter', 'f', [valida]);
    await lanzar(payload, (_e: any, m: string) => (m === 'deepseek-v4-pro' ? pro : flash));
    expect(señales[0]).toBeInstanceOf(AbortSignal);
    expect(flash.entradas[0].signal).toBeUndefined();
    expect(flash.entradas[0].maxTokens).toBe(8000);
  });
  it('el chat de entreno no usa señal ni latido', async () => {
    const p = proveedor('openrouter', 'f', [{ text: 'Hola' }]);
    db._db.exec("INSERT INTO Entreno (EntrenoId, UserId, Nom, Data) VALUES (50, 1, 'E', 1)");
    await lanzar({ message: 'hola', entrenoId: 50, history: [] }, () => p, 'r-e');
    expect(p.entradas).toHaveLength(1);
    expect(p.entradas[0].signal).toBeUndefined();
  });
  it('fases reales del plan: analizando -> eligiendo ejercicios -> comprobando', async () => {
    const fases: (string | null)[] = [];
    const guion = [
      { text: 'Miro.', calls: [{ name: 'search_exercises', args: { query: 'press' } }] },
      { text: 'Propongo.', calls: [{ name: 'propose_block', args: { nombre: 'x' } }] },
      { text: 'Listo.' },
    ];
    const p: any = proveedor('openrouter', 'p', guion);
    const base = p.runTurn.bind(p);
    p.runTurn = async (input: any, onText: any) => {
      await new Promise(r => setTimeout(r, 10));
      fases.push((await db.prepare('SELECT Phase FROM ChatJobs ORDER BY CreatedAt DESC LIMIT 1').first())?.Phase ?? null);
      return base(input, onText);
    };
    await lanzar(payload, () => p);
    expect(fases[0]).toBe('Analizando tu historial y tu plan…');
    expect(fases[1]).toBe('Eligiendo ejercicios…');
    expect(fases[2]).toBe('Comprobando el plan…');
  });
  it('touchJob solo toca jobs en curso', async () => {
    const { id } = await createOrGetJob(db, 1, 'rt');
    db._db.exec(`UPDATE ChatJobs SET UpdatedAt = 1 WHERE id = '${id}'`);
    await touchJob(db, id);
    expect((await getJob(db, id, 1))!.updatedAt).toBeGreaterThan(1000);
    db._db.exec(`UPDATE ChatJobs SET Status = 'done', UpdatedAt = 1 WHERE id = '${id}'`);
    await touchJob(db, id);
    expect((await getJob(db, id, 1))!.updatedAt).toBe(1);
  });

  it('GET /api/coach/warmup: 200 sin LLM, 401 sin token, 403 sin acceso, tolera fallo de D1', async () => {
    const r = await req('GET', '/api/coach/warmup');
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ ok: true });
    expect(db._db.prepare('SELECT COUNT(*) AS n FROM CoachUsage').get().n).toBe(0);
    const sinToken = await app.fetch(new Request('https://mypr.test/api/coach/warmup'), env);
    expect(sinToken.status).toBe(401);
    const t2 = await generateJWT({ email: 'c@d.com', UserId: 2 }, SECRETO);
    expect((await req('GET', '/api/coach/warmup', undefined, t2)).status).toBe(403);
    const rota = { ...env, DB: { ...db, prepare: () => { throw new Error('D1 caído'); } } };
    const res = await app.fetch(new Request('https://mypr.test/api/coach/warmup', { headers: { Authorization: `Bearer ${token}` } }), rota);
    expect(res.status).toBe(200);
  });
});
