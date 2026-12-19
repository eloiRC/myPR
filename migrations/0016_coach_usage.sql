-- Registro de consumo del entrenador IA por usuario y consulta (solo cifras: NUNCA texto de mensajes). Solo aditiva e idempotente:
-- el Worker antiguo no la usa. Una fila por consulta del coach (también entrevista y consultas que fallan a mitad si ya hubo tokens).
-- CostUsd y CostEur (= CostUsd * EUR_POR_USD del momento, src/llm/cost.ts) son una ESTIMACION con el catálogo de precios (src/llm/cost.ts), OpenRouter/Anthropic facturan el coste real.
-- CreatedAt en segundos Unix (UTC).
--
-- Aplicar ANTES de desplegar el Worker nuevo (NUNCA `migrations apply`: producción no tiene tabla d1_migrations):
--   yarn wrangler d1 execute mypr-eu --remote --file=./migrations/0016_coach_usage.sql
CREATE TABLE IF NOT EXISTS CoachUsage (
  UsageId INTEGER PRIMARY KEY AUTOINCREMENT,
  UserId INTEGER NOT NULL,
  RequestId TEXT,
  ModelId TEXT NOT NULL,
  Provider TEXT NOT NULL,
  InputTokens INTEGER NOT NULL DEFAULT 0,
  OutputTokens INTEGER NOT NULL DEFAULT 0,
  CacheReadTokens INTEGER NOT NULL DEFAULT 0,
  CacheWriteTokens INTEGER NOT NULL DEFAULT 0,
  Calls INTEGER NOT NULL DEFAULT 1,
  CostUsd REAL NOT NULL DEFAULT 0,
  CostEur REAL NOT NULL DEFAULT 0,
  Mode TEXT,
  CreatedAt INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_coachusage_user_created ON CoachUsage (UserId, CreatedAt);
-- Una sola fila por consulta (UserId, RequestId): protege de dobles registros. Parcial: RequestId NULL no cuenta.
CREATE UNIQUE INDEX IF NOT EXISTS idx_coachusage_user_request ON CoachUsage (UserId, RequestId) WHERE RequestId IS NOT NULL;
