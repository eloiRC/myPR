// Esquema de producción (copiado de sqlite_master de mypr-eu) más las migraciones que lo amplían, para pruebas de integración.
import { readFileSync } from 'node:fs';

export const ESQUEMA_BASE_SQL = [
  `CREATE TABLE Users (UserId INTEGER PRIMARY KEY AUTOINCREMENT, Email TEXT UNIQUE, Password TEXT, ChatbotPrompt TEXT,
    RestTimerEnabled INTEGER NOT NULL DEFAULT 0, RestTimerDefaultSec INTEGER NOT NULL DEFAULT 90, RestTimerAutoStart INTEGER NOT NULL DEFAULT 1, LlmModel TEXT)`,
  `CREATE TABLE GrupMuscular (GrupMuscularId INTEGER PRIMARY KEY AUTOINCREMENT, Nom TEXT UNIQUE)`,
  `CREATE TABLE Exercici (ExerciciId INTEGER PRIMARY KEY AUTOINCREMENT, Nom TEXT, UserId INTEGER, PR INTEGER DEFAULT 0,
    GrupMuscular1 INTEGER, GrupMuscular2 INTEGER, GrupMuscular3 INTEGER, GrupMuscular4 INTEGER, GrupMuscular5 INTEGER,
    DescansoSeg INTEGER DEFAULT NULL, Archivat INTEGER NOT NULL DEFAULT 0, Unitat TEXT NOT NULL DEFAULT 'reps', UsaPes INTEGER NOT NULL DEFAULT 1)`,
  `CREATE TABLE Entreno (EntrenoId INTEGER PRIMARY KEY AUTOINCREMENT, UserId INTEGER, Data INTEGER, CargaTotal INTEGER, Nom TEXT, Descripcio TEXT,
    Puntuacio INTEGER CHECK (Puntuacio >= 1 AND Puntuacio <= 5))`,
  `CREATE TABLE Series (SerieId INTEGER PRIMARY KEY AUTOINCREMENT, UserId INTEGER, EntrenoId INTEGER, ExerciciId INTEGER, Kg INTEGER, Reps INTEGER,
    Data INTEGER, Carga INTEGER, PR BOOLEAN DEFAULT FALSE, Orden INTEGER, Completada INTEGER DEFAULT 0, DescansoSeg INTEGER DEFAULT NULL)`,
];

/** Esquema de producción antes de la migración 0014 (sin ClientId). */
export const esquemaAntes0014 = () => [...ESQUEMA_BASE_SQL];

/** Esquema con la migración 0014 aplicada. */
export const esquemaCon0014 = () => [
  ...ESQUEMA_BASE_SQL,
  readFileSync(new URL('../../../migrations/0014_offline_clientid.sql', import.meta.url), 'utf8'),
];

/** Esquema con las migraciones 0014 y 0015 (índices del resumen) aplicadas. */
export const esquemaCon0015 = () => [
  ...esquemaCon0014(),
  ...readFileSync(new URL('../../../migrations/0015_indices_resumen.sql', import.meta.url), 'utf8').split(';').map((t) => t.replace(/^\s*--.*$/gm, '').trim()).filter(Boolean),
];

/** Esquema con las migraciones 0014, 0015 y 0016 (CoachUsage) aplicadas. */
export const esquemaCon0016 = () => [
  ...esquemaCon0015(),
  ...readFileSync(new URL('../../../migrations/0016_coach_usage.sql', import.meta.url), 'utf8').split(';').map((t) => t.replace(/^\s*--.*$/gm, '').trim()).filter(Boolean),
];

/** Esquema con 0014 a 0017 aplicadas (CostReal en CoachUsage). */
export const esquemaCon0017 = () => [
  ...esquemaCon0016(),
  ...readFileSync(new URL('../../../migrations/0017_coach_usage_real.sql', import.meta.url), 'utf8').split(';').map((t) => t.replace(/^\s*--.*$/gm, '').trim()).filter(Boolean),
];

/** Esquema con 0014 a 0018 aplicadas (CoachSummary). */
export const esquemaCon0018 = () => [
  ...esquemaCon0017(),
  ...readFileSync(new URL('../../../migrations/0018_coach_resumenes.sql', import.meta.url), 'utf8').split(';').map((t) => t.replace(/^\s*--.*$/gm, '').trim()).filter(Boolean),
];

/** Esquema con 0014 a 0019 aplicadas (Rir en Series). */
export const esquemaCon0019 = () => [
  ...esquemaCon0018(),
  ...readFileSync(new URL('../../../migrations/0019_series_rir.sql', import.meta.url), 'utf8').split(';').map((t) => t.replace(/^\s*--.*$/gm, '').trim()).filter(Boolean),
];

const sentencias = (archivo: string) => readFileSync(new URL(`../../../migrations/${archivo}`, import.meta.url), 'utf8').split(';').map((t) => t.replace(/^\s*--.*$/gm, '').trim()).filter(Boolean);

/** Esquema con 0014 a 0020 aplicadas (TrainingBlock y BlockProposal). */
export const esquemaCon0020 = () => [...esquemaCon0019(), ...sentencias('0020_bloques.sql')];

/** Esquema con 0014 a 0021 aplicadas (Entreno.Block* y Series.PlanKg/PlanReps). */
export const esquemaCon0021 = () => [...esquemaCon0020(), ...sentencias('0021_entreno_bloque.sql')];
