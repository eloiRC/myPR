# Revisión de los cambios del coach, Parte B (2026-12-21)

Alcance: cambios sin commit de la Parte B (formato de listas, `reorder_exercises`, plan con DeepSeek V4 Pro, fases de progreso y latido, warmup). Solo lectura: no se ha tocado código, producción ni D1.

## Veredicto: GO con arreglos

No hay críticos. Antes de desplegar conviene corregir M1 (destruye series intercaladas) y M2 (un modelo colgado ya no da error a los 3 minutos). M3 y M4 son muy recomendables, porque afectan a la fiabilidad al crear planes.

## Mediciones

| Comprobación | Resultado |
|---|---|
| Raíz, `yarn vitest run` | 28 ficheros, 504 tests, todos pasan |
| `mypr-fr`, `yarn test` | 42 ficheros, 510 tests, todos pasan |
| `mypr-fr`, `vue-tsc -b --noEmit` | Sin errores |
| `tsc` en la raíz (el del front, la raíz no lo tiene instalado) | Los primeros 10 errores bajo `src/` son de tests y helpers no tocados en la Parte B. La salida se cortó ahí: no es una comprobación completa del backend |

No se ha llamado a ningún modelo real: los costes y tiempos son cálculos, no medidas.

## Críticos (NO-GO)

Ninguno.

## Mayores

### M1. `reorder_exercises` deshace las series intercaladas, también las de ejercicios que nadie pidió mover
`src/coachTools.ts:487-490`

Agrupa todas las series por ejercicio. La app admite alternar ejercicios a propósito: `agruparPorEjercicio` (`mypr-fr/src/utils/entreno.ts:33-37`) pinta cada vuelta como un tramo. Además, según `docs/research/fix-memoria-trineo-15m.sql`, el usuario 13 prefiere Sled Push y Sled Pull intercalados.

Reproducido con la herramienta real y la D1 de los tests (1 = push, 2 = pull, 3 = press):

| Orden inicial | Petición | Resultado |
|---|---|---|
| 1,2,1,2,3 | `[3]` («pon el press primero») | 3,1,1,2,2 |
| 1,2,1,2,3 | `[1]` (push ya es el primero) | 1,1,2,2,3 |

No hay confirmación ni deshacer del coach, y la respuesta de la herramienta no avisa del cambio.

**Arreglo:** mover tramos, no ejercicios sueltos.
1. Las series no listadas conservan exactamente su secuencia: `filas.filter(f => !pedidos.has(f.ExerciciId))`.
2. Si los ejercicios listados estaban intercalados entre sí, mantener su secuencia como bloque. Si uno listado está intercalado con uno no listado, devolver un error que pida incluir ambos.
3. Ajustar la descripción de la herramienta y añadir tests con 1,2,1,2,3.

### M2. El latido mantiene vivo un trabajo cuyo modelo se ha colgado, en todos los modos
`src/index.ts:1432`, `src/chatJobs.ts:214`

El intervalo solo demuestra que el isolate vive, no que el modelo avance. El SDK de OpenAI tiene un timeout de 10 minutos para recibir la respuesta, pero no se ha encontrado ningún límite propio para un stream que se queda parado.

- Antes: sin actividad durante 3 minutos (`STALE_JOB_MS`), el usuario veía un error y podía reintentar.
- Ahora: puede quedarse en «Pensando…» hasta el límite de 15 minutos del consumidor de la cola. Si el isolate muere sin texto ni herramientas, `decideJobRun` devuelve `run` y la cola puede reentregar (`max_retries: 2`), es decir, hasta 3 ejecuciones.
- Afecta también al chat de entreno y a la entrevista, que no usan Pro: es una regresión fuera del plan.

**Arreglo:**
1. Activar el latido solo cuando `sel.forzado` sea verdadero.
2. Poner un plazo total al trabajo (por ejemplo, 8 minutos) con un `AbortController` cuya señal llegue a `runTurn`, y terminar con `failJob`.
3. Como mínimo, dejar de llamar a `touchJob` pasado ese plazo, para que vuelva a actuar `STALE_JOB_MS`.

### M3. 16.000 tokens con esfuerzo alto pueden truncar la propuesta o superar los 15 minutos
`src/llm/models.ts:65-72`, `src/index.ts:1439` y `1449`

- **Truncado:** OpenRouter documenta que `effort: high` reserva alrededor del 80 % de `max_tokens` para razonar, y que el razonamiento cuenta dentro del límite en la mayoría de proveedores. Si se aplica así a este modelo, quedan unos 3.200 tokens para el texto y el JSON de `propose_block`. Si se corta, el bucle no ejecuta la herramienta y el usuario recibe «Respuesta cortada por límite de longitud». No comprobado con el modelo real.
- **Tiempo:** a 60 tokens/s (el mínimo *preferido* del enrutado, no garantizado), 16.000 tokens son unos 4,5 minutos por vuelta. Con 6 vueltas, el peor caso ronda los 27 minutos, por encima de los 15 de la cola.
- **Coste:** 96.000 tokens de salida como máximo por mensaje, unos 0,19 USD más la entrada, y el doble en hora punta según el catálogo. Es asumible, pero también se aplica a un «hola» o a cada pregunta de la entrevista inicial.

**Arreglo:**
1. Usar esfuerzo `medium`, o fijar `reasoning.max_tokens` (unos 6.000) dejando libre el resto de la salida.
2. Medir una creación real antes de desplegar: duración, tokens y motivo de parada.
3. Aplicar el plazo de M2.
4. Opcional: reservar el esfuerzo alto para cuando se crea o cambia un plan (ya existe la expresión `pedidoDePlan`) y usar `auto` en las preguntas.

### M4. Con Pro forzado se pierde el respaldo
`src/index.ts:1453`

`puedeReintentar` exige que el modelo en uso sea Flash. Al forzar Pro nunca se cumple, así que un error del proveedor o una propuesta inválida acaban en fallo directo. Antes, el usuario de Flash tenía un segundo intento. El propio test lo reconoce («con Pro forzado no hay respaldo», `bloquesApi.test.ts:163`), y los tests del respaldo ahora solo cubren `COACH_PLAN_PRO=off`, que no es la configuración por defecto.

**Arreglo:** si `sel.forzado`, no hubo efectos y falla el proveedor, reintentar una vez con el modelo elegido por el usuario (o Pro con esfuerzo `auto`), adaptando la nota final. Añadir el test con Pro forzado.

## Menores

1. **Las fases no reflejan la espera larga.** `src/chatJobs.ts:103` y `55-65`. «Armando las semanas…» solo se escribe cuando los argumentos ya están generados y la herramienta va a ejecutarse, así que dura muy poco. Durante los minutos de razonamiento se ve un texto fijo. Y si el modelo escribe antes de generar el JSON, como pide el prompt, la fase es «Escribiendo…» y el front oculta la línea de estado (`Chatbot.vue:195`). Arreglo: emitir un evento de fase al recibir el primer trozo de una llamada a herramienta en el stream, y mostrar el tiempo transcurrido en el front.
2. **Etiquetas que no siempre son ciertas.** `src/chatJobs.ts:57-63`. Un «hola» en modo plan muestra «Analizando tu historial y tu plan…», y tras `get_block` se muestra «Eligiendo ejercicios…» aunque solo se consulte el plan. Arreglo: «Revisando el plan…» para `get_block`.
3. **`Orden` nulo.** `src/coachTools.ts:481`. La herramienta ordena por `COALESCE(Orden, SerieId)` y la pantalla por `Orden, SerieId` (`src/index.ts:601`), con los nulos primero. Reproducido: con un nulo responde `reordered: false` mientras la app muestra otro orden. Es improbable, porque la migración rellenó los valores y el alta siempre los calcula. Arreglo: usar el mismo `ORDER BY` que la pantalla. Los duplicados se resuelven bien.
4. **El prompt se contradice en las justificaciones.** `src/coachPrompt.ts`, protocolo de entreno: «Justifica en 1 línea por ejercicio el porqué» y «Explica brevemente la progresión elegida en cada ejercicio», frente al nuevo «Una línea de motivo breve fuera de la lista». Arreglo: dejar una frase común tras la lista y mencionar solo los ejercicios que cambian.
5. **Ejemplo de metros.** `src/coachPrompt.ts`, formato de listas: usa «4×25 m @ 100 kg» justo cuando se corrige el césped a 15 m. Es un ejemplo genérico, pero conviene uno que no recuerde al trineo.
6. **Warmup casi redundante.** `Chatbot.vue:138-140`. Fuera de la entrevista, al abrir el chat ya se llama a `plan.cargar()`, que hace un GET a `/api/block` y consulta D1. El warmup solo aporta algo en la entrevista. No hace daño; se puede quitar o limitar a ese modo.
7. **`localStorage` bloqueado.** `Chatbot.vue:138`. `typeof localStorage` puede lanzar si el navegador bloquea el almacenamiento, y ese acceso queda fuera de los `try` de `calentarChat`, antes del mensaje de bienvenida. `getToken()` ya depende de `localStorage`, así que el impacto es mínimo. Arreglo: mover el acceso dentro de la función.
8. **Velocidad del modelo mezclada.** `src/index.ts:1492`. Las ejecuciones con esfuerzo alto se suman a las estadísticas de `deepseek-v4-pro` y empeoran su tiempo de primer texto. Arreglo: no registrarlas si `sel.forzado`.
9. **Cambio de modelo sin aviso.** El usuario de Flash verá consumo de Pro sin haberlo elegido. Arreglo: una línea en el selector de modelo o en la pantalla de consumo.

## Tests que faltan

- `reorder_exercises` con series intercaladas (M1), `Orden` nulo o duplicado, ids repetidos y otro entreno del mismo usuario. El test de aislamiento usa el mismo `EntrenoId` con otro usuario, lo que está bien.
- `touchJob`: no hay ninguno. Comprobar que no modifica trabajos en `done` o `error`, y que el intervalo se limpia si hay error.
- `GET /api/coach/warmup`: no hay ninguno en el backend. Comprobar 401 sin token, 403 sin acceso, 200 si falla D1 y que no se crea ningún proveedor.
- `resolveModelConfig` con `overrides.effort`: ningún test comprueba que `high` llegue a la configuración del proveedor.
- Secuencia de fases de un trabajo en modo plan completo; hoy solo se prueban las funciones puras.
- Que `COACH_PERSONA` incluya la prohibición de tablas.

## Comprobado sin problemas

- **Aislamiento en `reorder_exercises`:** lectura y escritura filtran por `UserId` y `EntrenoId`, que salen del trabajo y no del modelo. Los ids ajenos se rechazan sin escribir.
- **Atomicidad e idempotencia:** escribe en un único `batch`; repetir la misma petición no vuelve a escribir. Una serie añadida a la vez no se pierde.
- **Modo plan y entrevista:** la herramienta se rechaza en el plan y no se ejecuta en la entrevista.
- **Warmup, servidor:** aplica `requireCoach`, consulta solo la fila del propio usuario, no llama a ningún modelo y tolera fallos de D1.
- **Warmup, front:** no se espera su resultado, y los errores de red y el 403 se ignoran. Un 401 cierra la sesión, igual que cualquier otra petición.
- **Latido y trabajos terminados:** `touchJob` y `setJobPhase` solo actúan sobre `pending` o `streaming`, así que no pisan un trabajo acabado. El intervalo se limpia en `finally`.
- **Carreras entre fases y texto:** las escrituras van encadenadas en `flushing` y se esperan antes de `finishJob`.
- **Columna `Phase`:** ya existe desde la migración 0007; no hace falta ninguna nueva.
- **Chat de entreno sin plan:** conserva el modelo del usuario, los 8.000 tokens y las etiquetas habituales. La única regresión es la de M2.
- **Sin cola (`waitUntil`, unos 30 s):** Pro con razonamiento alto no cabrá. El latido muere con el isolate y el usuario ve el error a los 3 minutos, como antes. Producción tiene la cola configurada en `wrangler.jsonc`.
- **Listas:** el renderizador acepta «•», con o sin sangría. El soporte de tablas del front puede quedarse para mensajes antiguos.

## Fuentes externas

- Límites del consumidor de colas: https://developers.cloudflare.com/queues/platform/limits/
- Razonamiento en OpenRouter: https://openrouter.ai/docs/use-cases/reasoning-tokens
