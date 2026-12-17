# Plan: medidas por ejercicio y migración de datos (para revisión previa)

Estado a 2026-12-17. Código en `main` (commit `ac14567` y posteriores), **sin desplegar**. Este documento describe qué se va a hacer en producción y por qué, para que se revise antes de aplicar la migración.

## 1. Objetivo

Hasta ahora toda serie es `Kg × Reps`. El usuario 13 empieza Hyrox y registra:
- **Metros** (trineo, farmer carry, zancadas con saco, SkiErg, remo en máquina) metidos en la columna `Reps`.
- **Segundos** (planchas) también en `Reps`.
- Un **1 kg de relleno** cuando no hay peso (SkiErg, remo en máquina, planchas), porque el formulario exigía kg > 0.

Consecuencia: la carga (`Carga = Kg × Reps`) sale inflada y sin sentido (500 m de SkiErg con 1 kg = 500 «kg»; un trineo de 160 kg × 20 m = 3.200 «kg» frente a un press banca de 100 × 8 = 800).

## 2. Diseño

**Cada ejercicio define cómo se mide** (tabla `Exercici`, migración `0011`):
- `Unitat`: `'reps' | 's' | 'm'` — qué significa `Series.Reps` (la «cantidad»). Por defecto `'reps'`.
- `UsaPes`: `1 | 0` — si `Series.Kg` es carga externa. Por defecto `1`. Con `0`, el servidor guarda `Kg = 0` aunque un cliente mande otro valor.
- `Series.Kg` y `Series.Reps` no cambian de columna: los datos antiguos «reps como metros/segundos» siguen valiendo; solo se declara su interpretación.

**Carga equivalente al peso** (`src/medidas.ts`, espejo en `mypr-fr/src/utils/medidas.ts`):
`Carga = Kg × repsEquivalentes`, con `repsEquivalentes = Reps` (reps) · `Reps / 4` (segundos) · `Reps / 5` (metros). Sin peso, `Carga = 0`. Convención: una repetición ≈ 4 s bajo tensión ≈ 5 m de acarreo. Un trineo de 100 kg × 50 m equivale a 100 kg × 10 reps.

**Récord (PR):** la «marca» es `Kg` si el ejercicio usa peso y `Reps` (segundos/metros/reps) si no. `Exercici.PR` y `Series.PR` se recalculan siempre desde las series (`checkPr`).

**Otros puntos:**
- Editar la medida de un ejercicio con historial (`/api/editExercici`) recalcula `Carga` de sus series, `CargaTotal` de los entrenos afectados y su récord (`recalcularEjercicio`).
- Validación por medida (`validarSerie`): peso 0-1000; en `reps` con peso, kg > 0; cantidad entera > 0 con tope por unidad (reps 1000, s 7200, m 100000).
- `/api/getPesosHistorial` devuelve `Marca` (y `PesoMaximo`, igual, por compatibilidad); `/api/getCargaHistorial` suma `Carga` en lugar de `Kg × Reps`.
- Entrenador IA: ve las series como `80kg×8`, `20kg×45s`, `100kg×25m`, `60s`; el catálogo marca `segundos`/`metros`/`sin peso`; `create_exercise` acepta `unit` y `usesWeight`; `add_sets`/`edit_set` validan según la medida.
- Frontend: control «Cómo se mide» al crear/editar ejercicios, formulario de series, tarjetas, lista, aviso de PR, datos del entreno y gráficas adaptados por unidad.

## 3. Datos reales del usuario 13 (leídos en producción, solo lectura, 2026-12-17)

81 ejercicios. Clasificación propuesta, **por id** (los nombres mezclan castellano, catalán e inglés):

| id | Ejercicio | Nueva medida | Datos observados |
|---|---|---|---|
| 28 | Planxa | segundos, sin peso | 31 series: kg 1 × 45/60/90/120; 4 series «80 kg × 1» (valor atípico) |
| 29 | Planxes Laterals | segundos, sin peso | 13 series: kg 1 × 45–120 |
| 79 | SkiErg | metros, sin peso | 13 series: kg 1 × 250/300/500 |
| 92 | Row Erg | metros, sin peso | 2 series: kg 1 × 500 |
| 80 | Sled Push | metros, con peso | 15 series: 100–160 kg × 20–40 |
| 81 | Sled Pull | metros, con peso | 16 series: 60–160 kg × 10–25 |
| 83 | Farmer Carry | metros, con peso | 18 series: 64 kg × 40/50; las primeras (29-oct) «×3» |
| 84 | Sandbag Lunges | metros, con peso | 7 series: 20 kg × 16 |
| 82 | Burpee Broad Jump | **sin cambios** | 4 series: kg 0-1 × 5-8 (¿saltos o metros? no se sabe) |
| 85 | Wall Balls | sin cambios (reps con peso) | 6-9 kg × 12-20 |

El resto (73 ejercicios) queda como está: repeticiones con peso. Nota: en los ejercicios con el propio cuerpo (dominadas, fondos) el usuario ya mete el peso corporal en `Kg` (p. ej. 75-100 kg), no el peso añadido; no se toca.

## 4. Efecto de la migración `0012` (calculado con la vista previa, solo lectura)

Carga total de los 8 ejercicios afectados: **129.876 → 24.371** (24 entrenos afectados). Por ejercicio: Planxa 2.105 → 0 · Planxes Laterales 1.117 → 0 · SkiErg 3.800 → 0 · Row Erg 1.000 → 0 · Sled Push 42.600 → 8.520 · Sled Pull 33.450 → 6.690 · Farmer Carry 43.564 → 8.713 · Sandbag Lunges 2.240 → 448. Los récords de planchas pasan a ser el tiempo máximo (p. ej. 120 s) y los de SkiErg/Row Erg la distancia máxima (500 m).

## 5. Pasos y orden

1. **Punto de restauración**: bookmark de D1 Time Travel `0000018a-00000004-00005144-24d92d22f9d32a87569562ef5d256657` (tomado el 2026-12-17 antes de tocar nada).
2. **`0011`** (`ALTER TABLE Exercici ADD COLUMN Unitat …; ADD COLUMN UsaPes …`): solo añade columnas con valor por defecto; no cambia datos. Debe ir **antes** de desplegar el backend nuevo (que lee esas columnas).
3. **Desplegar el backend** (`yarn deploy`).
4. **Desplegar el frontend** (`yarn deploy-front`).
5. **`0012`** (`migrations/0012_medidas_usuario_13.sql`): marca los ejercicios de la tabla anterior y recalcula `Carga`, `CargaTotal` y récords. Idempotente (solo convierte ejercicios que siguen en «reps con peso»).
6. Verificación posterior con consultas de solo lectura (ver §7).

## 6. Compatibilidad y riesgos conocidos

- **PWA con la versión antigua en caché**: un cliente antiguo puede mandar `kg = 1` para SkiErg o Planxa. El servidor ya normaliza a `kg = 0` en ejercicios sin peso (no falla). El cliente antiguo seguirá mostrando kg/reps con sus textos hasta que se actualice.
- **El usuario puede estar registrando una sesión mientras se migra** (hay entrenos de hoy). La migración `0012` es corta (decenas de filas); `0011` es instantánea.
- **Cambia el significado de «Carga»** para esos ejercicios en el histórico: las gráficas de carga de esos entrenos bajan (§4). Es intencionado.
- **Datos atípicos** (Planxa 80 kg × 1, Farmer Carry ×3, kg de relleno): se conservan; las planchas «80 kg × 1» quedarán como 1 s sin peso y no afectan al récord.
- **Entrenador IA**: la base de conocimiento y el prompt hablan de series y repeticiones; con la nueva sección «MEDIDAS DE LAS SERIES» las interpreta, pero no se ha probado con el modelo real.
- **`d1 execute --file`** ejecuta el archivo como una sola petición; si una sentencia falla a mitad, las anteriores pueden haberse aplicado (D1 no garantiza transacción de todo el archivo): por eso es idempotente y está el bookmark.

## 7. Verificación posterior prevista

- `SELECT Unitat, UsaPes, COUNT(*) FROM Exercici GROUP BY 1, 2` → 8 ejercicios con medida propia (usuario 13) y el resto `reps/1`.
- Cargas de los 8 ejercicios = las de la vista previa (§4); `Entreno.CargaTotal` = `SUM(Series.Carga)` para los 24 entrenos afectados.
- Ningún `Series.PR` incoherente con la marca del ejercicio (consulta del §0010).
- En la app: tarjetas de SkiErg (m, sin peso) y Planxa (s, sin peso), gráficas de marca por unidad.

## 8. Decisiones abiertas (necesitan respuesta del usuario)

1. **¿Los ejercicios sin peso deben sumar carga?** Hoy no (carga 0) porque no hay un peso que multiplicar; el usuario pregunta por qué no. Alternativa: contarlos con el **peso corporal** (campo en Perfil) como carga: Carga = peso corporal × reps equivalentes. Habría que decidir si se aplica a todos los «sin peso» o por ejercicio, y qué hacer con el histórico (se recalcularía con el peso corporal actual).
2. **Burpee Broad Jump (82)**: ¿las cantidades 5-8 son saltos o metros? Se deja sin cambios hasta saberlo.
3. **Equivalencias 4 s = 1 rep y 5 m = 1 rep**: convención propia, no científica.

## 9. Archivos

`src/medidas.ts`, `src/index.ts` (`addSerieToDb`, `editSerie`, `editExercici`, `recalcularEjercicio`, `checkPr`), `src/coachTools.ts`, `src/coachAnalysis.ts`, `src/coachPrompt.ts`, `migrations/0011_exercici_medida.sql`, `migrations/0012_medidas_usuario_13.sql`, `docs/sql/0012_preview_medidas_usuario_13.sql`, `mypr-fr/src/utils/medidas.ts`, `mypr-fr/src/components/ControlMedida.vue`, `SerieForm.vue`, `ModoTarjetas.vue`, `SerieItem.vue`, `PrToast.vue`, `DatosEntreno.vue`, `FilaEjercicio.vue`, `DetalleEjercicio.vue`.

---

## 10. Revisión y registro de aplicación (2026-12-17)

**Revisión previa:** un agente Opus revisó este plan (`docs/research/revision-plan-medidas.md`, veredicto «GO con cambios»). Cambios aplicados: el catálogo del coach lee `Unitat`/`UsaPes`; `add_sets`/`edit_set` normalizan el kg de relleno; `editExercici` recalcula siempre que llega la medida; una sola regla de PR (los empates también); `COALESCE` en `CargaTotal`; con peso, kg > 0 en todas las unidades; prompt sin ejemplos contradictorios; `0012` corrige 4 planchas con kg y segundos al revés (series 839, 1389-1391), pone a 0 el 1 kg de relleno de los ejercicios sin peso y deja fuera 82, 84 y 89; ensayo previo de `0011`+`0012` (dos veces) sobre una copia exacta de producción en SQLite en memoria; tests de paridad servidor/app. La vuelta atrás preferente es código + SQL dirigido (revisión §4), no Time Travel.

**Aplicación en producción** (sin sesión de entreno ni trabajos del coach en curso: última serie 112 min antes, ningún `ChatJob` pendiente):
1. Copia completa: `C:\Users\eloir\Documents\respaldos-mypr\pre-medidas-2026-12-17.sql` (fuera del repo, contiene datos privados). Bookmark de Time Travel anterior a `0011`: `0000018d-00000000-00005144-ed2138a52346edd7b3e8e36dac331b6f`.
2. `0011` (2 columnas): comprobado, 92 ejercicios en `reps/1`.
3. Backend desplegado desde el commit `53f3f75` (versión de Worker `75e5a150-6e68-46bf-8134-00c638ae251c`).
4. `0012` (9 sentencias, 317 filas escritas).
5. Verificación: 7 ejercicios con medida propia (28 y 29 en s sin peso con récord 120 s; 79 y 92 en m sin peso con récord 500 m; 80, 81 y 83 en m con peso con récords 160, 160 y 64 kg); cargas 8.520 / 6.690 / 8.712,8 para trineo y farmer carry y 0 para los sin peso (idénticas al ensayo); `PR` coherente en los migrados; ningún ejercicio sin peso con kg o carga distintos de 0; ninguna plancha de 1 s; 85 ejercicios siguen en `reps/1`. El único `CargaTotal` incoherente es el del entreno 1 del usuario 1 (datos de prueba anteriores).
6. Frontend desplegado (Pages `231c7a3c`), con las medidas y la paleta C.

**Pendiente:** confirmar 84 Sandbag Lunges (¿repeticiones o metros?), 82 Burpee Broad Jump y 89 Y Prona (¿repeticiones sin peso?), y las cuatro series de Farmer Carry del 29-oct (×3); se cambian desde la app («Cómo se mide», recalcula) o con una `0013`. Revisar `wrangler tail` y el primer `ChatJob` tras el despliegue. Pedir al usuario que cierre y vuelva a abrir la PWA.
