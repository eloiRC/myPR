import { describe, it, expect } from 'vitest';
import { app } from '../index';
import { crearD1 } from './helpers/d1Fake';
import { esquemaCon0023, esquemaCon0024, sentenciasMigracion } from './helpers/esquema';
import { generateJWT } from '../jwt';
import { getEstadisticas, getRecords } from '../estadisticas/schema';
import { comparaDatos, comparaInvitar } from '../comparar/schema';

const columnas = (db: any, tabla: string): string[] => db._db.prepare(`PRAGMA table_info(${tabla})`).all().map((c: any) => c.name);

describe('esquema de pruebas con 0023 y 0024', () => {
  it('0023 añade Series.FetaEl', () => {
    const db = crearD1(esquemaCon0023());
    expect(columnas(db, 'Series')).toContain('FetaEl');
  });

  it('0024 crea ComparaPerfil y ComparaRelacion con sus índices', () => {
    const db: any = crearD1(esquemaCon0024());
    expect(columnas(db, 'ComparaPerfil')).toEqual(['UserId', 'Apodo', 'ActualizadoEn']);
    expect(columnas(db, 'ComparaRelacion')).toEqual(expect.arrayContaining(['RelacionId', 'UserInvita', 'UserAcepta', 'CodigoHash', 'Estado', 'MarcasInvita', 'MarcasAcepta', 'CreadaEn', 'CaducaEn', 'ActivaDesde']));
    const indices = db._db.prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'ComparaRelacion'`).all().map((i: any) => i.name);
    expect(indices).toEqual(expect.arrayContaining(['idx_compara_codigo', 'idx_compara_pareja', 'idx_compara_invita', 'idx_compara_acepta']));
  });

  it('el índice de pareja impide repetirla en cualquier sentido y un usuario consigo mismo', () => {
    const db: any = crearD1(esquemaCon0024());
    const ins = db._db.prepare(`INSERT INTO ComparaRelacion (RelacionId, UserInvita, UserAcepta, Estado, CreadaEn) VALUES (?, ?, ?, 'activa', 1)`);
    ins.run('a', 1, 2);
    expect(() => ins.run('b', 2, 1)).toThrow(/UNIQUE/);
    expect(() => ins.run('c', 3, 3)).toThrow(/CHECK/);
    ins.run('d', 1, 3);
  });

  it('rechaza un Estado inválido y un código de invitación repetido', () => {
    const db: any = crearD1(esquemaCon0024());
    const ins = db._db.prepare(`INSERT INTO ComparaRelacion (RelacionId, UserInvita, Estado, CodigoHash, CreadaEn) VALUES (?, ?, ?, ?, 1)`);
    expect(() => ins.run('a', 1, 'pendiente', 'h1')).toThrow(/CHECK/);
    ins.run('b', 1, 'invitada', 'h1');
    expect(() => ins.run('c', 2, 'invitada', 'h1')).toThrow(/UNIQUE/);
    ins.run('d', 2, 'invitada', null);
    ins.run('e', 3, 'invitada', null); // sin código (ya usado): se permiten varias
  });

  it('es idempotente: aplicar 0024 dos veces no falla', () => {
    expect(() => crearD1([...esquemaCon0024(), ...sentenciasMigracion('0024_comparar.sql')])).not.toThrow();
  });
});

describe('rutas nuevas bajo el middleware de sesión', () => {
  const env: any = { DB: crearD1(esquemaCon0024()), jwt_secret: 'secreto-de-pruebas' };
  const post = (ruta: string, token?: string) => app.fetch(new Request('https://mypr.test' + ruta, { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) } }), env);

  it('una ruta de /api/ sin token da 401 aunque no exista (el middleware va primero)', async () => {
    for (const ruta of ['/api/getEstadisticas', '/api/getRecords', '/api/comparar/estado', '/api/comparar/datos', '/api/ruta-inventada']) expect((await post(ruta)).status).toBe(401);
  });
  it('un token falso o mal firmado también da 401', async () => {
    const malo = await generateJWT({ email: 'a@b.com', UserId: 1 }, 'otro-secreto');
    expect((await post('/api/getEstadisticas', malo)).status).toBe(401);
    expect((await post('/api/comparar/estado', 'no.es.un.jwt')).status).toBe(401);
  });
  it('los registros nuevos no declaran rutas todavía y, cuando lo hagan, deben ir después del middleware', () => {
    const rutas = (app as any).routes as { method: string; path: string }[];
    const iMiddleware = rutas.findIndex((r) => r.method === 'ALL' && r.path === '/api/*');
    expect(iMiddleware).toBeGreaterThanOrEqual(0);
    const nuevas = rutas.map((r, i) => ({ ...r, i })).filter((r) => /^\/api\/(getEstadisticas|getRecords|comparar\/)/.test(r.path));
    for (const r of nuevas) expect(r.i).toBeGreaterThan(iMiddleware);
  });
});

describe('contratos zod', () => {
  it('getEstadisticas valida fechas reales, orden y desfase', () => {
    expect(getEstadisticas.safeParse({ desde: '2026-11-22', hasta: '2026-12-21', tzOffsetMin: 60 }).success).toBe(true);
    expect(getEstadisticas.safeParse({ desde: null, hasta: '2026-12-21', tzOffsetMin: -300 }).success).toBe(true);
    expect(getEstadisticas.safeParse({ desde: '2026-02-30', hasta: '2026-12-21', tzOffsetMin: 0 }).success).toBe(false);
    expect(getEstadisticas.safeParse({ desde: '0001-01-01', hasta: '2026-12-21', tzOffsetMin: 0 }).success).toBe(false);
    expect(getEstadisticas.safeParse({ desde: '2026-12-22', hasta: '2026-12-21', tzOffsetMin: 0 }).success).toBe(false);
    expect(getEstadisticas.safeParse({ desde: null, hasta: '2026-12-21', tzOffsetMin: 900 }).success).toBe(false);
    expect(getRecords.safeParse({ tzOffsetMin: 60 }).success).toBe(true);
  });
  it('comparaDatos: fechas reales, orden, exclusión mutua y campos desconocidos', () => {
    const base = { id: 'abcdefgh-1', tzOffsetMin: 60 };
    expect(comparaDatos.safeParse({ ...base, desde: '2026-01-05', hasta: '2026-03-29' }).success).toBe(true);
    expect(comparaDatos.safeParse({ ...base, semanas: null }).success).toBe(true);
    for (const malo of [
      { ...base, desde: '2026-02-30', hasta: '2026-03-01' },
      { ...base, desde: '2026-99-99', hasta: '2026-03-01' },
      { ...base, desde: '2026-12-10', hasta: '2026-01-01' },
      { ...base, desde: '1999-12-31', hasta: '2026-01-01' },
      { ...base, semanas: 7, desde: '2026-01-05', hasta: '2026-03-29' },
      { ...base, semanas: 12, desde: '2026-01-05', hasta: '2026-03-29' },
      { ...base, semanas: 12, extra: 1 },
      { ...base, desde: '2026-01-05', hasta: '2026-03-29', userId: 3 },
    ]) expect(comparaDatos.safeParse(malo).success).toBe(false);
  });
  it('apodo: normaliza, recorta y rechaza invisibles y caracteres de control', () => {
    expect(comparaInvitar.parse({ apodo: '  Marta  ', marcas: true }).apodo).toBe('Marta');
    expect(comparaInvitar.parse({ apodo: 'Jose\u0301', marcas: true }).apodo).toBe('Jos\u00e9');
    for (const malo of ['\u200b\u200b', '\u3164\u3164', '\u202eatraM', 'Ma\nrta', 'Ma\u2028rta', 'Ma\u2029rta', 'ab\u0000', '..', '\u3164a', 'E\u200b', 'x'.repeat(21)]) {
      expect(comparaInvitar.safeParse({ apodo: malo, marcas: true }).success, JSON.stringify(malo)).toBe(false);
    }
    expect(comparaInvitar.safeParse({ apodo: '田中', marcas: true }).success).toBe(true);
    expect(comparaInvitar.safeParse({ apodo: 'R2', marcas: true }).success).toBe(true);
  });
  it('comparar valida apodo y periodo', () => {
    expect(comparaInvitar.safeParse({ apodo: 'Eloi', marcas: true }).success).toBe(true);
    expect(comparaInvitar.safeParse({ apodo: 'E', marcas: true }).success).toBe(false);
    expect(comparaDatos.safeParse({ id: 'abcdefgh-1', semanas: 12, tzOffsetMin: 60 }).success).toBe(true);
    expect(comparaDatos.safeParse({ id: 'abcdefgh-1', semanas: 7, tzOffsetMin: 60 }).success).toBe(false);
  });
});
