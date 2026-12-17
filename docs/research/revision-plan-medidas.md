# Revisión del plan «medidas por ejercicio y migración de datos»

Revisión del 2026-12-17 de `docs/PLAN-medidas-y-migracion.md`, contrastada con el código del árbol de trabajo (commit `ac14567` más cambios sin commitear), con los tests locales (backend 166/166 y frontend 114/114 en verde) y con consultas **solo de lectura** (SELECT) a `mypr-eu` en producción.

## Veredicto: GO CON CAMBIOS (hoy, NO-GO tal cual)

El diseño es razonable y el SQL de `0011`/`0012` es correcto en SQLite/D1. Aun así, no aplicaría el plan tal como está por cuatro motivos:

1. **Punto de restauración y vuelta atrás.** El bookmark se tomó antes de la sesión de hoy (24 series entre las 18:37 y las 19:37 UTC). Restaurarlo después de desplegar el backend nuevo dejaría la base sin las columnas `Unitat` y `UsaPes`, y el Worker nuevo fallaría. Falta además un script de vuelta atrás dirigido.
2. **El entrenador IA no ve las medidas.** Su catálogo no lee `Unitat`/`UsaPes`, y `add_sets`/`edit_set` rechazan el «1 kg de relleno» en lugar de normalizarlo, como sí hace la API. Con el uso real (hoy el coach añadió SkiErg con kg 1), tras la migración el coach fallará al programar Hyrox.
3. **Datos que la migración empeora o no resuelve:**
   - 4 series de plancha con kg y reps intercambiados pasarían a ser «1 s».
   - Sandbag Lunges (16): sin confirmar si son metros o repeticiones.
   - Burpee Broad Jump e Y Prona: sin decidir.
4. **Se desplegaría un árbol de trabajo sin commitear.** La normalización de kg en la que se apoya el §6 del plan no está en ningún commit. El árbol incluye además cambios de estilo ajenos a esta tarea.

Con los cambios de las secciones 1 y 3 (casi todos pequeños) el plan es seguro: los volúmenes son mínimos (71 series y 24 entrenos) y las operaciones son reversibles con SQL dirigido.

---

## 1. Hallazgos

### Bloqueantes

**H1. El punto de restauración no sirve tal como está planteado (bloqueante)**
- **Evidencia:**
  - Hoy hay 24 series del usuario 13 escritas entre las 18:37:14 y las 19:37:06 UTC (`SELECT … FROM Series WHERE Data > strftime('%s','2026-12-17')`). El bookmark `0000018a-…` es «de antes de tocar nada»; si es anterior a esa hora, restaurarlo borra la sesión de hoy.
  - Time Travel devuelve toda la base al bookmark: todos los usuarios, `ChatJobs`, `CoachMemory` y `Users`. Todo lo escrito después se pierde. No es una vuelta atrás selectiva.
  - El bookmark es anterior a `0011`. Si se restaura con el Worker nuevo ya desplegado, `medidaEjercicio` (`src/index.ts:85`, `SELECT Unitat, UsaPes …`) falla. Eso tumba `novaSerie`, `editSerie`, `checkPr` (y con él `deleteSerie` y `deleteEntreno`) y el coach. Comprobado: hoy `SELECT Unitat FROM Exercici` da error en producción porque la columna aún no existe.
- **Cambio requerido:**
  - Tomar un bookmark nuevo justo antes del paso 2: `wrangler d1 time-travel info mypr-eu`.
  - Hacer además una exportación completa: `wrangler d1 export mypr-eu --remote --output backups/pre-medidas-2026-12-XX.sql`.
  - Preparar el script de reversión dirigido de §4 de este documento. Es la vía de vuelta atrás preferente.
  - Documentar que una restauración con Time Travel a un punto anterior a `0011` obliga a revertir antes el Worker (`wrangler rollback`) y el frontend.

**H2. No hay ensayo de la migración contra una copia real de los datos (bloqueante)**
- **Evidencia:** los tests (`src/__tests__/medidas.test.ts`) solo comprueban que `sqlCarga` devuelve la cadena esperada. Ninguno ejecuta `0011`/`0012` sobre SQLite. La vista previa (`docs/sql/0012_preview…`) calcula sin redondear por serie y no reproduce los pasos 3 y 4 (CargaTotal y PR).
- **Cambio requerido:**
  1. `yarn update-db` exporta producción (solo lectura para remoto) y la carga en la base local.
  2. `yarn -s wrangler d1 execute mypr-eu --local --file migrations/0011_exercici_medida.sql`, después la `0012`.
  3. Ejecutar en local las consultas de verificación de §5 de este documento. Valor esperado: total de los 8 ejercicios = **24.370,8** (lo he calculado en producción con redondeo por serie; el plan dice 24.371) y 24 entrenos afectados.
  4. Ejecutar dos veces la `0012` en local para probar que es idempotente.

### Alta

**H3. El catálogo del coach no conoce las medidas (alta)**
- **Evidencia:** `src/index.ts:1143-1145`, `getCoachData`: `SELECT ExerciciId, Nom, PR, DescansoSeg, Archivat, GrupMuscular1…5 FROM Exercici`. No selecciona `Unitat` ni `UsaPes`.
  - `analyzeTraining` llama a `medidaDe(ex)` (`src/coachAnalysis.ts:218`) con esas columnas ausentes. Resultado: todos los ejercicios salen como «repeticiones con peso» y el récord se etiqueta «PR 120 kg» para la plancha (`coachAnalysis.ts:225`).
  - El prompt (`coachPrompt.ts:32`) le dice al modelo que el catálogo marca segundos, metros y «sin peso». No lo hará.
  - Los tests pasan porque construyen `ExerciseRow` a mano.
- **Cambio requerido:**
  ```ts
  'SELECT ExerciciId, Nom, PR, DescansoSeg, Archivat, Unitat, UsaPes, GrupMuscular1, GrupMuscular2, GrupMuscular3, GrupMuscular4, GrupMuscular5 FROM Exercici WHERE UserId = ? ORDER BY Nom ASC'
  ```
  Añadir un test que compruebe que esa consulta incluye `Unitat` y `UsaPes`, o extraer la consulta a una constante probada.

**H4. `add_sets`/`edit_set` validan el kg bruto en lugar de normalizarlo (alta)**
- **Evidencia:**
  - `src/coachTools.ts:288-290`: `validarSerie(round1(s.kg), s.reps, m)`. Con `UsaPes=0` y kg 1 devuelve «Este ejercicio no usa peso: kg debe ser 0» y **anula todo el lote** («No se ha añadido ninguna serie»).
  - Hoy el coach creó la sesión 194 en un solo lote con SkiErg `1 × 300/500` (SerieId 3260-3262).
  - `src/coachTools.ts:318-321`: `kg = round1(p.data.kg ?? row.Kg)`. Si el modelo cambia solo `reps` de una serie antigua de SkiErg o plancha (Kg=1 se conserva), la edición falla siempre.
  - La API, en cambio, normaliza (`src/index.ts:95` y `:262`).
- **Cambio requerido** (mismo criterio que la API):
  ```ts
  // add_sets
  const m = medidas.get(s.exerciseId) ?? medidaDe(null);
  const kg = m.usaPes ? round1(s.kg) : 0;
  const err = validarSerie(kg, s.reps, m);
  // … y usar ese kg en ctx.deps.addSerie y en `added`

  // edit_set: leer la medida ANTES de calcular kg
  const medida = (await medidasDe(ctx, [exerciseId])).get(exerciseId) ?? medidaDe(null);
  const kg = medida.usaPes ? round1(p.data.kg ?? row.Kg) : 0;
  ```
  Añadir tests: `add_sets` con un ejercicio `UsaPes=0` y kg 1 debe guardar kg 0, y `edit_set` solo de reps sobre una fila con Kg=1 de un ejercicio sin peso debe funcionar.

**H5. Planchas con kg y reps intercambiados: la migración las convierte en «1 s» (alta)**
- **Evidencia:** las SerieId 839 (entreno 60), 1389, 1390 y 1391 (entreno 94) de Planxa (28) son `Kg=80, Reps=1, PR=1`. Por el patrón del resto de planchas (`1 × 45/60/90/120`), son 80 s con el 1 kg de relleno, introducidos al revés.
  - El mismo intercambio aparece en ejercicios de repeticiones: Muscle Up `1×80`, `2×80`; Dominades Explosives `6×80`, `4×80`, `7×80`; Dragon Flag `5×60`, `6×60`; Leg Raise `6×40`, `10×40`, `4×40`; Knee Raise `10×40`. Es un error recurrente del formulario antiguo, no un dato atípico aislado.
  - El plan (§6) dice que quedarán como 1 s y que no afectan. Sí afectan: guarda en la base un dato falso que hoy es fácil de corregir.
- **Cambio requerido** (en `0012`, antes del paso 2):
  ```sql
  UPDATE Series SET Kg = 1, Reps = 80
  WHERE UserId = 13 AND ExerciciId = 28 AND SerieId IN (839, 1389, 1390, 1391) AND Kg = 80 AND Reps = 1;
  ```
  El resto de intercambios (ejercicios de repeticiones) no los toca esta migración. Conviene listárselos al usuario y corregirlos aparte. En el formulario nuevo, un aviso «¿kg y reps al revés?» cuando reps sea mayor que kg y kg sea igual o menor que 10 evitaría que se repita.

**H6. Clasificación dudosa de Sandbag Lunges (84) y de las primeras series de Farmer Carry (alta)**
- **Evidencia:**
  - 84: 7 series, todas `20 kg × 16`. Dieciséis zancadas es un esquema de repeticiones muy habitual; 16 m no es una distancia típica de Hyrox (100 m).
  - Si son repeticiones, la `0012` divide su carga entre 5 sin motivo: 2.240 → 448 cuando debería quedarse en 2.240.
  - Farmer Carry: las SerieId 2772-2775 (29-oct) son `40/60/64 kg × 3`, que no son metros (probablemente tramos o largos). Como metros quedan como «3 m», y la 2773 y la 2775 tienen hoy PR=1.
- **Cambio requerido:** preguntar al usuario antes de aplicar. Si 84 son repeticiones, sacarlo del paso 1 de `0012`. Para Farmer Carry, que el usuario diga los metros reales, o dejar las 4 filas como están asumiendo que son «3 m» erróneos (impacto mínimo: el récord se calcula por kg y la carga baja de 684 a 136,8).

**H7. Se desplegaría un árbol sin commitear (alta)**
- **Evidencia:** `git status` muestra 22 archivos modificados. Entre ellos, `src/index.ts` con la normalización `kg = medida.usaPes ? kgEntrada : 0`, que es justo la garantía del §6 («el servidor ya normaliza»), la propia `0012` y cambios de estilo del frontend (`style.css`, `chartTheme.ts`, `JudgeLights.vue`…) que no tienen nada que ver.
  - `wrangler deploy` y `deploy-front` empaquetan el árbol de trabajo, así que lo desplegado no correspondería a ningún commit y no se podría reconstruir.
- **Cambio requerido:** separar los commits («fix: normalizar kg en ejercicios sin peso», «migración 0012 por ids» y los de estilo), desplegar desde un árbol limpio y apuntar el hash desplegado en el plan.

### Media

**H8. El §6 del plan describe mal `d1 execute --file` (media)**
- **Evidencia:** la versión instalada es wrangler 4.152.0. En `node_modules/wrangler/wrangler-dist/cli.js:238383-238600`, `--remote --file` usa la API de importación (`/import`: init → ingest → poll) e imprime: «if the execution fails to complete, your DB will return to its original state and you can safely retry». También avisa: «your D1 database will be unavailable to serve queries» mientras dura.
  - Es decir, el archivo se aplica de forma atómica, pero **la base queda sin servicio unos segundos**. D1 tampoco admite `BEGIN`/`COMMIT` explícitos, así que no hay que añadirlos.
- **Cambio requerido:**
  - Corregir el §6 del plan.
  - Ejecutar cuando no haya sesión ni trabajo del coach en curso. Comprobar antes `SELECT Status, COUNT(*) FROM ChatJobs GROUP BY Status` (ningún trabajo pendiente o en ejecución) y que la última serie del usuario tenga más de 30 minutos.
  - Mantener la idempotencia de todos modos: es buena práctica.

**H9. Mantener el «1 kg de relleno» en series sin peso rompe un invariante (media)**
- **Evidencia:** desde el despliegue, toda serie nueva de un ejercicio con `UsaPes=0` se guarda con Kg=0 (`index.ts:95`), pero la `0012` conserva Kg=1 en las 59 series antiguas de 28, 29, 79 y 92. Consecuencias:
  - Mezcla de 0 y 1 para el mismo ejercicio.
  - Las ediciones por el coach fallan (H4).
  - Si el usuario cambia el ejercicio a «con peso», `recalcularEjercicio` resucita los 1 kg como peso real: récord de 1 kg y cargas absurdas.
- **Cambio requerido:** en `0012`, después del paso 1 (cuando `UsaPes=0` ya está fijado):
  ```sql
  UPDATE Series SET Kg = 0
  WHERE UserId = 13 AND Kg <> 0
    AND ExerciciId IN (SELECT ExerciciId FROM Exercici WHERE UserId = 13 AND UsaPes = 0);
  ```
  Lo que se pierde con esto, el 1 kg, no tiene valor. La exportación previa (H1) lo conserva de todos modos. Si se prefiere no tocarlo, H4 pasa a ser imprescindible.

**H10. `editExercici` no es atómico ni se recupera solo (media)**
- **Evidencia:** `src/index.ts:185-186`. Primero ejecuta `UPDATE Exercici … Unitat=?, UsaPes=?` y, en otra llamada, `recalcularEjercicio`, que a su vez son un batch más `checkPr`.
  - Si el recálculo falla, el cliente recibe un 500, pero la medida ya ha cambiado. Al reintentar, `cambiaMedida` es `false` porque `actual === nueva`, así que **nunca se recalcula**: la carga queda con la fórmula vieja y el récord con la columna vieja.
- **Cambio requerido (simple):** recalcular siempre que la petición traiga la medida. Son decenas de filas.
  ```ts
  const tocaMedida = unitat !== undefined || usaPes !== undefined
  …
  if (tocaMedida) await recalcularEjercicio(c, userId, exerciciId, nueva)
  return c.json({ message: 'exercici actualitzat', recalculat: tocaMedida })
  ```
  Otra opción es meter el `UPDATE Exercici` en el mismo `db.batch` que las dos sentencias de `recalcularEjercicio`.

**H11. Dos reglas distintas para `Series.PR`: el chequeo del §7 dará falsos positivos (media)**
- **Evidencia:**
  - `addSerieToDb` (`index.ts:106-120`) marca PR=1 solo si la serie **supera** estrictamente el máximo.
  - `checkPr` (`index.ts:1099`) marca **todas** las series que **igualan** el máximo.
  - Hoy, antes de migrar, ya hay **21 series** con `Kg = Exercici.PR` y PR=0 (p. ej. 3104-3106 y 3261-3262 de SkiErg, y 3277-3278 de Farmer Carry). La «consulta del §0010» que propone el §7 fallará aunque la migración sea correcta.
  - Tras la `0012`, los ejercicios migrados siguen la regla de «todas las que igualan»; los demás, una mezcla.
- **Cambio requerido:** elegir una regla. La más sencilla y coherente con `checkPr` es marcar los empates al añadir (`? >= max` para marcar la serie nueva, sin desmarcar las anteriores si es empate). Si no se cambia, hay que ajustar la verificación del §7 para que solo compruebe `Exercici.PR` (ver §5 de este documento).

**H12. El prompt del coach contradice la clasificación (media)**
- **Evidencia:** `src/coachPrompt.ts:32` pone «burpee broad jump» entre los ejercicios en [metros], pero el 82 se queda como repeticiones (o como «repeticiones sin peso» si se acepta R2 de §2).
- **Cambio requerido:** quitar los ejemplos concretos del prompt, o alinearlos con la decisión final. El catálogo con medidas (H3) ya le da al modelo la información correcta por ejercicio.

**H13. Volver solo al backend o solo al frontend no es compatible (media)**
- **Evidencia:** el esquema antiguo exigía `kg: z.number().positive()` (`git show ac14567^:src/schema.ts`, líneas 75 y 84).
  - Si se revierte el backend dejando el frontend nuevo, toda serie de plancha, SkiErg o remo (kg 0) da error 400. Además, el backend antiguo calcula `Carga = Kg × Reps` y el récord por `MAX(Kg)` sobre los datos ya migrados: récords de 0 y carga 0 incoherentes.
- **Cambio requerido:** un procedimiento de vuelta atrás explícito (§4 de este documento): revertir el Worker y el frontend juntos y aplicar el SQL de reversión. Tras la reversión, Kg=0 en series sin peso choca con `positive()`; el script restituye Kg=1.

**H14. Peso 0 permitido en ejercicios de segundos o metros «con peso» (media)**
- **Evidencia:** `validarSerie` (`src/medidas.ts:66`) solo exige kg > 0 en `reps`.
  - En un ejercicio `m`/`s` con `UsaPes=1`, una serie de kg 0 tiene carga 0, nunca puede ser récord (`checkPr` exige `Kg>0`) y no cuenta para nada.
  - Para «sin carga» ya existe `UsaPes=0`. El único caso a favor (por ejemplo, una plancha con chaleco algunos días) no se da en los datos.
- **Cambio requerido:** `if (m.usaPes && kg <= 0) return 'El peso debe ser mayor que 0.'` para todas las unidades, también en el espejo del frontend. Así desaparece el caso límite del récord con kg 0.

### Baja

**H15. Récord de ejercicios con peso en metros o segundos (baja)**
- **Evidencia:** la marca es solo el kg (`columnaMarca`), así que Farmer Carry `64 × 50` no es récord frente a `64 × 40`. Para trineos y acarreos es aceptable, porque lo normal es subir peso a distancia fija.
- **Cambio sugerido (opcional, sin tocar la migración):** desempate por cantidad. Marcar PR en la serie de kg máximo y, dentro de ellas, la de más `Reps`. No hace falta ahora.

**H16. Espejos frontend/backend no idénticos (baja)**
- **Evidencia:** comparación de `src/medidas.ts` con `mypr-fr/src/utils/medidas.ts`:
  - Las constantes son iguales (4, 5, límites).
  - Difieren en esto:
    - `validarSerie` del frontend no tiene la regla `!usaPes && kg !== 0`. Es inocuo porque el formulario usa `kgEfectivo`.
    - `cargaDe` tiene otra firma: en el frontend recibe `Medida` y devuelve 0 sin peso; en el backend recibe `Unitat` y es quien llama el que pone el 0.
    - `textoCantidad` devuelve «1:30» en el backend y «1:30 min» en el frontend.
- **Cambio sugerido:** un test en `mypr-fr` que importe ambos módulos y compare constantes y resultados de `validarSerie`/`cargaDe` sobre una tabla de casos. También se podría unificar la firma de `cargaDe`.

**H17. Clientes PWA antiguos (baja)**
- **Evidencia:** con `registerType: 'autoUpdate'` (`mypr-fr/vite.config.ts`) se actualizan en la siguiente carga, así que la ventana es corta. Mientras tanto:
  - `getPesosHistorial` devuelve en `PesoMaximo` los segundos o metros de los ejercicios sin peso, y el cliente antiguo pintará «500 kg» en la gráfica.
  - El cliente antiguo suma `kg×reps` en local al total del entreno hasta recargar.
  - Al editar una serie con Kg=0, el formulario antiguo exige kg > 0. Si el usuario pone 1, el servidor lo normaliza a 0.
  - Nada corrompe datos.
- **Cambio sugerido:** solo avisar al usuario de que cierre y vuelva a abrir la app tras el despliegue.

**H18. `updateCargaTotal` sin `COALESCE` (baja, ya existía)**
- **Evidencia:** `src/index.ts:1119`, `SET CargaTotal=(SELECT SUM(Carga) …)`. Al borrar la última serie de un entreno queda NULL. Hoy ningún entreno tiene CargaTotal NULL.
- **Cambio sugerido:** `COALESCE(SUM(Carga), 0)`, como ya hacen `recalcularEjercicio` y la `0012`.

**H19. SQL de `0011`/`0012`: correcto, con matices (baja)**

Comprobado:
- `ALTER TABLE … ADD COLUMN … NOT NULL DEFAULT <constante>` es válido en SQLite: rellena las 92 filas sin reescribir la tabla y es instantáneo. No afecta a las FK, porque D1 tiene `foreign_keys` activado pero añadir columnas sin `REFERENCES` no las comprueba.
- `0011` **no es idempotente**: al repetirla falla con «duplicate column name». Como el archivo es atómico (H8), no aplica nada parcial. Basta con documentarlo y comprobar antes con `SELECT COUNT(*) FROM pragma_table_info('Exercici') WHERE name IN ('Unitat','UsaPes')`.
- `0012`:
  - Las subconsultas correlacionadas son correctas.
  - `ROUND(x, 1)` de SQLite coincide con `Math.round(x*10)/10` para valores positivos.
  - Comprobado: no hay series huérfanas, ni con un `UserId` distinto del de su entreno o de su ejercicio, ni con `Reps > 1000` que el nuevo tope rechace al editar.
  - El paso 1 está protegido para poder repetirlo. Los pasos 2-4 recalculan todos los ejercicios «no reps/1» del usuario 13 y son deterministas.
  - Los volúmenes (71 series y 24 entrenos) están muy lejos de cualquier límite de D1.
- La afinidad `INTEGER` de `Carga`, `Kg` y `PR` admite REAL sin problema (ya hay 17,5 o 52,5).
- No hay tabla `d1_migrations`: las migraciones se aplican a mano. Conviene registrar en el plan qué se aplicó, cuándo y con qué bookmark.

**H20. Otros ejercicios que el plan no menciona (baja, a decidir)**
- **Evidencia:** he revisado los 81 ejercicios activos con series del usuario 13. Ninguno más es de tiempo o distancia: no hay hollow, dead hang, wall sit, rower ni carry con nombres en catalán o inglés. Candidatos:
  - **89 Y Prona:** 3 series `1 kg × 12-15`. Es el mismo kg de relleno, así que encaja en «repeticiones sin peso».
  - **52 Dragon Flag:** `60 × 3-10`. Es de repeticiones; las filas `5×60` y `6×60` son intercambios (H5), no isométricos.
  - **82 Burpee Broad Jump:** ver R2.
  - Hay filas sueltas con kg 1 en ejercicios con peso (Zancada 31, Bulgara 56, Hiperextension 27). Son errores de entrada y no afectan.

---

## 2. Recomendaciones sobre las decisiones abiertas (§8)

**R1. ¿Deben sumar carga los ejercicios sin peso?** Recomiendo **no** usar el peso corporal del Perfil, mantener la carga a 0 para los ejercicios «sin peso» y **no cambiar la migración** por esto.
- **Lo que muestran los datos:** el usuario ya tiene una convención para los ejercicios con su propio peso. Mete el peso corporal (o el efectivo) en `Kg`:
  - Dominades 75-100 kg.
  - Fondos 80-85 kg.
  - Muscle Up y Dominades Explosives 80 kg.
  - Leg y Knee Raise 40 kg.
  - Dragon Flag 60 kg.

  Es decir, para él «con peso» ya incluye el peso corporal, escrito a mano.
- **Problemas del peso corporal del Perfil:**
  - Crearía una segunda convención incompatible con esa.
  - Recalcularía el histórico con el peso de hoy, no con el de entonces.
  - Haría depender la carga de un dato que cambia: habría que recalcular todo cada vez que se edite el perfil.
- **Lo más simple que sirve al usuario:**
  - **Ergómetros (SkiErg, Row Erg): carga 0.** No hay carga externa. Su volumen es distancia o tiempo y debería verse como tal (por ejemplo, «1.300 m» en el resumen del entreno de `DatosEntreno`), no convertido en kg.
  - **Planchas:** si el usuario quiere que cuenten, la vía coherente con sus dominadas es marcar Planxa como «segundos, con peso» y escribir su peso corporal en cada serie a partir de ahora (75 kg × 60 s → 75 × 15 = 1.125). El histórico con 1 kg de relleno no tiene peso real, así que lo honesto es dejarlo a 0. Se puede hacer más adelante desde la propia app (`editExercici` recalcula), sin tocar la `0012`.
  - En la interfaz, junto al interruptor «usa peso», bastaría un texto de ayuda: «En ejercicios con tu propio peso (dominadas, fondos), activa el peso y escribe tu peso corporal».

**R2. Burpee Broad Jump (82):** recomiendo marcarlo como **repeticiones sin peso**, pendiente de confirmar con el usuario.
- Los kg son 0 o 1 (relleno).
- 5-8 m serían apenas 3-4 saltos, así que es mucho más probable que 5-8 sea el número de saltos.
- La carga actual es 17 «kg», que no tiene sentido. El récord pasa a ser por número de saltos.
- Añadir a `0012`:
  ```sql
  UPDATE Exercici SET Unitat = 'reps', UsaPes = 0 WHERE UserId = 13 AND ExerciciId = 82 AND Unitat = 'reps' AND UsaPes = 1;
  ```
  Los pasos 2-4 ya lo incluyen por el filtro `UsaPes = 0`. Haría lo mismo con **89 Y Prona** si el usuario lo confirma.

**R3. Equivalencias 4 s y 5 m por repetición:** aceptables como convención, pero hay que decidirlas **antes** de migrar.
- Cambiarlas después obliga a recalcular el histórico.
- El orden de magnitud tiene sentido: trineo de 160 kg × 20 m = 640 frente a press banca de 100 × 8 = 800.
- Las constantes ya están centralizadas (`SEGUNDOS_POR_REP` y `METROS_POR_REP`, y en el frontend son iguales).
- Recomiendo:
  - Explicar la convención en la app, con una línea en el detalle del ejercicio: «La carga equivale a kg × repeticiones; 4 s o 5 m cuentan como una repetición».
  - Añadir un test que obligue a cambiar a la vez backend, frontend y la `0012` si se tocan.

---

## 3. Cambios concretos a `0012` (resumen)

Orden propuesto dentro del archivo:

0. **Nuevo.** Corregir las planchas intercambiadas (H5):
   ```sql
   UPDATE Series SET Kg = 1, Reps = 80 WHERE UserId = 13 AND ExerciciId = 28 AND SerieId IN (839, 1389, 1390, 1391) AND Kg = 80 AND Reps = 1;
   ```
1. Medidas por id, como ahora, con dos ajustes:
   - Si se confirma R2, añadir 82 (y 89) como `'reps', 0`.
   - Si se confirma que 84 son repeticiones (H6), sacar 84.
2. **Nuevo.** Poner a 0 el kg de relleno de los ejercicios `UsaPes=0` (H9).
3. Pasos 2-4 actuales sin cambios: Carga, CargaTotal y PR.

Si el usuario no ha respondido sobre 82, 84 y 89, **no** hay que esperar para el resto. El paso 1 es repetible por ejercicio, así que esos ids se pueden migrar después con una `0013` mínima, o desde la app con «Cómo se mide» (que recalcula, una vez corregido H10).

---

## 4. Orden de pasos corregido (sustituye al §5)

**Antes del día D (sin tocar producción):**
1. Corregir H3, H4, H10 (y H11/H14 si se aceptan) con sus tests. `yarn test` en la raíz y en `mypr-fr`.
2. Commitear por separado y dejar el árbol limpio (H7).
3. Respuesta del usuario sobre 82, 84, 89 y Farmer Carry ×3. Ajustar la `0012` (§3).
4. Ensayo local completo (H2): `yarn update-db`, después `0011` y `0012` en `--local`, las consultas de verificación (§5), una segunda ejecución de la `0012` y vuelta a verificar.
5. Preparar y ensayar en local el SQL de reversión (más abajo).

**Día D (en una sola sentada, sin sesión de entreno ni trabajo del coach en curso):**
1. Comprobar la inactividad: `SELECT Status, COUNT(*) FROM ChatJobs GROUP BY Status` y `SELECT datetime(MAX(Data),'unixepoch') FROM Series WHERE UserId = 13`.
2. **Bookmark nuevo** (`wrangler d1 time-travel info mypr-eu`) y **exportación completa** (`wrangler d1 export mypr-eu --remote --output backups/pre-medidas.sql`). Apuntar ambos en el plan.
3. `0011` y comprobación: `SELECT COUNT(*) FROM pragma_table_info('Exercici') WHERE name IN ('Unitat','UsaPes')` debe dar 2.
4. `yarn deploy` (backend). Prueba rápida de solo lectura desde la app: abrir Ejercicios y un entreno. Revisar `wrangler tail` durante 2-3 minutos por si hay 500.
5. **`0012` inmediatamente**, dentro de unos minutos: la ventana «backend nuevo con datos sin migrar» debe ser mínima.
6. Consultas de verificación (§5).
7. `yarn deploy-front`. Pedir al usuario que cierre y abra la PWA.
8. Comprobaciones en la app: SkiErg (m, sin peso), Planxa (s, sin peso, récord 120 s), Sled Push (récord 160 kg), las gráficas de marca y la carga del entreno 194.
9. En el siguiente uso del coach: revisar que el catálogo muestra «segundos», «metros» y «sin peso», y que `add_sets` de SkiErg con kg 1 no falla.

El plan pone el frontend antes que la `0012`. Ese orden no rompe nada, pero alarga la ventana de datos sin migrar con la interfaz nueva. Lo importante es que la `0011` vaya antes del backend (correcto en el plan) y que la `0012` vaya después del backend: si fuera antes, el `checkPr` antiguo volvería a fijar los récords por `MAX(Kg)` y el alta antigua calcularía la carga como `Kg×Reps`.

**Vuelta atrás preferente: código más SQL dirigido, sin Time Travel**

Revertir el Worker (`wrangler rollback`) y el frontend (despliegue anterior de Pages) juntos (H13), y después:
```sql
-- Volver a «repeticiones con peso» y a la carga Kg×Reps (los datos actuales cumplen Carga = Kg×Reps en todas las series: comprobado)
UPDATE Series SET Kg = 1 WHERE UserId = 13 AND Kg = 0
  AND ExerciciId IN (SELECT ExerciciId FROM Exercici WHERE UserId = 13 AND UsaPes = 0);   -- el backend antiguo exige kg > 0
UPDATE Exercici SET Unitat = 'reps', UsaPes = 1 WHERE UserId = 13 AND (Unitat <> 'reps' OR UsaPes = 0);
UPDATE Series SET Carga = Kg * Reps WHERE UserId = 13 AND ExerciciId IN (28, 29, 79, 80, 81, 82, 83, 84, 89, 92);
UPDATE Entreno SET CargaTotal = (SELECT COALESCE(SUM(Carga), 0) FROM Series WHERE Series.EntrenoId = Entreno.EntrenoId)
  WHERE UserId = 13 AND EntrenoId IN (SELECT DISTINCT EntrenoId FROM Series WHERE UserId = 13 AND ExerciciId IN (28, 29, 79, 80, 81, 82, 83, 84, 89, 92));
UPDATE Exercici SET PR = COALESCE((SELECT MAX(S.Kg) FROM Series S WHERE S.ExerciciId = Exercici.ExerciciId AND S.UserId = Exercici.UserId), 0)
  WHERE UserId = 13 AND ExerciciId IN (28, 29, 79, 80, 81, 82, 83, 84, 89, 92);
UPDATE Series SET PR = CASE WHEN Kg > 0 AND Kg = (SELECT MAX(S2.Kg) FROM Series S2 WHERE S2.ExerciciId = Series.ExerciciId AND S2.UserId = Series.UserId) THEN 1 ELSE 0 END
  WHERE UserId = 13 AND ExerciciId IN (28, 29, 79, 80, 81, 82, 83, 84, 89, 92);
```
Las columnas de la `0011` se pueden quedar: el backend antiguo las ignora (`SELECT *` solo devuelve campos de más; los `INSERT` antiguos usan los valores por defecto).

**Time Travel**, solo ante un desastre:
- Revertir antes el Worker.
- Asumir que se pierde todo lo escrito después del bookmark, de **todos** los usuarios.
- Anotar el bookmark de deshacer que devuelve `restore`.

---

## 5. Lo que falta en el plan

**Tests:**
- El ensayo de la migración sobre una copia local (H2).
- Tests de `add_sets`/`edit_set` con ejercicios sin peso (H4).
- Un test de la consulta de `getCoachData` (H3).
- Un test de paridad entre los espejos del frontend y del backend (H16).
- Un test de `editExercici` con fallo a mitad del recálculo (H10).

**Verificación posterior concreta** (sustituye al §7). Valores esperados entre paréntesis:
```sql
-- a) Medidas (8, o hasta 10 con 82/89; el resto, reps/1)
SELECT ExerciciId, Nom, Unitat, UsaPes, PR FROM Exercici WHERE UserId = 13 AND (Unitat <> 'reps' OR UsaPes = 0);
-- b) Carga de los ejercicios migrados (24.370,8 con la clasificación actual del plan; 26.162,8 si 84 sigue en reps)
SELECT ExerciciId, ROUND(SUM(Carga), 1) FROM Series WHERE UserId = 13 AND ExerciciId IN (28,29,79,80,81,83,84,92) GROUP BY ExerciciId;
-- c) CargaTotal coherente en todos los entrenos (0)
SELECT COUNT(*) FROM Entreno E WHERE ABS(COALESCE(CargaTotal,0) - COALESCE((SELECT SUM(Carga) FROM Series S WHERE S.EntrenoId = E.EntrenoId),0)) > 0.05;
-- d) Récord del ejercicio coherente con su marca (0)
SELECT COUNT(*) FROM Exercici X WHERE X.PR <> COALESCE((SELECT MAX(CASE WHEN X.UsaPes = 1 THEN S.Kg ELSE S.Reps END) FROM Series S WHERE S.ExerciciId = X.ExerciciId AND S.UserId = X.UserId), 0);
-- e) Invariantes nuevos (0 y 0)
SELECT COUNT(*) FROM Series S JOIN Exercici X ON X.ExerciciId = S.ExerciciId WHERE X.UsaPes = 0 AND (S.Kg <> 0 OR S.Carga <> 0);
SELECT COUNT(*) FROM Series WHERE UserId = 13 AND ExerciciId = 28 AND Reps = 1;
```
No usar el chequeo de `Series.PR` de la `0010` sin resolver H11: hoy ya da 21 discrepancias por diseño.

**Seguimiento:**
- `wrangler tail` durante el despliegue y en la primera sesión de entreno siguiente. Hay que vigilar los 400 con «kg debe ser 0» y «Máximo … por serie», y los 500 de `editExercici`.
- Revisar el primer `ChatJobs` posterior: errores de herramientas en el texto del trabajo.

**Comunicación:** avisar al usuario de tres cosas:
- Las cargas históricas de Hyrox y planchas bajan, de forma intencionada (129.876 → 24.371 en esos ejercicios).
- La plancha ahora se registra en segundos sin kg.
- Debe reabrir la PWA.

Pedirle las respuestas de H6 y R2 antes de la `0012`.

**Registro:** anotar en el plan, al terminar, el bookmark, la exportación, el hash desplegado, la hora de cada paso y los resultados de a) a e).
