-- Medida de cada ejercicio: qué significa Series.Reps (repeticiones, segundos o metros) y si usa peso.
-- Los datos existentes no cambian: todos los ejercicios quedan en repeticiones con peso.
ALTER TABLE Exercici ADD COLUMN Unitat TEXT NOT NULL DEFAULT 'reps';
ALTER TABLE Exercici ADD COLUMN UsaPes INTEGER NOT NULL DEFAULT 1;
