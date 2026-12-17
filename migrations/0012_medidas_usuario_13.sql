-- Adapta los ejercicios ya registrados del usuario 13 a las medidas por ejercicio (migración 0011).
-- Hasta ahora usaba «reps» como segundos (planchas) o metros (Hyrox) y un 1 kg de relleno cuando no había peso.
-- Los datos no cambian de columna: se marca cada ejercicio con su unidad y se recalcula la carga (equivalente al peso:
-- 4 s ≈ 1 rep, 5 m ≈ 1 rep), la carga total de los entrenos afectados y los récords (peso si el ejercicio lo usa;
-- si no, segundos o metros). Ejercicios por id, comprobados contra producción el 2026-12-17.
--   Segundos, sin peso : 28 Planxa · 29 Planxes Laterals
--   Metros, con peso   : 80 Sled Push · 81 Sled Pull · 83 Farmer Carry
--   Metros, sin peso   : 79 SkiErg · 92 Row Erg
--   Sin cambios        : 84 Sandbag Lunges (siempre 20 kg × 16: ¿repeticiones o metros?) · 82 Burpee Broad Jump y 89 Y Prona (¿repeticiones sin peso?) · 85 Wall Balls
--                        Esos ids se pueden migrar después con «Cómo se mide» en la app (recalcula) o con una 0013.
-- El 1 kg de relleno de los ejercicios «sin peso» pasa a 0 (la exportación previa lo conserva).
-- Se puede repetir: solo convierte los ejercicios que siguen en «repeticiones con peso».

-- 0) Planchas con kg y segundos intercambiados (series 80 kg × 1 que son 80 s con el 1 kg de relleno)
UPDATE Series SET Kg = 1, Reps = 80 WHERE UserId = 13 AND ExerciciId = 28 AND SerieId IN (839, 1389, 1390, 1391) AND Kg = 80 AND Reps = 1;

-- 1) Medida de cada ejercicio
UPDATE Exercici SET Unitat = 's', UsaPes = 0 WHERE UserId = 13 AND ExerciciId IN (28, 29) AND Unitat = 'reps' AND UsaPes = 1;
UPDATE Exercici SET Unitat = 'm', UsaPes = 1 WHERE UserId = 13 AND ExerciciId IN (80, 81, 83) AND Unitat = 'reps' AND UsaPes = 1;
UPDATE Exercici SET Unitat = 'm', UsaPes = 0 WHERE UserId = 13 AND ExerciciId IN (79, 92) AND Unitat = 'reps' AND UsaPes = 1;

-- 1b) El 1 kg de relleno de los ejercicios sin peso pasa a 0 (invariante: sin peso, kg 0)
UPDATE Series SET Kg = 0 WHERE UserId = 13 AND Kg <> 0 AND ExerciciId IN (SELECT ExerciciId FROM Exercici WHERE UserId = 13 AND UsaPes = 0);

-- 2) Carga de las series de los ejercicios con medida propia (misma fórmula que src/medidas.ts)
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
