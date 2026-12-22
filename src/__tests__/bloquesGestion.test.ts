// Borrar el plan desde su pantalla (/api/block/delete).
import { describe, it, expect, beforeEach } from 'vitest';
import { app } from '../index';
import { generateJWT } from '../jwt';
import { crearBd, propuestaValida, AHORA } from './helpers/bloques';
import { borrarBloque, cargarBloque, confirmarPropuesta, crearPropuesta, leerBloqueActivo, leerPropuestaPendiente } from '../bloques/db';

let db: any;
beforeEach(() => { db = crearBd(); });

const activar = async (extra: Record<string, unknown> = {}, userId = 1) => {
  const c = await crearPropuesta(db, { userId, blockId: null, tipo: 'crear', baseVersion: null, propuesta: await propuestaValida(db, extra, 1), resumen: 'R', motivo: 'm', avisos: [], jobId: 'j', nowSec: AHORA });
  if (!c.ok) throw new Error(c.error);
  const r = await confirmarPropuesta(db, { userId, proposalId: c.proposalId, via: 'boton', nowSec: AHORA });
  if (!r.ok) throw new Error(r.error);
  return (await leerBloqueActivo(db, userId))!;
};
const cambioPendiente = (blockId: number) => crearPropuesta(db, { userId: 1, blockId, tipo: 'cerrar', baseVersion: 1, propuesta: null, resumen: 'C', motivo: 'm', avisos: [], jobId: 'j2', nowSec: AHORA });
const filas = () => db._db.prepare('SELECT * FROM TrainingBlock ORDER BY BlockId').all();
// Miércoles de la semana 3 del bloque (empieza el lunes 2027-01-04)
const HOY3 = '2027-01-20';
const AHORA3 = Math.floor(Date.parse(HOY3 + 'T12:00:00Z') / 1000);

describe('borrarBloque', () => {
  it('quita el plan activo, conserva los entrenos y descarta sus cambios pendientes', async () => {
    const b = await activar();
    db._db.exec(`INSERT INTO Entreno (UserId, Data, BlockId, BlockSesion) VALUES (1, ${AHORA}, ${b.blockId}, 'T')`);
    await cambioPendiente(b.blockId);
    expect(await borrarBloque(db, { userId: 1, blockId: b.blockId, nowSec: AHORA3 })).toEqual({ ok: true });
    expect(await cargarBloque(db, 1, HOY3, AHORA3)).toMatchObject({ disponible: true, bloque: null, propuesta: null });
    expect(filas()[0]).toMatchObject({ Estado: 'cancelado', MotivoCierre: 'borrado', ClosedAt: AHORA3 });
    expect(db._db.prepare('SELECT COUNT(*) AS n FROM Entreno').get().n).toBe(1);
  });
  it('no cambia la versión (firma de los resúmenes guardados) y un cambio que llegue tarde no queda pendiente a la vista', async () => {
    const b = await activar();
    await borrarBloque(db, { userId: 1, blockId: b.blockId, nowSec: AHORA3 });
    expect(filas()[0].Version).toBe(b.version);
    await cambioPendiente(b.blockId);
    expect(await leerPropuestaPendiente(db, 1)).toBeNull();
  });
  it('repetirlo no falla y después se puede activar otro plan', async () => {
    const b = await activar();
    await borrarBloque(db, { userId: 1, blockId: b.blockId, nowSec: AHORA3 });
    expect((await borrarBloque(db, { userId: 1, blockId: b.blockId, nowSec: AHORA3 })).ok).toBe(true);
    expect((await activar()).blockId).not.toBe(b.blockId);
  });
  it('conserva una propuesta de plan nuevo y no toca un plan que ya se sustituyó', async () => {
    const b = await activar();
    await crearPropuesta(db, { userId: 1, blockId: null, tipo: 'crear', baseVersion: null, propuesta: await propuestaValida(db), resumen: 'Otro', motivo: 'm', avisos: [], jobId: 'j3', nowSec: AHORA });
    await borrarBloque(db, { userId: 1, blockId: b.blockId, nowSec: AHORA });
    expect((await leerPropuestaPendiente(db, 1))?.resumen).toBe('Otro');
    const nuevo = await activar();
    const otro = await activar();
    expect(await borrarBloque(db, { userId: 1, blockId: nuevo.blockId, nowSec: AHORA })).toMatchObject({ ok: false, status: 409 });
    expect((await leerBloqueActivo(db, 1))?.blockId).toBe(otro.blockId);
  });
  it('el plan de otra persona no existe para mí', async () => {
    const b = await activar();
    expect(await borrarBloque(db, { userId: 2, blockId: b.blockId, nowSec: AHORA })).toMatchObject({ ok: false, status: 404 });
    expect((await leerBloqueActivo(db, 1))?.blockId).toBe(b.blockId);
  });
});

describe('rutas', () => {
  const SECRETO = 'secreto-de-pruebas';
  const pedir = async (ruta: string, body: unknown, userId = 1) => {
    const t = await generateJWT({ email: 'a@b.com', UserId: userId }, SECRETO);
    return app.fetch(new Request('https://mypr.test' + ruta, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` } }), { DB: db, jwt_secret: SECRETO, COACH_USER_IDS: '1' } as any);
  };
  it('piden acceso al entrenador y un plan válido, y hacen su trabajo', async () => {
    const b = await activar();
    const r = '/api/block/delete';
    expect((await pedir(r, { blockId: b.blockId }, 2)).status).toBe(403);
    expect((await pedir(r, {})).status).toBe(400);
    expect((await pedir(r, { blockId: 999 })).status).toBe(404);
    expect((await pedir(r, { blockId: b.blockId })).status).toBe(200);
    expect(await leerBloqueActivo(db, 1)).toBeNull();
  });
});
