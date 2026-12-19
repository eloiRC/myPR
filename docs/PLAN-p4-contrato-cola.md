# P4 · Contrato de la cola offline con el backend

Estado a 2026-12-18. Complementa `docs/PLAN-apk.md` (P4/P5) y `docs/research/revision-plan-apk.md` (H1, H2, H3, H5, H7). Todo es **aditivo**: el frontend actual sigue funcionando sin cambios (no manda ningún campo nuevo). Pruebas: `src/__tests__/offline.test.ts` (SQLite real + la app Hono).

## 1. Reglas generales

- **Un solo envío activo y en orden** (H7): la cola manda una operación, espera la respuesta y sigue. Así `Orden` y el récord son deterministas y una operación que depende de otra (una serie de un entreno creado offline) llega siempre después.
- **Identificadores del cliente (`clientId`)**: texto de 8 a 64 caracteres `[A-Za-z0-9_-]` (un UUID v4 vale). Se genera una vez por creación y se **reutiliza en todos los reintentos**. La unicidad es por `(UserId, ClientId)`: el mismo valor en otro usuario no choca. Solo existen para `Entreno` y `Series`.
- **Referencias**: una serie de un entreno creado offline se manda con `entrenoClientId` (el servidor lo resuelve). Si ya se conoce el `entrenoId` real, se manda `entrenoId`. Si van los dos, manda `entrenoId`.
- **`data`** (opcional en `nouEntreno` y `novaSerie`): momento real del cliente, en segundos Unix, milisegundos Unix o ISO 8601. Solo se acepta dentro de `[ahora - 7 días, ahora + 5 min]`; fuera de ese margen, o si no se entiende, se ignora y se guarda la hora del servidor. Nunca da error.
- **Cuerpo de error**: `{ "error": true, "message": "..." }` (JSON) con el estado HTTP real. Excepciones: 401 es texto `invalid token`; `deleteEntreno` 404 es `{ "message": "Entreno NO Borrado" }`; los fallos de validación del esquema (zod) son 400 con el resultado de zod.
- **Cambio de comportamiento relevante**: antes, cualquier `HTTPException` (404, 400, 403) salía como **500** por el `onError` global. Ahora sale con su estado. Los clientes antiguos solo leen `message`, así que no notan nada.

## 2. Qué hace la cola con cada respuesta

| Respuesta | Significado | Acción de la cola |
|---|---|---|
| **2xx** | Hecho (o ya estaba hecho) | Quitar la operación; reconciliar ids locales con los reales de la respuesta |
| **404** | El objetivo no existe o no es del usuario (serie/entreno borrados, ids ajenos, `entrenoClientId` desconocido) | **Descartar** la operación. Descartar también las operaciones que dependan de ella (mismo `entrenoClientId`/`clientId`) |
| **410** | Gone (reservado; hoy el backend no lo emite) | Igual que 404 |
| **400 / 409 / 422** | Error permanente: datos no válidos (reps 0, kg fuera de rango, `clientId` mal formado) o conflicto | **No reintentar**: mover a la lista visible de «conflictos» con el mensaje de `message` |
| **401** | Sesión caducada o revocada | **Pausar** la cola entera (no borrar nada); pedir login; reanudar solo si el `UserId` es el mismo |
| **403** | No autorizado (p. ej. coach) | Tratar como permanente (como 400) |
| **5xx**, timeout, sin red | Fallo transitorio | **Reintentar** con *backoff* exponencial (p. ej. 2 s, 4 s, 8 s… tope 60 s) y misma `clientId`. Un 500 `error sql query` que se repite más de ~10 veces seguidas pasa a «conflictos» para no atascar la cola |

El backend no emite hoy 409 ni 422, pero la cola debe tratarlos como permanentes por si se añaden.

## 3. Endpoints de escritura

«Clave» es lo que hace seguro el reintento. «Repetir» es lo que responde si la misma operación llega otra vez (reintento tras perder la respuesta).

| Endpoint | Cuerpo (campos) | Clave de idempotencia | Respuesta 2xx | Repetir | Errores |
|---|---|---|---|---|---|
| `nouEntreno` | `{}` o `{ clientId?, data? }` | `clientId` | `{ message, entrenoId, dataInici }` | Con `clientId`: **200 con el mismo entreno** (mismo `entrenoId` y `dataInici`), una sola fila. Sin `clientId`: crea otro (como siempre) | 400 `clientId`/`data` mal formados |
| `novaSerie` | `{ entrenoId \| entrenoClientId, exerciciId, kg, reps, descansoSeg?, clientId?, data? }` | `clientId` | `{ message: "Serie Guardada", serieId, newPr, cargaTotal }` | Con `clientId`: **200 con la serie existente**, `newPr: false`, `cargaTotal` actual, sin insertar ni tocar récords. Sin `clientId`: inserta otra | 404 entreno (inexistente, ajeno o `entrenoClientId` desconocido) o ejercicio; 400 validación (falta `entrenoId` y `entrenoClientId`, reps/kg no válidos) |
| `editSerie` | `{ serieId, entrenoId, exerciciId, kg, reps, descansoSeg? }` | Naturalmente idempotente (valores absolutos) | `{ message, serieId, newPr, cargaTotal }` | 200 con el mismo estado final (`newPr` puede ser `false` la segunda vez) | **404** si la serie no existe, no es del usuario o no pertenece a `entrenoId`; 404 ejercicio; 400 validación |
| `toggleSerieCompletada` | `{ serieId, completada }` | Valor absoluto | `{ message, completada }` | 200 igual | 404 serie |
| `deleteSerie` | `{ serieId }` | Por `serieId` | Borrada: `{ message: "Serie Borrada", deleted: true, cargaTotal }` | **200** `{ message: "Serie NO Borrada", deleted: false }` (se mantiene el 200 por compatibilidad). La cola lo trata como **hecho** | — |
| `deleteEntreno` | `{ entrenoId }` | Por `entrenoId` | `{ message: "Entreno Borrado", entrenoId }` | **404** `{ message: "Entreno NO Borrado" }`. La cola lo trata como **hecho** (descartar) | 404 |
| `editEntreno` | `{ entrenoId, nom?, descripcio, puntuacio }` | Valores absolutos | `{ message, entreno }` | 200 igual | 404 entreno |
| `setOrdenSeries` (nuevo) | `{ entrenoId, serieIds: number[] }` | Idempotente por naturaleza | `{ message: "ordenado", orden: [{serieId, orden}], ignorados: number[] }` | 200 igual; si el orden ya es ese no escribe nada | 404 entreno; 400 validación |
| `reorderSerie` | `{ entrenoId, serieId, newIndex }` | **No apto para la cola** (índice relativo a la lista del servidor) | `{ message, orden }` | Mueve otra vez | 404 serie. Se mantiene para la web; la cola usa `setOrdenSeries` |
| `nouExercici` | `{ nom, grupsMusculars, unitat, usaPes }` | **Ninguna** (sin `clientId` todavía) | `{ message, exerciciId }` | Crea otro | Fuera del alcance offline hasta la segunda tanda |
| `editExercici`, `archivarExercici` | ver `schema.ts` | Valores absolutos | — | 200 igual | 404 ejercicio. Recalculan historial: no encolar offline |
| `updateRestTimer`, `updateLlmModel`, `memory/*` | — | Valores absolutos (`memory/create` no) | — | — | Fuera de la cola |
| `coach`, `chatStatus` | — | `requestId` propio | — | — | Fuera de la cola (H4: vaciar la cola del entreno antes de hablar con el coach) |

### Detalles que la cola debe respetar

1. **Creación de un entreno offline**: encolar `nouEntreno { clientId }` y, detrás, cada `novaSerie { entrenoClientId, clientId, ... }`. Cuando `nouEntreno` responde 2xx se guarda el `entrenoId` real y el resto de la cola puede seguir con `entrenoClientId` (sigue valiendo) o con `entrenoId`.
2. **Borrar un entreno cuya creación aún no se ha enviado**: quitar de la cola `nouEntreno` y sus dependientes; no enviar nada.
3. **Borrar una serie creada offline que aún no se ha enviado**: quitar su `novaSerie` de la cola. Si ya se envió pero no se conoce el `serieId` (se perdió la respuesta), reenviar la `novaSerie` (devuelve el `serieId` existente) y después el `deleteSerie`.
4. **Editar/marcar una serie creada offline**: esperar a conocer su `serieId` real (la respuesta de `novaSerie`); entonces `editSerie`/`toggleSerieCompletada` con ese id. El orden en la cola lo garantiza.
5. **Orden**: mandar `setOrdenSeries` con el orden local completo **después** de las altas pendientes del entreno. Los ids que ya no existan se ignoran (`ignorados`); las series no listadas quedan al final.
6. **`newPr: true`** solo se devuelve en la primera inserción de un récord estricto. En un reintento llega `false`: la UI debe quedarse con el valor de la primera respuesta si la tuvo, o recalcularlo del `Series.PR` real al releer el entreno.
7. **`cargaTotal`** que devuelve el servidor es siempre `SUM(Series.Carga)` del entreno (en kg·reps equivalentes, sin dividir por 1000); la UI puede usarlo para reconciliar.
8. **«Deshacer» (H5)**: encolar el borrado con `noAntesDe = ahora + 6 s`; deshacer lo quita de la cola. No depende de `pagehide`.

## 4. Garantías del servidor (cubiertas por pruebas)

- `novaSerie` es **atómica**: comprobar entreno propio, calcular `Orden` (`MAX+1`), marcar PR e insertar ocurren en un único `batch` (una transacción de D1). Dos altas simultáneas obtienen `Orden` distintos y solo una puede devolver `newPr: true` con la misma marca.
- Con `clientId` repetido (también en paralelo) hay **una sola fila** (`ON CONFLICT(UserId, ClientId) DO NOTHING` sobre el índice único parcial) y el récord no se toca.
- `Entreno.CargaTotal` se recalcula siempre con `SUM(Series.Carga)` filtrado por `UserId` y `EntrenoId` (nunca con `+=`). `updateCargaTotal` también filtra por usuario.
- `deleteEntreno` borra series, entreno y recalcula los récords de los ejercicios afectados en **un solo `batch`**: si falla, no queda nada a medias.
- `editSerie`/`toggleSerieCompletada`/`setOrdenSeries`/`editEntreno` nunca devuelven 500 por un objetivo inexistente: 404.
- `setOrdenSeries` renumera `1..n` en un `batch`, ignora ids inexistentes o de otro entreno, y no escribe si el orden ya es el pedido.

## 5. Límites conocidos

- Si el coach (o `reorderSerie` desde la web) añade una serie entre la lectura y la escritura de `setOrdenSeries`, puede quedar un `Orden` repetido; las lecturas ordenan por `(Orden, SerieId)`, así que el resultado es estable y el siguiente `setOrdenSeries` lo corrige.
- `nouEntreno` calcula el nombre `Entreno #N` en el servidor: dos entrenos creados offline en dos dispositivos distintos pueden coincidir en nombre (solo es un texto).
- No hay índice en `Series(EntrenoId)`; con ~2.500 filas el coste es despreciable.

## 6. RIR por serie (migración 0019, aditivo)

- `novaSerie`, `editSerie` y `toggleSerieCompletada` aceptan `rir` opcional (entero 0-10). Ausente = no tocar (clientes antiguos y marca nativa «Hecha»); `null` = borrar; en `novaSerie` solo se guarda si llega.
- En la cola viaja en `marcarSerieCompletada.rir` (ausente en las operaciones antiguas). Al fundir dos marcas pendientes gana el último `rir` definido; marcar y desmarcar sin enviar anula la operación entera. Desmarcar una serie con RIR manda `rir: null`.
- Un `rir` fuera de 0-10 es 400 (conflicto permanente). Aplicar `migrations/0019_series_rir.sql` antes de desplegar el Worker: sin `rir` en el cuerpo, el Worker nuevo no toca la columna.
