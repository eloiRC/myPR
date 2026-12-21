# Revisión: modelo del plan por usuario y desplegables (2026-12-21)

Alcance: cambios sin commit de la migración 0022, `modeloParaPlan`, los endpoints `getLlmModels` y `updateLlmModel`, el trabajo en modo plan y la tarjeta «Modelo del entrenador». Solo lectura: no se ha tocado código ni producción, ni se ha llamado a ningún modelo real.

## Veredicto: GO con arreglos

No hay críticos. La seguridad y el despliegue antes de la migración funcionan. Conviene corregir M1 y M2 antes de desplegar: dejan sin plazo o sin respaldo justo a los modelos elegidos a mano.

Bloqueo ajeno a este cambio: `yarn build` del front falla ahora mismo en `vue-tsc -b` (ver Mediciones).

## Mediciones

| Comprobación | Resultado |
|---|---|
| Raíz, `yarn vitest run` | 29 ficheros, 519 tests, todos pasan |
| `mypr-fr`, `yarn test` | 43 ficheros, 514 tests, todos pasan |
| `mypr-fr`, `vue-tsc -b --noEmit` | **Falla**: 6 errores TS2554 en `src/__tests__/tiempoSesion.test.ts` (líneas 18-32), de otra parte del árbol. Ninguno en los ficheros de este cambio |
| Raíz, comprobación de tipos | No hecha: `tsc` no está instalado en la raíz |
| Prueba propia fuera del repo, con la app real y una D1 simulada | Endpoints con y sin columna, y respaldo con proveedor simulado (resultados abajo) |

En una pasada anterior, `vue-tsc` también daba errores en `DetalleEntreno.vue`, que luego desaparecieron: el árbol se estaba editando durante la revisión. Hay que repetir la comprobación con el árbol quieto.

## Críticos (NO-GO)

Ninguno.

## Mayores

### M1. El plazo de 8 minutos no se aplica a Haiku ni a Sonnet
`src/llm/anthropic.ts:19`, `src/index.ts:1468-1471`, `src/llm/types.ts` (comentario de `signal`)

El adaptador de Anthropic ignora `input.signal`. Antes daba igual, porque solo se forzaba DeepSeek. Ahora elegir Haiku o Sonnet para el plan también activa `forzado`: se arma un plazo que no cancela nada. Mientras tanto, el latido renueva el trabajo cada 30 s y anula el aviso de interrupción a los 3 minutos (`STALE_JOB_MS`). Si la llamada se atasca, el usuario sigue viendo la fase de progreso y no salta el respaldo.

**Arreglo:** pasar la señal como segundo argumento, igual que en `openai.ts:70`:

```ts
const stream = client.messages.stream({ /* igual */ }, input.signal ? { signal: input.signal } : undefined);
```

Actualizar el comentario de `types.ts` y añadir un test del adaptador que compruebe que la señal llega al SDK.

### M2. Si el modelo del plan es el mismo que el del chat, no hay respaldo
`src/index.ts:1496-1498`

Con `forzado`, el respaldo es siempre el modelo del chat, y se descarta si coincide con el del plan. Reproducido con un primer intento que falla:

| Chat | Plan | `COACH_PLAN_PRO` | Resultado |
|---|---|---|---|
| Flash | Flash | sin definir | Una llamada y **error**: «Request was aborted.» |
| Haiku | Haiku | sin definir | Una llamada y **error**: «Request was aborted.» |
| Flash | (automático) | `off` | Flash y luego Pro: termina |
| Flash | Sonnet | `off` | Sonnet y luego Flash: termina |

Elegir Flash a mano pierde el rescate Flash → Pro que ya existía. Además, si vence el plazo, el usuario vería el mensaje en inglés del SDK, porque `failJob` guarda `error.message` tal cual (`src/index.ts:1551`). Con chat en V4 Pro y plan automático pasa lo mismo.

**Arreglo:**
1. Elegir el primer candidato distinto del usado, que exista y tenga clave: `[userModel?.LlmModel, MODELO_REINTENTO_PLAN, DEFAULT_MODEL_ID].find(id => findModel(id) && id !== modeloCat?.id && modelAvailable(c.env, id))`.
2. Si `cancelar?.signal.aborted`, traducir el error: «El modelo ha tardado demasiado en crear el plan. Inténtalo de nuevo o elige otro modelo.»
3. Añadir tests de plan = chat para Flash y Haiku.

Decisión de producto: con Haiku en ambos, ese orden reintentaría con V4 Pro. Si se prefiere no cambiar de proveedor sin permiso, limitarlo a Flash → Pro.

## Menores

- **m1. Fallo de carga con desplegables engañosos.** `ModeloEntrenador.vue:33-37, 68`. Si `getLlmModels` falla, se pinta el del chat vacío y el del plan en «Automático», aunque no se sepa el valor real. Arreglo: `v-else-if="modelos.length"` y un botón «Reintentar».
- **m2. La nota contradice el esfuerzo real.** `ModeloEntrenador.vue:20-25`, `src/llm/models.ts:46`. Bajo el desplegable del plan, Sonnet muestra «Razonamiento adaptativo · medio», pero el plan usa `high`. Arreglo: en el detalle del plan, sustituir la nota por «razonamiento alto».
- **m3. Estado de guardado poco accesible.** `ModeloEntrenador.vue:72, 79, 85, 93`. «Guardando…» no se anuncia (`aria-describedby` no es una región viva), y deshabilitar el `<select>` enfocado puede hacer perder el foco del teclado. Arreglo: un `role="status"` para «Guardando…» y «Guardado», y `aria-busy` en lugar de `disabled`. Si se quita `disabled`, el retorno temprano de `guardar` debe restaurar el valor del `<select>`.
- **m4. Las dos escrituras no son atómicas.** `src/index.ts:1025, 1034-1043`. El comentario promete «los dos o ninguno», pero son dos `UPDATE` seguidos. El front solo envía uno por llamada, así que hoy no se nota. Arreglo: un solo `UPDATE` o `DB.batch`, o corregir el comentario.
- **m5. Velocidad atribuida al modelo equivocado.** `src/index.ts:1530-1538`. Si actúa el respaldo, `recordLlmStats` apunta sus tokens y el tiempo total al primer modelo. Los planes con esfuerzo alto también se mezclan con la media del chat que se ve en el desplegable. Ya pasaba con Flash → Pro. Arreglo: no registrar si hubo respaldo ni en modo plan forzado.
- **m6. Agotar los tokens no activa el respaldo.** `src/index.ts:1524-1526`. Una respuesta cortada por `max_tokens` antes de proponer nada no cuenta como propuesta fallida. El propio catálogo avisa de que Haiku en alto agotaba la salida (`src/llm/models.ts:43`); con 32.000 hay más margen, pero no está medido. Arreglo: reintentar también si `result.stopReason === 'max_tokens'` y no hay propuestas ni cambios.
- **m7. Coste máximo documentado solo para Pro.** `src/llm/models.ts:68-74`. Con Sonnet, solo la salida del peor caso son 6 × 32.000 × 10 USD/MTok ≈ 1,92 USD por trabajo, frente a 0,38 USD con Pro. Arreglo: anotarlo en el comentario.
- **m8. Punto y coma dentro de un comentario de la migración.** `migrations/0022_users_llm_model_plan.sql:2`. El helper de tests `sentenciasMigracion` parte por ahí y falla con `near "si": syntax error`. No se ha probado con `wrangler`. Arreglo: quitar ese `;`, para poder usar la migración en los tests.
- **m9. Faltan tests de integración.** `src/__tests__/modeloPlan.test.ts` cubre las funciones y el esquema, pero no los endpoints (403, 400 sin clave, 503 sin columna) ni el trabajo con `LlmModelPlan` definido.
- **m10. Comentario desplazado.** `src/index.ts:143-144`. El comentario de `columnaFaltante` ha quedado encima de `sinColumnaModeloPlan`.

## Comprobado y correcto

**Seguridad**
- Los dos endpoints pasan por `requireCoach`, y el `UserId` sale del JWT, no del cuerpo. Un usuario sin acceso recibe 403 en ambos.
- Un id desconocido o un modelo sin clave dan 400 y no se guarda nada. `null` y `'auto'` guardan NULL; un cuerpo vacío o `modelId: null` dan 400.

**Sin la columna en producción**
- `getLlmModels` responde con `selectedPlan: null`, y el trabajo del plan lo trata como automático.
- Guardar el modelo del plan da 503: «El modelo para crear el plan aún no está disponible. Inténtalo más tarde.»
- Si se piden los dos cambios, el modelo del chat queda intacto. Guardar solo el del chat sigue funcionando.
- El orden Worker y después migración es seguro.

**Semántica**
- NULL es automático: Pro con esfuerzo alto si el chat es DeepSeek; si no, el modelo del chat.
- El modelo elegido manda también con `COACH_PLAN_PRO=off`. Si pierde la clave o sale del catálogo, se vuelve al automático.

**Esfuerzo `high` y 32.000 tokens**
- Haiku 5.5 y Sonnet 5.5 admiten `high` según la documentación oficial de Anthropic, y su salida máxima es de 128.000 tokens. El adaptador usa streaming y no envía `thinking: disabled` para ellos.
- DeepSeek V4.1 Flash y V4 Pro: en la API pública de OpenRouter, todos los proveedores listados hoy declaran `reasoning`, `reasoning_effort` y `tools`, con un tope de salida de 65.536 o más.
- No se espera un 400 por estos parámetros. No se ha confirmado con llamadas reales.

**Consumo**
- `CoachUsage` guarda el id del modelo usado, y el respaldo va en fila aparte (`:respaldo` o `:pro`). Un intento cancelado o fallido a mitad no suma sus tokens: limitación previa y ya documentada en `coachUsage.ts`.

**Chat sin plan**
- No lee `LlmModelPlan` y conserva modelo, esfuerzo y 8.000 tokens, sin señal ni latido.

**Front**
- Cada `<select>` tiene `label`, descripción asociada, foco visible y altura táctil mínima. Si falla el guardado, vuelve al valor anterior y muestra el error con `role="alert"`.
- Se conservan precio, velocidad, nota y falta de clave. Se pierde el coste orientativo por 1.000 mensajes, y la nota y la velocidad solo se ven para el modelo elegido.
- La tarjeta solo se monta con `coachHabilitado`, así que una cuenta sin acceso no la ve ni recibe errores.

## A tener en cuenta

El ajuste aparece para todos los usuarios con coach (`COACH_USER_IDS`: 13 y 17), no solo para el 13, que es el que se pidió. Es coherente con el selector del chat, pero conviene confirmarlo.
