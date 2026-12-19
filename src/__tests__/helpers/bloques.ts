// Datos de ejemplo para las pruebas de bloques: usuarios, ejercicios, grupos y propuestas válidas.
import { readFileSync } from 'node:fs';
import { crearD1 } from './d1Fake';
import { esquemaCon0021 } from './esquema';
import { normalizarPropuesta, proposeBlockInput, type ContextoPlan, type PropuestaGuardada } from '../../bloques/plan';
import { cargarContextoPlan } from '../../bloques/db';

export const SEMILLA_SQL = `
INSERT INTO Users (UserId, Email, Password) VALUES (1, 'a@b.com', 'x'), (2, 'c@d.com', 'x');
INSERT INTO GrupMuscular (GrupMuscularId, Nom) VALUES (1, 'Pectoral'), (2, 'Hombros'), (3, 'Dorsales'), (4, 'Cuádriceps'), (5, 'Femoral');
INSERT INTO Exercici (ExerciciId, Nom, UserId, GrupMuscular1, GrupMuscular2) VALUES
  (1, 'Press banca con barra', 1, 1, 2), (2, 'Remo polea', 1, 3, NULL), (3, 'Sentadilla con barra', 1, 4, NULL), (4, 'Peso muerto rumano', 1, 5, NULL),
  (10, 'Press de otro usuario', 2, 1, NULL);
`;

export const crearBd = (esquema: string[] = esquemaCon0021()) => {
  const db = crearD1(esquema);
  db._db.exec(SEMILLA_SQL);
  return db;
};

export const sentenciasMigracion = (archivo: string) => readFileSync(new URL(`../../../migrations/${archivo}`, import.meta.url), 'utf8').split(';').map((t) => t.replace(/^\s*--.*$/gm, '').trim()).filter(Boolean);

export const entradaBloque = (extra: Record<string, unknown> = {}) => proposeBlockInput.parse({
  nombre: 'Base', objetivo: 'hipertrofia', semanas: 4, diasSemana: 2, motivo: 'Probar', fechaInicio: '2027-01-04',
  sesiones: [
    { clave: 'T', nombre: 'Torso', grupos: [1, 3], ejes: [{ exerciseId: 1, repsMin: 6, repsMax: 8 }, { exerciseId: 2, repsMin: 8, repsMax: 12 }] },
    { clave: 'P', nombre: 'Pierna', grupos: [4, 5], ejes: [{ exerciseId: 3, repsMin: 6, repsMax: 8 }, { exerciseId: 4, repsMin: 8, repsMax: 10 }] },
  ],
  ...extra,
});

export const HOY = '2026-12-30';
/** Mediodía UTC de HOY en segundos */
export const AHORA = Math.floor(Date.parse(HOY + 'T12:00:00Z') / 1000);

export async function propuestaValida(db: any, extra: Record<string, unknown> = {}, userId = 1): Promise<PropuestaGuardada> {
  const ctx: ContextoPlan = await cargarContextoPlan(db, userId, HOY, AHORA);
  const r = normalizarPropuesta(entradaBloque(extra), ctx);
  if (!r.ok) throw new Error(r.errores.join('\n'));
  return { meta: r.meta, plan: r.plan };
}
