# Revisión P4 · Backend apto para offline

Fecha: 2026-12-18. Alcance: cambios sin commit de P4 (`migrations/0014_offline_clientid.sql`, `src/offline.ts`, `src/schema.ts`, `src/index.ts`, `src/__tests__/offline.test.ts` y sus helpers, `mypr-fr/src/services/datos.ts`). Se contrastó con `docs/PLAN-apk.md` (P4), `docs/research/revision-plan-apk.md` (H1, H2, H3) y `docs/PLAN-p4-contrato-cola.md`.

Revisión de solo lectura: no se editó código, no se aplicó nada en producción. En producción solo se hicieron `SELECT`, `EXPLAIN QUERY PLAN` y `time-travel info`. Las pruebas de D1 se hicieron en una D1 local de usar y tirar (`--persist-to` en el directorio temporal), nunca en `.wrangler/state` ni en remoto.

## Veredicto: **GO-CON-CAMBIOS**

El código es correcto para el frontend actual y para el coach. El SQL nuevo funciona en el SQLite de workerd/D1: `ON CONFLICT … WHERE … DO NOTHING` sobre índice parcial, `INSERT … SELECT … RETURNING` y FK reales. No hay fuga de datos entre usuarios. La regla de PR es la misma que en HEAD y ahora es atómica.

No hay ningún hallazgo bloqueante en el código. Los dos hallazgos altos son de **procedimiento de despliegue**: un comentario de la migración que invita a usar `wrangler d1 migrations apply` (en producción sería peligroso) y el orden estricto migración → Worker. Hay que resolverlos antes de desplegar. El resto se puede hacer en este PR o en el siguiente.

## Comprobaciones realizadas

| Comprobación | Resultado |
|---|---|
| Esquema real de producción (`sqlite_master`) | `Entreno` y `Series` tienen FK declaradas (D1 las aplica). No existe `ClientId` ni los índices: la 0014 no está aplicada. **No existe la tabla `d1_migrations`**: las migraciones se aplican a mano con `execute --file` |
| Datos de producción (referencia) | 2.504 series, 176 entrenos. 0 series de un usuario en entrenos ajenos, 0 huérfanas, 0 `Orden` nulos o repetidos, 0 `Exercici.PR` desfasados. 1 entreno con `CargaTotal` ≠ SUM: el `EntrenoId 1` (UserId 1, Data 0, de prueba; el recálculo por SUM lo corregiría). Máximo 26 series por entreno |
| Migraciones 0001..0014 en una D1 local **vacía**, por orden de nombre | **No aplican.** `0001_add_garmin_columns` va antes que `0001_create_garmin_tables` (orden alfabético) y no hay migración del esquema base (`Users`, `Exercici`, `Entreno`, `Series`, `GrupMuscular`). Fallan 0001_add, 0004, 0005, 0008-0012 y 0014 con «no such table» |
| Las mismas migraciones sobre el esquema base reconstruido (DDL de producción, con FK, sin las columnas que añaden las migraciones) en orden 0001_create, 0001_add, 0002…0014 | Todas aplican salvo `0001_add_garmin_columns` (columna duplicada: `0001_create` ya la trae; tablas borradas en 0006, sin efecto). **La 0014 aplica limpia** (4 sentencias). Aplicarla otra vez falla con `duplicate column name: ClientId` |
| SQL de P4 en D1 local (workerd) | `INSERT…SELECT…ON CONFLICT(UserId, ClientId) WHERE ClientId IS NOT NULL DO NOTHING RETURNING` devuelve la fila la primera vez y `[]` al repetirse. Sin el `WHERE` del objetivo da error («does not match any PRIMARY KEY or UNIQUE constraint»): el código lo pone bien. Las FK están activas (`DELETE FROM Entreno` con series da `FOREIGN KEY constraint failed`) |
| Smoke HTTP con `wrangler dev --local` sobre esa D1 | 20 comprobaciones (script abajo): 19 bien; la del coach falló por un cuerpo mal formado del propio script (400 de zod) y se repitió aparte con `mode: 'entrevista'`: **403** con `{error, message}`. Cubren: cliente antiguo, idempotencia de `nouEntreno`/`novaSerie` (también 3 en paralelo), `entrenoClientId`, 404 tipados, 400 de `clientId`, coach 403, `setOrdenSeries`, `deleteSerie`/`deleteEntreno` con FK reales |
| `yarn vitest run` (raíz) | **14 archivos, 239 pruebas en verde** (45 de ellas en `offline.test.ts`). Frontend (`mypr-fr`): 19 archivos, 168 pruebas en verde |
| Límite de 100 variables enlazadas | Máximo 16, en el `INSERT` de `addSerieToDb`. Bien |
| `EXPLAIN QUERY PLAN` y `pragma_table_info` en remoto | Permitidos (útiles para verificar sin escribir). `sqlite_version()` no está autorizado en D1 |

## Hallazgos

### 1 · alta · El comentario de la migración remite a `wrangler d1 migrations apply`, y en producción no hay registro de migraciones
- Evidencia: `migrations/0014_offline_clientid.sql:8-9` dice «se aplica UNA SOLA VEZ (wrangler d1 migrations apply lo registra)». En producción no existe `d1_migrations`. `docs/PLAN-p1-despliegue.md:18` y `docs/PLAN-medidas-y-migracion.md:72` usan `execute --file`.
- Riesgo: si alguien sigue el comentario y lanza `wrangler d1 migrations apply mypr-eu --remote`, wrangler intentaría aplicar **todas** las migraciones desde la 0001 sobre la base viva. Se pararía en el primer error, pero 0004 (inserta memorias) y 0010 (recalcula todos los PR por `Kg`, lo que **rompería los récords de los ejercicios sin peso**) podrían llegar a ejecutarse según en qué punto falle.
- Arreglo: cambiar el comentario por «aplicar a mano con `yarn wrangler d1 execute mypr-eu --remote --file=./migrations/0014_offline_clientid.sql`; NO usar `migrations apply` (producción no tiene `d1_migrations`)». Valdría la pena añadir ese aviso a `DEPLOY.md`.

### 2 · alta · Orden de despliegue estricto: un Worker nuevo sobre el esquema viejo rompe la app actual
- Evidencia: `src/index.ts:172-187` (`resetPrStmt`, `updatePrStmt`, `insertStmt` nombran `ClientId` siempre, aunque el cliente no lo mande) y `src/index.ts:303-309` (`nouEntreno`).
- Riesgo: si el Worker se despliega antes que la 0014, **todas** las altas de serie y de entreno del frontend actual y del coach dan 500 (`no such column: ClientId`). Al revés no hay problema: el Worker antiguo es compatible con la 0014 (todos sus `INSERT` nombran columnas; `SELECT *` devuelve un `ClientId` de más que el frontend ignora).
- Arreglo: seguir la lista de antes del despliegue (abajo): migración → verificación → Worker. El rollback del Worker (`wrangler rollback`) es seguro con la migración puesta; no hace falta revertir la migración.

### 3 · media · `wrangler d1 execute --file` no es transaccional por archivo: la 0014 aplicada a medias no se puede reintentar tal cual
- Evidencia: la 0014 son 4 sentencias (`migrations/0014_offline_clientid.sql:12-16`). `ALTER TABLE … ADD COLUMN` no admite `IF NOT EXISTS`. El propio repo lo documenta en `docs/PLAN-medidas-y-migracion.md:72`.
- Riesgo: si el primer `ALTER` entra y el segundo falla (corte, timeout), repetir el archivo falla en el primero. No se corrompe nada (todo es aditivo), pero el despliegue queda bloqueado y hay que improvisar.
- Arreglo: antes de aplicar, guardar el bookmark (`yarn wrangler d1 time-travel info mypr-eu`). Si falla, mirar el estado con `pragma_table_info` (consulta en la lista) y aplicar solo las sentencias que falten con `--command`. Los `CREATE UNIQUE INDEX IF NOT EXISTS` sí se pueden repetir. Alternativa: dividir la migración en `0014a` (un `ALTER` por archivo) o documentar las 4 sentencias sueltas. Reversión, si hiciera falta: `DROP INDEX` de los dos índices y después `ALTER TABLE … DROP COLUMN ClientId` (el índice tiene que borrarse antes), o `time-travel restore` al bookmark (**pierde las escrituras posteriores**: solo en una emergencia).

### 4 · media · Carrera en `addSerieToDb`: si el entreno desaparece entre la comprobación y el batch, se toca el récord sin insertar la serie
- Evidencia: la comprobación del entreno va en una consulta aparte (`src/index.ts:160-161`). `resetPrStmt`/`updatePrStmt` (`src/index.ts:172-175`) no dependen de que el entreno exista; solo el `INSERT … FROM Entreno E WHERE …` (`:177-184`) lo exige.
- Riesgo: si un `deleteEntreno` (otra pestaña, otro dispositivo o la cola) se cuela entre las dos consultas, el batch pone `Series.PR=0` a las marcas anteriores y sube `Exercici.PR` a una marca que no queda guardada. Después responde 404. Queda un récord inconsistente hasta el siguiente `checkPr` de ese ejercicio. Es improbable (unos milisegundos), pero la cola offline hace más probables los envíos cruzados entre dispositivos.
- Arreglo (una línea por sentencia): añadir `AND EXISTS (SELECT 1 FROM Entreno WHERE EntrenoId=? AND UserId=?)` a `resetPrStmt` y `updatePrStmt` (+2 variables cada una), igual que ya se hace con `noRepetida`. Añadir una prueba que borre el entreno entre la comprobación y el batch, por ejemplo con un `prepare` envuelto en el fake.

### 5 · media · Un reintento tras un borrado en el servidor resucita la serie o el entreno (no hay tombstones de `clientId`)
- Evidencia: `serieExistente` (`src/index.ts:131-136`) y la comprobación previa de `nouEntreno` (`:299-301`) solo buscan filas vivas.
- Riesgo: el dispositivo A envía `novaSerie{clientId}` y pierde la respuesta. Mientras, la serie se borra desde la web o desde el coach. A reintenta y la serie **se vuelve a crear**. Lo mismo pasa con un entreno y su `nouEntreno`. El contrato (`PLAN-p4-contrato-cola.md` §3.3) solo cubre el caso de un único dispositivo.
- Arreglo: aceptarlo y documentarlo como límite conocido en el §5 del contrato (es lo pragmático con un usuario y un dispositivo principal), o guardar los `ClientId` borrados (tabla `ClientIdBorrado(UserId, ClientId)` que rellenan `deleteSerie`/`deleteEntreno`, y responder 404/410 al reintento). Decidirlo antes de P5.

### 6 · media · Las pruebas no reproducen tres comportamientos reales de D1
- Evidencia: `src/__tests__/helpers/esquema.ts:6-15` crea las tablas **sin FOREIGN KEY** y `d1Fake.ts:42-43` no activa `PRAGMA foreign_keys`, cuando D1 las aplica siempre (comprobado en local). El fake no devuelve `meta.rows_written`/`last_row_id` (`d1Fake.ts:23-30`). Corre sobre `node:sqlite` 3.50.4 en Node, no en workerd.
- Riesgo: un cambio futuro que borre en mal orden (entreno antes que series) pasaría las pruebas y fallaría en producción. El `editEntreno` actual usa `meta.rows_written === 0` (`src/index.ts:740`), y en el fake `undefined === 0` nunca es cierto, así que esa rama no se prueba.
- Lo que sí está bien: el batch del fake es una transacción síncrona (todo o nada y sin intercalarse), que es la semántica documentada de D1. Las pruebas «simultáneas» con `Promise.all` sí intercalan las lecturas previas con los batch, que es la ventana real.
- Arreglo: copiar el DDL exacto de producción (con FK) a `ESQUEMA_BASE_SQL` y ejecutar `PRAGMA foreign_keys=ON` en `crearD1`. Añadir `rows_written: changes` y `last_row_id` al `meta` del fake. A medio plazo, `@cloudflare/vitest-pool-workers` con las migraciones, o el smoke de abajo en CI.

### 7 · baja · `onError` ya no registra los 4xx
- Evidencia: `src/index.ts:1249-1251` devuelve antes del `console.error`.
- Efecto sobre los clientes: ninguno negativo. El frontend solo trata el **401** de forma especial (`mypr-fr/src/services/api.ts:93-95`, cierre de sesión global). Ningún endpoint lanza `HTTPException(401)`: los 401 los emite el middleware con `c.text`, igual que antes. El 403 del coach (`src/index.ts:1003`) pasa de 500 a 403 con el mismo cuerpo `{error, message}` (comprobado en local), y no dispara el cierre de sesión. `Chatbot.vue`, `DetalleEntreno.vue` y `Entrenos.vue` solo muestran `message` o revierten, sea cual sea el estado. El JSON mal formado del validador de Hono pasa de 500 a 400. No hay reintentos de un service worker sobre `/api` en `vite.config`.
- Arreglo: registrar los 4xx con nivel bajo (`console.warn(status, path, message)`) para no perder visibilidad de los 403/404 en observability.

### 8 · baja · El repositorio de migraciones no se puede reproducir desde cero
- Evidencia: no existe migración del esquema base. Dos archivos `0001_*`, y por orden alfabético `add` va antes que `create`. `0001_add` choca con `0001_create` (columnas duplicadas).
- Riesgo: es anterior a P4, pero impide montar una D1 local o de CI «desde las migraciones» sin un paso a mano.
- Arreglo: añadir `migrations/0000_esquema_base.sql` (el DDL original con FK; el de la prueba está en el script de abajo) solo para entornos locales y de CI, y marcar `0001_add_garmin_columns.sql` como histórico (o renombrarlo para que vaya detrás).

### 9 · baja · Reutilizar un `clientId` con otro contenido devuelve la serie antigua sin avisar
- Evidencia: `src/index.ts:148-151` devuelve `previa` sin comparar `exerciciId`/`kg`/`reps`.
- Arreglo: opcional. Responder 409 si el contenido no coincide; el contrato ya trata el 409 como conflicto permanente. Con UUID v4 generados una vez por alta, el riesgo es casi nulo.

### 10 · baja · Varias cosas menores
- `newPr` se pierde en un reintento (vuelve `false`). Está documentado en el contrato (§3.6), sin cambios.
- `novaSerie.entrenoId` es `z.number().min(1)` sin `.int()` (`src/schema.ts:88`); `setOrdenSeries` sí lo exige. Es inofensivo (no casa con nada), pero conviene unificarlo.
- El JSDoc de `checkPr` (`src/index.ts:1294-1299`) quedó encima de `prStatements`.
- `deleteEntreno` hace unas 5N+4 consultas (N = ejercicios distintos), igual que en HEAD (no empeora). Con el máximo actual (26 series) está lejos de cualquier límite de consultas por invocación.
- Las respuestas de `getEntreno`/`getEntrenos` (`SELECT *`) incluyen ahora `ClientId`. Es inofensivo y le vendrá bien a la cola.

## Puntos revisados sin hallazgos

- **`addSerieToDb` frente a HEAD, con las mismas entradas**:
  - `newPr` en HEAD era `rows_written > 0` del `UPDATE Exercici … WHERE marca > max`; ahora es `RETURNING ExerciciId` del mismo `UPDATE`. Equivalentes.
  - La marca `PR` de la nueva serie es `marca > 0 AND marca >= max` evaluado antes de insertar, igual que en HEAD. Empate: se marca sin aviso. Récord estricto: se desmarcan las anteriores.
  - El orden reset → update no altera el máximo, porque solo cambia la columna `PR`, no `Kg`/`Reps`.
  - `Orden = MAX(Orden)+1` dentro de la transacción: sin duplicados por concurrencia (en HEAD sí los podía haber).
  - `CargaTotal` = `SUM(Series.Carga)` del usuario y el entreno. `Carga` se sigue calculando en JS según la medida (`cargaDe`), así que el valor por medida se mantiene.
  - En el camino del coach (`src/index.ts:1136`) no cambian ni la firma ni la forma de la respuesta. El entreno ya se valida antes (`:1106`) y los errores los captura `coachTools.ts:304`.
  - Un reintento devuelve la misma forma `{serieId, newPr, cargaTotal}`.
- **Semántica del batch de D1**: un batch es una transacción implícita (si falla una sentencia, se revierte todo). El código solo depende de dependencias en el propio SQL (subconsultas evaluadas en orden dentro de la transacción); no usa resultados de una sentencia para enlazar la siguiente.
- **404 frente a lo que espera el frontend**: `editSerie` exige ahora que la serie sea del `entrenoId` indicado. El frontend siempre manda `entreno.value.EntrenoId` (`DetalleEntreno.vue:523-530`) y el coach edita con su propio SQL. `toggleSerieCompletada` revierte y avisa ante cualquier error (`DetalleEntreno.vue:245-250`). `deleteSerie` mantiene el 200 «NO Borrada». `deleteEntreno` ya devolvía 404 con el mismo cuerpo, y `Entrenos.vue:193-199` solo muestra el mensaje.
- **`setOrdenSeries`/`reorderSerie`**: el orden es estable `(Orden, SerieId)`; se ignoran los duplicados, los ids ajenos y los de otro entreno; las series no listadas van al final en su orden actual; solo se escriben las que cambian, en un batch. `reorderSerie` pasa a un batch (todo o nada).
- **`nouEntreno`**: acepta `{}`, cuerpo vacío o `{token}` (clientes antiguos). Con `clientId` es idempotente, también ante una carrera (`ON CONFLICT` + relectura). `data` se acota a [-7 d, +5 min] y si no se entiende se usa la hora del servidor. `clientId` debe cumplir `^[A-Za-z0-9_-]{8,64}$`, `data` como texto admite como mucho 40 caracteres y `serieIds` como mucho 1000.
- **Aislamiento entre usuarios**: todas las consultas nuevas o modificadas filtran por `UserId`. `updateCargaTotal` ahora también lo hace.

## Lista de antes del despliegue

1. Corregir el comentario de la 0014 (hallazgo 1). Valorar los arreglos 4 y 6 (son pequeños).
2. `yarn vitest run` en la raíz y en `mypr-fr`: todo en verde.
3. Copia de seguridad: `yarn wrangler d1 time-travel info mypr-eu` y **anotar el bookmark**. Opcional: `yarn wrangler d1 export mypr-eu --remote --output=<fuera del repo>`.
4. Ensayo en local: montar una D1 de usar y tirar (`--persist-to` en el directorio temporal) con `base.sql` + migraciones (script abajo), aplicar la 0014 y lanzar el smoke con `wrangler dev --local`.
5. Comprobar que la 0014 **no** está aplicada (debe devolver `[]`):
   `yarn -s wrangler d1 execute mypr-eu --remote --json --command "SELECT 'Entreno' t, name FROM pragma_table_info('Entreno') WHERE name='ClientId' UNION ALL SELECT 'Series', name FROM pragma_table_info('Series') WHERE name='ClientId' UNION ALL SELECT 'idx', name FROM sqlite_master WHERE name LIKE 'idx_%clientid'"`
6. Aplicar **solo** la 0014 (nunca `migrations apply`):
   `yarn wrangler d1 execute mypr-eu --remote --file=./migrations/0014_offline_clientid.sql`
7. Repetir la consulta del paso 5: deben salir 4 filas (las dos columnas y los dos índices). Si salen menos, aplicar solo las sentencias que falten con `--command` (hallazgo 3).
8. Validar el SQL nuevo en producción **sin escribir** (`EXPLAIN QUERY PLAN` no ejecuta):
   `yarn -s wrangler d1 execute mypr-eu --remote --json --command "EXPLAIN QUERY PLAN INSERT INTO Series (UserId,EntrenoId,ExerciciId,Kg,Reps,Carga,PR,Completada,Data,Orden,DescansoSeg,ClientId) SELECT 0, E.EntrenoId, 0, 0, 0, 0, 0, 0, 0, 1, NULL, 'x' FROM Entreno E WHERE E.EntrenoId=0 AND E.UserId=0 ON CONFLICT(UserId, ClientId) WHERE ClientId IS NOT NULL DO NOTHING RETURNING SerieId"`
   Si no da error, el motor de producción acepta la sintaxis contra el índice parcial real.
9. Usar la app web unos minutos con el Worker **antiguo**: debe funcionar igual (es compatible con la 0014).
10. Desplegar el Worker (`yarn deploy`). Si algo falla: `yarn wrangler rollback` (la migración puede quedarse).

## Smoke tests después del desplegar

Seguros (solo lectura o sobre datos propios de prueba):

1. Consistencia (solo lectura): repetir y comparar con la referencia de hoy (0 / 0 / 0 / 0):
   `yarn -s wrangler d1 execute mypr-eu --remote --json --command "SELECT (SELECT COUNT(*) FROM Series WHERE Orden IS NULL) orden_null, (SELECT COUNT(*) FROM (SELECT EntrenoId,Orden FROM Series GROUP BY EntrenoId,Orden HAVING COUNT(*)>1)) orden_dup, (SELECT COUNT(*) FROM Exercici X WHERE X.PR <> COALESCE((SELECT MAX(CASE WHEN X.UsaPes=1 THEN S.Kg ELSE S.Reps END) FROM Series S WHERE S.UserId=X.UserId AND S.ExerciciId=X.ExerciciId),0)) pr_desfasado, (SELECT COUNT(*) FROM Entreno E WHERE E.EntrenoId<>1 AND E.CargaTotal <> (SELECT COALESCE(SUM(Carga),0) FROM Series S WHERE S.EntrenoId=E.EntrenoId AND S.UserId=E.UserId)) carga_desfasada"`
2. Sin `clientId` en producción hasta P5 (solo lectura; debe ser 0):
   `... --command "SELECT (SELECT COUNT(*) FROM Series WHERE ClientId IS NOT NULL) s, (SELECT COUNT(*) FROM Entreno WHERE ClientId IS NOT NULL) e"`
3. En la app web, con una cuenta de prueba (no la del usuario 13), o en un entreno de prueba que luego se borra: crear un entreno, 3 series (una de récord), editar una, marcarla como hecha, reordenarla con arrastre, borrar una con «deshacer» y borrar el entreno. Comprobar la `CargaTotal` mostrada y el aviso de récord.
4. Coach (usuario 13): pedir «añade una serie de X». Debe añadirla con `Orden` correlativo y `CargaTotal` correcta. Con un usuario no autorizado, el chat debe mostrar el mensaje de «no disponible» **sin cerrar la sesión** (ahora es 403).
5. `wrangler tail` durante el primer entrenamiento real: buscar `novaSerie error:`, `editSerie error:`, `setOrdenSeries error:` y `no such column`.

## Script de D1 local y smoke (reproducible)

En el directorio temporal de la sesión (`C:\Users\eloir\AppData\Local\Temp\claude\s\911018818073\scratchpad\p4\`):
- `base.sql`: esquema base original (DDL de producción con FK, sin las columnas que añaden las migraciones).
- `smoke.mjs`: 20 comprobaciones HTTP (para la del coach, mandar `{ message: 'hola', mode: 'entrevista' }`). Uso: `node smoke.mjs http://127.0.0.1:8799`.

Pasos (bash):

```bash
P="$TMP/p4/base"; rm -rf "$P"
yarn -s wrangler d1 execute mypr-eu --local --persist-to "$P" --file base.sql --yes
for f in migrations/0001_create_garmin_tables.sql migrations/000[2-9]*.sql migrations/001*.sql; do
  yarn -s wrangler d1 execute mypr-eu --local --persist-to "$P" --file "$f" --yes || echo "FALLO $f"
done
yarn -s wrangler d1 execute mypr-eu --local --persist-to "$P" --command "INSERT INTO GrupMuscular (Nom) VALUES ('Pecho')"
yarn -s wrangler dev --local --persist-to "$P" --port 8799 --ip 127.0.0.1 &   # usa .dev.vars (jwt_secret)
node smoke.mjs http://127.0.0.1:8799
```

Resultado de hoy: las migraciones aplican (salvo `0001_add`, que es histórica). Smoke: 19 de 20 en el script más la del coach comprobada aparte (403). Ningún fallo del Worker.
