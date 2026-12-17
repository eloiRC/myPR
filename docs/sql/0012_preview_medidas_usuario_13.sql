-- VISTA PREVIA (solo lectura) de la migración 0012: qué ejercicios del usuario 13 se marcarían como tiempo o distancia.
-- Ejecutar:  yarn wrangler d1 execute mypr-eu --remote --file docs/sql/0012_preview_medidas_usuario_13.sql
-- Revisa la columna «clase»: si algún ejercicio está mal clasificado o falta, ajusta los patrones de la migración.
SELECT E.ExerciciId, E.Nom,
  CASE
    WHEN LOWER(E.Nom) LIKE '%plancha%' OR LOWER(E.Nom) LIKE '%plank%' OR LOWER(E.Nom) LIKE '%hollow%' OR LOWER(E.Nom) LIKE '%dead hang%'
      OR LOWER(E.Nom) LIKE '%colgado%' OR LOWER(E.Nom) LIKE '%suspensi_n%' OR LOWER(E.Nom) LIKE '%wall sit%' OR LOWER(E.Nom) LIKE '%sentadilla en pared%'
      OR LOWER(E.Nom) LIKE '%isom_tric%' OR LOWER(E.Nom) LIKE '%isometric%' THEN 'segundos, sin peso'
    WHEN LOWER(E.Nom) LIKE '%trineo%' OR LOWER(E.Nom) LIKE '%sled%' OR LOWER(E.Nom) LIKE '%farmer%' OR LOWER(E.Nom) LIKE '%granjero%'
      OR LOWER(E.Nom) LIKE '%saco%' OR LOWER(E.Nom) LIKE '%sandbag%' OR LOWER(E.Nom) LIKE '%carry%' OR LOWER(E.Nom) LIKE '%acarreo%' THEN 'metros, con peso'
    WHEN LOWER(E.Nom) LIKE '%skierg%' OR LOWER(E.Nom) LIKE '%ski erg%' OR LOWER(E.Nom) LIKE '%rowerg%' OR LOWER(E.Nom) LIKE '%remo erg%'
      OR LOWER(E.Nom) LIKE '%rowing%' OR LOWER(E.Nom) LIKE '%burpee%' OR LOWER(E.Nom) LIKE '%broad jump%' THEN 'metros, sin peso'
    ELSE 'sin cambios (repeticiones con peso)'
  END AS clase,
  E.PR AS prActual,
  COUNT(S.SerieId) AS series,
  MIN(S.Kg) AS kgMin, MAX(S.Kg) AS kgMax, MIN(S.Reps) AS cantMin, MAX(S.Reps) AS cantMax
FROM Exercici E
LEFT JOIN Series S ON S.ExerciciId = E.ExerciciId AND S.UserId = E.UserId
WHERE E.UserId = 13
GROUP BY E.ExerciciId
ORDER BY clase, E.Nom;
