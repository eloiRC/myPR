-- Índices para la consulta de resumen de la portada (/api/getResumenEntrenos). Solo aditiva e idempotente:
-- no cambia datos ni columnas y el Worker antiguo no depende de ella (solo hace más rápidas sus lecturas).
-- Sin ellos, cada carga de la portada escaneaba toda la tabla Series (de todos los usuarios) una vez por entreno de la ventana.
--
-- Aplicar ANTES de desplegar el Worker nuevo (NUNCA `migrations apply`: producción no tiene tabla d1_migrations):
--   yarn wrangler d1 execute mypr-eu --remote --file=./migrations/0015_indices_resumen.sql
-- Se puede repetir sin riesgo (IF NOT EXISTS).

-- Series de un entreno (JOIN Entreno -> Series y borrados/ediciones por entreno)
CREATE INDEX IF NOT EXISTS idx_series_user_entreno ON Series (UserId, EntrenoId);
-- Series de un ejercicio (historial por ejercicio). Parcial sobre las series con récord: es lo que lee el contador de
-- récords de la portada (una fila por serie con PR=1 en vez de recorrer todas las series del usuario) y apenas pesa.
CREATE INDEX IF NOT EXISTS idx_series_user_ejercicio_pr ON Series (UserId, ExerciciId, EntrenoId) WHERE PR = 1;
-- Entrenos de un usuario en un rango de fechas
CREATE INDEX IF NOT EXISTS idx_entreno_user_data ON Entreno (UserId, Data);
