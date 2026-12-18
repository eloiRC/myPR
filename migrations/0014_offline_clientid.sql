-- Escrituras aptas para una cola offline con reintentos (P4 del plan del APK). Solo aditiva y compatible:
-- el Worker antiguo ignora las columnas nuevas (todos sus INSERT nombran las columnas).
--
-- ClientId = identificador generado por el cliente (UUID) de un entreno o de una serie creados offline.
-- El índice único parcial (UserId, ClientId) hace idempotentes los reintentos: la misma creación enviada dos veces
-- deja una sola fila. Las filas existentes quedan con ClientId NULL (el índice parcial las ignora).
--
-- IMPORTANTE: ALTER TABLE ... ADD COLUMN no admite IF NOT EXISTS en SQLite/D1. Esta migración se aplica UNA SOLA VEZ
-- (yarn wrangler d1 execute mypr-eu --remote --file=./migrations/0014_offline_clientid.sql; NUNCA `migrations apply`: producción no tiene tabla d1_migrations y reharía 0001..0013); repetirla falla en el primer ALTER con «duplicate column name».
-- Orden de despliegue: aplicar esta migración ANTES de desplegar el Worker nuevo.
ALTER TABLE Entreno ADD COLUMN ClientId TEXT;
ALTER TABLE Series ADD COLUMN ClientId TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_entreno_user_clientid ON Entreno (UserId, ClientId) WHERE ClientId IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_series_user_clientid ON Series (UserId, ClientId) WHERE ClientId IS NOT NULL;
