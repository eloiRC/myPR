-- Bloques de entrenamiento del entrenador IA: una base flexible por usuario (un solo bloque activo).
-- PlanJson es una estructura ligera con sesiones tipo y sus ejes, volumen objetivo por grupo y semanas.
-- Version sirve de concurrencia optimista. Solo aditiva e idempotente: el Worker antiguo no la usa.
--
-- Aplicar ANTES de desplegar el Worker nuevo (NUNCA migrations apply: produccion no tiene tabla d1_migrations):
--   yarn wrangler d1 execute mypr-eu --remote --file=./migrations/0020_bloques.sql
CREATE TABLE IF NOT EXISTS TrainingBlock (
  BlockId INTEGER PRIMARY KEY AUTOINCREMENT,
  UserId INTEGER NOT NULL,
  Estado TEXT NOT NULL CHECK (Estado IN ('activo', 'completado', 'cancelado')),
  Nombre TEXT NOT NULL,
  Objetivo TEXT NOT NULL CHECK (Objetivo IN ('hipertrofia', 'fuerza', 'hyrox', 'mixto', 'mantenimiento', 'reentrada')),
  -- FechaInicio es un lunes YYYY-MM-DD (dia local del usuario) y FechaFin el domingo de la ultima semana
  FechaInicio TEXT NOT NULL,
  FechaFin TEXT NOT NULL,
  DiasSemana INTEGER NOT NULL CHECK (DiasSemana BETWEEN 1 AND 7),
  FechaCompeticion TEXT,
  CategoriaCompeticion TEXT,
  PlanJson TEXT NOT NULL,
  Version INTEGER NOT NULL DEFAULT 1,
  MotivoCierre TEXT,
  CreatedAt INTEGER NOT NULL,
  UpdatedAt INTEGER NOT NULL,
  ClosedAt INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_block_un_activo ON TrainingBlock (UserId) WHERE Estado = 'activo';
CREATE INDEX IF NOT EXISTS idx_block_user ON TrainingBlock (UserId, CreatedAt);

-- Propuestas de creacion o cambio. Se aplican solo con confirmacion del usuario (boton o mensaje posterior).
-- PlanJson guarda el plan RESULTANTE completo (aplicar = sustituir, si BaseVersion coincide) y, al crear, los datos del bloque.
-- Resumen lo escribe el codigo. JobId es el job del chat que la creo: protege contra la autoconfirmacion.
CREATE TABLE IF NOT EXISTS BlockProposal (
  ProposalId INTEGER PRIMARY KEY AUTOINCREMENT,
  UserId INTEGER NOT NULL,
  BlockId INTEGER,
  Tipo TEXT NOT NULL CHECK (Tipo IN ('crear', 'cambiar', 'cerrar')),
  BaseVersion INTEGER,
  PlanJson TEXT,
  Resumen TEXT NOT NULL,
  Motivo TEXT,
  Avisos TEXT,
  Estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (Estado IN ('pendiente', 'aplicada', 'descartada', 'superada', 'caducada')),
  JobId TEXT,
  ResueltaPor TEXT,
  CreatedAt INTEGER NOT NULL,
  ResolvedAt INTEGER
);
CREATE INDEX IF NOT EXISTS idx_blockproposal_user ON BlockProposal (UserId, Estado, CreatedAt);
