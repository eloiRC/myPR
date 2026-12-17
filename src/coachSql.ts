// Consultas SQL del entrenador que conviene probar aparte (index.ts arranca el Worker entero).

/** Ejercicios que ve el entrenador, con su medida (unidad y uso de peso): sin ellas el catálogo mostraría todo como repeticiones con peso */
export const COACH_EXERCISES_SQL = 'SELECT ExerciciId, Nom, PR, DescansoSeg, Archivat, Unitat, UsaPes, GrupMuscular1, GrupMuscular2, GrupMuscular3, GrupMuscular4, GrupMuscular5 FROM Exercici WHERE UserId = ? ORDER BY Nom ASC';
