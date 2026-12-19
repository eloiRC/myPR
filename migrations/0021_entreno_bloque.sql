-- Enlace del entreno con su bloque y lo prescrito por el coach en cada serie. Todo NULL en entrenos libres o antiguos.
-- Entreno.BlockSemana es la semana del bloque en el momento de entrenar (no cambia al desplazar semanas).
-- Entreno.BlockSesion es la clave de la sesion tipo (T, P, H...) o libre. Entreno.BlockAjuste es un JSON con tipo y motivo.
-- Series.PlanKg y Series.PlanReps son los kg y la cantidad con que el COACH creo la serie (NULL = serie manual).
-- Solo aditiva: el Worker antiguo ignora las columnas. Los ALTER no son idempotentes: aplicar UNA sola vez.
--
-- Aplicar ANTES de desplegar el Worker nuevo (NUNCA migrations apply: produccion no tiene tabla d1_migrations):
--   yarn wrangler d1 execute mypr-eu --remote --file=./migrations/0021_entreno_bloque.sql
ALTER TABLE Entreno ADD COLUMN BlockId INTEGER;
ALTER TABLE Entreno ADD COLUMN BlockSemana INTEGER;
ALTER TABLE Entreno ADD COLUMN BlockSesion TEXT;
ALTER TABLE Entreno ADD COLUMN BlockAjuste TEXT;
ALTER TABLE Series ADD COLUMN PlanKg REAL;
ALTER TABLE Series ADD COLUMN PlanReps INTEGER;
