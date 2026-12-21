-- Corrección única (usuario 13): el césped del gimnasio mide 15 m, no 20 m.
-- Sled Push (80) y Sled Pull (81): 20 m -> 15 m y 40 m -> 30 m. Carga = Kg*Reps/5 (sqlCarga para metros).
UPDATE Series SET Reps = CASE Reps WHEN 20 THEN 15 WHEN 40 THEN 30 END
 WHERE UserId=13 AND ExerciciId IN (80,81) AND Reps IN (20,40);
UPDATE Series SET Carga = ROUND(Kg * Reps / 5.0, 1)
 WHERE UserId=13 AND ExerciciId IN (80,81) AND Reps IN (15,30);
UPDATE Entreno SET CargaTotal=(SELECT COALESCE(SUM(Carga), 0) FROM Series WHERE Series.EntrenoId=Entreno.EntrenoId)
 WHERE UserId=13 AND EntrenoId IN (SELECT DISTINCT EntrenoId FROM Series WHERE UserId=13 AND ExerciciId IN (80,81));
UPDATE TrainingBlock SET Version=Version+1, UpdatedAt=strftime('%s','now'),
 PlanJson = REPLACE(REPLACE(PlanJson,
   '{"exerciseId":80,"repsMin":20,"repsMax":40', '{"exerciseId":80,"repsMin":15,"repsMax":30'),
   '{"exerciseId":81,"repsMin":20,"repsMax":40', '{"exerciseId":81,"repsMin":15,"repsMax":30')
 WHERE UserId=13 AND Estado='activo';
