import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { app } from '../index';
import { crearD1 } from './helpers/d1Fake';
import { generateJWT, hashPassword, verifyJWT } from '../jwt';
import { SESION_SEGUNDOS, SESION_TOPE_SEGUNDOS, LOGIN_MAX_INTENTOS, COOKIE_SESION, CABECERA_RENOVADO } from '../sesion';
import { validarSesion, claveLogin, loginBloqueado, loginFallido, loginCorrecto } from '../sesiones';

const SECRETO = 'secreto-de-pruebas';
const DIA = 86400;
const ahora = () => Math.floor(Date.now() / 1000);

const USERS_SQL = `CREATE TABLE Users (UserId INTEGER PRIMARY KEY AUTOINCREMENT, Email TEXT UNIQUE, Password TEXT,
  RestTimerEnabled INTEGER, RestTimerDefaultSec INTEGER, RestTimerAutoStart INTEGER)`;

let db: any;
let env: any;
const llamar = (ruta: string, init: RequestInit & { headers?: Record<string, string> } = {}) =>
  app.fetch(new Request('https://mypr.test' + ruta, { method: 'POST', body: '{}', ...init, headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) } }), env);
const login = (email = 'a@b.com', password = 'clave1234', headers: Record<string, string> = {}, ruta = '/api/auth/login') =>
  llamar(ruta, { body: JSON.stringify({ email, password }), headers: { 'CF-Connecting-IP': '1.2.3.4', ...headers } });
const conToken = (t: string) => ({ Authorization: `Bearer ${t}` });
const getUser = (headers: Record<string, string>) => llamar('/api/getUser', { headers });

beforeEach(async () => {
  db = crearD1([USERS_SQL, readFileSync(new URL('../../migrations/0013_sesiones.sql', import.meta.url), 'utf8')]);
  env = { DB: db, jwt_secret: SECRETO };
  await db.prepare('INSERT INTO Users (UserId, Email, Password) VALUES (1, ?, ?)').bind('a@b.com', await hashPassword('clave1234')).run();
});

describe('login y sesión', () => {
  it('crea una sesión y emite un JWT con sid; el token se acepta', async () => {
    const r = await login();
    expect(r.status).toBe(200);
    const { token } = await r.json() as any;
    const p = await verifyJWT(token, SECRETO);
    expect(p.sid).toBeTruthy();
    expect(p.exp - ahora()).toBeGreaterThan(SESION_SEGUNDOS - 60);
    const fila = await db.prepare('SELECT * FROM Sesiones WHERE SesionId=?').bind(p.sid).first();
    expect(fila.UserId).toBe(1);
    expect(fila.RevocadaEn).toBeNull();
    expect((await getUser(conToken(token))).status).toBe(200);
  });

  it('los alias antiguos /login y /signup siguen funcionando', async () => {
    const r = await login('a@b.com', 'clave1234', {}, '/login');
    expect(r.status).toBe(200);
    expect(((await r.json()) as any).message).toBe('authorized');
    const s = await llamar('/signup', { body: JSON.stringify({ email: 'n@b.com', password: 'clave1234' }) });
    expect(s.status).toBe(200);
    expect(((await s.json()) as any).message).toBe('signup succesfull');
    expect(await db.prepare('SELECT COUNT(*) AS n FROM Sesiones').first()).toEqual({ n: 2 });
  });

  it('signup en /api/auth crea sesión', async () => {
    const s = await llamar('/api/auth/signup', { body: JSON.stringify({ email: 'n@b.com', password: 'clave1234' }) });
    const { token } = await s.json() as any;
    expect((await verifyJWT(token, SECRETO)).sid).toBeTruthy();
  });

  it('credenciales erróneas: 401 sin sesión', async () => {
    expect((await login('a@b.com', 'otraclave99')).status).toBe(401);
    expect(await db.prepare('SELECT COUNT(*) AS n FROM Sesiones').first()).toEqual({ n: 0 });
  });

  it('sin token: 401', async () => {
    expect((await getUser({})).status).toBe(401);
  });
});

describe('tokens', () => {
  it('un token antiguo sin sid (7 días) sigue valiendo', async () => {
    const t = await generateJWT({ email: 'a@b.com', UserId: 1 }, SECRETO);
    expect((await verifyJWT(t, SECRETO)).sid).toBeUndefined();
    expect((await getUser(conToken(t))).status).toBe(200);
  });

  it('un token caducado o con otra firma se rechaza', async () => {
    const caducado = await generateJWT({ email: 'a@b.com', UserId: 1, exp: ahora() - 10 }, SECRETO);
    expect((await getUser(conToken(caducado))).status).toBe(401);
    const ajeno = await generateJWT({ email: 'a@b.com', UserId: 1 }, 'otro-secreto');
    expect((await getUser(conToken(ajeno))).status).toBe(401);
  });

  it('un token con sid de una sesión inexistente, de otro usuario, revocada o caducada se rechaza', async () => {
    const sinFila = await generateJWT({ email: 'a@b.com', UserId: 1, sid: 'no-existe' }, SECRETO);
    expect((await getUser(conToken(sinFila))).status).toBe(401);

    const t0 = ahora();
    await db.prepare('INSERT INTO Sesiones VALUES (?,?,?,?,?,?,NULL)').bind('s-otro', 2, '', t0, t0, t0 + DIA).run();
    const otro = await generateJWT({ email: 'a@b.com', UserId: 1, sid: 's-otro' }, SECRETO);
    expect((await getUser(conToken(otro))).status).toBe(401);

    await db.prepare('INSERT INTO Sesiones VALUES (?,?,?,?,?,?,?)').bind('s-rev', 1, '', t0, t0, t0 + DIA, t0).run();
    const rev = await generateJWT({ email: 'a@b.com', UserId: 1, sid: 's-rev' }, SECRETO);
    expect((await getUser(conToken(rev))).status).toBe(401);

    await db.prepare('INSERT INTO Sesiones VALUES (?,?,?,?,?,?,NULL)').bind('s-cad', 1, '', t0 - 2 * DIA, t0 - 2 * DIA, t0 - DIA).run();
    const cad = await generateJWT({ email: 'a@b.com', UserId: 1, sid: 's-cad' }, SECRETO);
    expect((await getUser(conToken(cad))).status).toBe(401);
  });

  it('si la renovación se pierde, la siguiente petición con el token viejo vuelve a recibir uno nuevo', async () => {
    const t0 = ahora();
    await db.prepare('INSERT INTO Sesiones VALUES (?,?,?,?,?,?,NULL)').bind('s-perd', 1, '', t0 - 25 * DIA, t0 - 25 * DIA, t0 + 5 * DIA).run();
    const viejo = await generateJWT({ email: 'a@b.com', UserId: 1, sid: 's-perd', exp: t0 + 5 * DIA }, SECRETO);
    expect((await getUser(conToken(viejo))).headers.get(CABECERA_RENOVADO)).toBeTruthy(); // se "pierde"
    expect((await getUser(conToken(viejo))).headers.get(CABECERA_RENOVADO)).toBeTruthy(); // se reenvía
  });

  it('con más de 15 días de margen no hay renovación ni escritura de UltimoUso reciente', async () => {
    const { token } = await (await login()).json() as any;
    const r = await getUser(conToken(token));
    expect(r.headers.get(CABECERA_RENOVADO)).toBeNull();
  });

  it('con menos de 15 días devuelve X-Token-Renovado y amplía CaducaEn', async () => {
    const t0 = ahora();
    await db.prepare('INSERT INTO Sesiones VALUES (?,?,?,?,?,?,NULL)').bind('s-1', 1, '', t0 - 25 * DIA, t0 - 25 * DIA, t0 + 5 * DIA).run();
    const viejo = await generateJWT({ email: 'a@b.com', UserId: 1, sid: 's-1', exp: t0 + 5 * DIA }, SECRETO);
    const r = await getUser(conToken(viejo));
    expect(r.status).toBe(200);
    const nuevo = r.headers.get(CABECERA_RENOVADO)!;
    const p = await verifyJWT(nuevo, SECRETO);
    expect(p.sid).toBe('s-1');
    expect(p.exp - t0).toBeGreaterThan(SESION_SEGUNDOS - 60);
    const fila = await db.prepare('SELECT CaducaEn FROM Sesiones WHERE SesionId=?').bind('s-1').first();
    expect(fila.CaducaEn).toBe(p.exp);
    // el token nuevo sirve y ya no se renueva
    const r2 = await getUser(conToken(nuevo));
    expect(r2.status).toBe(200);
    expect(r2.headers.get(CABECERA_RENOVADO)).toBeNull();
  });

  it('la renovación respeta el tope absoluto de 180 días', async () => {
    const t0 = ahora();
    const creada = t0 - (SESION_TOPE_SEGUNDOS - 10 * DIA);
    await db.prepare('INSERT INTO Sesiones VALUES (?,?,?,?,?,?,NULL)').bind('s-2', 1, '', creada, t0, t0 + 5 * DIA).run();
    const r = await validarSesion(db, 's-2', 1, t0);
    expect(r).toEqual({ ok: true, renovadoHasta: creada + SESION_TOPE_SEGUNDOS });
    // ya en el tope: no hay más renovaciones
    const r2 = await validarSesion(db, 's-2', 1, t0 + DIA);
    expect(r2).toEqual({ ok: true });
  });

  it('UltimoUso solo se escribe si tiene más de 24 h', async () => {
    const t0 = ahora();
    await db.prepare('INSERT INTO Sesiones VALUES (?,?,?,?,?,?,NULL)').bind('s-3', 1, '', t0 - 3600 * 5, t0 - 3600 * 5, t0 + 29 * DIA).run();
    await validarSesion(db, 's-3', 1, t0);
    expect((await db.prepare('SELECT UltimoUso FROM Sesiones WHERE SesionId=?').bind('s-3').first()).UltimoUso).toBe(t0 - 3600 * 5);
    await validarSesion(db, 's-3', 1, t0 + 2 * DIA);
    expect((await db.prepare('SELECT UltimoUso FROM Sesiones WHERE SesionId=?').bind('s-3').first()).UltimoUso).toBe(t0 + 2 * DIA);
  });
});

describe('logout', () => {
  it('logout revoca la sesión actual y el token deja de valer', async () => {
    const { token } = await (await login()).json() as any;
    const r = await llamar('/api/auth/logout', { headers: conToken(token) });
    expect(r.status).toBe(200);
    expect((await getUser(conToken(token))).status).toBe(401);
  });

  it('logout con token caducado responde 200 y limpia la cookie', async () => {
    const caducado = await generateJWT({ email: 'a@b.com', UserId: 1, sid: 'x', exp: ahora() - 10 }, SECRETO);
    const r = await llamar('/api/auth/logout', { headers: conToken(caducado) });
    expect(r.status).toBe(200);
    expect(r.headers.get('Set-Cookie')).toMatch(new RegExp(`${COOKIE_SESION}=;.*Max-Age=0`, 'i'));
  });

  it('logoutAll revoca todas las sesiones del usuario y no las de otros', async () => {
    const a = (await (await login()).json() as any).token;
    const b = (await (await login()).json() as any).token;
    await db.prepare('INSERT INTO Users (UserId, Email, Password) VALUES (2, ?, ?)').bind('c@d.com', await hashPassword('clave1234')).run();
    const c = (await (await login('c@d.com')).json() as any).token;
    expect((await llamar('/api/auth/logoutAll', { headers: conToken(a) })).status).toBe(200);
    expect((await getUser(conToken(a))).status).toBe(401);
    expect((await getUser(conToken(b))).status).toBe(401);
    expect((await getUser(conToken(c))).status).toBe(200);
  });

  it('logoutAll exige sesión válida', async () => {
    expect((await llamar('/api/auth/logoutAll')).status).toBe(401);
  });
});

describe('modo web (cookie)', () => {
  it('por ahora el login NO emite la cookie (EMITIR_COOKIE_WEB desactivado) y devuelve el token en el cuerpo', async () => {
    const r = await login('a@b.com', 'clave1234', { 'X-Cliente': 'web' });
    expect((await r.json() as any).token).toBeTruthy();
    expect(r.headers.get('Set-Cookie')).toBeNull();
  });

  it('sin X-Cliente no hay cookie', async () => {
    expect((await login()).headers.get('Set-Cookie')).toBeNull();
  });

  it('la cookie vale como credencial en lugar de Authorization', async () => {
    const r = await login('a@b.com', 'clave1234');
    const { token } = await r.json() as any;
    expect((await getUser({ Cookie: `${COOKIE_SESION}=${token}` })).status).toBe(200);
  });
});

describe('límite de intentos de login', () => {
  it(`tras ${LOGIN_MAX_INTENTOS} fallos responde 429 en español con Retry-After, incluso con la clave correcta`, async () => {
    for (let i = 0; i < LOGIN_MAX_INTENTOS; i++) expect((await login('a@b.com', 'incorrecta1')).status).toBe(401);
    const r = await login('a@b.com', 'incorrecta1');
    expect(r.status).toBe(429);
    expect(await r.text()).toMatch(/Demasiados intentos/);
    expect(Number(r.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect((await login()).status).toBe(429);
    // el alias antiguo comparte el límite
    expect((await login('a@b.com', 'clave1234', {}, '/login')).status).toBe(429);
  });

  it('otro email u otra IP no quedan bloqueados', async () => {
    for (let i = 0; i < LOGIN_MAX_INTENTOS; i++) await login('a@b.com', 'incorrecta1');
    expect((await login('a@b.com', 'clave1234', { 'CF-Connecting-IP': '9.9.9.9' })).status).toBe(200);
  });

  it('un login correcto borra los fallos', async () => {
    for (let i = 0; i < LOGIN_MAX_INTENTOS - 1; i++) await login('a@b.com', 'incorrecta1');
    expect((await login()).status).toBe(200);
    for (let i = 0; i < LOGIN_MAX_INTENTOS - 1; i++) expect((await login('a@b.com', 'incorrecta1')).status).toBe(401);
  });

  it('el contador se reinicia en la ventana siguiente y no distingue mayúsculas del email', async () => {
    const clave = claveLogin('1.1.1.1', 'A@B.com');
    expect(clave).toBe(claveLogin('1.1.1.1', 'a@b.com'));
    const t0 = 1_000_000 * 900;
    for (let i = 0; i < LOGIN_MAX_INTENTOS; i++) await loginFallido(db, clave, t0 + 10);
    expect(await loginBloqueado(db, clave, t0 + 20)).toBeGreaterThan(0);
    expect(await loginBloqueado(db, clave, t0 + 900)).toBe(0);
    await loginCorrecto(db, clave);
    expect(await loginBloqueado(db, clave, t0 + 20)).toBe(0);
  });
});

describe('CORS', () => {
  it('permite el origen del APK y expone X-Token-Renovado', async () => {
    const r = await app.fetch(new Request('https://mypr.test/api/getUser', {
      method: 'OPTIONS', headers: { Origin: 'https://localhost', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,x-cliente' },
    }), env);
    expect(r.headers.get('Access-Control-Allow-Origin')).toBe('https://localhost');
    expect(r.headers.get('Access-Control-Allow-Credentials')).toBe('true');
    expect(r.headers.get('Access-Control-Allow-Headers')).toMatch(/X-Cliente/i);
    const g = await app.fetch(new Request('https://mypr.test/api/getUser', { method: 'POST', body: '{}', headers: { Origin: 'http://localhost:5175' } }), env);
    expect(g.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:5175');
    expect(g.headers.get('Access-Control-Expose-Headers')).toMatch(/X-Token-Renovado/);
  });
});
