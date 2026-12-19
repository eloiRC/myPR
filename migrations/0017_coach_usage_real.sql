-- CostReal = 1 si CostUsd y CostEur de la fila son el coste REAL que informó OpenRouter (usage.cost), 0 si son una estimación con el catálogo.
-- Las filas existentes quedan en 0 (estimadas). Solo aditiva. ALTER TABLE ADD COLUMN no admite IF NOT EXISTS: aplicar UNA SOLA VEZ y ANTES de desplegar el Worker nuevo.
--   yarn wrangler d1 execute mypr-eu --remote --file=./migrations/0017_coach_usage_real.sql
ALTER TABLE CoachUsage ADD COLUMN CostReal INTEGER NOT NULL DEFAULT 0;
