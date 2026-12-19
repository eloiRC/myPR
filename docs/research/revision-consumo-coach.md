# Revisión: registro de consumo (tokens y coste) del entrenador IA

Fecha: 2026-12-19. Alcance: cambios sin commitear (migración 0016, `src/llm/cost.ts`, `src/coachUsage.ts`, `src/index.ts`, `src/schema.ts`, `src/llm/index.ts`, tests y front de Perfil). Revisión solo lectura.

## Veredicto: **GO-CON-CAMBIOS**

No hay nada crítico: la migración es segura, el registro no puede romper ni retrasar la respuesta y no puede contar dos veces. Los cambios recomendados son pequeños (robustez del modelId, nombre de «Total», tokens perdidos si falla un turno). Ninguno impide desplegar si se acepta que las cifras son estimaciones aproximadas.

## Verificación ejecutada

- `yarn vitest run` (raíz): 16 ficheros, 271 tests OK.
- `yarn test` (mypr-fr): 35 ficheros, 440 tests OK.
- `tsc --noEmit -p .` (raíz, con el tsc de `mypr-fr/node_modules`, porque la raíz no tiene `typescript`): **0 errores en código del Worker** (`src/` fuera de `__tests__`). Los 49 errores que salen son todos de tests, por el choque de tipos `node:url`/workers-types (`readFileSync(new URL(...))`); ya existían en helpers anteriores (`esquema.ts:29`, `offline.test.ts`, `sesiones.test.ts`) y la línea nueva `esquema.ts:35` repite el mismo patrón. No es una regresión.
- `vue-tsc --noEmit -p tsconfig.app.json` (mypr-fr): sin errores.

## 1. Migración `migrations/0016_coach_usage.sql`

- Solo aditiva: `CREATE TABLE IF NOT EXISTS` + `CREATE INDEX IF NOT EXISTS`. Idempotente y el Worker antiguo no la toca. Segura para producción.
- Solo hay 2 `;` en el fichero, los dos al final de sentencias. Ningún comentario lleva `;`, así que ni `wrangler d1 execute --file` ni el helper de tests (`split(';')`) se rompen. Los acentos de los comentarios no dan problema.
- Índice `(UserId, CreatedAt)`: cubre exactamente el `WHERE UserId = ? AND CreatedAt >= ?` de `leerUso`.
- El orden (migración antes del Worker) está documentado. Aun así, si el Worker se despliega antes, `registrarUso` se traga el error (`no such table`) y el endpoint da un 500 controlado: no hay riesgo para el chat.

## 2. Registro sin romper ni retrasar la respuesta; reintentos

- Se registra en `finally` (`src/index.ts:1250-1259`), **después** de `finishJob`/`failJob`. El cliente ya ve la respuesta en D1 antes del INSERT: no añade latencia percibida.
- `registrarUso` envuelve todo en try/catch y el SELECT de RequestId tiene su propio catch: el `finally` no puede lanzar, así que el consumidor de la cola no hace `msg.retry()` por culpa del registro.
- **No hay doble conteo.** Reintento del cliente con el mismo requestId: `createOrGetJob` devuelve el job existente y no se vuelve a encolar. Reentrega de la cola: solo pasa si el isolate muere. Si muere antes del INSERT, no hay fila. Si muere después, el job ya está `done`/`error`, así que `decideJobRun` hace `skip`. El INSERT es lo último que se hace.
- Tokens que se pierden (infraconteo, no sobreconteo). Ver Medios M1 y M2.

## 3. Endpoint `GET /api/coach/usage` (`src/index.ts:1055`)

- El middleware `/api/*` cubre el GET (JWT/cookie + sesión). El `UserId` sale del JWT, no de la entrada, y `requireCoach` lo limita a usuarios con coach. La consulta filtra `WHERE UserId = ?` con bind: no hay fuga entre usuarios. El test lo comprueba con dos usuarios.
- Validación: `z.coerce.number().int().min(1).max(60).default(12)`. `meses=0`, `abc`, `1.5`, vacío o repetido dan 400. Si falta, se usa 12.
- Agregación: `strftime('%Y-%m', CreatedAt, 'unixepoch')` está en UTC, y `inicioVentana` también (`Date.UTC`). Coincide con `mesActual` del front (`toISOString`). El total suma las filas de la ventana. El orden es meses DESC.
- Los errores SQL devuelven un 500 genérico sin detalles internos.

## 4. Fórmulas de coste (`src/llm/cost.ts`)

- Anthropic: `input_tokens` ya excluye la caché. Lectura ×0,10 y escritura ×1,25. La escritura ×1,25 es correcta porque el código usa `cache_control: ephemeral` (5 min) y no TTL de 1 h (`anthropic.ts:23`, `anthropicConvert.ts:53`). `output_tokens` incluye el thinking, que se cobra como salida: correcto.
- OpenAI/OpenRouter: `mapOpenAiUsage` hace `inputTokens = prompt - cached` y `cacheReadTokens = cached`. No hay doble conteo. `completion_tokens` incluye los reasoning tokens: correcto.
- `EUR_POR_USD = 0,86` vive en un solo sitio y se fija en cada fila al insertar (las filas antiguas no se recalculan; está documentado). Bien.
- La suma por mes/total de `CostEur` es la suma de las conversiones de cada fila: es coherente.
- Ver Menores m1 sobre el factor de caché por proveedor.

## 5. Front

- `User.vue`: `<ConsumoEntrenador v-if="coachHabilitado" />`. Solo se monta, y solo hace la petición, con el coach habilitado.
- Estados: `Cargando…` (role=status), error (role=alert) y datos. Sin consultas muestra «0,00 € · 0 consultas». Está bien.
- Formato €: coma decimal, «< 0,01 €» por debajo de medio céntimo, tokens en `es-ES` y «M» desde un millón.
- `apiFetch` con `method`: por defecto sigue siendo `'POST'` (`api.ts:83`). El cuerpo, las cabeceras, el timeout, el 401 y la renovación de token no cambian, así que las llamadas POST existentes no se ven afectadas. El GET va sin cuerpo (`body` undefined). `Content-Type` en un GET no hace daño (Authorization ya obliga al preflight y CORS permite GET). Workbox solo precachea assets: no cachea el API. Sin conexión, el GET falla como `ApiError('red')` y se muestra el error. No hay cola offline implicada.

## 6. Tipos

- El Worker compila sin errores (ver arriba). El wrapper de `medirProveedor` cumple `LlmProvider` (getters `name`/`model` readonly + `runTurn`). `leerUso` usa `.all<any>()` y convierte cada valor con `Number(...)`: correcto aunque D1 devuelva null (no puede, porque las columnas son `NOT NULL DEFAULT 0`).

---

## Críticos

Ninguno.

## Medios

**M1. Se pierden los tokens de un turno que falla a mitad de stream** (`src/coachUsage.ts:13-15`).
Si `provider.runTurn` lanza (corte de red, timeout, 5xx a mitad de stream), el proveedor ya ha cobrado la entrada y parte de la salida, pero ese turno no se suma. Sí se registran los turnos anteriores, porque `finally` inserta lo acumulado. Es un infraconteo del coste justo en los casos caros: un job que falla en la tercera vuelta habrá enviado el prompt completo tres veces.
Arreglo: asumirlo y documentarlo en el comentario de `medirProveedor` (lo más simple). Opción mejor: que los adaptadores adjunten el uso parcial al error (p. ej. `err.usage`), y que `medirProveedor` lo sume en un `catch` antes de relanzar. Al menos sumar `calls++` en el catch para que «llamadas» refleje el intento.

**M2. Jobs cortados por el runtime no dejan fila** (`src/index.ts:1250-1259`).
En la ruta `waitUntil` (cuando no hay cola, o falla el `send`), el límite es de unos 30 s. Si el isolate muere, `finally` no se ejecuta y se pierde todo el uso del job. En la cola pasa lo mismo si el isolate muere y hay reentrega con `run`: solo cuenta el segundo intento. Es inherente a registrar al final.
Arreglo: aceptarlo y documentarlo como «estimación inferior». Si se quiere precisión, insertar/actualizar por turno (UPSERT por RequestId tras cada `runTurn`), con el coste de una escritura D1 más por vuelta.

**M3. modelId: el fallback no sigue la misma lógica que `resolveModelConfig`** (`src/index.ts:1103`).
`findModel(userModel?.LlmModel)?.id ?? provider0.model`: si el usuario tiene un modelo que ya no está en el catálogo, `resolveModelConfig` usa `DEFAULT_MODEL_ID`, pero aquí se guarda `provider0.model`. Hoy funciona por casualidad, porque el modelo por defecto `claude-haiku-5-5` tiene `id === model`. Si el modelo por defecto pasa a ser uno de OpenRouter (`model: 'openai/gpt-6-luna'` ≠ `id: 'gpt-6-luna'`), `findModel` fallará en `registrarUso` y el coste quedará en **0** sin ningún aviso. El mismo patrón ya existía en `recordLlmStats` (`index.ts:1234`).
Arreglo: `const modelo = findModel(userModel?.LlmModel) ?? findModel(DEFAULT_MODEL_ID); modeloUsado = { id: modelo?.id ?? provider0.model, ... }`. Opcionalmente, en `registrarUso` hacer `console.warn` cuando `findModel` no encuentre el modelo y el coste quede en 0.

## Menores

**m1. Factor de lectura de caché único (10 %) para todos los proveedores** (`src/llm/cost.ts:5`). Es correcto para Anthropic y, en general, para OpenAI y DeepSeek recientes. Otros proveedores (p. ej. xAI) pueden aplicar otro descuento. Arreglo: un campo opcional `cacheReadPrice` en `CatalogModel` y usarlo si existe. Si no, dejar como está, porque es una estimación.

**m2. «Total» son en realidad los últimos 60 meses** (`ConsumoEntrenador.vue:16` y `:42`). Con `?meses=60` el «Total» deja fuera lo anterior. En la práctica da igual (la tabla nace ahora), pero el nombre no es exacto. Arreglo: añadir al endpoint un total sin ventana (`SELECT SUM(...) WHERE UserId = ?`, que el índice cubre) o renombrarlo a «Últimos 5 años».

**m3. Escritura de caché en OpenRouter fija a 0** (`src/llm/openaiConvert.ts:85`). Es correcto con el catálogo actual (no hay modelos Anthropic vía OpenRouter). Si algún día se enruta Claude por OpenRouter, habría que leer `prompt_tokens_details.cache_write_tokens`. Basta una nota.

**m4. SELECT extra de RequestId en `finally`** (`src/index.ts:1256`). Es una ida y vuelta más a D1 por job, que se podría evitar pasando el requestId en `CoachQueueMessage`/payload. No afecta a la latencia percibida. Opcional.

**m5. Sin índice único por RequestId en CoachUsage.** Hoy no hace falta (el doble conteo es imposible, ver punto 2), pero un `CREATE UNIQUE INDEX IF NOT EXISTS ... (UserId, RequestId) WHERE RequestId IS NOT NULL` + `INSERT OR IGNORE` protegería ante cambios futuros del flujo. Opcional. Si se añade, que sea en la misma 0016 antes de aplicarla.

**m6. Mes UTC frente a hora local.** Las consultas de la noche del día 1 (00:00 a 01:00/02:00 en España) cuentan en el mes anterior. Es coherente entre front y back y aceptable. Basta documentarlo.

**m7. `apiFetch` GET con cuerpo.** Si alguien pasara `body` con `method: 'GET'`, `fetch` lanza un TypeError, que se traduce a `ApiError('red', 'Sin conexión…')`, un mensaje engañoso. Arreglo: en `enviar`, no enviar cuerpo si `method === 'GET'`.

**m8. Falta un test de integración del `finally` en `procesarChatJob`.** Los tests cubren `medirProveedor`, `registrarUso` y `leerUso` por separado, pero ninguno prueba que un job real (éxito y error) inserta exactamente una fila con el RequestId del job. Arreglo: un test con un provider falso que compruebe una fila en éxito, una fila en error tras dos vueltas y ninguna si `createProvider` lanza.
