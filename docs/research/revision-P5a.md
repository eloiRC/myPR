# Revisión de P5a · Núcleo offline (`mypr-fr/src/offline/*`)

Fecha: 2026-12-18. Alcance: `mypr-fr/src/offline/{tipos,ids,outbox,db,leer,hoy,sync,bloqueo,triggers,transporte}.ts` y `mypr-fr/src/__tests__/offline*.ts`, contrastados con `docs/PLAN-apk.md` (P5), `docs/research/revision-plan-apk.md` (H2–H7), `docs/PLAN-p4-contrato-cola.md` y los handlers reales de `src/index.ts` / `src/schema.ts`. Revisión de solo lectura: no se ha cambiado código.

Comprobaciones (mypr-fr, Node 24 con fnm, yarn):
- `yarn vue-tsc -b`: OK.
- `yarn test`: 25 ficheros, 278 pruebas, todas en verde. De ellas, 91 son offline: Outbox 28, Leer 17, Hoy 16, Sync 30.
- `yarn build`: OK. El núcleo offline todavía no se importa desde la app, así que no entra en el bundle. Es lo esperado en P5a.

## Veredicto: **GO-CON-CAMBIOS**

El diseño es sólido y cumple casi todo el contrato P4:
- un solo envío activo y en orden;
- ids locales negativos con mapa persistido en la misma transacción que quita la operación;
- `clientId` reutilizado en cada reintento;
- dependientes que esperan a su alta, o se bloquean si el alta está en conflicto;
- 401 en pausa y 404 como descarte;
- «deshacer» con `noAntesDe`;
- entreno de hoy en una transacción.

Los nombres de campo, ids y formas de respuesta coinciden con los handlers reales (detalle en §3).

Sin embargo, hay **un fallo bloqueante de pérdida o resurrección de datos** en la fusión (coalescing): trata como «nunca enviada» una operación que ya se envió y pudo aplicarse. También hay **tres hallazgos altos**. Hay que corregirlos antes de cablear la UI (P5b). Los arreglos son locales: unas decenas de líneas y sus pruebas.

---

## 1. Hallazgos

### B1 · bloqueante · Fusionar o anular sobre una operación que ya salió (respuesta perdida) pierde escrituras o resucita borrados

**Evidencia**
- Tras un fallo transitorio (red, timeout o 5xx), la operación vuelve a `pending` con `attempts` ya incrementado (`sync.ts:378-391`). En el arranque, las que quedaron en `sending` también vuelven a `pending` (`sync.ts:322-324`). En ambos casos **el servidor pudo haberla aplicado**. Ese es justo el caso de «timeout con el servidor procesando», que en un gimnasio con mala cobertura es frecuente.
- Las reglas de fusión solo miran `state === 'pending'` (`outbox.ts:39`), así que tratan esa operación como no enviada:
  1. **editar una serie cuya alta tuvo un timeout** se funde en el alta (`outbox.ts:122-127`). Al reenviarla, el servidor devuelve la serie existente por `clientId` **sin aplicar los kg/reps nuevos** (`index.ts:149-151`, `serieExistente`). La edición se pierde en el servidor. Además, `aplicarOpConfirmada` (`leer.ts:258-262`) escribe en la instantánea los valores del op, así que la UI muestra 55 kg y el servidor guarda 50 hasta la siguiente lectura.
  2. **crear y después borrar una serie** cuya alta tuvo un timeout anula las dos operaciones (`outbox.ts:65-76`). La serie ya está en D1 y **vuelve a aparecer**. El contrato lo prohíbe de forma explícita (`PLAN-p4-contrato-cola.md` §3, detalle 3: «reenviar la novaSerie y después el deleteSerie»).
  3. Lo mismo pasa con **crear y borrar un entreno** (`outbox.ts:80-87`): resucitan el entreno y sus series.
  4. **Marcar y desmarcar**: si el primer toggle ya salió y el segundo vuelve al valor `previa`, la operación se borra (`outbox.ts:141`). El servidor se queda con el primer valor y el usuario lo ve al revés.
  5. La compactación de borrados vencidos (`outbox.ts:163-184`) reutiliza `planBorradoSerie`/`planBorradoEntreno`, así que hereda los casos 2 y 3.

**Arreglo**
- Definir `nuncaEnviada = (o) => o.state === 'pending' && o.attempts === 0` y usarlo en lugar de `pendiente`:
  - en la fusión de ediciones **dentro de un alta**;
  - en la anulación alta+borrado (serie y entreno, también en `relacionadas.every(...)`);
  - en la anulación del toggle por `previa`.
- Con `attempts > 0`:
  - la edición se encola como `editarSerie` aparte (esperará al id real);
  - el borrado se encola (se envía tras el reenvío idempotente del alta);
  - el toggle no se anula: se deja con `completada = nueva.completada`.
- La fusión editar+editar sobre una `editarSerie`/`editarEntreno` pendiente sí puede quedarse: son valores absolutos.

### A1 · alta · Cualquier 404 descarta en silencio, aunque no venga de la API

**Evidencia**
- `clasificarError` descarta todo 404 o 410 (`sync.ts:46`), y `reflejarHecha` lo quita sin dejar rastro (`sync.ts:287-293`).
- `apiFetch` no distingue entre un 404 de un handler (JSON `{error,message}` o `{message:'Entreno NO Borrado'}`, `index.ts:456`) y uno ajeno (`services/api.ts:104-113`). Ejemplos de ajenos: el `notFound` por defecto de Hono si se renombra una ruta en un despliegue futuro, un `API_URL` mal configurado en un APK, un portal cautivo o un proxy.
- Un solo despliegue con una ruta cambiada **vaciaría la cola entera sin avisar**, operación a operación. Un 403 de un WAF o de un portal acabaría en `conflict`, que al menos es recuperable.

**Arreglo**
- Guardar en `ApiError` el `content-type` o un indicador `deApi`.
- Descartar solo si el 404 trae JSON con `message`; si no, tratarlo como reintento (o pausa).
- Como red de seguridad: con N descartes seguidos (p. ej. 3) de operaciones distintas, pausar la cola.
- Anotar los descartes en `meta` (`descartadas`) para que la UI pueda avisar de lo que se tiró.

### A2 · alta · Reintentar un conflicto antiguo pisa una escritura más reciente (lost update)

**Evidencia**
- `reintentar` devuelve la operación en conflicto a su `seq` original (`sync.ts:458-467`).
- Las ediciones nuevas no se funden con una en conflicto (solo con `pending`, `outbox.ts:129`), así que se envían antes.
- Secuencia: `editarSerie` con kg 50 da 422 y pasa a conflicto. El usuario corrige a 60 y se envía bien. Después pulsa «Reintentar» en la primera y se manda kg 50. **Gana el valor viejo.**
- Pasa lo mismo con `editarEntreno` y `marcarSerieCompletada`.
- Además, editar un **alta** en conflicto no la corrige: la edición se encola aparte, queda bloqueada, y «Reintentar» reenvía los datos inválidos.

**Arreglo**
- Al encolar una edición, borrado o toggle de un objetivo que tiene una operación del mismo tipo en conflicto, sustituirla: quitar la de conflicto.
- Si el objetivo es un alta en conflicto, fundir la edición en el alta y devolverla a `pending` con `fallos5xx` a 0.
- En `reintentar`, descartar la operación si existe otra posterior (pendiente o ya enviada) sobre el mismo objetivo. Basta con comprobar que no hay ninguna posterior en la cola.

### A3 · alta · Un alta confirmada sin id válido borra el alta y descarta en silencio todos sus dependientes

**Evidencia**
- En `aplicarOpConfirmada`, si la respuesta no trae `entrenoId`/`serieId` entero, la función devuelve `false` sin anotar el mapa (`leer.ts:232-233` y `253-254`).
- Pero `reflejarHecha` ignora ese resultado y quita la operación igualmente (`sync.ts:286` y `295-299`).
- En la siguiente vuelta, las series y ediciones que dependían del id local no tienen creador ni mapa, así que son «huérfanas» y se borran (`sync.ts:90-91` y `339`). Un 2xx con un cuerpo inesperado (proxy, versión antigua o un cambio de forma) **borra el entreno entero de la cola**.

**Arreglo**
- Si un alta recibe un 2xx sin id válido, tratarlo como `conflicto` («respuesta sin id») y no como hecho.
- En general, mover las huérfanas a conflicto o a un registro de descartes, no al borrado mudo.

### M1 · media · `editarSerie` sin `descansoSeg` borra el descanso al fusionar y en el modelo de lectura

**Evidencia**
- El contrato y el servidor definen `descansoSeg`: ausente = no tocar, `null` = borrar (`index.ts:378-380`).
- Al fusionar, `descansoSeg: nueva.descansoSeg` sobrescribe con `undefined` el valor de la edición o del alta anterior (`outbox.ts:125` y `131`). El descanso que el usuario fijó antes no llega nunca. En el alta acaba en `NULL`.
- `aplicarCola` y `aplicarOpConfirmada` ponen `DescansoSeg: o.descansoSeg ?? null` (`leer.ts:107` y `274`): la vista enseña «sin descanso» cuando el servidor lo conserva.

**Arreglo**
- Al fusionar: `descansoSeg: nueva.descansoSeg !== undefined ? nueva.descansoSeg : prev.descansoSeg`.
- En lectura: solo asignar si `!== undefined`.

### M2 · media · `vista()` lee instantánea, cola y mapa en tres transacciones distintas

**Evidencia**
- `Promise.all([leerSnapshot(), listarOps(), leerMapa()])` (`sync.ts:431-434`) abre tres transacciones independientes.
- Si `reflejarHecha` confirma entre ellas, la vista puede mezclar estados:
  - una instantánea con la serie real, una cola que aún tiene el alta y un mapa sin la entrada: **la serie sale duplicada** (la local y la real);
  - o la operación ya quitada con una instantánea vieja: **la serie desaparece un instante**.
- Si P5b guarda esa vista en Pinia, el fallo dura hasta la siguiente vista.

**Arreglo**: leer las tres cosas en una sola transacción `readonly` (`db.transaction(['snapshot','outbox','meta'])`).

### M3 · media · La guarda de lecturas obsoletas (`epoca`, `enVuelo`) es por pestaña

**Evidencia**
- `epoca` y `enVuelo` viven en memoria (`sync.ts:216` y `490-498`).
- Si la pestaña A confirma una operación mientras la B tiene un `getEntreno` en vuelo, B acepta su lectura vieja y **sustituye las series** del entreno (`leer.ts:190-194`). La serie recién confirmada ya no está en la cola ni en la instantánea, así que desaparece de la vista hasta la siguiente lectura.
- Lo mismo pasa en el APK si alguna vez hay dos `crearCola`.

**Arreglo**
- Guardar `epoca` en `meta` e incrementarla dentro de la transacción de `reflejarHecha`.
- `aplicarLectura` compara `ctx.metaActual.epoca` dentro de su propia transacción: así es atómico entre pestañas.
- Exponer `epocaActual()` asíncrono para que P5b la lea antes de cada petición.

### M4 · media · Entreno de hoy duplicado si su alta acaba en conflicto

**Evidencia**
- Las operaciones en conflicto no se aplican a la vista (`leer.ts:64`).
- Si el `crearEntreno` de hoy llega a conflicto (p. ej. 10 errores 5xx seguidos, `sync.ts:385-387`), `asegurarEntrenoDeHoy` ya no lo encuentra (`hoy.ts:57-60`) y **encola un segundo alta** con otro `clientId` (`hoy.ts:67-71`). Si después se pulsa «Reintentar» en el primero, quedan dos entrenos de hoy.

**Arreglo**: si `entrenoHoy.dia === hoy` y su alta sigue en la cola (en cualquier estado), devolver ese id y no crear otro. La UI enseña el estado de conflicto.

### M5 · media · IndexedDB: falta el camino de actualización y no se gestiona el bloqueo entre conexiones

**Evidencia**
- `upgrade(d)` crea los almacenes sin mirar `oldVersion` (`db.ts:79-85`). Con `VERSION_DB = 2` lanzaría `ConstraintError` y la apertura fallaría.
- No hay manejadores `blocked`, `blocking` ni `terminated`. Una pestaña antigua abierta bloquea para siempre la actualización de la nueva (`openDB` se queda colgado) y nadie cierra la conexión vieja.
- Si el navegador mata la conexión, todas las transacciones posteriores fallan y no se reabre.
- `destruir()` no cierra la base que abrió la propia cola (`sync.ts:506-513`).

**Arreglo**
- `if (oldVersion < 1) {...}` por versión.
- `blocking() { db.close(); avisar para recargar }`; `blocked()` con aviso; `terminated()` reabre o degrada.
- `destruir()` cierra la base si la abrió `crearCola`.

### M6 · media · Sin IndexedDB, `crearCola` lanza y no hay modo solo en línea

**Evidencia**: `abrirDb` rechaza si IndexedDB no está o falla (WebView con almacenamiento desactivado, cuota, modo privado antiguo), y `crearCola` propaga el error (`sync.ts:196`). El núcleo no ofrece ninguna alternativa.

**Arreglo**: P5b (ver §4) debe envolver `crearCola` en `try/catch` y caer a un transporte directo, el comportamiento actual con red, con un aviso «sin guardado offline». También conviene que `sync`/`iniciar` no propaguen un error de IndexedDB como promesa rechazada sin capturar: hoy `void sync()` deja *unhandled rejections*, y `iniciar` falla entero.

### M7 · media · Reserva en `localStorage`: el TTL de 30 s es menor que el timeout de 60 s de las altas

**Evidencia**
- `renovar()` solo se llama al principio de cada vuelta (`sync.ts:330`) y el TTL es de 30 s (`bloqueo.ts:23`), pero `novaSerie`/`nouEntreno` esperan hasta 60 s (`transporte.ts:7` y `10`).
- Si una petición tarda más de 30 s, otra pestaña toma la reserva y, al arrancar, **devuelve a `pending` la operación que sigue en vuelo** (`sync.ts:322-324`). Después envía en paralelo. Se rompe la garantía de un solo envío (H7), y una edición antigua puede llegar después de una nueva.
- Solo afecta al camino alternativo: Android WebView tiene `navigator.locks`.
- Además, el «escribir y releer» no es un mutex real entre pestañas.

**Arreglo**: TTL mayor que el timeout máximo (≥ 90 s), o renovar con un `setInterval` mientras se tiene la reserva. Opcional: no reenviar una operación en `sending` cuyo `attempts` se marcó hace menos de TTL + timeout.

### M8 · media · Posible récord: no usa la misma regla que el servidor tras confirmar

**Evidencia**
- `posibleRecord` compara con `Exercici.PR` de la instantánea (`leer.ts:17-21` y `47`). El servidor compara con `MAX(Series.marca)` real (`index.ts:169-176`), y el propio código reconoce que `Exercici.PR` puede ir desfasado (`utils/record.ts`).
- Tras confirmarse un `newPr`, `aplicarOpConfirmada` no sube el PR del ejercicio en la instantánea. Ejemplo: PR 80, se hace 85 (confirmada). Una serie pendiente de 82,5 sale como «posible récord» y el servidor dirá que no.

**Arreglo**
- `prDe(ex) = max(Exercici.PR, máx. marca de las series de la instantánea de ese ejercicio)`.
- Con `r.newPr === true`, subir `ejercicios[i].PR` y marcar `'ejercicios'` como sucia.
- La regla actual (estricta `>` y según la medida: kg con peso, cantidad sin peso) es correcta para el aviso (`newPr`).

### M9 · media · Despertar perdido entre pestañas

**Evidencia**
- El mensaje `cambio` del canal solo lanza `sync` si `!corriendo` (`sync.ts:444`). Si no consigue el cerrojo, `sync` solo refresca (`sync.ts:420`).
- Secuencia: la pestaña B encola mientras A está terminando, ya sin nada que elegir pero aún con el cerrojo. B no lo obtiene, y A ignora el `cambio` porque `corriendo` sigue activo. La operación de B espera hasta el siguiente disparador (online, visibilidad u otro encolado).

**Arreglo**
- Al recibir `cambio` con `corriendo`, poner `repetir = true`.
- Si `!r.obtenido`, programar un reintento corto (1–2 s).

### B-1 · baja · Banderas `PR` de la instantánea desalineadas con el servidor

El servidor marca `PR=1` también en un empate (`>=`) y desmarca las anteriores cuando hay un récord estricto (`index.ts:173` y `180`). El cliente pone `PR: !!r.newPr` y nunca desmarca (`leer.ts:261` y `275`). Se arregla al releer el entreno. Lo mejor es releer `getEntreno` tras vaciar la cola de un entreno.

### B-2 · baja · Ids locales: posible colisión tras retrasar el reloj; el mapa no se poda nunca

`nuevoIdLocal` usa `ms × 1000` y solo es monótono dentro del proceso (`ids.ts:8-13`). Si se retrasa el reloj y se recarga, un id ya usado puede repetirse. Ese id existe en `mapaIds`, y entonces el alta nueva se toma por confirmada (`leer.ts:91-92`) y sus ediciones van a otra serie. La probabilidad es baja, pero el mapa crece sin límite. **Arreglo**: guardar el último id en `meta` y tomar `min(guardado − 1, −ms × 1000)`. Podar del mapa las entradas sin operaciones que las referencien y con más de N días.

### B-3 · baja · Un borrado con «deshacer» no retiene el alta de su objetivo

Durante los 6 s, el `crearSerie` del objetivo sale igualmente. Puede llegar a mostrar un aviso de récord de una serie ya borrada, y genera tráfico inútil. El resultado final es correcto. **Arreglo**: en `elegirSiguiente`, saltar las altas cuyo objetivo tiene un borrado aplazado pendiente.

### B-4 · baja · `editEntreno` repetido con los mismos valores podría dar 500

`index.ts:752-753` lanza 500 si `rows_written === 0`. Si D1 no cuenta una fila sin cambios, el reintento idempotente daría 500 diez veces y acabaría en conflicto. Hay que comprobarlo con D1 local. Si pasa, conviene usar `changes` o no fallar.

### B-5 · baja · Cambio de día a medianoche y datos de más de 7 días

- Un entreno empezado a las 23:50 que se reabre a las 00:10 crea otro entreno (`hoy.ts:53-71`). El comportamiento es el mismo que el actual, pero offline se nota más.
- Una cola que sincroniza tras más de 7 días sin red recibe la hora del servidor (`resolverDataCliente`): el entreno cae en el día de la sincronización. Está documentado en el contrato; conviene avisar en la UI.

### B-6 · baja · Temporizador tras `destruir`

Si `destruir()` ocurre durante un envío que falla, la rama de backoff llama a `programar` después (`sync.ts:396`). El temporizador sale al momento porque `destruida` ya está activo. Es una fuga menor; se arregla comprobando `destruida` antes de `programar`.

---

## 2. Lo que está bien (verificado)

- **Un solo envío y en orden**: el bucle manda una operación y espera, y `navigator.locks` con `ifAvailable` se libera si la pestaña muere. Las pruebas comprueban `maxActivas = 1`.
- **Idempotencia de cada tipo al reenviar** tras un `sending` interrumpido:
  - `nouEntreno` y `novaSerie` por `clientId` (`index.ts:299-301` y `149-151`);
  - `editSerie`, `toggle`, `editEntreno` y `setOrdenSeries` porque usan valores absolutos;
  - `deleteSerie` responde 200 con `deleted:false`, y se trata como hecho;
  - `deleteEntreno` responde 404, se descarta y el borrado se aplica a la instantánea (`sync.ts:289-292`).

  La excepción es B1: la idempotencia de un alta **no aplica cambios nuevos**.
- **Ids**: la cola nunca manda ids negativos al servidor, sino que espera al mapa. El mapa se guarda en la misma transacción que quita la operación, así que no hay ventana de pérdida. El contrato admite mandar `entrenoId` en lugar de `entrenoClientId`.
- **Conflictos**: un alta en conflicto bloquea solo a sus dependientes (por entreno primero, luego por serie) y lo demás sigue (`sync.ts:88-103`). Diez errores 5xx seguidos llevan a conflicto sin atascar la cola.
- **401**: pausa sin borrar nada y se reanuda solo con el mismo `userId` (`sync.ts:372-377` y `479-485`).
- **Carga**: `CargaTotal` está en las mismas unidades que `SUM(Series.Carga)`, con `cargaDe` igual que en el servidor (0 sin peso). Tras confirmar se usa el `cargaTotal` del servidor y no hay doble cuenta, porque la operación sale de la cola en la misma transacción.
- **Orden**: el modelo de lectura usa el orden del array, que viene del servidor por `(Orden, SerieId)` (`index.ts:543`). Las altas locales van al final, como el `MAX+1` del servidor, y `setOrdenSeries` filtra los ids no resueltos.
- **IndexedDB**: hay una base por usuario (`mypr-<userId>`). `transaccion` es atómica: `fn` síncrona, `abort` si lanza, y todas las escrituras en una sola transacción `readwrite`.

## 3. Contrato real: comprobación campo por campo

| Operación | Cliente (`transporte.ts`, `sync.ts:264-282`) | Servidor | ¿Coincide? |
|---|---|---|---|
| crearEntreno | `{clientId, data}` (s), 60 s → lee `entrenoId`, `dataInici` | `nouEntrenoOffline`, responde `{message, entrenoId, dataInici}` | Sí (`aSegundos` acepta s o ms) |
| editarEntreno | `{entrenoId, nom?, descripcio, puntuacio}` | `puntuacio` 1–5 opcional, `nom` min 1 | Sí, pero **P5b no debe mandar `puntuacio` 0/null ni `nom` ''** (400, conflicto) |
| borrarEntreno | `{entrenoId}` | 404 JSON si no existe | Sí (se trata como hecho) |
| crearSerie | `{entrenoId(real), clientId, exerciciId, kg, reps, descansoSeg(null), data}` 60 s → `serieId`, `newPr`, `cargaTotal` | `novaSerie` | Sí. El servidor fuerza `kg = 0` sin peso; el cliente guarda el kg del op (cosmético) |
| editarSerie | `{serieId, entrenoId, exerciciId, kg, reps, descansoSeg?}` | 404 si la serie no es de ese entreno | Sí (ver M1 sobre `descansoSeg`) |
| borrarSerie | `{serieId}` | 200 `deleted:false` si no existe | Sí |
| marcar | `{serieId, completada}` | `toggleSerieCompletada` | Sí |
| fijarOrden | `{entrenoId, serieIds>0}` → `orden[]` | `setOrdenSeries` int ≥ 1, máx. 1000 | Sí |

`X-Token-Renovado` se guarda en `apiFetch` antes de mirar el estado (`services/api.ts:36-42` y `83`), también en las peticiones de la cola. Un 401 llama además a `onUnauthorized` (cierre de sesión y `/login`): ver §4.

## 4. Guía para P5b (cableado de la UI)

1. **Arranque**: `crearCola` dentro de `try/catch`. Si falla IndexedDB, modo solo en línea con aviso (M6). Llamar a `pedirPersistencia()` una vez tras el login (hoy no la llama nadie).
2. **Logout y 401**: el manejador de 401 de `main.ts` **no debe borrar la base** (`borrarTodo`). Tras volver a entrar, `cola.reanudar(userId)`, o destruir y crear otra cola. Un logout voluntario con `pendingCount > 0` debe avisar y bloquear (H7).
3. **`previa` del toggle**: tomarla de la **vista** (instantánea más cola), no de la instantánea ni del servidor.
4. **Una sola fuente de verdad**: las vistas leen de `cola.vista()`, nunca de respuestas sueltas del servidor. Las lecturas frescas pasan siempre por `aplicarLectura(resp, epocaAlLeer)`. Leer `epoca` **antes** de lanzar la petición y, si devuelve `false`, volver a leer cuando la cola esté inactiva. Con una cola larga se rechazan todas mientras dure el envío.
5. **Conflictos visibles**: las operaciones en conflicto **no se aplican** a la vista. Un alta en conflicto hace desaparecer la serie y una edición en conflicto revierte el valor. Hay que mostrar `estado.conflicts` con «Reintentar» y «Descartar», y pintar la serie fantasma con el error. Si no, el usuario la vuelve a crear y, al reintentar, queda duplicada.
6. **Rutas con id negativo**: aceptar `-N` en `/entreno/:id` y usar `alResolverIds` para hacer `router.replace` al id real. Indexar `completadasMap`, el arrastre y `useDeshacer` por el id canónico (`canonDe(mapa)`), porque una serie cambia de id a mitad de pantalla.
7. **Deshacer**: encolar el borrado con `noAntesDe = Date.now() + RETARDO_DESHACER_MS` y guardar el `op.id` devuelto. Si `deshacer()` devuelve `false` (ya salió o se compactó), avisar: «ya no se puede deshacer».
8. **Validar antes de encolar** con `validarSerie` y la medida del ejercicio: kg 0 sin peso, `puntuacio` 1–5, `nom` no vacío. Un 400 en la cola acaba en conflicto y obliga al usuario a ir a resolverlo.
9. **`descansoSeg`**: mandar siempre el valor actual en `editarSerie` (número o `null`), no omitirlo, mientras no se arregle M1.
10. **Coach (H4)**: antes de hablar con el coach, `sync(true)` y esperar a que no quede nada del entreno en la cola. Si el entreno tiene un id local o hay operaciones pendientes, desactivar el coach. Tras su `refresh`, usar `aplicarLectura`, nunca sustituir las series.
11. **Disparadores en el APK**: añadir `disparadorCapacitor(App)` y un disparador de `@capacitor/network`, porque `navigator.onLine` no es fiable en el WebView. Si no, la cola puede quedarse en «offline» con red.
12. **Récord**: el aviso de récord sale de la respuesta (`newPr`), y solo en la primera. «Posible récord» es una pista, no un aviso definitivo (M8).
13. **Releer tras vaciar**: cuando `pendingCount` pasa a 0 para un entreno, pedir `getEntreno` y aplicarlo con `aplicarLectura`. Así se corrigen las banderas PR, el `Orden` real y el kg forzado a 0 (B-1).

## 5. Las 10 pruebas que más faltan (no se ha escrito ninguna)

Las actuales cubren bien el camino feliz y el contrato de errores básico. Faltan casos «tras un fallo» y casos con varias pestañas.

1. **Alta con timeout (el servidor la aplica) seguida de una edición** → el servidor acaba con los valores editados: se manda `editSerie` tras el reenvío (B1-1).
2. **Alta con timeout seguida de un borrado** (inmediato y con «deshacer» vencido) → el servidor no conserva la serie. Lo mismo para entreno con series (B1-2, B1-3, B1-5).
3. **Toggle con timeout y vuelta a `previa`** → el servidor termina en `previa` (B1-4).
4. **404 sin JSON** (texto `404 Not Found`) → no se descarta; varios 404 seguidos pausan (A1).
5. **Conflicto, edición nueva enviada y después «Reintentar» del conflicto** → el servidor conserva la edición nueva (A2).
6. **Alta 2xx sin `entrenoId`** → no se pierden las series dependientes (A3).
7. **Fusión de `editarSerie` sin `descansoSeg`** sobre otra edición o un alta con descanso → el descanso se conserva, en la cola y en la vista (M1).
8. **`vista()` concurrente con `reflejarHecha`** (intercalar con un transporte controlado) → ni duplicados ni series que desaparecen (M2). Variante con dos colas sobre la misma base: lectura de B obsoleta tras una confirmación en A (M3).
9. **Entreno de hoy con su alta en conflicto** → reabrir no crea un segundo alta (M4).
10. **Infraestructura**:
    - `abrirDb` con IndexedDB ausente o que lanza → la cola degrada o lanza un error controlado (M6);
    - reserva de `localStorage` con un envío de más de TTL → la segunda pestaña no reenvía la operación en vuelo (M7);
    - despertar perdido entre pestañas (M9).
