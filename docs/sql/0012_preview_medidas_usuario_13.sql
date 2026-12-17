-- VISTA PREVIA (solo lectura) de la migración 0012: efecto sobre la carga de cada ejercicio que cambia de medida.
-- yarn wrangler d1 execute mypr-eu --remote --file docs/sql/0012_preview_medidas_usuario_13.sql
SELECT E.ExerciciId AS id, E.Nom,
  CASE WHEN E.ExerciciId IN (28, 29) THEN 's, sin peso' WHEN E.ExerciciId IN (80, 81, 83, 84) THEN 'm, con peso' ELSE 'm, sin peso' END AS nuevaMedida,
  COUNT(S.SerieId) AS series,
  ROUND(SUM(S.Carga), 0) AS cargaAntes,
  ROUND(SUM(CASE WHEN E.ExerciciId IN (28, 29, 79, 92) THEN 0 ELSE S.Kg * S.Reps / 5.0 END), 0) AS cargaDespues
FROM Exercici E JOIN Series S ON S.ExerciciId = E.ExerciciId AND S.UserId = E.UserId
WHERE E.UserId = 13 AND E.ExerciciId IN (28, 29, 79, 80, 81, 83, 84, 92)
GROUP BY E.ExerciciId ORDER BY E.ExerciciId;
