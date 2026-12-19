-- RIR por serie (repeticiones en reserva): dato opcional que el usuario apunta al marcar la serie como hecha.
-- NULL = no registrado (el entrenador IA asume RIR 2). Valores validos 0 a 10, validados en la API y con CHECK.
-- Solo aditiva: el Worker antiguo ignora la columna y el Worker nuevo solo la usa cuando el cliente envia rir.
--
-- Aplicar ANTES de desplegar el Worker nuevo (NUNCA migrations apply: produccion no tiene tabla d1_migrations):
--   yarn wrangler d1 execute mypr-eu --remote --file=./migrations/0019_series_rir.sql
ALTER TABLE Series ADD COLUMN Rir INTEGER CHECK (Rir IS NULL OR (Rir >= 0 AND Rir <= 10));
