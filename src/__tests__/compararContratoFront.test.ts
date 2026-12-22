// Contrato Worker ↔ cliente de Comparar: se ejecuta el cliente REAL (services/comparar.ts + apiFetch + normalizadores + traducción de errores)
// contra el Worker REAL (`app.fetch` con D1 de pruebas). Si el Worker cambia un nombre, un tipo, un motivo o un código HTTP, falla aquí
// en vez de enseñar ceros («Femoral y glúteo» valía 0 por un id distinto) o un mensaje equivocado en la app.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { app } from '../index';
import { crearD1 } from './helpers/d1Fake';
import { esquemaCon0023, esquemaCon0024 } from './helpers/esquema';
import { generateJWT } from '../jwt';
import { ApiError } from '../../mypr-fr/src/services/api';
import * as cliente from '../../mypr-fr/src/services/comparar';
import { errorDeAccion, motivoFallo } from '../../mypr-fr/src/composables/useComparar';
import { valoresZonas, errorApodo, ZONAS_RADAR } from '../../mypr-fr/src/utils/comparar';
import { ZONAS } from '../comparar/zonas';
import { REDONDEO_MEDIA_SEG, REDONDEO_TOTAL_SEG } from '../comparar/calcular';

const SECRETO = 'secreto-de-pruebas';
const ts = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const AHORA = '2026-12-16T12:00:00Z';
const AHORA_S = ts(AHORA);
const LUNES = ['2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07'];
const dia = (lunes: string, suma: number) => new Date(Date.parse(lunes + 'T10:00:00Z') + suma * 86400000).toISOString();
const CORREO: Record<number, string> = { 1: 'eloi@x.com', 2: 'marta@x.com', 3: 'tercero@x.com' };
const LOGIN_INTENTOS = 'CREATE TABLE IF NOT EXISTS LoginIntentos (Clave TEXT NOT NULL, Ventana INTEGER NOT NULL, Cuenta INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (Clave, Ventana))';

let db: any;
let tokens: Record<number, string> = {};
let actual = 1; // usuario cuyo token usa el cliente

async function crearBase(esquema = [...esquemaCon0024(), LOGIN_INTENTOS]) {
  db = crearD1(esquema);
  await db.exec(`
    INSERT INTO Users (UserId, Email, Password) VALUES (1, '${CORREO[1]}', 'x'), (2, '${CORREO[2]}', 'x'), (3, '${CORREO[3]}', 'x');
    INSERT INTO GrupMuscular (GrupMuscularId, Nom) VALUES (1, 'Pectoral'), (2, 'Tríceps'), (3, 'Quàdriceps'), (4, 'Core'), (5, 'Isquios'), (6, 'Glúteos'), (7, 'Dorsal'), (8, 'Cardio raro');
    INSERT INTO Exercici (ExerciciId, Nom, UserId, GrupMuscular1, GrupMuscular2, Unitat, UsaPes) VALUES
      (1, 'Press banca', 1, 1, 2, 'reps', 1), (2, 'Plancha', 1, 4, NULL, 's', 0), (3, 'Peso muerto rumano', 1, 5, 6, 'reps', 1), (4, 'Remo', 1, 7, NULL, 'reps', 1), (5, 'Raro', 1, 8, NULL, 'reps', 1),
      (11, 'Press de banca', 2, 1, 2, 'reps', 1), (12, 'Plancha', 2, 4, NULL, 's', 0), (13, 'Peso muerto rumano', 2, 5, 6, 'reps', 1), (14, 'Remo', 2, 7, NULL, 'reps', 1), (15, 'Raro', 2, 8, NULL, 'reps', 1);
  `);
}

const entreno = async (userId: number, iso: string) =>
  Number((await db.prepare('INSERT INTO Entreno (UserId, Data, CargaTotal, Nom) VALUES (?,?,?,?) RETURNING EntrenoId').bind(userId, ts(iso), 0, 'E').first()).EntrenoId);
const serie = (userId: number, entrenoId: number, ej: number, kg: number, reps: number, fetaEl: number | null = null) =>
  db.prepare('INSERT INTO Series (UserId, EntrenoId, ExerciciId, Kg, Reps, Carga, Completada, FetaEl) VALUES (?,?,?,?,?,?,1,?)').bind(userId, entrenoId, ej, kg, reps, kg * reps, fetaEl).run();

/** Sesión con todos los ejercicios del usuario (zonas: pecho, core, femoral y glúteo, espalda, otros) y 3 series con hora (duración 3000 s). */
async function sesion(userId: number, iso: string, kg: number) {
  const e = await entreno(userId, iso);
  const base = userId === 1 ? 0 : 10;
  const t0 = ts(iso);
  await serie(userId, e, base + 1, kg, 5, t0); await serie(userId, e, base + 1, kg, 5, t0 + 600);
  await serie(userId, e, base + 2, 0, 60, t0 + 1200);
  await serie(userId, e, base + 3, kg, 8, t0 + 1800); await serie(userId, e, base + 4, kg, 8, t0 + 2400); await serie(userId, e, base + 5, kg, 8, t0 + 3000);
}
async function escenario() {
  await sesion(1, '2026-10-26T10:00:00Z', 70);
  await sesion(2, '2026-11-10T10:00:00Z', 50);
  for (let i = 0; i < 4; i++) {
    await sesion(1, dia(LUNES[i], 0), i === 3 ? 80 : 75); await sesion(1, dia(LUNES[i], 3), i === 3 ? 80 : 75);
    await sesion(2, dia(LUNES[i], 1), i === 3 ? 60 : 55); if (i < 3) await sesion(2, dia(LUNES[i], 4), 55);
  }
}

/** Acepta `fetch` como lo haría el navegador y lo sirve el Worker real */
function instalarFetch(esquemaSinTablas = false) {
  vi.stubGlobal('localStorage', { getItem: (k: string) => (k === 'token' ? tokens[actual] ?? null : null), setItem() {}, removeItem() {} });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const ruta = new URL(url, 'https://mypr.test').pathname;
    return app.fetch(new Request('https://mypr.test' + ruta, init), { DB: db, jwt_secret: SECRETO } as any);
  });
  void esquemaSinTablas;
}
const como = <T>(user: number, f: () => Promise<T>) => { actual = user; return f(); };
const fallo = async (f: () => Promise<unknown>): Promise<ApiError> => { try { await f(); } catch (e) { expect(e).toBeInstanceOf(ApiError); return e as ApiError; } throw new Error('debía fallar'); };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(AHORA));
  await crearBase();
  for (const id of [1, 2, 3]) tokens[id] = await generateJWT({ email: CORREO[id], UserId: id }, SECRETO);
  instalarFetch();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/** Relación activa 1 (invita) ↔ 2 (acepta) usando solo el cliente */
async function activar(marcas1 = true, marcas2 = true) {
  const inv = await como(1, () => cliente.crearInvitacion('Eloi', marcas1));
  await como(2, () => cliente.aceptarCodigo(inv.codigo, 'Marta', marcas2));
  await como(1, () => cliente.confirmarRelacion(inv.id));
  return inv.id;
}

describe('flujo completo con el cliente real', () => {
  it('invitar, probar, aceptar, confirmar: tipos y caducidades en milisegundos', async () => {
    const inv = await como(1, () => cliente.crearInvitacion('Eloi', true));
    expect(inv.codigo).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{2}$/);
    expect(inv.caducaEn).toBe((AHORA_S + 72 * 3600) * 1000);
    const vista = await como(2, () => cliente.probarCodigo(inv.codigo.toLowerCase().replace(/-/g, ' ')));
    expect(vista).toEqual({ apodo: 'Eloi', caducaEn: inv.caducaEn });

    let e1 = await como(1, () => cliente.pedirEstado());
    expect(e1.apodo).toBe('Eloi');
    expect(e1.relaciones).toEqual([{ id: inv.id, estado: 'invitada', rol: 'invita', apodo: null, misMarcas: true, marcasActivas: false, caducaEn: inv.caducaEn }]);

    await como(2, () => cliente.aceptarCodigo(inv.codigo, 'Marta', false));
    e1 = await como(1, () => cliente.pedirEstado());
    expect(e1.relaciones[0]).toMatchObject({ estado: 'por_confirmar', rol: 'invita', apodo: 'Marta', misMarcas: true, marcasActivas: false });
    expect(e1.relaciones[0].caducaEn).toBe((AHORA_S + 7 * 86400) * 1000);
    const e2 = await como(2, () => cliente.pedirEstado());
    expect(e2.relaciones[0]).toMatchObject({ estado: 'por_confirmar', rol: 'acepta', apodo: 'Eloi', misMarcas: false });

    await como(1, () => cliente.confirmarRelacion(inv.id));
    const act = (await como(1, () => cliente.pedirEstado())).relaciones[0];
    expect(act).toMatchObject({ estado: 'activa', caducaEn: null, marcasActivas: false, misMarcas: true });
  });

  it('datos: la salida real pasa el normalizador sin perder nada (zonas con ids reales, marcas, mejora, recorte, redondeos)', async () => {
    await escenario();
    const id = await activar();
    const c = await como(1, () => cliente.pedirDatos(id, { semanas: 12 }));
    expect(c.otroApodo).toBe('Marta');
    expect(c.periodo).toEqual({ desde: '2026-11-16', hasta: '2026-12-13', semanas: 4, recortado: true, recorte: 'inicio' });
    expect(c.disponibleDesde).toBeNull();

    // constancia: porSemana de booleanos, ganador y motivo coherentes con las cifras
    expect(c.constancia!.yo.porSemana).toEqual([true, true, true, true]);
    expect(c.constancia!.otro.porSemana).toEqual([true, true, true, false]);
    expect([c.constancia!.yo.cumplidas, c.constancia!.otro.cumplidas]).toEqual([4, 3]);
    expect(c.constancia).toMatchObject({ ganador: 'yo', motivo: 'semanas', minDias: 2 });
    expect([c.constancia!.yo.actual, c.constancia!.otro.actual]).toEqual([4, 0]); // la otra falló la última semana

    // extras: volumen redondeado, récords y hora (la hora solo se enseña con 3 sesiones con hora real)
    expect(c.extras).not.toBeNull();
    expect(c.extras!.volumen.yo.mediaSemanaKg % 100).toBe(0);
    expect(c.extras!.volumen.yo.totalKg % 1000).toBe(0);
    expect(c.extras!.records.yo).toBeGreaterThanOrEqual(0);
    for (const q of ['yo', 'otro'] as const) {
      const h = c.extras!.hora[q];
      if (h.manana !== null) expect(h.manana + h.tarde! + h.noche!).toBe(100); else expect(h.n).toBeLessThan(3);
    }

    // ritmo y duración (6 series, 3000 s por sesión, redondeos de privacidad)
    expect(c.ritmo!.yo.sesiones).toBe(8);
    expect(c.ritmo!.yo.duracion!.medidas).toBe(8);
    expect(c.ritmo!.yo.duracion!.mediaSeg! % REDONDEO_MEDIA_SEG).toBe(0);
    expect(c.ritmo!.yo.duracion!.totalSeg! % REDONDEO_TOTAL_SEG).toBe(0);

    // zonas: las ocho ids del Worker llegan y ninguna se pierde; «femoral_gluteo» tiene valor (antes valía 0)
    expect(c.zonas.map((z) => z.id).filter((i) => i !== 'otros')).toEqual(ZONAS.map((z) => z.id));
    expect(ZONAS_RADAR.map((z) => z.id)).toEqual(ZONAS.map((z) => z.id));
    const filas = valoresZonas(c.zonas, 'series', c.periodo!.semanas);
    const fem = filas.find((f) => f.id === 'femoral_gluteo')!;
    expect(fem.yo).toBeGreaterThan(0);
    expect(fem.otro).toBeGreaterThan(0);
    for (const f of filas) expect(c.zonas.find((z) => z.id === f.id)).toBeDefined();
    expect(c.zonas.some((z) => z.id === 'otros' && z.yo > 0 && z.otro > 0)).toBe(true);

    // ejercicios en común: nombre propio, kg numéricos, mejora con marca previa, quién gana
    expect(c.ejercicios).toMatchObject({ activo: true, motivo: null });
    const press = c.ejercicios!.lista.find((x) => x.nombre === 'Press banca')!;
    expect(press).toMatchObject({ unitat: 'reps', usaPes: true, mejor: 'yo' });
    expect(press.yo).toEqual({ kg: 80, cantidad: 5, mejora: 10 });
    expect(press.otro).toEqual({ kg: 60, cantidad: 5, mejora: 10 });
    const plancha = c.ejercicios!.lista.find((x) => x.nombre === 'Plancha')!;
    expect(plancha).toMatchObject({ unitat: 's', usaPes: false, mejor: 'igual' });
    expect(c.ejercicios!.total).toBe(c.ejercicios!.lista.length);
    expect(c.ejercicios!.lista.some((x) => x.nombre === 'Press de banca')).toBe(false); // nunca la variante de la otra persona

    expect(c.juntos).toEqual({ sesiones: 15, series: 90, semanasALaVez: 3 });
  });

  it('marcas apagadas: activo false con el motivo; el cliente lo conserva', async () => {
    await escenario();
    const id = await activar(true, false);
    const c = await como(1, () => cliente.pedirDatos(id, { semanas: 12 }));
    expect(c.ejercicios).toEqual({ activo: false, motivo: 'otro', total: 0, lista: [] });
    const d = await como(2, () => cliente.pedirDatos(id, { semanas: 12 }));
    expect(d.ejercicios).toMatchObject({ activo: false, motivo: 'yo' });
  });

  it('sin semana común: periodo null, disponibleDesde con fecha y el resto null/vacío', async () => {
    await sesion(1, '2026-12-08T10:00:00Z', 70); await sesion(2, '2026-12-10T10:00:00Z', 50);
    const id = await activar();
    const c = await como(1, () => cliente.pedirDatos(id, { semanas: 12 }));
    expect(c.periodo).toBeNull();
    expect(c.disponibleDesde).toBe('2026-12-21');
    expect([c.constancia, c.ritmo, c.ejercicios, c.juntos]).toEqual([null, null, null, null]);
    expect(c.zonas).toEqual([]);
  });

  it('rango manual: el cliente envía desde/hasta y recibe el período ampliado a semanas', async () => {
    await escenario();
    const id = await activar();
    const c = await como(1, () => cliente.pedirDatos(id, { desde: '2026-11-18', hasta: '2026-12-09' }));
    expect(c.periodo).toMatchObject({ desde: '2026-11-16', hasta: '2026-12-13', semanas: 4 });
  });

  it('el desfase horario del cliente no cambia la respuesta (el servidor usa Europe/Madrid)', async () => {
    await escenario();
    const id = await activar();
    const crudo = async (tz: number) => (await app.fetch(new Request('https://mypr.test/api/comparar/datos', {
      method: 'POST', body: JSON.stringify({ id, semanas: 12, tzOffsetMin: tz }), headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens[1]}` },
    }), { DB: db, jwt_secret: SECRETO } as any)).text();
    expect(await crudo(-840)).toBe(await crudo(840));
  });
});

describe('errores del Worker traducidos por el cliente', () => {
  it('404 de un código mal escrito y código propio (409 propio)', async () => {
    const inv = await como(1, () => cliente.crearInvitacion('Eloi', true));
    const malo = await como(2, () => fallo(() => cliente.probarCodigo('ABCD-EFGH-JK')));
    expect([malo.status, malo.motivo]).toEqual([404, 'invalido']);
    expect(errorDeAccion(malo)).toMatchObject({ tipo: 'codigo' });
    const propio = await como(1, () => fallo(() => cliente.aceptarCodigo(inv.codigo, 'Eloi', true)));
    expect([propio.status, propio.motivo]).toEqual([409, 'propio']);
    expect(errorDeAccion(propio).tipo).toBe('propio');
  });

  it('409 pareja, limite_abiertos, limite_diario y limite_relaciones llegan con su motivo', async () => {
    await activar();
    const otra = await como(1, () => cliente.crearInvitacion('Eloi', true));
    const pareja = await como(2, () => fallo(() => cliente.aceptarCodigo(otra.codigo, 'Marta', true)));
    expect([pareja.status, pareja.motivo]).toEqual([409, 'pareja']);
    expect(errorDeAccion(pareja).tipo).toBe('pareja');
    await como(1, () => cliente.terminarRelacion(otra.id));

    await como(3, async () => { for (let i = 0; i < 3; i++) await cliente.crearInvitacion('Tres', true); });
    const abiertos = await como(3, () => fallo(() => cliente.crearInvitacion('Tres', true)));
    expect([abiertos.status, abiertos.motivo]).toEqual([409, 'limite_abiertos']);
    expect(errorDeAccion(abiertos)).toMatchObject({ tipo: 'limite' });
    expect(errorDeAccion(abiertos).mensaje).toContain('3 códigos');

    // 10 códigos al día: se anulan los abiertos para llegar al tope diario (3 ya creados + 7)
    await como(3, async () => {
      for (const r of (await cliente.pedirEstado()).relaciones) await cliente.terminarRelacion(r.id);
      for (let i = 0; i < 7; i++) { const c = await cliente.crearInvitacion('Tres', true); await cliente.terminarRelacion(c.id); }
    });
    const diario = await como(3, () => fallo(() => cliente.crearInvitacion('Tres', true)));
    expect([diario.status, diario.motivo]).toEqual([409, 'limite_diario']);
    expect(errorDeAccion(diario).mensaje).toContain('10 códigos');
  });

  it('terminar NO es idempotente: la segunda llamada da 404 (el cliente lo trata como éxito)', async () => {
    const id = await activar();
    await como(1, () => cliente.terminarRelacion(id));
    const e = await como(2, () => fallo(() => cliente.terminarRelacion(id)));
    expect(e.status).toBe(404);
    expect(motivoFallo(e)).toBe('desaparecida');
    // y los datos de una relación terminada dan el mismo 404 a las dos partes
    for (const u of [1, 2]) expect((await como(u, () => fallo(() => cliente.pedirDatos(id, { semanas: 12 })))).status).toBe(404);
  });

  it('403 al confirmar quien aceptó; 409 estado al confirmar una invitación aún sin aceptar', async () => {
    const inv = await como(1, () => cliente.crearInvitacion('Eloi', true));
    const sinNada = await como(1, () => fallo(() => cliente.confirmarRelacion(inv.id)));
    expect([sinNada.status, sinNada.motivo]).toEqual([409, 'estado']);
    expect(errorDeAccion(sinNada, 'relacion').tipo).toBe('estado');
    await como(2, () => cliente.aceptarCodigo(inv.codigo, 'Marta', true));
    const prohibido = await como(2, () => fallo(() => cliente.confirmarRelacion(inv.id)));
    expect(prohibido.status).toBe(403);
    expect(errorDeAccion(prohibido, 'relacion').mensaje).toContain('quien envió el código');
    const ajena = await como(3, () => fallo(() => cliente.confirmarRelacion(inv.id)));
    expect(ajena.status).toBe(404);
  });

  it('409 marcas_espera con reintentarEnSeg: apagar es inmediato, encender exige 24 h', async () => {
    const id = await activar();
    await como(1, () => cliente.cambiarMarcas(id, false));
    const e = await como(1, () => fallo(() => cliente.cambiarMarcas(id, true)));
    expect([e.status, e.motivo]).toEqual([409, 'marcas_espera']);
    expect(e.reintentarEnSeg).toBeGreaterThan(86000);
    expect(errorDeAccion(e).mensaje).toContain('24 h');
  });

  it('429 de códigos con reintentarEnSeg; 429 de uso de datos con el mismo campo', async () => {
    const id = await activar();
    let ultimo: ApiError | null = null;
    await como(3, async () => { for (let i = 0; i < 11; i++) { try { await cliente.probarCodigo('ABCD-EFGH-JK'); } catch (e) { ultimo = e as ApiError; } } });
    expect(ultimo!.status).toBe(429);
    expect(typeof ultimo!.reintentarEnSeg).toBe('number');
    expect(ultimo!.reintentarEnSeg).toBeGreaterThan(0);
    expect(errorDeAccion(ultimo!).mensaje).toMatch(/min/);

    let uso: ApiError | null = null;
    await como(1, async () => { for (let i = 0; i < 61; i++) { try { await cliente.pedirDatos(id, { semanas: 4 }); } catch (e) { uso = e as ApiError; } } });
    expect(uso!.status).toBe(429);
    expect(uso!.motivo).toBe('uso');
    expect(motivoFallo(uso)).toBe('uso');
    expect(uso!.reintentarEnSeg).toBeGreaterThan(0);
  });

  it('400 por un apodo que el servidor rechaza: el cliente lo valida igual antes de enviar', async () => {
    const malos = ['a', 'a'.repeat(21), '\u115F\u1160', 'Mаrta' /* cirílica */, '\u2800\u2800', 'ab\u200Bc'];
    for (const apodo of malos) {
      expect(errorApodo(apodo), JSON.stringify(apodo)).not.toBeNull();
      const e = await como(1, () => fallo(() => cliente.crearInvitacion(apodo, true)));
      expect(e.status).toBe(400);
      expect(errorDeAccion(e).mensaje).toContain('apodo');
    }
    for (const bueno of ['Eloi', 'Ana María', '𝕏𝕏', 'Joan_99']) {
      expect(errorApodo(bueno), bueno).toBeNull();
      const r = await como(1, () => cliente.guardarApodo(bueno));
      expect(r).toBeUndefined();
    }
  });

  it('sin la migración 0024 el Worker responde 503 y el cliente lo trata como «pronto»', async () => {
    await crearBase([...esquemaCon0023(), LOGIN_INTENTOS]);
    const e = await como(1, () => fallo(() => cliente.pedirEstado()));
    expect(e.status).toBe(503);
    expect(motivoFallo(e)).toBe('pronto');
    expect(errorDeAccion(e).mensaje).toContain('disponible en breve');
  });
});
