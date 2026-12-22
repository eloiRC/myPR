import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { app } from '../index';
import { crearD1 } from './helpers/d1Fake';
import { esquemaCon0023, esquemaCon0024 } from './helpers/esquema';
import { generateJWT } from '../jwt';
import { calcularResumen } from '../resumen';
import { calcularEstadisticas } from '../estadisticas/calcular';
import { offsetMadridMin } from '../comparar/calcular';
import { generarCodigo, hashCodigo, igualesConstante, normalizarCodigo, ALFABETO_CODIGO } from '../comparar/codigo';
import { zonaDeGrupo } from '../comparar/zonas';

const SECRETO = 'secreto-de-pruebas';
const ts = (iso: string) => Math.floor(Date.parse(iso) / 1000);
// Miércoles 2026-12-16: la última semana cerrada es la del lunes 7 al domingo 13 de diciembre
const AHORA = '2026-12-16T12:00:00Z';
const LUNES = ['2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07']; // las 4 semanas comunes del escenario
const dia = (lunes: string, suma: number) => new Date(Date.parse(lunes + 'T10:00:00Z') + suma * 86400000).toISOString();

let db: any;
let tokens: Record<number, string>;
const CORREO: Record<number, string> = { 1: 'eloi@secreto-uno.com', 2: 'marta@secreto-dos.com', 3: 'tercero@secreto-tres.com' };

const LOGIN_INTENTOS = 'CREATE TABLE IF NOT EXISTS LoginIntentos (Clave TEXT NOT NULL, Ventana INTEGER NOT NULL, Cuenta INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (Clave, Ventana))';
const esquema = () => [...esquemaCon0024(), LOGIN_INTENTOS];

async function crearBase(sql = esquema()) {
  db = crearD1(sql);
  await db.exec(`
    INSERT INTO Users (UserId, Email, Password) VALUES (1, '${CORREO[1]}', 'x'), (2, '${CORREO[2]}', 'x'), (3, '${CORREO[3]}', 'x');
    INSERT INTO GrupMuscular (GrupMuscularId, Nom) VALUES (1, 'Pectoral'), (2, 'Tríceps'), (3, 'Quàdriceps'), (4, 'Core'), (5, 'Hombros'), (6, 'Cardio raro');
    INSERT INTO Exercici (ExerciciId, Nom, UserId, GrupMuscular1, GrupMuscular2, Unitat, UsaPes) VALUES
      (1, 'Press banca', 1, 1, 2, 'reps', 1), (2, 'Plancha', 1, 4, NULL, 's', 0), (3, 'Sentadilla', 1, 3, NULL, 'reps', 1), (4, 'XXSecretoYo', 1, 5, NULL, 'reps', 1),
      (11, 'Press de banca', 2, 1, 2, 'reps', 1), (12, 'Plancha', 2, 4, NULL, 's', 0), (13, 'Sentadilla', 2, 3, NULL, 's', 0), (14, 'ZZSecretoOtro', 2, 5, NULL, 'reps', 1);
  `);
}

async function crearTokens() {
  tokens = {};
  for (const id of [1, 2, 3]) tokens[id] = await generateJWT({ email: CORREO[id], UserId: id }, SECRETO);
}

const env = () => ({ DB: db, jwt_secret: SECRETO } as any);
async function api(user: number, ruta: string, cuerpo: unknown = {}) {
  const res = await app.fetch(new Request('https://mypr.test/api/comparar/' + ruta, {
    method: 'POST', body: JSON.stringify(cuerpo), headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens[user]}` },
  }), env());
  const texto = await res.text();
  let json: any = null;
  try { json = JSON.parse(texto); } catch { /* no es JSON */ }
  return { status: res.status, json, texto, headers: res.headers };
}

const entreno = async (userId: number, iso: string) =>
  Number((await db.prepare('INSERT INTO Entreno (UserId, Data, CargaTotal, Nom) VALUES (?,?,?,?) RETURNING EntrenoId').bind(userId, ts(iso), 0, 'E').first()).EntrenoId);
const serie = (userId: number, entrenoId: number, ej: number, kg: number, reps: number, hecha = true) =>
  db.prepare('INSERT INTO Series (UserId, EntrenoId, ExerciciId, Kg, Reps, Carga, Completada) VALUES (?,?,?,?,?,?,?)').bind(userId, entrenoId, ej, kg, reps, kg * reps, hecha ? 1 : 0).run();
/** Sesión de dos series del ejercicio `ej` (más una del ejercicio secreto de cada cuenta). */
async function sesion(userId: number, iso: string, kg: number, extra: number | null = null) {
  const e = await entreno(userId, iso);
  const ej = userId === 1 ? 1 : 11;
  await serie(userId, e, ej, kg, 5); await serie(userId, e, ej, kg, 5);
  if (extra) await serie(userId, e, extra, 20, 5);
  return e;
}

/**
 * Escenario base. Persona 1: primera sesión el lunes 26 oct (press 70 kg). Persona 2: primera sesión el martes 10 nov (press 50 kg).
 * Las 4 semanas comunes empiezan el 16 nov. `u1`/`u2`: true = 2 días de entreno esa semana; false = 1 día.
 */
async function escenario(u1 = [true, false, true, true], u2 = [true, true, true, false]) {
  await sesion(1, '2026-10-26T10:00:00Z', 70);
  await sesion(2, '2026-11-10T10:00:00Z', 50);
  for (let i = 0; i < 4; i++) {
    const ultima = i === 3;
    await sesion(1, dia(LUNES[i], 0), ultima ? 80 : 75, 4);
    if (u1[i]) await sesion(1, dia(LUNES[i], 3), ultima ? 80 : 75);
    await sesion(2, dia(LUNES[i], 1), ultima ? 60 : 55, 14);
    if (u2[i]) await sesion(2, dia(LUNES[i], 4), ultima ? 60 : 55);
  }
}

/** Relación activa entre 1 (invita) y 2 (acepta). */
async function activar(marcas1 = true, marcas2 = true) {
  const inv = await api(1, 'invitar', { apodo: 'Eloi', marcas: marcas1 });
  expect(inv.status).toBe(200);
  const ac = await api(2, 'aceptar', { codigo: inv.json.codigo, apodo: 'Marta', marcas: marcas2 });
  expect(ac.status).toBe(200);
  const co = await api(1, 'confirmar', { id: inv.json.id });
  expect(co.status).toBe(200);
  return inv.json.id as string;
}
const datos = (user: number, id: string, extra: object = { semanas: 12 }) => api(user, 'datos', { id, tzOffsetMin: 0, ...extra });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(AHORA));
  await crearBase();
  await crearTokens();
});
afterEach(() => vi.useRealTimers());

describe('código de invitación', () => {
  it('genera 10 caracteres del alfabeto sin confundibles, distintos entre sí', () => {
    const vistos = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const c = generarCodigo();
      expect(c).toHaveLength(10);
      expect([...c].every((ch) => ALFABETO_CODIGO.includes(ch))).toBe(true);
      vistos.add(c);
    }
    expect(vistos.size).toBe(200);
    for (const raro of 'ILOU01') expect(ALFABETO_CODIGO).not.toContain(raro);
  });
  it('normaliza y hace hash determinista con clave; la comparación constante distingue', async () => {
    expect(normalizarCodigo(' k7qm-3xrt 9p ')).toBe('K7QM3XRT9P');
    const h = await hashCodigo('K7QM3XRT9P', SECRETO);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(await hashCodigo('K7QM3XRT9P', SECRETO)).toBe(h);
    expect(await hashCodigo('K7QM3XRT9P', 'otro')).not.toBe(h);
    expect(igualesConstante(h, h)).toBe(true);
    expect(igualesConstante(h, h.slice(0, -1) + (h.endsWith('0') ? '1' : '0'))).toBe(false);
    expect(igualesConstante('a', 'ab')).toBe(false);
  });
  it('zonas por nombre normalizado, con grafías históricas', () => {
    expect(zonaDeGrupo('Pectoral')).toBe('pecho');
    expect(zonaDeGrupo('Quàdriceps')).toBe('cuadriceps');
    expect(zonaDeGrupo('Bessons')).toBe('gemelos');
    expect(zonaDeGrupo('Gltuis')).toBe('femoral_gluteo');
    expect(zonaDeGrupo('Cardio raro')).toBe('otros');
  });
});

describe('flujo completo', () => {
  it('invitar, ver, aceptar, confirmar y terminar', async () => {
    const inv = await api(1, 'invitar', { apodo: '  Eloi ', marcas: true });
    expect(inv.status).toBe(200);
    expect(inv.json.codigo).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{2}$/);
    expect(inv.json.caducaEn).toBe(ts(AHORA) + 72 * 3600);
    expect(inv.headers.get('Cache-Control')).toBe('no-store');

    let e1 = await api(1, 'estado');
    expect(e1.json).toMatchObject({ v: 1, apodo: 'Eloi', relaciones: [{ id: inv.json.id, estado: 'invitada', rol: 'invita', apodo: null, misMarcas: true, marcasActivas: false }] });

    // Vista previa con minúsculas y espacios: solo el apodo de quien invita
    const vista = await api(2, 'codigo', { codigo: inv.json.codigo.toLowerCase().replaceAll('-', ' ') });
    expect(vista.json).toEqual({ apodo: 'Eloi', caducaEn: inv.json.caducaEn });
    expect((await api(1, 'estado')).json.relaciones[0].estado).toBe('invitada');

    const ac = await api(2, 'aceptar', { codigo: inv.json.codigo, apodo: 'Marta', marcas: false });
    expect(ac.json).toEqual({ id: inv.json.id, estado: 'por_confirmar' });

    e1 = await api(1, 'estado');
    expect(e1.json.relaciones[0]).toMatchObject({ estado: 'por_confirmar', rol: 'invita', apodo: 'Marta', marcasActivas: false });
    const e2 = await api(2, 'estado');
    expect(e2.json.relaciones[0]).toMatchObject({ estado: 'por_confirmar', rol: 'acepta', apodo: 'Eloi', misMarcas: false });

    expect((await api(1, 'confirmar', { id: inv.json.id })).json).toEqual({ id: inv.json.id, estado: 'activa' });
    expect((await api(1, 'estado')).json.relaciones[0]).toMatchObject({ estado: 'activa', caducaEn: null });

    expect((await api(2, 'terminar', { id: inv.json.id })).json).toEqual({ ok: true });
    expect((await api(1, 'estado')).json.relaciones).toEqual([]);
    expect((await api(2, 'estado')).json.relaciones).toEqual([]);
  });

  it('el perfil cambia el apodo y rechaza los invisibles; un id en el cuerpo se ignora', async () => {
    expect((await api(1, 'perfil', { apodo: ' Eloi ' })).json).toEqual({ apodo: 'Eloi' });
    expect((await api(1, 'perfil', { apodo: '\u200b\u200b' })).status).toBe(400);
    const e = await api(1, 'estado', { userId: 2 });
    expect(e.json.apodo).toBe('Eloi');
    expect((await api(1, 'datos', { id: 'abcdefgh-1', semanas: 12, tzOffsetMin: 0, userId: 2 })).status).toBe(400);
  });

  it('sin token da 401 y sin tabla 503', async () => {
    const r = await app.fetch(new Request('https://mypr.test/api/comparar/estado', { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } }), env());
    expect(r.status).toBe(401);
    await crearBase([...esquemaCon0023(), LOGIN_INTENTOS]);
    expect((await api(1, 'estado')).status).toBe(503);
  });
});

describe('códigos: usado, caducado, propio y mal escrito', () => {
  it('un código sirve una sola vez', async () => {
    const inv = await api(1, 'invitar', { apodo: 'Eloi', marcas: true });
    expect((await api(2, 'aceptar', { codigo: inv.json.codigo, apodo: 'Marta', marcas: true })).status).toBe(200);
    const otra = await api(3, 'aceptar', { codigo: inv.json.codigo, apodo: 'Tercero', marcas: true });
    expect(otra.status).toBe(404);
    expect(otra.json.motivo).toBe('invalido');
    expect((await api(3, 'codigo', { codigo: inv.json.codigo })).status).toBe(404);
    expect((await db.prepare('SELECT CodigoHash FROM ComparaRelacion').first()).CodigoHash).toBeNull();
  });
  it('caducado a las 72 h', async () => {
    const inv = await api(1, 'invitar', { apodo: 'Eloi', marcas: true });
    vi.setSystemTime(new Date(Date.parse(AHORA) + 71 * 3600 * 1000));
    expect((await api(2, 'codigo', { codigo: inv.json.codigo })).status).toBe(200);
    vi.setSystemTime(new Date(Date.parse(AHORA) + 73 * 3600 * 1000));
    expect((await api(2, 'aceptar', { codigo: inv.json.codigo, apodo: 'Marta', marcas: true })).status).toBe(404);
    expect((await api(1, 'estado')).json.relaciones).toEqual([]);
  });
  it('por confirmar caduca a los 7 días y ya no se puede confirmar', async () => {
    const inv = await api(1, 'invitar', { apodo: 'Eloi', marcas: true });
    await api(2, 'aceptar', { codigo: inv.json.codigo, apodo: 'Marta', marcas: true });
    vi.setSystemTime(new Date(Date.parse(AHORA) + 8 * 86400 * 1000));
    await crearTokens(); // el token de pruebas dura 7 días
    expect((await api(1, 'confirmar', { id: inv.json.id })).status).toBe(404);
  });
  it('el propio código da un mensaje distinto y no cuenta como fallo', async () => {
    const inv = await api(1, 'invitar', { apodo: 'Eloi', marcas: true });
    for (let i = 0; i < 12; i++) {
      const r = await api(1, 'aceptar', { codigo: inv.json.codigo, apodo: 'Eloi', marcas: true });
      expect(r.status).toBe(409);
      expect(r.json.motivo).toBe('propio');
    }
    expect((await api(1, 'codigo', { codigo: inv.json.codigo })).json.motivo).toBe('propio');
    expect((await db.prepare("SELECT COUNT(*) AS n FROM ComparaRelacion WHERE UserAcepta IS NOT NULL").first()).n).toBe(0);
  });
  it('mal escrito, demasiado corto o con caracteres raros: mismo mensaje', async () => {
    const inv = await api(1, 'invitar', { apodo: 'Eloi', marcas: true });
    const mal = inv.json.codigo.slice(0, -1) + (inv.json.codigo.endsWith('A') ? 'B' : 'A');
    for (const c of [mal, 'ABC', '!!!!', '??-??', 'A'.repeat(40)]) {
      const r = await api(2, 'aceptar', { codigo: c, apodo: 'Marta', marcas: true });
      expect(r.status).toBe(404);
      expect(r.json.error).toMatch(/no vale o ha caducado/);
    }
  });
  it('se guarda solo el hash: el código no está en ninguna tabla', async () => {
    const inv = await api(1, 'invitar', { apodo: 'Eloi', marcas: true });
    const fila = await db.prepare('SELECT * FROM ComparaRelacion').first();
    expect(fila.CodigoHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(fila)).not.toContain(normalizarCodigo(inv.json.codigo));
    expect(fila.CodigoHash).toBe(await hashCodigo(normalizarCodigo(inv.json.codigo), SECRETO));
  });
});

describe('aceptaciones simultáneas y parejas repetidas', () => {
  it('dos cuentas aceptan el mismo código a la vez: gana una', async () => {
    const inv = await api(1, 'invitar', { apodo: 'Eloi', marcas: true });
    const [a, b] = await Promise.all([
      api(2, 'aceptar', { codigo: inv.json.codigo, apodo: 'Marta', marcas: true }),
      api(3, 'aceptar', { codigo: inv.json.codigo, apodo: 'Tercero', marcas: true }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 404]);
    const ganador = a.status === 200 ? 2 : 3;
    expect(Number((await db.prepare('SELECT UserAcepta FROM ComparaRelacion').first()).UserAcepta)).toBe(ganador);
    expect((await db.prepare('SELECT COUNT(*) AS n FROM ComparaRelacion').first()).n).toBe(1);
  });
  it('la pareja no se repite en ningún sentido y el código sigue sin usar', async () => {
    await activar();
    const inv2 = await api(2, 'invitar', { apodo: 'Marta', marcas: true });
    const r = await api(1, 'aceptar', { codigo: inv2.json.codigo, apodo: 'Eloi', marcas: true });
    expect(r.status).toBe(409);
    expect(r.json.motivo).toBe('pareja');
    expect((await api(3, 'codigo', { codigo: inv2.json.codigo })).status).toBe(200); // sigue vivo
    const inv1 = await api(1, 'invitar', { apodo: 'Eloi', marcas: true });
    expect((await api(2, 'aceptar', { codigo: inv1.json.codigo, apodo: 'Marta', marcas: true })).status).toBe(409);
  });
  it('también cuenta la pareja en estado por confirmar', async () => {
    const inv = await api(1, 'invitar', { apodo: 'Eloi', marcas: true });
    await api(2, 'aceptar', { codigo: inv.json.codigo, apodo: 'Marta', marcas: true });
    const inv2 = await api(2, 'invitar', { apodo: 'Marta', marcas: true });
    expect((await api(1, 'aceptar', { codigo: inv2.json.codigo, apodo: 'Eloi', marcas: true })).status).toBe(409);
  });
});

describe('límites', () => {
  it('3 códigos abiertos', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) ids.push((await api(1, 'invitar', { apodo: 'Eloi', marcas: true })).json.id);
    const r = await api(1, 'invitar', { apodo: 'Eloi', marcas: true });
    expect(r.status).toBe(409);
    expect(r.json.motivo).toBe('limite_abiertos');
    await api(1, 'terminar', { id: ids[0] });
    expect((await api(1, 'invitar', { apodo: 'Eloi', marcas: true })).status).toBe(200);
  });
  it('tres peticiones a la vez no superan el tope de abiertos', async () => {
    const rs = await Promise.all(Array.from({ length: 6 }, () => api(1, 'invitar', { apodo: 'Eloi', marcas: true })));
    expect(rs.filter((r) => r.status === 200)).toHaveLength(3);
  });
  it('10 códigos creados al día, aunque se anulen', async () => {
    for (let i = 0; i < 10; i++) {
      const r = await api(1, 'invitar', { apodo: 'Eloi', marcas: true });
      expect(r.status).toBe(200);
      await api(1, 'terminar', { id: r.json.id });
    }
    const r = await api(1, 'invitar', { apodo: 'Eloi', marcas: true });
    expect(r.status).toBe(409);
    expect(r.json.motivo).toBe('limite_diario');
    expect((await db.prepare('SELECT COUNT(*) AS n FROM ComparaRelacion').first()).n).toBe(0);
    vi.setSystemTime(new Date(Date.parse(AHORA) + 86400 * 1000));
    expect((await api(1, 'invitar', { apodo: 'Eloi', marcas: true })).status).toBe(200);
  });
  it('10 relaciones activas: ni aceptar ni confirmar pasan del tope', async () => {
    const ins = db._db.prepare(`INSERT INTO ComparaRelacion (RelacionId, UserInvita, UserAcepta, Estado, CreadaEn) VALUES (?, 1, ?, 'activa', 1)`);
    for (let i = 0; i < 10; i++) ins.run(`rel-${i}-xxxxxxxx`, 100 + i);
    const inv = await api(2, 'invitar', { apodo: 'Marta', marcas: true });
    const r = await api(1, 'aceptar', { codigo: inv.json.codigo, apodo: 'Eloi', marcas: true });
    expect(r.status).toBe(409);
    expect(r.json.motivo).toBe('limite_relaciones');
    // Confirmar: 3 acepta el código de 2 (ahora 2 está en 0 activas) y 2 confirma; la persona 1 llena no puede confirmar a nadie
    const inv1 = await api(3, 'invitar', { apodo: 'Tercero', marcas: true });
    expect((await api(2, 'aceptar', { codigo: inv1.json.codigo, apodo: 'Marta', marcas: true })).status).toBe(200);
    db._db.prepare("UPDATE ComparaRelacion SET UserInvita = 1, UserAcepta = 2 WHERE RelacionId = ?").run(inv1.json.id);
    expect((await api(1, 'confirmar', { id: inv1.json.id })).status).toBe(409);
    expect((await db.prepare('SELECT Estado FROM ComparaRelacion WHERE RelacionId = ?').bind(inv1.json.id).first()).Estado).toBe('por_confirmar');
  });
});

describe('límite de intentos de código', () => {
  const fallo = (user: number, ruta: 'aceptar' | 'codigo' = 'aceptar') => api(user, ruta, { codigo: generarCodigo(), apodo: 'Marta', marcas: true });
  it('el undécimo fallo da 429 con Retry-After, también para el código bueno; otra cuenta no se ve afectada', async () => {
    const inv = await api(1, 'invitar', { apodo: 'Eloi', marcas: true });
    for (let i = 0; i < 10; i++) expect((await fallo(2)).status).toBe(404);
    const r = await fallo(2);
    expect(r.status).toBe(429);
    expect(Number(r.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect((await api(2, 'aceptar', { codigo: inv.json.codigo, apodo: 'Marta', marcas: true })).status).toBe(429);
    expect((await api(2, 'codigo', { codigo: inv.json.codigo })).status).toBe(429);
    expect((await api(3, 'codigo', { codigo: inv.json.codigo })).status).toBe(200);
  });
  it('/codigo también cuenta los fallos', async () => {
    for (let i = 0; i < 10; i++) expect((await fallo(2, 'codigo')).status).toBe(404);
    expect((await fallo(2, 'codigo')).status).toBe(429);
  });
  it('un acierto no reinicia el contador', async () => {
    for (let i = 0; i < 5; i++) await fallo(2);
    const inv = await api(1, 'invitar', { apodo: 'Eloi', marcas: true });
    expect((await api(2, 'aceptar', { codigo: inv.json.codigo, apodo: 'Marta', marcas: true })).status).toBe(200);
    const fila = await db.prepare("SELECT Cuenta FROM LoginIntentos WHERE Clave = 'cmp:2'").first();
    expect(Number(fila.Cuenta)).toBe(5);
  });
  it('se libera en la ventana siguiente', async () => {
    for (let i = 0; i < 10; i++) await fallo(2);
    expect((await fallo(2)).status).toBe(429);
    vi.setSystemTime(new Date(Date.parse(AHORA) + 16 * 60 * 1000));
    expect((await fallo(2)).status).toBe(404);
  });
});

describe('autorización: nadie ve una relación ajena', () => {
  const PETICIONES = (id: string) => [
    ['confirmar', { id }], ['ajustes', { id, marcas: false }], ['terminar', { id }], ['datos', { id, semanas: 12, tzOffsetMin: 0 }],
  ] as const;

  it('una tercera cuenta recibe el mismo 404 que con un id inexistente en cada endpoint, sea cual sea el estado', async () => {
    await escenario();
    const activa = await activar();
    const invitada = (await api(1, 'invitar', { apodo: 'Eloi', marcas: true })).json.id;
    // Una relación por confirmar de la persona 1 con una cuarta cuenta
    const ins = db._db.prepare("INSERT INTO ComparaRelacion (RelacionId, UserInvita, UserAcepta, Estado, CreadaEn, CaducaEn) VALUES (?, 1, 4, 'por_confirmar', 1, ?)");
    ins.run('por-confirmar-1', ts(AHORA) + 3600);
    for (const id of [activa, invitada, 'por-confirmar-1']) {
      for (const [ruta, cuerpo] of PETICIONES(id)) {
        const real = await api(3, ruta, cuerpo);
        const falso = await api(3, ruta, { ...cuerpo, id: 'inexistente-' + id.slice(0, 8) });
        expect(real.status, ruta).toBe(404);
        expect(real.json, ruta).toEqual(falso.json);
        expect(real.texto, ruta).toBe(falso.texto);
        expect(real.headers.get('content-type'), ruta).toBe(falso.headers.get('content-type'));
        expect(real.headers.get('cache-control'), ruta).toBe(falso.headers.get('cache-control'));
      }
    }
    // Las relaciones siguen intactas tras los intentos de la tercera cuenta
    expect((await db.prepare('SELECT COUNT(*) AS n FROM ComparaRelacion').first()).n).toBe(3);
    expect((await api(1, 'datos', { id: activa, semanas: 12, tzOffsetMin: 0 })).status).toBe(200);
    expect((await api(3, 'estado')).json.relaciones).toEqual([]);
  });

  it('por confirmar no da datos a ninguna de las dos partes', async () => {
    await escenario();
    const inv = await api(1, 'invitar', { apodo: 'Eloi', marcas: true });
    expect((await datos(1, inv.json.id)).status).toBe(404);
    await api(2, 'aceptar', { codigo: inv.json.codigo, apodo: 'Marta', marcas: true });
    expect((await datos(1, inv.json.id)).status).toBe(404);
    expect((await datos(2, inv.json.id)).status).toBe(404);
  });

  it('quien acepta no puede confirmar por el otro', async () => {
    const inv = await api(1, 'invitar', { apodo: 'Eloi', marcas: true });
    await api(2, 'aceptar', { codigo: inv.json.codigo, apodo: 'Marta', marcas: true });
    const r = await api(2, 'confirmar', { id: inv.json.id });
    expect(r.status).toBe(403);
    expect((await db.prepare('SELECT Estado FROM ComparaRelacion').first()).Estado).toBe('por_confirmar');
    expect((await api(1, 'confirmar', { id: inv.json.id })).status).toBe(200);
    expect((await api(1, 'confirmar', { id: inv.json.id })).status).toBe(200); // repetir es inocuo: sigue activa
  });

  it('tras terminar, la siguiente petición da 404 a las dos partes (lo termine quien lo termine)', async () => {
    await escenario();
    for (const quien of [1, 2]) {
      await db.exec('DELETE FROM ComparaRelacion');
      const id = await activar();
      expect((await datos(1, id)).status).toBe(200);
      expect((await datos(2, id)).status).toBe(200);
      expect((await api(quien, 'terminar', { id })).json).toEqual({ ok: true });
      for (const u of [1, 2]) {
        expect((await datos(u, id)).status).toBe(404);
        expect((await api(u, 'ajustes', { id, marcas: true })).status).toBe(404);
        expect((await api(u, 'terminar', { id })).status).toBe(404);
      }
      expect((await api(1, 'invitar', { apodo: 'Eloi', marcas: true })).status).toBe(200);
      await db.exec("DELETE FROM LoginIntentos WHERE Clave LIKE 'cmpc:%'");
    }
  });

  it('una relación caducada deja de existir para las dos partes', async () => {
    const inv = await api(1, 'invitar', { apodo: 'Eloi', marcas: true });
    vi.setSystemTime(new Date(Date.parse(AHORA) + 80 * 3600 * 1000));
    expect((await api(1, 'terminar', { id: inv.json.id })).status).toBe(404);
    expect((await api(1, 'ajustes', { id: inv.json.id, marcas: true })).status).toBe(404);
  });
});

describe('datos: privacidad de las respuestas', () => {
  const recorrer = (x: unknown, f: (k: string | null, v: unknown) => void, k: string | null = null) => {
    f(k, x);
    if (Array.isArray(x)) x.forEach((v) => recorrer(v, f, k));
    else if (x && typeof x === 'object') for (const [kk, v] of Object.entries(x)) recorrer(v, f, kk);
  };

  it('ninguna respuesta lleva UserId, Email, EntrenoId, fechas de días concretos ni nombres de ejercicios no comunes', async () => {
    await escenario();
    const id = await activar();
    // Una sesión actual (fuera del período) que además es la fecha de entrenos concretos
    await sesion(1, '2026-12-14T10:00:00Z', 90, 4);
    await sesion(2, '2026-12-15T10:00:00Z', 90, 14);

    const fechasEntreno = new Set<string>();
    for (const f of db._db.prepare('SELECT Data FROM Entreno').all() as any[]) fechasEntreno.add(new Date(f.Data * 1000).toISOString().slice(0, 10));

    const respuestas = [
      await api(1, 'estado'), await api(2, 'estado'), await api(1, 'perfil', { apodo: 'Eloi' }),
      await api(1, 'ajustes', { id, marcas: true }),
      await datos(1, id), await datos(2, id), await datos(1, id, { semanas: null }), await datos(2, id, { semanas: 4 }), await datos(1, id, { desde: '2026-11-18', hasta: '2026-12-10' }),
    ];
    const inv = await api(3, 'invitar', { apodo: 'Tercero', marcas: true });
    respuestas.push(inv, await api(1, 'codigo', { codigo: inv.json.codigo }));
    respuestas.push(await api(1, 'aceptar', { codigo: inv.json.codigo, apodo: 'Eloi', marcas: true })); // 409 o 200
    for (const r of respuestas) {
      expect(r.status, r.texto).toBeLessThan(500);
      recorrer(r.json, (k, v) => {
        if (k) expect(k, 'clave prohibida').not.toMatch(/user|mail|entreno|password|hash/i);
        if (typeof v === 'string') {
          if (k === 'desde' || k === 'hasta' || k === 'disponibleDesde') return; // límites de semana: se comprueban abajo
          expect(v).not.toMatch(/secreto-(uno|dos|tres)/);
          expect(v).not.toMatch(/SecretoYo|SecretoOtro/);
          expect(fechasEntreno.has(v), `fecha de un día de entreno: ${v}`).toBe(false);
        }
      });
    }
    // Las únicas fechas de /datos son límites de semana: el desde es lunes y el hasta, domingo
    for (const r of [await datos(1, id), await datos(2, id)]) {
      const p = r.json.periodo;
      expect(new Date(p.desde + 'T00:00:00Z').getUTCDay()).toBe(1);
      expect(new Date(p.hasta + 'T00:00:00Z').getUTCDay()).toBe(0);
      const fechas = (r.texto.match(/\d{4}-\d{2}-\d{2}/g) ?? []);
      expect(fechas.sort()).toEqual([p.desde, p.hasta].sort());
    }
  });
});

describe('datos: período', () => {
  it('semanas cerradas con inicio justo: la semana en curso nunca entra y las cifras coinciden con Estadísticas', async () => {
    await escenario();
    await sesion(1, '2026-12-14T10:00:00Z', 90, 4); // semana en curso: no debe contar
    await sesion(2, '2026-12-15T10:00:00Z', 90, 14);
    const id = await activar();
    const r = await datos(1, id);
    expect(r.json.periodo).toEqual({ desde: '2026-11-16', hasta: '2026-12-13', semanas: 4, recortado: true, recorte: 'inicio' });
    expect(r.json.otro).toEqual({ apodo: 'Marta' });
    // Persona 1: 7 sesiones en las 4 semanas (la 2.ª semana solo 1 día); persona 2: 7 sesiones; 2 series + 1 secreta el lunes
    const est = await calcularEstadisticas(db, 1, ts(AHORA), { desde: '2026-11-16', hasta: '2026-12-13', tzOffsetMin: 0 });
    expect(r.json.ritmo.yo.sesiones).toBe(est.totales.sesiones);
    expect(r.json.ritmo.yo.series).toBe(est.totales.series);
    const est2 = await calcularEstadisticas(db, 2, ts(AHORA), { desde: '2026-11-16', hasta: '2026-12-13', tzOffsetMin: 0 });
    expect(r.json.ritmo.otro.sesiones).toBe(est2.totales.sesiones);
    expect(r.json.ritmo.otro.series).toBe(est2.totales.series);
    expect(r.json.juntos).toEqual({ sesiones: est.totales.sesiones + est2.totales.sesiones, series: est.totales.series + est2.totales.series, semanasALaVez: 2 });
  });

  it('con menos semanas pedidas que comunes no se recorta; con más, sí', async () => {
    await escenario();
    const id = await activar();
    const dos = await datos(1, id, { semanas: 4 });
    expect(dos.json.periodo).toMatchObject({ desde: '2026-11-16', semanas: 4, recortado: false, recorte: null });
    const mas = await datos(1, id, { semanas: 52 });
    expect(mas.json.periodo).toMatchObject({ desde: '2026-11-16', semanas: 4, recortado: true, recorte: 'inicio' });
  });

  it('fechas de un solo día se amplían a su semana; las manuales siempre acaban en domingo cerrado', async () => {
    await escenario();
    const id = await activar();
    const uno = await datos(1, id, { desde: '2026-12-10', hasta: '2026-12-10' });
    expect(uno.json.periodo).toEqual({ desde: '2026-12-07', hasta: '2026-12-13', semanas: 1, recortado: false, recorte: null });
    expect(uno.json.constancia.ganador).toBeNull(); // menos de 4 semanas: sin veredicto
    expect(uno.json.constancia.yo.porSemana).toEqual([true]);
    // Un rango que acaba en el futuro se corta en el último domingo
    const fut = await datos(1, id, { desde: '2026-11-16', hasta: '2027-06-01' });
    expect(fut.json.periodo).toMatchObject({ desde: '2026-11-16', hasta: '2026-12-13', semanas: 4 });
    // Rango dentro de la semana en curso: no hay semanas
    const hoy = await datos(1, id, { desde: '2026-12-14', hasta: '2026-12-16' });
    expect(hoy.status).toBe(200);
    expect(hoy.json).toMatchObject({ periodo: null, constancia: null, ritmo: null, zonas: null, ejercicios: null, juntos: null });
  });

  it('antes de la primera semana común: periodo null y disponibleDesde con el lunes de la primera semana cerrada', async () => {
    await sesion(1, '2026-12-14T10:00:00Z', 70);
    await sesion(2, '2026-12-15T10:00:00Z', 50); // ambos empiezan esta semana: el lunes 21 empieza la primera semana completa
    const id = await activar();
    const r = await datos(1, id);
    expect(r.json).toMatchObject({ periodo: null, disponibleDesde: '2026-12-28', constancia: null });
    // Quien empezó un lunes: su semana cerrada estará lista el lunes siguiente
    await db.exec('DELETE FROM Series; DELETE FROM Entreno;');
    await sesion(1, '2026-12-14T10:00:00Z', 70);
    await sesion(2, '2026-12-14T11:00:00Z', 50);
    expect((await datos(2, id)).json.disponibleDesde).toBe('2026-12-21');
  });

  it('sin entrenos de una de las dos cuentas no hay período', async () => {
    await sesion(1, '2026-11-02T10:00:00Z', 70);
    const id = await activar();
    expect((await datos(1, id)).json).toMatchObject({ periodo: null, disponibleDesde: null });
  });

  it('tope de 156 semanas, también en fechas manuales (se conserva el final)', async () => {
    await sesion(1, '2019-01-07T10:00:00Z', 50);
    await sesion(2, '2019-01-07T11:00:00Z', 50);
    await escenario();
    const id = await activar();
    const manual = await datos(1, id, { desde: '2000-01-01', hasta: '2026-12-13' });
    expect(manual.json.periodo).toMatchObject({ hasta: '2026-12-13', semanas: 156, recortado: true, recorte: 'maximo' });
    expect(manual.json.periodo.desde).toBe('2023-12-18'); // 155 semanas antes del lunes 7 de diciembre de 2026
    expect(manual.json.constancia.yo.porSemana).toHaveLength(156);
    const todo = await datos(1, id, { semanas: null });
    expect(todo.json.periodo).toMatchObject({ semanas: 156, recortado: false, recorte: null });
  });

  it('el servidor fija el huso (Europe/Madrid): variar tzOffsetMin en la petición no cambia la respuesta', async () => {
    await sesion(1, '2026-10-26T10:00:00Z', 70);
    await sesion(2, '2026-10-26T11:00:00Z', 70);
    // Domingo 13 a las 23:30 UTC = lunes 14 a las 00:30 en Madrid (invierno): semana en curso, no cuenta; con 22:30 UTC sí
    await sesion(1, '2026-12-13T23:30:00Z', 70);
    await sesion(1, '2026-12-13T22:30:00Z', 70);
    const id = await activar();
    const base = await api(1, 'datos', { id, semanas: 4, tzOffsetMin: 0 });
    expect(base.json.ritmo.yo.sesiones).toBe(1);
    for (const tz of [-840, -300, 60, 120, 325, 840]) {
      const r = await api(1, 'datos', { id, semanas: 4, tzOffsetMin: tz });
      expect(r.status).toBe(200);
      expect(r.json).toEqual(base.json);
    }
    const manual = await api(1, 'datos', { id, desde: '2026-12-01', hasta: '2026-12-13', tzOffsetMin: 0 });
    expect(await api(1, 'datos', { id, desde: '2026-12-01', hasta: '2026-12-13', tzOffsetMin: -720 })).toMatchObject({ json: manual.json });
  });
  it('offsetMadridMin sigue el horario de verano real', () => {
    expect(offsetMadridMin(Date.parse('2026-12-16T12:00:00Z'))).toBe(60);
    expect(offsetMadridMin(Date.parse('2026-07-16T12:00:00Z'))).toBe(120);
    expect(offsetMadridMin(Date.parse('2026-03-29T00:59:59Z'))).toBe(60);
    expect(offsetMadridMin(Date.parse('2026-03-29T01:00:00Z'))).toBe(120);
    expect(offsetMadridMin(Date.parse('2026-10-25T00:59:59Z'))).toBe(120);
    expect(offsetMadridMin(Date.parse('2026-10-25T01:00:00Z'))).toBe(60);
  });
  it('si hoy es domingo, la semana en curso tampoco entra', async () => {
    await escenario();
    await sesion(1, '2026-12-14T10:00:00Z', 90); await sesion(1, '2026-12-17T10:00:00Z', 90);
    await sesion(2, '2026-12-15T10:00:00Z', 90); await sesion(2, '2026-12-18T10:00:00Z', 90);
    vi.setSystemTime(new Date('2026-12-20T20:00:00Z'));
    await crearTokens();
    const id = await activar();
    const r = (await datos(1, id)).json;
    expect(r.periodo).toMatchObject({ desde: '2026-11-16', hasta: '2026-12-13', semanas: 4 });
    expect(r.ritmo.yo.sesiones).toBe(7);
  });
});

describe('datos: constancia', () => {
  const get = async (u1: boolean[], u2: boolean[]) => {
    await escenario(u1, u2);
    const id = await activar();
    return (await datos(1, id)).json;
  };
  it('gana quien tiene más semanas cumplidas', async () => {
    const j = await get([true, true, true, false], [true, false, false, true]);
    expect(j.constancia).toMatchObject({ ganador: 'yo', motivo: 'semanas', yo: { cumplidas: 3, racha: 3 }, otro: { cumplidas: 2, racha: 1 } });
    expect(j.constancia.yo.porSemana).toEqual([true, true, true, false]);
  });
  it('empate a semanas: decide la racha más larga', async () => {
    const j = await get([true, false, true, true], [true, true, true, false]);
    expect(j.constancia).toMatchObject({ ganador: 'otro', motivo: 'racha', yo: { cumplidas: 3, racha: 2 }, otro: { cumplidas: 3, racha: 3 } });
  });
  it('empate total', async () => {
    const j = await get([true, true, false, false], [false, false, true, true]);
    expect(j.constancia).toMatchObject({ ganador: 'empate', motivo: null, yo: { cumplidas: 2, racha: 2 }, otro: { cumplidas: 2, racha: 2 } });
  });
  it('un entreno vacío o sin series hechas hoy no cuenta como día de entreno', async () => {
    await escenario([true, false, true, true], [true, true, true, true]);
    await entreno(1, dia(LUNES[1], 5)); // semana 2 de la persona 1: un entreno vacío no cumple la semana
    const e = await entreno(1, dia(LUNES[1], 6)); await serie(1, e, 1, 80, 5, false); // y uno con series sin hacer de un día pasado SÍ cuenta (regla de Estadísticas)
    const id = await activar();
    const j = (await datos(1, id)).json;
    expect(j.constancia.yo.porSemana).toEqual([true, true, true, true]);
    await db.prepare('DELETE FROM Series WHERE EntrenoId = ?').bind(e).run();
    expect((await datos(1, id)).json.constancia.yo.porSemana).toEqual([true, false, true, true]);
  });
});

describe('datos: ritmo y zonas', () => {
  it('series y sesiones por persona, duración sin datos suficientes y zonas por grupo', async () => {
    await escenario();
    const id = await activar();
    const j = (await datos(1, id)).json;
    expect(j.ritmo.yo.duracion).toEqual({ mediaSeg: null, totalSeg: null, medidas: 0 });
    const zona = (z: string) => j.zonas.find((x: any) => x.id === z);
    expect(j.zonas.map((z: any) => z.id).slice(0, 8)).toEqual(['pecho', 'hombros', 'brazos', 'core', 'cuadriceps', 'gemelos', 'femoral_gluteo', 'espalda']);
    // Press banca (pecho y brazos) 2 series por sesión: 7 sesiones de la persona 1 en el período; la persona 2 igual
    expect(zona('pecho')).toMatchObject({ yo: 14, otro: 14 });
    expect(zona('brazos')).toMatchObject({ yo: 14, otro: 14 });
    // Los ejercicios secretos (hombros) aparecen como zona, no por su nombre
    expect(zona('hombros').yo).toBe(4);
    expect(zona('hombros').otro).toBe(4);
    expect(j.zonas.find((x: any) => x.id === 'otros')).toBeUndefined();
  });
  it('la duración usa la regla de Estadísticas (3 sesiones medidas o más)', async () => {
    await escenario();
    // Tres sesiones de la persona 1 con horas reales: 40 minutos de la primera a la última serie
    const e = db._db.prepare("SELECT EntrenoId FROM Entreno WHERE UserId = 1 AND Data >= ? AND (SELECT COUNT(*) FROM Series S WHERE S.EntrenoId = Entreno.EntrenoId) = 3 ORDER BY Data").all(ts('2026-11-16T00:00:00Z')) as any[];
    const base = ts('2026-11-16T10:00:00Z');
    for (const x of e.slice(0, 3)) {
      const filas = db._db.prepare('SELECT SerieId FROM Series WHERE EntrenoId = ? ORDER BY SerieId').all(x.EntrenoId) as any[];
      filas.forEach((f, i) => db._db.prepare('UPDATE Series SET FetaEl = ? WHERE SerieId = ?').run(base + (i === 0 ? 0 : i === filas.length - 1 ? 2400 : 1200), f.SerieId));
    }
    const id = await activar();
    const j = (await datos(1, id)).json;
    expect(j.ritmo.yo.duracion).toEqual({ mediaSeg: 2400, totalSeg: 7200, medidas: 3 });
    expect(j.ritmo.otro.duracion.mediaSeg).toBeNull();
  });
});

describe('datos: ejercicios en común y marcas', () => {
  it('empareja por nombre normalizado y misma medida, con el nombre de quien consulta y la mejora de cada uno', async () => {
    await escenario();
    // La plancha de ambos tiene una sola sesión y la sentadilla tiene medida distinta: no cuentan
    for (const [u, ej] of [[1, 2], [2, 12]] as const) { const e = await entreno(u, dia(LUNES[3], 2)); await serie(u, e, ej, 0, 60); }
    for (const [u, ej, d] of [[1, 3, 1], [1, 3, 2], [2, 13, 1], [2, 13, 2]] as const) { const e = await entreno(u, dia(LUNES[2], d + 1)); await serie(u, e, ej, u === 1 ? 100 : 0, 30); }
    const id = await activar();
    const yo = (await datos(1, id)).json.ejercicios;
    expect(yo.activo).toBe(true);
    expect(yo.total).toBe(1);
    expect(yo.lista).toEqual([{
      nombre: 'Press banca', unitat: 'reps', usaPes: true, mejor: 'yo',
      yo: { kg: 80, cantidad: 5, mejora: 10 }, otro: { kg: 60, cantidad: 5, mejora: 10 },
    }]);
    const otro = (await datos(2, id)).json.ejercicios;
    expect(otro.lista[0]).toMatchObject({ nombre: 'Press de banca', mejor: 'otro', yo: { kg: 60 }, otro: { kg: 80 } });
    expect(JSON.stringify([yo, otro])).not.toMatch(/Plancha|Sentadilla|Secreto/);
  });
  it('hace falta 2 sesiones de cada persona en el período', async () => {
    await sesion(1, '2026-10-26T10:00:00Z', 70);
    await sesion(2, '2026-10-27T10:00:00Z', 50);
    await sesion(1, dia(LUNES[0], 0), 75);
    await sesion(2, dia(LUNES[0], 1), 55);
    await sesion(1, dia(LUNES[1], 0), 75); // la persona 2 solo tiene una sesión en el período
    const id = await activar();
    expect((await datos(1, id)).json.ejercicios).toEqual({ activo: true, total: 0, lista: [] });
  });
  it('empate de marcas', async () => {
    await escenario();
    await db.exec('UPDATE Series SET Kg = 80 WHERE UserId = 2 AND Kg = 60');
    const id = await activar();
    expect((await datos(1, id)).json.ejercicios.lista[0].mejor).toBe('igual');
  });
  it('una marca desactivada por cualquiera de los dos lados apaga los ejercicios para ambos y el resto sigue', async () => {
    await escenario();
    const id = await activar();
    expect((await api(1, 'ajustes', { id, marcas: false })).json).toEqual({ id, misMarcas: false, marcasActivas: false });
    const j1 = (await datos(1, id)).json; const j2 = (await datos(2, id)).json;
    expect(j1.ejercicios).toEqual({ activo: false, motivo: 'yo', total: 0, lista: [] });
    expect(j2.ejercicios).toEqual({ activo: false, motivo: 'otro', total: 0, lista: [] });
    expect(j1.ritmo.yo.sesiones).toBeGreaterThan(0);
    expect(j2.constancia).not.toBeNull();
    expect((await api(1, 'estado')).json.relaciones[0]).toMatchObject({ misMarcas: false, marcasActivas: false });
    expect((await api(2, 'estado')).json.relaciones[0]).toMatchObject({ misMarcas: true, marcasActivas: false });
    // Apagar otra vez es inocuo
    expect((await api(1, 'ajustes', { id, marcas: false })).status).toBe(200);
    // Reactivar exige 24 h: no se puede activar un instante para ver y volver a apagar
    const espera = await api(1, 'ajustes', { id, marcas: true });
    expect(espera.status).toBe(409);
    expect(espera.json.motivo).toBe('marcas_espera');
    expect(espera.json.reintentarEnSeg).toBeGreaterThan(80000);
    expect((await datos(1, id)).json.ejercicios.activo).toBe(false);
    // La otra parte lo apaga también; pasadas 24 h cada uno puede reactivar las suyas y solo si las dos están activas hay marcas
    await api(2, 'ajustes', { id, marcas: false });
    vi.setSystemTime(new Date(Date.parse(AHORA) + 25 * 3600 * 1000));
    await crearTokens();
    expect((await api(1, 'ajustes', { id, marcas: true })).json).toEqual({ id, misMarcas: true, marcasActivas: false });
    expect((await datos(1, id)).json.ejercicios).toMatchObject({ activo: false, motivo: 'otro' });
    expect((await api(2, 'ajustes', { id, marcas: true })).json.marcasActivas).toBe(true);
    expect((await datos(1, id)).json.ejercicios.activo).toBe(true);
  });
  it('quien acepta con marcas desactivadas las apaga desde el principio', async () => {
    await escenario();
    const id = await activar(true, false);
    expect((await datos(1, id)).json.ejercicios).toMatchObject({ activo: false, motivo: 'otro' });
    // La espera de 24 h cuenta desde que aceptó
    expect((await api(2, 'ajustes', { id, marcas: true })).status).toBe(409);
  });
});

describe('Resumen: campo comparar', () => {
  it('cuenta activas y personas por confirmar, y da el apodo si hay una sola', async () => {
    expect((await calcularResumen(db, 1, ts(AHORA), 0)).comparar).toEqual({ activas: 0, porConfirmar: 0 });
    const inv = await api(1, 'invitar', { apodo: 'Eloi', marcas: true });
    expect((await calcularResumen(db, 1, ts(AHORA), 0)).comparar).toEqual({ activas: 0, porConfirmar: 0 });
    await api(2, 'aceptar', { codigo: inv.json.codigo, apodo: 'Marta', marcas: true });
    expect((await calcularResumen(db, 1, ts(AHORA), 0)).comparar).toEqual({ activas: 0, porConfirmar: 1, apodo: 'Marta' });
    expect((await calcularResumen(db, 2, ts(AHORA), 0)).comparar).toEqual({ activas: 0, porConfirmar: 0 }); // quien acepta no tiene aviso
    await api(1, 'confirmar', { id: inv.json.id });
    expect((await calcularResumen(db, 1, ts(AHORA), 0)).comparar).toEqual({ activas: 1, porConfirmar: 0, apodo: 'Marta' });
    expect((await calcularResumen(db, 2, ts(AHORA), 0)).comparar).toEqual({ activas: 1, porConfirmar: 0, apodo: 'Eloi' });
    expect((await calcularResumen(db, 3, ts(AHORA), 0)).comparar).toEqual({ activas: 0, porConfirmar: 0 });
  });
  it('sin la tabla el campo se omite y el resumen responde igual', async () => {
    await crearBase(esquemaCon0023());
    const r = await calcularResumen(db, 1, ts(AHORA), 0);
    expect(r.comparar).toBeUndefined();
    expect('comparar' in r).toBe(false);
    expect(r.entrenosTotal).toBe(0);
  });
});

describe('revisión de seguridad A3', () => {
  it('duración redondeada: la media a 5 min y el total a 30 min (restar rangos no da la sesión exacta)', async () => {
    await escenario();
    const filas = db._db.prepare("SELECT EntrenoId FROM Entreno WHERE UserId = 1 AND Data >= ? AND (SELECT COUNT(*) FROM Series S WHERE S.EntrenoId = Entreno.EntrenoId) = 3 ORDER BY Data").all(ts('2026-11-16T00:00:00Z')) as any[];
    const base = ts('2026-11-16T10:00:00Z');
    for (const x of filas.slice(0, 3)) {
      const ss = db._db.prepare('SELECT SerieId FROM Series WHERE EntrenoId = ? ORDER BY SerieId').all(x.EntrenoId) as any[];
      ss.forEach((q, i) => db._db.prepare('UPDATE Series SET FetaEl = ? WHERE SerieId = ?').run(base + (i === 0 ? 0 : i === ss.length - 1 ? 2501 : 1200), q.SerieId));
    }
    const id = await activar();
    const d = (await datos(1, id)).json.ritmo.yo.duracion; // 3 × 2501 s = 7503 s
    expect(d).toEqual({ mediaSeg: 2400, totalSeg: 7200, medidas: 3 });
    expect(d.mediaSeg % 300).toBe(0); expect(d.totalSeg % 1800).toBe(0);
  });

  it('límite de intentos atómico: una ráfaga de 30 solo deja pasar 10', async () => {
    const rs = await Promise.all(Array.from({ length: 30 }, () => api(2, 'aceptar', { codigo: generarCodigo(), apodo: 'Marta', marcas: true })));
    expect(rs.filter((r) => r.status === 404)).toHaveLength(10);
    expect(rs.filter((r) => r.status === 429)).toHaveLength(20);
    expect(Number((await db.prepare("SELECT Cuenta FROM LoginIntentos WHERE Clave = 'cmp:2'").first()).Cuenta)).toBe(10);
  });

  it('datos tiene un límite de uso razonable por cuenta, y las peticiones no autorizadas no lo gastan', async () => {
    await escenario();
    const id = await activar();
    for (let i = 0; i < 20; i++) expect((await api(3, 'datos', { id, semanas: 4, tzOffsetMin: 0 })).status).toBe(404);
    for (let i = 0; i < 60; i++) expect((await datos(1, id, { semanas: 4 })).status).toBe(200);
    const r = await datos(1, id, { semanas: 4 });
    expect(r.status).toBe(429);
    expect(r.json.motivo).toBe('uso');
    expect(Number(r.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect((await datos(2, id, { semanas: 4 })).status).toBe(200); // cada cuenta tiene el suyo
    vi.setSystemTime(new Date(Date.parse(AHORA) + 16 * 60 * 1000));
    await crearTokens();
    expect((await datos(1, id, { semanas: 4 })).status).toBe(200);
  });

  it('apodos: invisibles, braille en blanco, marcas apiladas, alfabetos mezclados y longitud en caracteres', async () => {
    for (const malo of ['\u115F\u1160', '\uFFA0\uFFA0', '\u2800\u2800', 'a' + '\u0301'.repeat(18), 'M\u0430rta', 'a\u034Fb', 'ab\uFE0F', '\u{1D54F}'.repeat(21)]) {
      expect((await api(1, 'perfil', { apodo: malo })).status, JSON.stringify(malo)).toBe(400);
    }
    expect((await api(1, 'perfil', { apodo: '\u{1D54F}'.repeat(11) })).status).toBe(200); // 11 caracteres, 22 unidades UTF-16
    expect((await api(1, 'perfil', { apodo: 'Мария' })).status).toBe(200); // un solo alfabeto
  });

  it('una pareja caducada no bloquea una invitación nueva', async () => {
    const inv = await api(1, 'invitar', { apodo: 'Eloi', marcas: true });
    await api(2, 'aceptar', { codigo: inv.json.codigo, apodo: 'Marta', marcas: true });
    vi.setSystemTime(new Date(Date.parse(AHORA) + 8 * 86400 * 1000));
    await crearTokens();
    const inv2 = await api(2, 'invitar', { apodo: 'Marta', marcas: true });
    expect((await api(1, 'aceptar', { codigo: inv2.json.codigo, apodo: 'Eloi', marcas: true })).status).toBe(200);
  });

  it('dos confirmar a la vez: las dos dicen activa', async () => {
    const inv = await api(1, 'invitar', { apodo: 'Eloi', marcas: true });
    await api(2, 'aceptar', { codigo: inv.json.codigo, apodo: 'Marta', marcas: true });
    const [a, b] = await Promise.all([api(1, 'confirmar', { id: inv.json.id }), api(1, 'confirmar', { id: inv.json.id })]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(b.json).toEqual({ id: inv.json.id, estado: 'activa' });
  });

  it('al confirmar también cuenta el tope de relaciones de quien aceptó', async () => {
    const inv = await api(1, 'invitar', { apodo: 'Eloi', marcas: true });
    await api(2, 'aceptar', { codigo: inv.json.codigo, apodo: 'Marta', marcas: true });
    const ins = db._db.prepare("INSERT INTO ComparaRelacion (RelacionId, UserInvita, UserAcepta, Estado, CreadaEn) VALUES (?, ?, 2, 'activa', 1)");
    for (let i = 0; i < 10; i++) ins.run(`otra-${i}-xxxxxxxx`, 100 + i);
    const r = await api(1, 'confirmar', { id: inv.json.id });
    expect(r.status).toBe(409);
    expect(r.json.motivo).toBe('limite_relaciones');
    expect((await db.prepare('SELECT Estado FROM ComparaRelacion WHERE RelacionId = ?').bind(inv.json.id).first()).Estado).toBe('por_confirmar');
  });

  it('el código y su hash no se escriben en ningún log', async () => {
    const espias = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m));
    const inv = await api(1, 'invitar', { apodo: 'Eloi', marcas: true });
    await api(3, 'codigo', { codigo: inv.json.codigo });
    await api(2, 'aceptar', { codigo: inv.json.codigo, apodo: 'Marta', marcas: true });
    await api(2, 'aceptar', { codigo: 'MALO-MALO-MA', apodo: 'Marta', marcas: true });
    const hash = await hashCodigo(normalizarCodigo(inv.json.codigo), SECRETO);
    const volcado = espias.flatMap((e) => e.mock.calls).map((c) => c.map(String).join(' ')).join('\n');
    espias.forEach((e) => e.mockRestore());
    expect(volcado).not.toContain(normalizarCodigo(inv.json.codigo));
    expect(volcado).not.toContain(inv.json.codigo);
    expect(volcado).not.toContain(hash);
    expect(volcado).not.toContain('MALO');
  });

  it('el generador descarta los bytes sesgados (>= 240)', () => {
    let llamadas = 0;
    const espia = vi.spyOn(crypto, 'getRandomValues').mockImplementation(((a: Uint8Array) => { a.fill(llamadas++ === 0 ? 250 : 5); return a; }) as any);
    const c = generarCodigo();
    espia.mockRestore();
    expect(c).toBe(ALFABETO_CODIGO[5].repeat(10));
  });

  it('sin secreto del servidor no hay hash', async () => {
    await expect(hashCodigo('ABCDEFGHJK', undefined)).rejects.toThrow();
    await expect(hashCodigo('ABCDEFGHJK', '')).rejects.toThrow();
  });

  it('más de 30 ejercicios comunes: total real y lista de 30', async () => {
    await sesion(1, '2026-10-26T10:00:00Z', 70); await sesion(2, '2026-11-10T10:00:00Z', 50);
    for (let i = 0; i < 32; i++) {
      await db.prepare('INSERT INTO Exercici (ExerciciId, Nom, UserId, GrupMuscular1, Unitat, UsaPes) VALUES (?,?,?,1,?,1)').bind(100 + i, `Comun${String(i).padStart(2, '0')}`, 1, 'reps').run();
      await db.prepare('INSERT INTO Exercici (ExerciciId, Nom, UserId, GrupMuscular1, Unitat, UsaPes) VALUES (?,?,?,1,?,1)').bind(200 + i, `comun${String(i).padStart(2, '0')}`, 2, 'reps').run();
    }
    for (const [u, off] of [[1, 100], [2, 200]] as const) for (const d of [0, 2]) {
      const e = await entreno(u, dia(LUNES[0], d + (u === 2 ? 1 : 0)));
      for (let i = 0; i < 32; i++) await serie(u, e, off + i, 40 + i, 5);
    }
    const id = await activar();
    const j = (await datos(1, id)).json.ejercicios;
    expect(j.total).toBe(32);
    expect(j.lista).toHaveLength(30);
  });

  it('un grupo sin zona de solo la otra persona crea «Otros» con 0 para ti', async () => {
    await escenario();
    await db.exec("UPDATE Exercici SET GrupMuscular2 = 6 WHERE ExerciciId = 14");
    const id = await activar();
    const z = (await datos(1, id)).json.zonas;
    expect(z.find((x: any) => x.id === 'otros')).toMatchObject({ nombre: 'Otros', yo: 0, otro: 4 });
    await db.exec("UPDATE Exercici SET GrupMuscular2 = NULL WHERE ExerciciId = 14");
    expect((await datos(1, id)).json.zonas.find((x: any) => x.id === 'otros')).toBeUndefined();
  });
});

describe('mejor marca: a igual peso decide la cantidad', () => {
  const mejor = async (sql: string | null, medida: 'press' | 'plancha' = 'press') => {
    await crearBase();
    await escenario();
    if (medida === 'plancha') {
      for (const [u, ej, s] of [[1, 2, 60], [1, 2, 90], [2, 12, 90], [2, 12, 120]] as const) { const e = await entreno(u, dia(LUNES[1], u + 1)); await serie(u, e, ej, 0, s); }
    }
    if (sql) await db.exec(sql);
    const id = await activar();
    const l = (await datos(1, id)).json.ejercicios.lista as any[];
    return l.find((x) => (medida === 'press' ? x.usaPes : !x.usaPes));
  };
  it('80×5 contra 80×10 no es «igual»', async () => {
    await db.exec('SELECT 1').catch(() => null);
    expect((await mejor("UPDATE Series SET Kg = 80, Reps = 10 WHERE UserId = 2 AND Kg = 60"))).toMatchObject({ mejor: 'otro', yo: { kg: 80, cantidad: 5 }, otro: { kg: 80, cantidad: 10 } });
  });
  it('80×10 propio contra 80×5 ajeno gana quien consulta', async () => {
    expect(await mejor("UPDATE Series SET Kg = 80, Reps = 5 WHERE UserId = 2 AND Kg = 60; UPDATE Series SET Reps = 10 WHERE UserId = 1 AND Kg = 80")).toMatchObject({ mejor: 'yo' });
  });
  it('«igual» solo con el mismo peso y la misma cantidad', async () => {
    expect(await mejor("UPDATE Series SET Kg = 80, Reps = 5 WHERE UserId = 2 AND Kg = 60")).toMatchObject({ mejor: 'igual' });
  });
  it('más peso gana aunque tenga menos repeticiones', async () => {
    expect(await mejor("UPDATE Series SET Kg = 100, Reps = 1 WHERE UserId = 2 AND Kg = 60")).toMatchObject({ mejor: 'otro' });
  });
  it('sin peso (plancha en segundos) gana la mayor cantidad', async () => {
    expect(await mejor(null, 'plancha')).toMatchObject({ nombre: 'Plancha', usaPes: false, mejor: 'otro', yo: { kg: 0, cantidad: 90 }, otro: { kg: 0, cantidad: 120 } });
    expect(await mejor("UPDATE Series SET Reps = 120 WHERE UserId = 1 AND ExerciciId = 2", 'plancha')).toMatchObject({ mejor: 'igual' });
    expect(await mejor("UPDATE Series SET Reps = 150 WHERE UserId = 1 AND ExerciciId = 2", 'plancha')).toMatchObject({ mejor: 'yo' });
  });
});
