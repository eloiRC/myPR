# Revisión A1: Estadísticas en el Worker

Fecha: 2026-12-22. Alcance: `src/estadisticas/*`, `src/resumen.ts` (salvo `comparar`), `estadisticas.test.ts` y `resumen.test.ts`, sin commit. Solo lectura: no se ha tocado código, producción ni la base local del proyecto.

## Veredicto: GO CON CAMBIOS

`getEstadisticas` y `getRecords` calculan bien: coinciden con un cálculo independiente en 720 casos aleatorios. El fallo está en la portada: `prs.ultimos7` usa otra regla y puede anunciar récords que no existen. **Antes de publicar hay que corregir el 1**; conviene incluir el 2 y el 3. No hay fugas entre usuarios ni inyección SQL.

| # | Severidad | Hallazgo |
|---|---|---|
| 1 | Mayor | «N récords» de la portada no coincide con Estadísticas |
| 2 | Media | Un entreno con `Data = 0` hace que «Todo» empiece en el año 2000 |
| 3 | Media | Sin prueba de que una serie pesada sin hacer no es récord, y otros huecos |
| 4 | Menor | El calendario no trae los días posteriores a `hasta` |
| 5 | Menor | «Todo» con `hasta` anterior a la primera sesión da `dias` negativo |
| 6 | Menor | Las repeticiones de `previa` cambian según el rango |
| 7 | Menor | Errores de tipos en `rutas.ts` |
| 8 | Menor | Lecturas repetidas del historial y aviso por consulta |
| 9 | Menor | Un ejercicio eliminado sale en `records` pero no en `getRecords` |

---

## Hallazgos

### 1. MAYOR. `prs.ultimos7` no sigue la definición de récord
- **Dónde**: `src/resumen.ts:107-119`.
- **Causa**: parte de `Series.PR`, que se pone a 1 al **crear** la serie, aunque no se haga. Además exige una sesión anterior a la ventana de 7 días, no anterior al récord.

| Caso reproducido | Portada | Estadísticas (7 d) |
|---|---|---|
| Marca real 95 kg; hace 3 días hizo 90; hoy tiene 100 planificados sin hacer | **1** | 0 |
| Primera vez hace 5 días (80) y mejora hace 2 (85) | **0** | 1 |
| Marca real 80; una serie antigua de 120 sin hacer; hace 2 días hizo 85 | **0** | 1 |

- El primer caso es fácil de provocar: basta con que el entrenador planifique hoy un peso superior.
- Con la copia local de datos, las dos cifras difieren en 11 de 600 comprobaciones (5 cuentas, 120 días cada una; por ejemplo, 2 frente a 4).
- **Arreglo**: usar la fuente única con las `sesiones` ya leídas:

```ts
const previa = previaDesdeFilas(await consultar(db, SQL_MARCA_PREVIA, userId, iDesde), medidas);
prs.ultimos7 = recordsEnRango(sesiones, medidas, previa, hace7, hoy).records.length;
```

- `medidas` sale de `Exercici`, que ya se consulta en la línea 134: añadir `Unitat, UsaPes`, moverla antes y quitar su condición `porEjercicio.size`. Desaparece también el `IN (?, …)` de la línea 116, que fallaría con unos 99 ejercicios por el límite de 100 parámetros de D1.
- Esta variante se ha probado en 150 cuentas aleatorias: 0 diferencias con `getEstadisticas`.
- `prs.total` y `prs.ultimos30` siguen con `Series.PR` por compatibilidad. Es correcto.

### 2. MEDIA. Un entreno con `Data = 0` estropea «Todo»
- **Dónde**: `src/estadisticas/calcular.ts:58, 61-62, 70`; `SQL_FECHAS_SESION` en `sesiones.ts:52`.
- **No es teórico**: la copia local (`database.sql`) tiene un entreno así. No se ha mirado producción.
- **Efecto comprobado**: `primeraSesion: "1970-01-01"` y `rango: { desde: "2000-01-01", dias: 9483 }`. En el calendario anual serían décadas vacías. `anterior` deja de ser `null` cuando debería serlo, y `getRecords` puede fechar una marca en 1970.
- **Arreglo**: no tratar como sesión los entrenos anteriores a `MIN_FECHA`. Añadir `AND E.Data >= 946684800` a `SQL_FECHAS_SESION` y a `SQL_MARCA_PREVIA`, y usar ese valor en lugar de 0 en `calcular.ts:128` y `:171`. Añadir una prueba.

### 3. MEDIA. Las pruebas no cubren la regla más delicada de los récords
Se introdujeron 29 fallos a propósito en una copia; 14 pasan todas las pruebas. **El código actual es correcto en estos puntos**, pero una regresión no se detectaría:

| Fallo introducido que nadie detecta | Prueba que falta |
|---|---|
| `topPesoHechas` y `topCantHechas` cuentan también las series sin hacer (`sesiones.ts`) | Entreno mixto dentro del detalle: 80 hecha y 120 sin hacer. No debe haber récord de 120. Igual sin peso |
| Ordenar las sesiones por id y no por fecha | Entreno antiguo creado después (sincronización sin red) |
| Quitar el fin de hoy en `SQL_FECHAS_SESION` | Entreno futuro: no cambia la racha ni `primeraSesion` |
| No ampliar el detalle al período anterior | Rango de 90 días o más con `anterior` no nulo |
| No filtrar `dias` por `diasDesde` | El mismo caso |
| `ultimoRecordPrevio` aunque haya récords | Récord dentro y otro antes: debe ser `null` |
| `desde` futuro sin recortar | `desde` y `hasta` futuros |
| Contar dos veces un grupo repetido en un ejercicio | Ejercicio con `GrupMuscular1 = GrupMuscular2` |
| Hora de series sin hacer; error SQL ajeno a `FetaEl`; tope de `MIN_FECHA` | Una prueba corta de cada una |
| Dos condiciones de `prs.ultimos7` | Los tres casos del hallazgo 1 |

La prueba de `EXPLAIN` solo busca `SCAN`; convendría comprobar también que aparece `idx_entreno_user_data (UserId=? AND Data>? AND Data<?)`. No se han visto pruebas inestables: las de rutas dependen del reloj, pero con margen de días.

### 4. MENOR. Faltan los días del calendario posteriores a `hasta`
- **Dónde**: `calcular.ts:77`. El detalle acaba en `hasta`, como pide §5.3, pero §5.2 dice que `dias` cubre las semanas del calendario fuera del rango.
- **Efecto**: con `hasta` en miércoles, un entreno del viernes de esa semana no llega. B2 lo pintaría «sin entreno» en vez de atenuado con su nivel. En la vista por año pasa lo mismo con los meses anteriores a `diasDesde` y posteriores a `hasta`.
- **Arreglo**: leer hasta el domingo de la semana de `hasta`, con hoy como tope. Los totales y récords ya filtran por fecha. Para la vista por año, B2 debe pintar «sin información» fuera de `[diasDesde, hasta]`.

### 5. MENOR. «Todo» puede devolver un rango invertido
- **Dónde**: `calcular.ts:61`. Con `desde: null`, `hasta` 14 dic y primera sesión el 16 dic devuelve `desde` posterior a `hasta` y `dias: -1`. Puede ocurrir con el reloj del móvil atrasado o una pantalla abierta desde ayer.
- **Arreglo**: después de calcular `desde`, `if (desde > hasta) desde = hasta;`.

### 6. MENOR. `previa.cantidad` depende del rango
- **Dónde**: `SQL_MARCA_PREVIA` (`sesiones.ts:61`) frente a `recordsEnRango`. Con 80 × 5 y luego 80 × 8, la marca previa sale 80 × 8 en un rango corto y 80 × 5 en «Todo».
- El front actual solo usa los kg de `previa`, así que hoy no se ve. **Arreglo**: documentarlo en el tipo, o actualizar la cantidad en `recordsEnRango` al igualar el peso con más cantidad, sin contarlo como récord.

### 7. MENOR. Errores de tipos en `rutas.ts`
- **Dónde**: `src/estadisticas/rutas.ts:16` y `:28` (`c.env` es `unknown`), por `Hono<any>`. No afecta a la ejecución. El proyecto no tiene `tsc` en la raíz; se vio con el de `mypr-fr`.
- **Arreglo**: exportar `AppEnv` y usar `Hono<AppEnv>`. Afecta también a `src/comparar/rutas.ts`.

### 8. MENOR. Lecturas repetidas
- Un rango sin récords recorre el historial previo dos veces: `SQL_MARCA_PREVIA` y la lectura completa de `calcular.ts:128`. Esa lectura basta para obtener la marca previa.
- El aviso de 100.000 filas (`sesiones.ts:75`) es por consulta, no por llamada. Con 20.800 series ninguna consulta suelta avisaría de la suma.
- `Exercici` se recorre entera (`SCAN Exercici`), porque no tiene índice por usuario. Con el tamaño actual no importa.
- No bloquea: ver las medidas de abajo.

### 9. MENOR. Ejercicios eliminados
- `getEstadisticas` incluye en `records` un ejercicio sin fila en `Exercici` («Ejercicio eliminado»); `getRecords` lo descarta (`calcular.ts:176`). El enlace a `/ejercicio/:id` no llevaría a nada.
- Hoy la app solo archiva, así que solo afecta a datos antiguos. **Arreglo**: excluirlos también de `records` y `primeras`, y mantenerlos en `ejercicios`.

---

## Qué se ha comprobado y está bien

- **Qué cuenta**: hecha, antiguo sin marcas, mixto, planificada hoy, vacío y futuro. Racha con `calcularRacha` sin cambios y 2 días por semana.
- **Fechas**: lunes a domingo, desfases de -300, 0, +60 y +840, y `hasta` futuro recortado. El desfase actual se aplica a todo el historial; un entreno del otro horario cerca de medianoche puede cambiar de día. El diseño lo acepta (§1.2).
- **Récords**: salen de las series hechas, no de `Exercici.PR`. Correctos en empates, primera marca, marca anterior al detalle, segundos, metros, sin peso y 82,5 kg. En un ejercicio con peso, las series a 0 kg no dan marca, igual que en la app.
- **Duración**: `mediaSeg` es `null` con menos de 3 sesiones medidas. Una sesión de más de 4 horas (también las de más de 6) no se mide ni se recorta. Sin la columna `FetaEl` funciona.
- **Seguridad**: todas las consultas de datos personales filtran por `UserId` del token; `GrupMuscular` es común. Los valores van como parámetros y zod rechaza fechas imposibles, rangos invertidos y desfases fuera de margen.
- **Clientes antiguos**: `getResumenEntrenos` conserva todos los campos y tipos; `ultimos7` es opcional. `entrenosTotal` sigue contando los vacíos, así que no aparece por error la pantalla de cuenta nueva.
- **Contrato con B1 y B2**: están todos los campos de §5.2 con el tipo que espera el front. `ultimoRecordPrevio.nombre` va siempre, lo que es compatible.

**Diferencia que se verá**: la revisión semanal del entrenador (`SERIE_VALIDA_SQL`) sí cuenta un entreno de hoy sin ninguna serie marcada; la portada y Estadísticas, no. Es anterior a A1 y desaparece al marcar la primera serie.

### Cifras

| Prueba | Resultado |
|---|---|
| `yarn vitest run` (raíz) | 35 ficheros, 643 pruebas, todas pasan |
| Cálculo independiente, 60 cuentas aleatorias, 4 desfases, 3 rangos | 720 casos, 0 diferencias en sesiones, series, volumen, racha, récords, primeras marcas y series por grupo |
| Copia local de datos (5 cuentas, 2.081 series) | Racha, entrenos del mes, series y días iguales antes y después del cambio. En la cuenta principal, la carga de la ventana baja de 95.024 a 94.376 kg |
| `Series.Carga` en esa copia | Ningún valor nulo ni distinto de kg × reps |

Rendimiento con 20.800 series y 5 años de historial, en SQLite en memoria:

| Llamada | Consultas | Tiempo | Respuesta |
|---|---|---|---|
| 30 días, sin récords (peor caso) | 6 | 70 ms | 6 KB |
| 1 año | 6 | 63 ms | 18 KB |
| Todo | 4 | 47 ms | 76 KB |
| `getRecords` | 3 | 53 ms | 3 KB |

`EXPLAIN QUERY PLAN` no muestra recorridos completos de `Series` ni `Entreno`.

**No comprobado**: filas leídas y latencia en D1 real, ni datos de producción. La copia local es antigua y no tiene `FetaEl`, `Unitat` ni `UsaPes` (se añadieron con sus valores por defecto), así que la duración y las medidas solo se han probado con datos sintéticos.
