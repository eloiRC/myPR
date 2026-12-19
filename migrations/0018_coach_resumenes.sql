-- Resumenes del entrenador IA guardados para no regenerarlos: uno por entreno terminado (Tipo entreno, Referencia = EntrenoId)
-- y uno por semana (Tipo semana, Referencia = fecha YYYY-MM-DD del lunes). Solo aditiva e idempotente: el Worker antiguo no la usa.
-- DatosJson son las cifras calculadas en codigo y Texto es la redaccion del modelo.
-- Modelo = id del catalogo con el que se redacto. CreatedAt en segundos Unix (UTC) y se actualiza al regenerar.
-- UNIQUE (UserId, Tipo, Referencia) hace idempotente cada resumen: una sola fila por usuario, tipo y referencia.
--
-- Aplicar ANTES de desplegar el Worker nuevo (NUNCA migrations apply: produccion no tiene tabla d1_migrations):
--   yarn wrangler d1 execute mypr-eu --remote --file=./migrations/0018_coach_resumenes.sql
CREATE TABLE IF NOT EXISTS CoachSummary (
  SummaryId INTEGER PRIMARY KEY AUTOINCREMENT,
  UserId INTEGER NOT NULL,
  Tipo TEXT NOT NULL CHECK (Tipo IN ('entreno', 'semana')),
  Referencia TEXT NOT NULL,
  DatosJson TEXT NOT NULL,
  Texto TEXT NOT NULL,
  Modelo TEXT,
  CreatedAt INTEGER NOT NULL,
  UNIQUE (UserId, Tipo, Referencia)
);
