-- Comparacion entre dos cuentas con consentimiento mutuo (codigo de invitacion, aceptacion y confirmacion).
-- Solo aditiva e idempotente: el Worker responde 503 en /api/comparar/* mientras las tablas no existan.
--
-- Aplicar ANTES de desplegar el Worker nuevo (NUNCA migrations apply: produccion no tiene tabla d1_migrations):
--   yarn wrangler d1 execute mypr-eu --remote --file=./migrations/0024_comparar.sql
CREATE TABLE IF NOT EXISTS ComparaPerfil (
  UserId INTEGER PRIMARY KEY,
  Apodo TEXT NOT NULL,
  ActualizadoEn INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS ComparaRelacion (
  RelacionId TEXT PRIMARY KEY,              -- UUID aleatorio: lo unico que sale por la API
  UserInvita INTEGER NOT NULL,
  UserAcepta INTEGER,
  CodigoHash TEXT,                          -- HMAC-SHA256 (clave del servidor) del codigo, NULL en cuanto se usa
  Estado TEXT NOT NULL CHECK (Estado IN ('invitada', 'por_confirmar', 'activa')),
  MarcasInvita INTEGER NOT NULL DEFAULT 1,
  MarcasAcepta INTEGER NOT NULL DEFAULT 1,
  MarcasCambioInvita INTEGER,               -- ultima vez (s) que quien invita apago sus marcas: no se pueden reactivar hasta 24 h despues
  MarcasCambioAcepta INTEGER,
  CreadaEn INTEGER NOT NULL,
  CaducaEn INTEGER,                         -- NULL cuando esta activa
  ActivaDesde INTEGER,
  CHECK (UserAcepta IS NULL OR UserAcepta <> UserInvita)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_compara_codigo ON ComparaRelacion (CodigoHash) WHERE CodigoHash IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_compara_pareja
  ON ComparaRelacion (MIN(UserInvita, UserAcepta), MAX(UserInvita, UserAcepta)) WHERE UserAcepta IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_compara_invita ON ComparaRelacion (UserInvita, Estado);
CREATE INDEX IF NOT EXISTS idx_compara_acepta ON ComparaRelacion (UserAcepta, Estado) WHERE UserAcepta IS NOT NULL;
