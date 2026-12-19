# Revisión F1 (progresión), F2 (RIR) y F6 (catálogo): cambios sin commitear, 2026-12-19

Revisión de solo lectura del working tree frente a `8c2cbad` y a las decisiones de `docs/PLAN-coach-v2.md` §8. No se ha tocado código.

## Tests

- Raíz, `yarn vitest run`: **20 ficheros, 364 tests, todos en verde**.
- mypr-fr, `yarn test`: **37 ficheros, 463 tests, todos en verde**.
- Además corrí unas sondas con `objetivoHoy` y `incrementosDeMemoria`, compiladas con esbuild fuera del repo (en el scratchpad). Sus resultados están debajo, en los hallazgos C1, C2 y M1.

## Veredicto

| Pieza | Veredicto |
|---|---|
| F6 catálogo | **GO** |
| F2 RIR (API + cola offline + UI) | **GO-CON-CAMBIOS**: la cola es correcta; faltan tolerar la columna ausente y unos ajustes de UI |
| F1 progresión | **NO-GO tal cual**: la doble progresión falla justo en su caso típico, después de subir la carga (C1, C2) |

Global: **GO-CON-CAMBIOS** si se arreglan C1 y C2 antes de desplegar F1. F6 y F2 pueden salir por separado.

---

## Críticos

### C1. Falsa «descarga» después de subir la carga: el rango de referencia sale inflado
`src/progresion.ts:158` (`rangoRef = vacias.length >= 4 ? rangoDe(vacias.slice(2)) : rango`) junto con `rangoDe` (`:94-103`).

Al subir la carga, las dos sesiones anteriores estaban en el techo del rango. Con un número par de sesiones, `rangoDe` coge el elemento de arriba como mediana. Así, el «rango de referencia» sube un escalón (8-12 → 12-15, 12-15 → 15-20) y `bajoMin` salta aunque el usuario esté progresando.

Ejemplo (sonda K3), rango 8-12 siguiendo el propio algoritmo:
`60×11 → 60×12,12,12 → (SUBE) 62,5×7,7,6 → 62,5×7,7,7`.
Resultado: `descarga`, rango **12-15**, objetivo **59,5 kg × 12**. Es menos carga que antes de la subida y más reps que el techo real. Si las reps suben (10 → 11), también recomienda descarga (sonda K2).

**Arreglo**:
- Fijar `rangoRef` al rango con el que se generó la subida: el de `vacias.slice(1)`, o el último rango calculado antes de cambiar la carga.
- Exigir para la descarga que la carga no haya subido entre `prev` y `ultima` y que las reps no mejoren: `topKg(prev) === topKg(ultima) && maxReps(ultima) <= maxReps(prev)`.
- En `rangoDe`, con un número par de sesiones, usar la mediana de abajo.
- Añadir a `progresion.test.ts` los tres casos «subida de carga y luego 7/7», «12-15: subida y luego 10/11» y «8-12: subida, 8, 9, 10».

### C2. Avisos de «estancado N semanas» falsos durante una progresión normal
`src/progresion.ts:109-119` (`semanasEstancado`).

Con Epley, una subida de carga hace bajar el e1RM: 60×12 da 84 y 62,5×8 da 79,2. Con el ejercicio una vez por semana, tras `60×12 → 62,5×8 → ×9 → ×10` la función devuelve `estancado 3 semanas` (sonda K1). Entonces la línea dice `ATENCIÓN: … propón una variación del ejercicio o una semana de descarga`. El prompt (`src/coachPrompt.ts:63`) manda rotar los accesorios con ATENCIÓN de ≥3 semanas. Un modelo barato rotará justo los ejercicios que van bien, que es lo contrario de la decisión 7 y del objetivo de F1.

**Arreglo**:
- No contar como estancamiento las sesiones posteriores a una subida de carga hasta que el ejercicio vuelva a llegar al techo del rango con la carga nueva.
- O comparar la mejor serie **a igual carga** (más reps con el mismo kg = progreso) en lugar del e1RM.
- Test: «subida de carga y +1 rep por semana durante 3 semanas → `estancadoSemanas === null`».

---

## Medios

### M1. `incrementosDeMemoria`: lectura de la memoria con regex frágil (`src/progresion.ts:72-91`)
Sondas:
- `"Subo 2,5 kg en barra y 1 kg en mancuernas"` da `{mancuerna: 2.5, barra: 2.5}`. Toma el primer número de la frase para todas las claves (`:84`).
- `"…anoto el peso de una mancuerna, no la suma"` da `mancuernasEnSuma: true` (`:79` no mira la negación) y duplica el incremento a 4 kg (sonda F).
- `"Tengo discos de 1,25 kg"` da `barra: 1.25`. Con discos de 1,25 por lado, el salto real es de 2,5.

**Arreglo**:
- Coger el número más cercano a cada palabra clave, partiendo antes la frase por « y » y comas.
- Descartar `no (la )?suma`.
- Interpretar «discos de X» como un salto de 2·X.
- Mejor aún: que el prompt pida a `save_memory` un formato canónico (`Incrementos: barra 2,5 kg; mancuerna 2 kg por mancuerna; polea 2,5 kg; máquina 2,5 kg; mancuernas anotadas por unidad|en suma`) y parsear solo ese formato.

### M2. Dos detectores de estancamiento distintos en el mismo contexto
`src/coachAnalysis.ts:206-217` y `:287`, frente a `progresion.semanasEstancado`.

«EJERCICIOS ESTANCADOS (candidatos a cambiar variante o esquema)» cuenta 3 sesiones, no semanas. Puede marcar como estancado un ejercicio cuyo OBJETIVO HOY es «SUBE CARGA», por ejemplo 3×12 tres sesiones seguidas con la misma carga. El prompt habla de «3 o más semanas», un dato que esa sección no da. Para DeepSeek Flash son señales contradictorias.

**Arreglo**: generar ESTANCADOS/PROGRESANDO a partir de `objetivoHoy(...).estancadoSemanas` (una sola fuente), o quitar esas dos secciones y dejar solo PROGRESIÓN POR EJERCICIO, lo que además ahorra tokens.

### M3. «Descarga» significa dos cosas distintas
El tipo `descarga` de `progresion.ts:160-166` es **bajar ~5 % la carga**. En cambio, el aviso de estancamiento (`:136`), la base de conocimiento (`coachKnowledge.ts:70`: misma carga, 30-50 % menos series) y el prompt («salvo en descarga») hablan de una descarga de volumen.

**Arreglo**: renombrar el tipo a `bajar_carga` y la etiqueta a «AJUSTA CARGA (−5 %)», y reservar «descarga» para la de volumen.

### M4. Redondeo que no se puede cargar
`progresion.ts:122` (`redondeaKg` ignora `_paso`): la descarga de 60 kg da **57 kg** y la de 62,5 da 59,5. El plan (§2.5) pide redondear al incremento: barra a 2,5, mancuernas al paso de 2 o 4 en suma.

**Arreglo**: `Math.round(kg / paso) * paso`, o hacia abajo al bajar.

### M5. El rango sale de las reps de los back-offs
`rangoDe` (`:95`) usa el máximo de reps de **todas** las series. Con un top set de 80×6 y back-offs de 60×14, el rango es 12-15 y el objetivo del top set pasa a 80×7 «hacia 15» (sonda K5).

**Arreglo**: calcular el rango con `topSets` (las series con `kg === topKg`), igual que `todoEnTecho`.

### M6. F2: un Worker nuevo con la base sin migrar rompe la cola en lugar de degradarse
`src/index.ts:417-419` (toggle con `Rir=?`), `:388` (editSerie) y `:184-191` (INSERT con `,Rir`).

Si se despliega el Worker antes de la 0019, cada `marcarSerieCompletada` con RIR devuelve 500. La cola (`mypr-fr/src/offline/sync.ts:482-500`) reintenta **bloqueando toda la cola**, incluidas las series nuevas que vienen detrás, con backoff durante `MAX_FALLOS_5XX = 10` intentos. Después pasa a conflicto, y **la marca «Hecha» se pierde con el RIR** porque van fundidos en la misma operación. El orden está documentado (cabecera de la migración y `PLAN-p4-contrato-cola.md` §6), pero un `wrangler deploy` por error tiene un coste alto.

**Arreglo** (barato):
- En las tres rutas y en `edit_set` (`src/coachTools.ts:351`), capturar el error `/no such column: Rir/i`, repetir la sentencia sin `Rir` y hacer `console.warn`.
- O, como mínimo, devolver 503 con un mensaje claro y anotar en el checklist de despliegue: «0019 aplicada (`PRAGMA table_info(Series)`) antes de `wrangler deploy`».
- Test: toggle **con** rir contra un esquema sin la columna, que conserve `Completada`.

### M7. La tira RIR esconde la barra durante 7 s y puede quedar fuera de la vista
`mypr-fr/src/views/DetalleEntreno.vue:964` y `RirRapido.vue`.
- Sustituye a toda la barra: Lista/Tarjetas, **«+ Añadir serie»** (en el modo ajustado) y **«Terminar»** desaparecen 7 s tras cada marca. Al marcar la última serie, «Terminar» no está cuando más se necesita. A los 7 s la barra vuelve justo bajo el dedo: tocar «Terminar» por error solo abre la hoja, no es destructivo.
- En modo lista la barra está arriba del todo. Si se marca una serie de abajo, la tira se abre fuera de pantalla, nadie la ve y no aporta nada.
- **Ancho**: `flex-wrap: nowrap`, 5 chips con `min-width: 44px`, más «RIR» y «OMITIR», suman unos 360 px de contenido. En un móvil de 360 px (336 px útiles) se desborda unos 25 px.
- **Alto**: en el modo ajustado `.herramientas` lleva `margin-top: 0.4rem` (`styles/detalle-entreno.css:23`) y la tira `0.75rem`. El contenido de la tarjeta, incluido el botón Hecha, salta unos 6 px al abrir y cerrar.

**Arreglo**:
- Mantener visible «Terminar», o mostrar la tira como una fila fija encima de la barra inferior (sin desplazar contenido) o en línea bajo la serie marcada.
- Dejar que los chips encojan (`min-width: 40px`, `gap: .3rem`) o quitar el rótulo en pantallas de menos de 380 px.
- Copiar los márgenes de `.herramientas` (incluido el caso `--ajustado > `).

### M8. Accesibilidad de la tira RIR
- Aparece sin aviso para el lector de pantalla: no hay `aria-live` y el foco no se mueve. Bien que no robe el foco, pero conviene anunciar «Opcional: RIR de la serie N» en la región viva existente.
- Se cierra a los 7 s aunque tenga el foco o el puntero encima (WCAG 2.2.1).
- Escape no la cierra.
- Tras cerrarla no hay forma de poner o corregir el RIR, salvo desmarcar y volver a marcar: la edición de la serie no tiene campo RIR.

**Arreglo**:
- Pausar el temporizador con `focusin`/`pointerenter` y reanudarlo con `focusout`/`pointerleave`.
- Cerrar con Escape.
- Anunciar en `aria-live="polite"`.
- Más adelante, un selector de RIR en la hoja de edición.

### M9. El RIR se guarda, pero el coach no lo ve
`getCoachData`, `formatSeriesHoy`, `coachHistorial` y `progresion` no leen `Rir`. El prompt y la cabecera de PROGRESIÓN dicen «RIR objetivo 2 si no hay dato», pero nunca habrá dato. F2 en el plan incluye «Progresión con RIR» y «tests de progresión con RIR» (§2.5: RIR ≥ objetivo+2 da doble incremento, ≤ objetivo−2 mantiene). La decisión 2 de §8 solo pide guardar el dato y asumir 2, así que vale como fase 1, pero hay que decirlo.

**Arreglo**: como mínimo, incluir `Rir` en «Series ya realizadas hoy» y en `fmtSeries` (`60kg×10@2`). Si no se hace ahora, dejar F2 como «solo recogida» en el plan.

### M10. Tope de 5 iteraciones y herramientas de lectura
`src/llm/loop.ts:3` (`MAX_TOOL_ITERATIONS = 5`). Un modelo barato que llame a `get_exercise_history` una vez por turno, ejercicio a ejercicio, llega al tope antes de `add_sets` y la respuesta acaba en `iteration_cap`.

**Arreglo**: en la descripción, «si necesitas varios, llámalas en paralelo en el mismo turno», y/o no contar los turnos que solo tienen herramientas de lectura (con su propio tope, por ejemplo 3). Medirlo en la evaluación de F0 con DeepSeek Flash.

---

## Menores

1. `src/coachHistorial.ts:83-85`: el subselect `LIMIT ?` elige las N últimas sesiones con el ejercicio **sin** `SERIE_VALIDA_SQL`. Una sesión en la que ese ejercicio quedó sin marcar, con otras series marcadas, no aporta filas y devuelve menos de N sesiones. Arreglo: aplicar el mismo filtro dentro del subselect (con otro alias).
2. Series a medias: si la última sesión tuvo 1 serie, por abandono, el OBJETIVO HOY propone 1 serie (sonda G). Tomar el número de series del máximo de las 2 últimas sesiones.
3. `tipoEquipo` (`progresion.ts:50-56`): «Hammer curl» sale como máquina y los kettlebells como barra (2,5 kg). Aceptable, pero añadir `kettlebell|pesa rusa` (4 kg) y quitar `hammer` de máquina, o exigir `hammer strength`.
4. `subir_cantidad` (s/m) siempre sube un 10 % la serie más corta. En Hyrox (metros con trineo) ignora la carga y el tiempo. Coincide con el prompt («carga, distancia o menos tiempo»), pero el texto debería decir «o carga/tiempo» para no forzar distancia.
5. Prompt `:61`: «si completó el techo del rango en todas las series sube carga». El código mira solo las series con la carga máxima. Alinear el texto: «todas las series con la carga máxima».
6. Contexto añadido: el bloque de progresión, en el peor caso (25 ejercicios × 4 series), ocupa **unos 9,4 KB, entre 2,5 y 3 mil tokens**, y se repite con ÚLTIMAS SESIONES (6 sesiones con series). No se han hecho los recortes del plan (catálogo compacto y sesiones detalladas), así que la aceptación F1(c), ≤ +15 % de tokens, probablemente no se cumple. Recortar ÚLTIMAS SESIONES a 3, o solo a los ejercicios que no aparezcan en PROGRESIÓN.
7. `src/index.ts:26` importa otra vez de `./coachResumen` en una segunda línea. Juntarlo con la importación de la línea 23.
8. `DetalleEntreno.vue:248`: el JSDoc de `sinDescansoSiUltima` ha quedado encima del bloque RIR, lejos de `toggleCompletadoCard`. `:305` usa `as any` para `Rir`: el tipo de `series` debería incluir `Rir`.
9. `coachTools.ts:351`: `edit_set` con rir hace dos UPDATE no atómicos. Si el segundo falla (base sin migrar), el kg ya cambió y la herramienta devuelve error. Usar `batch` o incluir `Rir` en la primera sentencia cuando llega.
10. F6: el plan (§F6) pedía esfuerzo `low` en Haiku y DeepSeek 1214. El código deja Haiku en `medium` y Flash en 1017, a conciencia y comentado (`models.ts:43-48`). Anotarlo en el plan como decisión.
11. F6: el precio estimado de V4 Pro es el de fuera de hora punta (la tarifa se duplica en punta). Solo afecta a la estimación cuando OpenRouter no da el coste real. Considerar añadir «tarifa doble en hora punta» a la `note` visible, igual que en Flash.

---

## Comprobaciones superadas (sin hallazgos)

**F1**
- Peso 0 o «sin peso»: progresa en reps y, al llegar al techo, sugiere carga o una variante más difícil.
- Sin historial: `sin_historial` y línea «sin historial reciente».
- Ejercicios archivados: no entran en PROGRESIÓN (`isActiveId`). `get_exercise_history` y `search_exercises` los marcan `archived` y `add_sets` los sigue rechazando.
- La serie de hoy no se mezcla: `getCoachData` (`EntrenoId != ?`) y `getExerciseHistory` (`E.EntrenoId != ?`) excluyen el entreno actual.
- `SERIE_VALIDA_SQL` en el historial quita las series planificadas sin hacer cuando la sesión tiene marcas.
- Hyrox sale de la rotación del enfoque y de la anti-repetición (`esSesionHyrox`).
- `pickFocus` ya no depende del `LIMIT 40`.

**Seguridad**
- Todas las consultas nuevas están parametrizadas; `SERIE_VALIDA_SQL` es una constante.
- `UserId` sale siempre del JWT o del `ctx`.
- `searchExercises` y `getExerciseHistory` filtran por `UserId`, y el test con dos usuarios lo cubre.
- Entradas del modelo validadas con zod: `name` de 2 a 80 caracteres, `sessions` entero de 1 a 10, `muscleGroupId` entero positivo, `rir` entero de 0 a 10. Además el CHECK de la 0019.

**Prompt**
- Ya no tiene la «VARIEDAD OBLIGATORIA», que contradecía la continuidad.
- Enfoque e incrementos son coherentes entre sí.
- Lo que queda contradictorio está en M2 y M3 y viene de las secciones del análisis, no del texto del prompt.

**F6**
- `findModel(retirado) → undefined` y `resolveModelConfig` cae a Haiku.
- `/api/getLlmModels` devuelve `selected = findModel(...)?.id ?? DEFAULT`, así que el selector marca Haiku sin romperse.
- `setLlmModel` rechaza los ids retirados con 400.
- `coachResumen` y `procesarChatJob` usan el mismo fallback.
- `CoachUsage` agrupa por `ModelId` en bruto: las filas antiguas (`gpt-6-luna`…) se siguen sumando y `ConsumoEntrenador.vue` no pinta etiquetas por modelo, así que no hace falta catálogo.
- El front no tiene ids de modelo escritos a mano.
- Usuario con DeepSeek Flash: mismo id, modelo `deepseek/deepseek-v4.1-flash-1017`, mismo `DEEPSEEK_ROUTING` y esfuerzo `auto`. Solo cambia el precio **estimado** (0,10/0,40 y caché a 0,002).

**F2: cola offline**
- Marcar y luego elegir RIR antes de enviar da una sola operación con `rir`: se funde porque `previa=false ≠ true`.
- Si el usuario cambia de RIR, gana el último.
- Una marca sin `rir` no borra el RIR pendiente.
- Marcar y desmarcar sin enviar anula la operación entera, RIR incluido.
- Desmarcar con el RIR ya enviado manda `completada:false, rir:null`.
- Una operación con `attempts > 0` no se anula: se manda el valor final, que es idempotente.
- Las colas antiguas en IndexedDB (sin `rir`) mandan exactamente el cuerpo de siempre.
- Si se vuelve a un APK antiguo, `ejecutar` construye el cuerpo campo a campo y descarta `rir`.
- Un `rir` fuera de 0-10 da 400, que es conflicto permanente.
- `aplicarCola` y `aplicarOpConfirmada` pintan el RIR.
- `getEntreno` (`SELECT *`) lo devuelve.

**F2: marcas sin pregunta**
- Desde la notificación no se pregunta: `registrarEjecutorVista` pasa `sinDescansoSiUltima: true`, que salta `ofrecerRir` (`DetalleEntreno.vue:307`, `:873`).
- Con la vista cerrada no se pregunta: `useHechaNativa.ts:143` encola sin `rir`.
- El widget usa ese mismo camino.

**F2: tira abierta**
- Marcar otra serie con la tira abierta cierra la anterior y la abre para la nueva: el RIR de la anterior queda sin dato, sin error.
- Desmarcar la serie de la tira la cierra.
- La tira también se cierra al cambiar de entreno y al desmontar la vista.

**Migración 0019**
- Es solo aditiva: `ALTER TABLE … ADD COLUMN Rir INTEGER CHECK (...)`.
- Un Worker antiguo funciona con la columna.
- El Worker nuevo, sin `rir` en el cuerpo, no toca la columna (test `rir.test.ts:115`).
- Se aplica con `d1 execute --file`, como dice su cabecera.

## Orden de despliegue recomendado

1. `yarn wrangler d1 execute mypr-eu --remote --file=./migrations/0019_series_rir.sql` y comprobar con `PRAGMA table_info(Series)`.
2. Worker (F1 con C1 y C2 arreglados, F2 y F6).
3. Front/APK con la tira RIR. Sin el paso 1, M6 bloquea la cola de los clientes nuevos.
