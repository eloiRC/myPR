-- Hora (segundos Unix) en que se marco como hecha cada serie. NULL = desconocida (series antiguas o cliente antiguo).
-- Solo aditiva: el Worker tolera que la columna aun no exista (la marca se guarda igual y la duracion sale «sin datos»).
-- ALTER sin IF NOT EXISTS: se aplica UNA vez.
--
-- Aplicar ANTES de desplegar el Worker nuevo (NUNCA migrations apply: produccion no tiene tabla d1_migrations):
--   yarn wrangler d1 execute mypr-eu --remote --file=./migrations/0023_series_feta_el.sql
ALTER TABLE Series ADD COLUMN FetaEl INTEGER;
