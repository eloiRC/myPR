import { describe, it, expect, beforeEach } from 'vitest';
import { app } from '../index';
import { crearD1 } from './helpers/d1Fake';
import { esquemaCon0021, esquemaCon0022 } from './helpers/esquema';
import { generateJWT } from '../jwt';

const SECRETO = 'secreto-de-pruebas';
let db: any, env: any, token: string;

const post = async (ruta: string, body: unknown = {}) => {
  const res = await app.fetch(new Request('https://mypr.test' + ruta, {
    method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
  }), env);
  const t = await res.text();
  let json: any = t; try { json = JSON.parse(t); } catch { /* texto */ }
  return { status: res.status, body: json };
};
const fila = async () => (await db.prepare('SELECT * FROM Users WHERE UserId = 13').first()) as any;

async function preparar(conColumna: boolean) {
  db = crearD1(conColumna ? esquemaCon0022() : esquemaCon0021());
  env = { DB: db, jwt_secret: SECRETO, ANTHROPIC_API_KEY: 'a', OPENROUTER_API_KEY: 'o', COACH_USER_IDS: '13' };
  await db.exec(`INSERT INTO Users (UserId, Email, Password) VALUES (13, 'a@b.com', 'x')`);
  token = await generateJWT({ email: 'a@b.com', UserId: 13 }, SECRETO);
}

describe('modelo del plan: API con la migración 0022', () => {
  beforeEach(() => preparar(true));
  it('por defecto el plan es automático y se puede elegir y volver a automático', async () => {
    expect((await post('/api/getLlmModels')).body.selectedPlan).toBeNull();
    expect((await post('/api/updateLlmModel', { planModelId: 'claude-sonnet-5-5' })).status).toBe(200);
    expect((await fila()).LlmModelPlan).toBe('claude-sonnet-5-5');
    expect((await post('/api/getLlmModels')).body.selectedPlan).toBe('claude-sonnet-5-5');
    await post('/api/updateLlmModel', { planModelId: 'auto' });
    expect((await fila()).LlmModelPlan).toBeNull();
  });
  it('valida: modelo inexistente, no disponible y cuerpo vacío; no escribe nada si algo falla', async () => {
    expect((await post('/api/updateLlmModel', { planModelId: 'nope' })).status).toBe(400);
    expect((await post('/api/updateLlmModel', {})).status).toBe(400);
    env.OPENROUTER_API_KEY = undefined;
    const r = await post('/api/updateLlmModel', { modelId: 'claude-sonnet-5-5', planModelId: 'deepseek-v4-pro' });
    expect(r.status).toBe(400);
    expect((await fila()).LlmModel).toBeNull();
  });
  it('cambiar solo el chat no toca el plan', async () => {
    await post('/api/updateLlmModel', { planModelId: 'deepseek-v4-pro' });
    await post('/api/updateLlmModel', { modelId: 'claude-sonnet-5-5' });
    const f = await fila();
    expect([f.LlmModel, f.LlmModelPlan]).toEqual(['claude-sonnet-5-5', 'deepseek-v4-pro']);
  });
  it('sin acceso al coach responde 403', async () => {
    env.COACH_USER_IDS = '99';
    expect((await post('/api/updateLlmModel', { planModelId: 'auto' })).status).toBe(403);
  });

  it('ofrece Sonnet 5.6; el 5.5 solo lo ve quien ya lo tenía, sin cambiarle la elección', async () => {
    const ids = async () => { const b = (await post('/api/getLlmModels')).body; return { sel: b.selected, plan: b.selectedPlan, ids: b.models.map((m: any) => m.id) as string[] }; };
    let r = await ids();
    expect(r.ids).toContain('claude-sonnet-5-6');
    expect(r.ids).not.toContain('claude-sonnet-5-5');
    await post('/api/updateLlmModel', { modelId: 'claude-sonnet-5-5' });
    r = await ids();
    expect(r.sel).toBe('claude-sonnet-5-5');
    expect(r.ids).toContain('claude-sonnet-5-5');
    await post('/api/updateLlmModel', { modelId: 'claude-sonnet-5-6', planModelId: 'claude-sonnet-5-5' });
    r = await ids();
    expect([r.sel, r.plan]).toEqual(['claude-sonnet-5-6', 'claude-sonnet-5-5']);
    expect(r.ids).toContain('claude-sonnet-5-5');
    await post('/api/updateLlmModel', { planModelId: 'auto' });
    expect((await ids()).ids).not.toContain('claude-sonnet-5-5');
  });
});

describe('modelo del plan: sin la migración 0022', () => {
  beforeEach(() => preparar(false));
  it('getLlmModels sigue funcionando (plan automático)', async () => {
    const r = await post('/api/getLlmModels');
    expect(r.status).toBe(200);
    expect(r.body.selectedPlan).toBeNull();
  });
  it('guardar el plan da 503 y no cambia el modelo del chat', async () => {
    const r = await post('/api/updateLlmModel', { modelId: 'claude-sonnet-5-5', planModelId: 'claude-haiku-5-5' });
    expect(r.status).toBe(503);
    expect((await fila()).LlmModel).toBeNull();
  });
  it('guardar solo el chat funciona', async () => {
    expect((await post('/api/updateLlmModel', { modelId: 'claude-sonnet-5-5' })).status).toBe(200);
  });
});
