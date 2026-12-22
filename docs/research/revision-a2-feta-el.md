# Revisión A2: hora real de cada serie (`Series.FetaEl`)

Fecha: 2026-12-22. Alcance: cambios sin commit de la parte A2 (`docs/DISENO-estadisticas-comparar.md` §5.5 y §7). Solo lectura: no se ha tocado código, producción ni la base local.

## Veredicto: GO CON CAMBIOS

La cola offline transporta bien la hora, el `UPDATE` es seguro y los clientes antiguos siguen funcionando. Antes de desplegar hay que corregir **M1**: el Worker inventa la hora cuando no la recibe. También conviene arreglar **M2**, una prueba que pasa sin probar lo que dice. M3 es un fallo anterior a A2, en la misma línea de la cola.

### Comprobaciones ejecutadas

| Comprobación | Resultado |
|---|---|
| `yarn vitest run` (raíz), 1.ª vez | 597 de 599; fallan 2 de `cimientosEstadisticasComparar.test.ts` (esquema de Comparar) |
| `yarn vitest run` (raíz), 2.ª vez | 598 de 599; falla 1 de `resumen.test.ts` (zona horaria negativa) y los 2 anteriores ya pasan |
| `fetaEl`, `rir`, `offline` y `cimientos` por separado | 75 de 75 |
| `yarn test` (`mypr-fr`) | 47 ficheros, 570 pruebas, todas pasan |
| `vue-tsc --noEmit -p tsconfig.app.json` | sin errores |
| Sondas propias (fuera del repositorio) sobre el Worker y la cola reales | los resultados se citan en cada hallazgo |

Los fallos de la raíz están en zonas que otros agentes editan a la vez y cambian de una ejecución a otra. No son de A2, pero hay que repetir la suite completa cuando terminen.

**No comprobado**: D1 remoto (las pruebas usan SQLite en memoria), el APK en un dispositivo y el botón «Hecha» nativo de punta a punta.

---

## Mayores

### M1. Sin `fetaEl` válido, el Worker guarda su propia hora
- **Dónde**: `src/index.ts:476`, `toggleSerieCompletada`, rama `FetaEl=COALESCE(FetaEl, ?)`.
- **Decisión: el diseño tiene razón.** Mejor sin dato que con un dato falso: una vez guardada, la hora inventada no se distingue de una real.
- **Falla también con el cliente nuevo.** Cambiar el RIR de una serie ya hecha (`DetalleEntreno.vue:745`, `guardarEdicion`) manda `completada: true` sin `fetaEl`. Sonda: una serie hecha hace 30 días, con `FetaEl` NULL, queda con la hora de hoy solo por cambiarle el RIR.
- **Cliente antiguo u operaciones ya en cola al actualizar**: las marcas llegan con la hora de sincronización.
  - Si llegan todas juntas, `duracionValida` descarta la sesión porque dura menos de 10 minutos.
  - Si la cobertura es parcial, no. Una sesión de 50 minutos cuyas últimas marcas suben 2 horas tarde se mide como 2 h 50 min, y se acepta porque está por debajo de 4 horas.
- **Valor inválido**: `fetaEl` una hora en el futuro, o `1000`, también acaba guardado como «ahora».
- **Arreglo**: si `resolverFetaEl` devuelve `null` al marcar, no incluir la columna:

```ts
if (!completada) columnas.push({ col: 'FetaEl', sql: 'FetaEl=NULL', valor: null })
else if (feta !== null) columnas.push({ col: 'FetaEl', sql: 'FetaEl=?', valor: feta })
// Sin hora válida no se toca: mejor sin dato que con un dato falso
```

- **Matiz sobre §5.5**: la tabla pide `NULL` para una hora fuera de margen. Recomiendo no tocar la columna tampoco en ese caso. Desmarcar ya la borra, y así un reintento muy tardío no elimina una hora buena. Conviene ajustar esa fila del diseño.
- **Pruebas**: hay que cambiar «petición antigua sin el campo…» de `src/__tests__/fetaEl.test.ts:87-98`, que hoy fija el comportamiento incorrecto. Debe esperar `NULL`. Añadir el caso «cambiar el RIR de una serie hecha sin hora la deja en `NULL`».

### M2. La prueba del reintento en el cliente no reintenta
- **Dónde**: `mypr-fr/src/__tests__/offlineFetaEl.test.ts:71-82`, «un reintento tras perder la respuesta manda la misma hora».
- **Prueba**: tras las dos llamadas a `sync()` solo hay **un** envío, porque la segunda respeta la espera entre reintentos. La aserción `toBeGreaterThan(0)` lo deja pasar. Con `sync({ forzar: true })` hay dos.
- **Arreglo**: usar `await e.cola.sync({ forzar: true })` la segunda vez y exigir `expect(cuerpos).toEqual([H18, H18])`.
- El código parece correcto: la operación se reenvía con sus mismos campos. Lo que falta es la prueba.

### M3. Dos cambios de RIR seguidos sin enviar se anulan (anterior a A2)
- **Dónde**: `mypr-fr/src/offline/outbox.ts:180`, `case 'marcarSerieCompletada'`, condición `nueva.completada === prev.previa && nuncaEnviada(prev)`.
- **Prueba**: en una serie ya hecha, RIR 2 y luego RIR 0 sin conexión dejan la cola **vacía**. Se pierden los dos cambios y el servidor conserva el RIR antiguo.
- **Efecto en A2**: desmarcar y volver a marcar sin conexión una serie ya hecha también se anula, y queda la hora antigua. El diseño dice que gana la última marca.
- **Arreglo**: anular solo el caso «marcar y desmarcar»:

```ts
if (prev.completada && !nueva.completada && prev.previa === false && nuncaEnviada(prev)) plan.borrar.push(prev.seq!);
```

- Añadir pruebas de los dos casos. No he ejecutado este cambio: puede haber pruebas que esperen la anulación en sentido contrario. No bloquea A2, pero es una pérdida de datos real y está en la línea que A2 toca.

---

## Menores

### m1. Falta el límite de 7 días
- **Dónde**: `src/offline.ts:38`, `resolverFetaEl` (mínimo: año 2000).
- Sonda: una hora de hace 30 días se guarda. El riesgo es bajo, porque la duración es una resta y tiene un tope de 4 horas, pero el diseño lo pide y `resolverDataCliente` ya usa ese margen.
- **Arreglo**: `seg < ahoraSeg - DATA_CLIENTE_MAX_ATRAS_SEG` devuelve `null`; quitar `FETA_EL_MIN_SEG`. Añadir pruebas en el límite exacto y un segundo antes.
- **Coste aceptado**: una cola con más de 7 días sin conexión pierde la hora, no la marca. Aplicar **después o a la vez** que M1; sin M1, esas horas pasarían a ser «ahora».

### m2. Un `fetaEl` mal formado impide guardar la marca
- **Dónde**: `src/schema.ts:177`, `toggleSerieCompletada`.
- `null`, `0`, negativos, booleanos y textos dan 400. En la cola, un 400 deja la operación en conflicto y la serie sin marcar en el servidor. El cliente actual no manda esos valores, así que es preventivo.
- **Arreglo recomendado**: mantener el 400 para lo que no sea número, y aceptar `null` y cualquier número, que `resolverFetaEl` ya descarta: `fetaEl: z.number().nullable().optional()`.
- Los decimales se aceptan y se redondean hacia abajo. El diseño dice «entero», pero no causa problemas.

### m3. Faltan pruebas de lo que rellena la hora
- `crearEjecutorCola` (`useHechaNativa.ts:147`) y `toggleCompletadoCard` (`DetalleEntreno.vue:348`) no tienen ninguna prueba de `fetaEl`: si se borrara el campo en los dos sitios, todo seguiría en verde. §7 pedía cubrirlo en `hechaNotificacion.test.ts`.
- **Arreglo**: probar `crearEjecutorCola(...).marcar(id, ts)` y comprobar que la operación lleva `fetaEl === ts`, y `Date.now()` si no hay `ts`.
- Añadir en el Worker: una serie ajena con `fetaEl` da 404 y no cambia la hora; PR, `Carga` y `CargaTotal` quedan igual tras marcar. Mis sondas lo confirman, pero no hay prueba que lo proteja.

### m4. Detalles de código
- `DetalleEntreno.vue:348`: `opciones.tsMs ?? ahoraMs` es redundante, porque `ahoraMs` ya incluye `tsMs`. Basta `fetaEl: ahoraMs`.
- `mypr-fr/src/utils/tiempoSesion.ts:2-3`: el comentario inicial dice que el servidor no guarda cuándo se marcó cada serie. Ya no es cierto.

---

## Respuesta a los puntos pedidos

| Punto | Conclusión |
|---|---|
| 1. `COALESCE` con la hora del servidor | Incorrecto. Seguir el diseño y no tocar la columna (M1); añadir los 7 días (m1) |
| 2. Segundos y milisegundos | Sin ambigüedad: desde el año 2000, los ms superan 9,4e11 y los segundos actuales rondan 1,8e9; el corte en 1e11 queda lejos de ambos. Se puede dejar |
| 3. `UPDATE` repetido sin columnas | Seguro. Cada intento es una sola sentencia y el que falla no escribe nada. Solo se quita la columna que nombra el error, así que `Rir` no se pierde si falta `FetaEl`. Termina en 3 intentos como máximo. Mientras falte 0023, cada marca cuesta una consulta fallida más: aplicar la migración antes del Worker |
| 4. Reintentos y cola | Correcto al reintentar, al añadir el RIR tras marcar y en marcar/desmarcar/marcar. Excepción: M3 |
| 5. PR, `Carga` y `CargaTotal` | No cambian: el `UPDATE` solo toca `Completada`, `Rir` y `FetaEl` |
| 6. Validación | 400 con lo que no es número. Falta el margen de 7 días (m1); demasiado estricta con `null` y `0` (m2) |
| 7. Series ajenas | Protegido con `WHERE SerieId=? AND UserId=?`: 404 y la hora no cambia |
| 8. Pruebas | Buenas en el Worker y en el compactado. Una no prueba nada (M2), otra fija el comportamiento incorrecto (M1) y faltan las de m3 |
| 9. Clientes antiguos | Misma petición y misma respuesta. Un Worker antiguo ignora `fetaEl`. El único efecto indeseado es M1 |

## Orden recomendado

1. M1 y m1 juntos, con sus pruebas.
2. M2 y m3.
3. M3, m2 y m4.
4. Repetir las dos suites completas cuando terminen los demás agentes.
5. Desplegar: 0023, después el Worker, la web y el APK.
