# Despliegue: portada nueva, Estadísticas y Comparar

Para ejecutar **tú**, en este orden. Nada de esto está hecho: ni migraciones, ni despliegues, ni commit. Diseño y decisiones: `docs/DISENO-estadisticas-comparar.md`. Revisiones: `docs/research/revision-*.md`.

## Reglas

- Siempre `yarn`, nunca `npm`.
- **NUNCA** `wrangler d1 migrations apply` ni replay de migraciones: producción no tiene tabla `d1_migrations`. Cada migración se aplica con `d1 execute --file` y **una sola vez**.
- Base de datos de producción: `mypr-eu` (siempre con `--remote`). Worker: `mypr`. Pages: `myprfr`.
- En PowerShell, cada comando `yarn …` va con el prefijo de Node 24 (`fnm`), como en el resto del proyecto:

```powershell
Set-Location C:\Users\eloir\Documents\projectes\myPR
$env:Path += ";$env:APPDATA\npm"
$fnm = "C:\Users\eloir\AppData\Local\Microsoft\WinGet\Packages\Schniz.fnm_Microsoft.Winget.Source_8wekyb3d8bbwe\fnm.exe"
# Ejemplo: & $fnm exec --using 24 cmd /c "yarn vitest run"
```

En lo que sigue se escribe solo `yarn …`; antepón `& $fnm exec --using 24 cmd /c "…"` si tu terminal no tiene Node 24 por defecto.

## Orden resumido

| # | Paso | Reversible |
|---|---|---|
| 0 | Comprobaciones en local | — |
| 1 | Lecturas previas en producción (solo `SELECT`) | — |
| 2 | Punto de restauración de D1 | — |
| 3 | Migración 0023 (`Series.FetaEl`) | solo aditiva |
| 4 | Migración 0024 (tablas de Comparar) | solo aditiva |
| 5 | `yarn deploy` (Worker) | `wrangler rollback` |
| 6 | Verificación del Worker | — |
| 7 | `yarn deploy-front` (web) | redespliegue anterior |
| 8 | APK (versionCode 22) | instalar el APK anterior |
| 9 | Verificación final | — |

Las migraciones van **antes** del Worker porque son aditivas y un Worker antiguo las ignora; así el Worker nuevo nunca encuentra la tabla ausente. Aun así, el Worker tolera que falten (ver «Reversión»).

---

## 0. Comprobaciones en local

```powershell
yarn vitest run                       # raíz: 745 pruebas
Set-Location mypr-fr
yarn vue-tsc -b
yarn test                             # front: 688 pruebas
yarn build
Set-Location ..
```

Todo en verde antes de seguir. (`mypr-fr/dist` está en `.gitignore`: no se versiona.)

## 1. Lecturas previas en producción (solo lectura)

Ninguna modifica nada. Anota los resultados.

### 1.1 Estado actual del esquema

```powershell
# ¿Existe ya FetaEl? (0 filas = no existe: aplica 0023. 1 fila = YA aplicada: NO la repitas)
yarn wrangler d1 execute mypr-eu --remote --command "SELECT name FROM pragma_table_info('Series') WHERE name = 'FetaEl'"

# ¿Existen ya las tablas de Comparar? (0 filas = aplica 0024; es idempotente de todos modos)
yarn wrangler d1 execute mypr-eu --remote --command "SELECT name FROM sqlite_master WHERE name LIKE 'Compara%'"

# Comparar usa LoginIntentos para sus límites: debe existir (viene de la tanda de sesiones)
yarn wrangler d1 execute mypr-eu --remote --command "SELECT name FROM sqlite_master WHERE name = 'LoginIntentos'"
```

### 1.2 Entrenos con fecha anterior al año 2000

Estadísticas rechaza fechas anteriores a `2000-01-01` (946684800 s). Un entreno con `Data` menor (por ejemplo `Data = 0` de datos de ejemplo) queda fuera de los rangos y de la «primera sesión».

```powershell
yarn wrangler d1 execute mypr-eu --remote --command "SELECT COUNT(*) AS n, MIN(Data) AS minimo, MAX(Data) AS maximo FROM Entreno WHERE Data < 946684800"
```

- `n = 0`: nada que hacer.
- `n > 0`: son entrenos que no aparecerán en Estadísticas. Mira de quién son (`SELECT UserId, COUNT(*) FROM Entreno WHERE Data < 946684800 GROUP BY UserId`) y decide si se corrigen a mano. No bloquea el despliegue.

### 1.3 Nombres reales de `GrupMuscular` y su zona

Comparar agrupa en 8 zonas por el **nombre** del grupo (patrones en `src/comparar/zonas.ts`). Un grupo que no encaja va a «Otros» y solo sale en la tabla.

```powershell
yarn --silent wrangler d1 execute mypr-eu --remote --json --command "SELECT GrupMuscularId AS id, Nom FROM GrupMuscular ORDER BY GrupMuscularId" | Out-File -Encoding utf8 $env:TEMP\grupos.json
@'
const fs = require('fs');
const raw = fs.readFileSync(process.env.TEMP + '\\grupos.json', 'utf8').replace(/^\uFEFF/, '');
const filas = JSON.parse(raw.slice(raw.indexOf('[')))[0].results;
const Z = [['pecho', /pector|pecho/], ['hombros', /hombro|deltoid/], ['brazos', /bicep|tricep|antebraz/], ['core', /core|abdom|oblicu/],
  ['cuadriceps', /quadri|cuadri/], ['gemelos', /bessons|gemel|soleo/], ['femoral_gluteo', /femor|isquio|glut|gltui|abductor|aductor/], ['espalda', /dorsal|espalda|trapez|trapec|lumbar/]];
for (const f of filas) {
  const n = String(f.Nom).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const z = (Z.find(([, p]) => p.test(n)) || ['OTROS'])[0];
  console.log(String(f.id).padStart(3), String(f.Nom).padEnd(24), '->', z);
}
'@ | node -
```

Revisa que cada grupo caiga en la zona que esperas. Si alguno sale `OTROS` y debería estar en una zona, hay que ampliar el patrón en `src/comparar/zonas.ts` (y su copia en `mypr-fr/src/utils/comparar.ts` solo si cambian los **ids**; los patrones viven solo en el Worker) **antes** de `yarn deploy`. Que algún grupo quede en «Otros» (por ejemplo «Cardio») no es un error.

### 1.4 `Unitat` y `UsaPes` de los ejercicios

Comparar solo empareja ejercicios con el mismo nombre normalizado **y** la misma medida.

```powershell
yarn wrangler d1 execute mypr-eu --remote --command "SELECT Unitat, UsaPes, COUNT(*) AS n FROM Exercici GROUP BY Unitat, UsaPes ORDER BY n DESC"
```

Combinaciones esperadas: `reps/1` (con peso), `reps/0` (peso corporal), `s/0` (tiempo), `m/1` (distancia con carga). Si aparece otra (`Unitat` nula o un valor distinto de `reps`, `s`, `m`), dímelo antes de seguir: el cliente solo conoce esas tres unidades.

## 2. Punto de restauración de D1 (recomendado)

```powershell
yarn wrangler d1 time-travel info mypr-eu          # anota el bookmark actual
# Opcional, copia completa fuera del repositorio:
yarn wrangler d1 export mypr-eu --remote --output=C:\Users\eloir\Documents\respaldos-mypr\mypr-eu-antes-0023.sql
```

No metas la copia dentro del repositorio.

## 3. Migración 0023: hora real de cada serie

**Una sola vez** (el `ALTER` no tiene `IF NOT EXISTS`). Si en 1.1 `FetaEl` ya existía, sáltala.

```powershell
yarn wrangler d1 execute mypr-eu --remote --file=./migrations/0023_series_feta_el.sql
yarn wrangler d1 execute mypr-eu --remote --command "SELECT name FROM pragma_table_info('Series') WHERE name = 'FetaEl'"   # debe devolver 1 fila
```

## 4. Migración 0024: Comparar

Idempotente (`CREATE … IF NOT EXISTS`): se puede repetir sin daño.

```powershell
yarn wrangler d1 execute mypr-eu --remote --file=./migrations/0024_comparar.sql
yarn wrangler d1 execute mypr-eu --remote --command "SELECT name FROM sqlite_master WHERE name LIKE 'Compara%' OR name LIKE 'idx_compara%' ORDER BY name"
# esperado: ComparaPerfil, ComparaRelacion e idx_compara_acepta, idx_compara_codigo, idx_compara_invita, idx_compara_pareja
```

## 5. Desplegar el Worker

```powershell
yarn deploy          # wrangler deploy --minify
```

Anota el identificador de versión que imprime (sirve para `rollback`).

## 6. Verificación del Worker (antes de publicar la web)

Sin sesión, las rutas nuevas deben pedir autenticación (401), no dar 404 ni 500:

```powershell
foreach ($r in 'getEstadisticas','getRecords','comparar/estado','comparar/datos') {
  "$r -> " + (curl.exe -s -o NUL -w "%{http_code}" -X POST -H "Content-Type: application/json" -d "{}" "https://mypr.eloirebollo97.workers.dev/api/$r")
}
```

Esperado: `401` en las cuatro. Después, con tu cuenta desde la web antigua (aún sin cambiar), comprueba que nada se ha roto: abrir un entreno, marcar una serie. Y mira el registro en vivo mientras tanto:

```powershell
yarn wrangler tail mypr --format pretty
```

Busca `Error en comparar` o `Error al calcular`. Un `console.warn` por más de 100.000 filas leídas en estadísticas es una pista de coste, no un fallo.

## 7. Desplegar la web

```powershell
yarn deploy-front    # cd mypr-fr && yarn build && wrangler pages deploy --project-name myprfr
```

La web llama a `/api/*` en su propio origen y la Pages Function lo reenvía al Worker `mypr` (service binding): no hay nada que configurar para las rutas nuevas. Recarga con la caché vacía (el service worker de la PWA puede servir la versión anterior una vez).

## 8. APK (versionCode 22)

1. Edita `mypr-fr/android/variables.gradle`: `appVersionCode = 22` (hoy 21). `appVersionName` puede quedarse.
2. Compila (PowerShell; la firma sale de `~/.gradle/gradle.properties` o de variables de entorno, **nunca** del repositorio):

```powershell
$env:JAVA_HOME = 'C:\Users\eloir\jdk21'
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
Set-Location mypr-fr
yarn cap:sync                                   # = yarn build:apk && cap sync android
Set-Location android
.\gradlew.bat assembleDebug -q                  # APK en app\build\outputs\apk\debug\app-debug.apk
Set-Location ..\..
```

3. Instala encima conservando datos (misma firma):

```powershell
& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" install -r mypr-fr\android\app\build\outputs\apk\debug\app-debug.apk
```

Guarda una copia del APK anterior (versionCode 21) por si hay que volver.

## 9. Verificación final

Con tu cuenta, en web y en el APK:

1. **Portada**: arriba «Últimos 7 días» (hoy a la derecha); debajo Plan (si tienes entrenador) y **Comparar**; después la lista. Ya no están los marcadores, la tira de la semana, el calendario ni las barras por grupo.
2. **Estadísticas** (toca la tarjeta de 7 días): selector de rango, cifras, calendario, récords, grupos y, al final, la Revisión semanal.
3. **Duración**: marca una serie en un entreno de hoy y confirma la hora guardada:

```powershell
yarn wrangler d1 execute mypr-eu --remote --command "SELECT COUNT(*) AS con_hora, MAX(FetaEl) AS ultima FROM Series WHERE FetaEl IS NOT NULL"
```

   Con el APK nuevo, marcar sin red y sincronizar después debe guardar la hora de la marca, no la de la sincronización. Las sesiones anteriores seguirán con «sin datos» de duración.
4. **Comparar con una segunda cuenta** (la tuya de pruebas): crea un código en una, acéptalo en la otra, confirma en la primera; mira constancia, ritmo, radar (la zona «Femoral y glúteo» debe tener valor si hay series) y ejercicios comunes. Termina la conexión desde una y comprueba que la otra deja de verla.
5. En `yarn wrangler tail mypr` no deben aparecer errores 500 de `comparar` ni de `estadisticas`.

---

## Reversión

Todo lo desplegado es **aditivo**: ninguna migración borra ni cambia datos existentes.

### Qué pasa si falta una migración (el Worker lo tolera)

| Situación | Resultado |
|---|---|
| **0024 sin aplicar** y Worker nuevo | `/api/comparar/*` responde **503** «Comparar aún no está disponible»; el resumen de la portada omite `comparar`, así que **la tarjeta Comparar no se muestra**; si alguien entra a `/comparar` por URL ve «Comparar estará disponible en breve» (la app lo tolera: motivo `pronto`). Estadísticas y el resto funcionan igual. |
| **0023 sin aplicar** y Worker nuevo | Marcar series funciona (si el `UPDATE` nombra `FetaEl`, el Worker reintenta sin esa columna); la duración sale «sin datos» en Estadísticas y Comparar. |
| Web nueva y Worker antiguo | La tarjeta Comparar no sale; `/estadisticas` avisa «estarán disponibles en breve»; el campo `fetaEl` lo descarta la validación del Worker antiguo. |
| APK antiguo (21) y Worker nuevo | Sigue funcionando; sus marcas no llevan hora. |

Por eso, si algo de la migración 0024 sale mal, **no hace falta tocar nada más**: la app queda como antes de Comparar.

### Volver atrás

| Qué | Cómo |
|---|---|
| Worker | `yarn wrangler deployments list` y `yarn wrangler rollback` (o `rollback <version-id>` con el identificador anotado en el paso 5). |
| Web | En el panel de Cloudflare: Workers & Pages → `myprfr` → Deployments → el despliegue anterior → «Rollback». O compilar y desplegar de nuevo el commit anterior. |
| APK | `adb install -r -d` del APK anterior (versionCode 21 < 22 exige `-d` para degradar) o desinstalar y reinstalar (borra los datos locales: la cola sin sincronizar se perdería). |
| 0023 / 0024 | **No se revierten**: la columna `FetaEl` y las tablas `Compara*` no molestan a nada. Para desactivar Comparar sin borrar datos basta el rollback del Worker. Si de verdad hay que borrarlas: `DROP TABLE ComparaRelacion; DROP TABLE ComparaPerfil;` (pierde las conexiones y los apodos; las cuentas no se ven afectadas). SQLite ≥ 3.35 permite `ALTER TABLE Series DROP COLUMN FetaEl`, pero **pierde todas las horas de marca**: no lo hagas salvo causa grave. |
| Datos de D1 | Último recurso: `yarn wrangler d1 time-travel restore mypr-eu --bookmark=<el anotado en el paso 2>`. Deshace **todo** lo escrito desde entonces (entrenos y series de todos los usuarios): solo si hay corrupción. |

### Si hay una fuga o un abuso en Comparar

Hacer `yarn wrangler rollback` del Worker detiene todas las rutas de Comparar al instante (el Worker anterior no las conoce). Para cortar una relación concreta sin rollback: `DELETE FROM ComparaRelacion WHERE RelacionId = '<id>'` con `d1 execute --remote --command`.
