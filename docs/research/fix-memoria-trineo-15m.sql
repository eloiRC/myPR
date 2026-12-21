-- Memoria 14 (usuario 13): el césped del gimnasio mide 15 m, no 25 m.
UPDATE CoachMemory
   SET Text = 'En Hyrox prefiere el trineo intercalado: Sled Push 15 m de ida y Sled Pull 15 m de vuelta aprovechando el mismo recorrido con la cuerda, sin descanso entre push y pull; descansa al cerrar la vuelta. El césped de su gimnasio mide 15 m.',
       UpdatedAt = strftime('%s','now')
 WHERE UserId = 13 AND MemoryId = 14;
