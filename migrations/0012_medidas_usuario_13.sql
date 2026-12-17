-- Adapta los ejercicios ya registrados del usuario 13 a las medidas por ejercicio (migración 0011).
-- Hasta ahora usaba «reps» como segundos (isométricos) o metros (Hyrox): los datos no cambian de columna, solo se
-- marca cada ejercicio con su unidad y se recalcula la carga (equivalente al peso: 4 s ≈ 1 rep, 5 m ≈ 1 rep),
-- la carga total de los entrenos y los récords (peso si el ejercicio lo usa; si no, segundos o metros).
-- Revisa antes la vista previa: docs/sql/0012_preview_medidas_usuario_13.sql. Se puede repetir sin problema.
-- Los kg de series de ejercicios «sin peso» se conservan, pero dejan de contar (carga 0, récord por cantidad).

-- 1) Medida de cada ejercicio
UPDATE Exercici SET Unitat = 's', UsaPes = 0 WHERE UserId = 13 AND (
     LOWER(Nom) LIKE '%plancha%' OR LOWER(Nom) LIKE '%plank%' OR LOWER(Nom) LIKE '%hollow%' OR LOWER(Nom) LIKE '%dead hang%'
  OR LOWER(Nom) LIKE '%colgado%' OR LOWER(Nom) LIKE '%suspensi_n%' OR LOWER(Nom) LIKE '%wall sit%' OR LOWER(Nom) LIKE '%sentadilla en pared%'
  OR LOWER(Nom) LIKE '%isom_tric%' OR LOWER(Nom) LIKE '%isometric%');

UPDATE Exercici SET Unitat = 'm', UsaPes = 1 WHERE UserId = 13 AND (
     LOWER(Nom) LIKE '%trineo%' OR LOWER(Nom) LIKE '%sled%' OR LOWER(Nom) LIKE '%farmer%' OR LOWER(Nom) LIKE '%granjero%'
  OR LOWER(Nom) LIKE '%saco%' OR LOWER(Nom) LIKE '%sandbag%' OR LOWER(Nom) LIKE '%carry%' OR LOWER(Nom) LIKE '%acarreo%')
  AND Unitat = 'reps';

UPDATE Exercici SET Unitat = 'm', UsaPes = 0 WHERE UserId = 13 AND (
     LOWER(Nom) LIKE '%skierg%' OR LOWER(Nom) LIKE '%ski erg%' OR LOWER(Nom) LIKE '%rowerg%' OR LOWER(Nom) LIKE '%remo erg%'
  OR LOWER(Nom) LIKE '%rowing%' OR LOWER(Nom) LIKE '%burpee%' OR LOWER(Nom) LIKE '%broad jump%')
  AND Unitat = 'reps';

-- 2) Carga de las series de esos ejercicios (misma fórmula que src/medidas.ts)
UPDATE Series SET Carga = (
  SELECT CASE
    WHEN E.UsaPes = 0 THEN 0
    WHEN E.Unitat = 's' THEN ROUND(Series.Kg * Series.Reps / 4.0, 1)
    WHEN E.Unitat = 'm' THEN ROUND(Series.Kg * Series.Reps / 5.0, 1)
    ELSE ROUND(Series.Kg * Series.Reps, 1)
  END
  FROM Exercici E WHERE E.ExerciciId = Series.ExerciciId AND E.UserId = Series.UserId)
WHERE UserId = 13 AND ExerciciId IN (SELECT ExerciciId FROM Exercici WHERE UserId = 13 AND (Unitat <> 'reps' OR UsaPes = 0));

-- 3) Carga total de los entrenos afectados
UPDATE Entreno SET CargaTotal = (SELECT COALESCE(SUM(Carga), 0) FROM Series WHERE Series.EntrenoId = Entreno.EntrenoId)
WHERE UserId = 13 AND EntrenoId IN (
  SELECT DISTINCT S.EntrenoId FROM Series S JOIN Exercici E ON E.ExerciciId = S.ExerciciId
  WHERE S.UserId = 13 AND (E.Unitat <> 'reps' OR E.UsaPes = 0));

-- 4) Récords: peso si el ejercicio lo usa; si no, la cantidad (segundos o metros)
UPDATE Exercici SET PR = COALESCE((SELECT MAX(CASE WHEN Exercici.UsaPes = 1 THEN S.Kg ELSE S.Reps END) FROM Series S WHERE S.ExerciciId = Exercici.ExerciciId AND S.UserId = Exercici.UserId), 0)
WHERE UserId = 13 AND (Unitat <> 'reps' OR UsaPes = 0);

UPDATE Series SET PR = CASE
  WHEN (SELECT UsaPes FROM Exercici E WHERE E.ExerciciId = Series.ExerciciId) = 1
    THEN CASE WHEN Kg > 0 AND Kg = (SELECT MAX(S2.Kg) FROM Series S2 WHERE S2.ExerciciId = Series.ExerciciId AND S2.UserId = Series.UserId) THEN 1 ELSE 0 END
    ELSE CASE WHEN Reps > 0 AND Reps = (SELECT MAX(S2.Reps) FROM Series S2 WHERE S2.ExerciciId = Series.ExerciciId AND S2.UserId = Series.UserId) THEN 1 ELSE 0 END
  END
WHERE UserId = 13 AND ExerciciId IN (SELECT ExerciciId FROM Exercici WHERE UserId = 13 AND (Unitat <> 'reps' OR UsaPes = 0));
