-- Sesiones con JWT revocable (P1 del plan del APK). Solo aditiva: no toca ninguna tabla existente.
-- Los JWT antiguos (7 días, sin claim `sid`) siguen valiendo hasta que caduquen; no necesitan fila aquí.
-- Todas las fechas son segundos Unix.
CREATE TABLE IF NOT EXISTS Sesiones (
  SesionId   TEXT PRIMARY KEY,
  UserId     INTEGER NOT NULL,
  Dispositivo TEXT,
  CreadaEn   INTEGER,
  UltimoUso  INTEGER,
  CaducaEn   INTEGER,
  RevocadaEn INTEGER
);
CREATE INDEX IF NOT EXISTS idx_sesiones_user ON Sesiones (UserId);

-- Límite de intentos de login: contador por clave (ip + email) y ventana de 15 min (Ventana = segundos / 900).
CREATE TABLE IF NOT EXISTS LoginIntentos (
  Clave   TEXT NOT NULL,
  Ventana INTEGER NOT NULL,
  Cuenta  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (Clave, Ventana)
);
