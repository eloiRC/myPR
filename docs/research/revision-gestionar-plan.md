# Revisión: «Borrar plan»

Fecha: 2026-12-22. Alcance: cambio sin confirmar que añade el botón «Borrar plan» al final de `Plan.vue`, `HojaBorrarPlan.vue`, `usePlan.borrar`, `borrarPlan`, `borrarBloque` y `POST /api/block/delete`. «Gestionar», «Cambiar por otro» y «Empezar de nuevo» se quitaron durante la revisión y no se valoran. Solo lectura: sin tocar código, commit, despliegue ni producción.

## Veredicto: sin bloqueantes

0 bloqueantes, 1 importante, 7 menores. Conviene corregir I1 antes de publicar: borrar el plan hace que la app diga algo falso sobre los entrenos.

## Comprobado ejecutando

| Comprobación | Resultado |
|---|---|
| Raíz, `vitest run` | 40 ficheros, 767 pruebas en verde |
| mypr-fr, `vitest run` | 58 ficheros, 748 pruebas en verde |
| mypr-fr, `vue-tsc --noEmit` | sin errores |
| Sondas temporales con el código real (fuera del repositorio) | reproducen el cambio de firma de I1, y M1, M2 y M3 |
| Borrar a la vez que se confirma un «cambiar» o un «cerrar», en los dos órdenes de lanzamiento | siempre gana el borrado; la propuesta queda «descartada» y la confirmación responde 409 |

El D1 de las pruebas es SQLite en memoria: el lote es una transacción, pero no es D1 real. No se ha abierto la interfaz en un navegador ni en el móvil; foco y lector de pantalla están revisados leyendo.

## Importante

### I1. Tras borrar, los resúmenes guardados dicen «Cambiaste series» o «Hay entrenos nuevos», y es falso
`src/bloques/db.ts:242`, `src/coachResumen.ts:316`, `:762` y `:834`; textos en `ResumenCoachEntreno.vue:59` y `RevisionSemanal.vue:77`.

La firma de un resumen incluye el bloque y su versión. Borrar suma 1 a `Version` y saca el bloque de la consulta semanal, que solo mira activos. Con un entreno enlazado al plan y sin tocar ninguna serie, la sonda da:

- Entreno: `1-1-0-8-b1v1` → `1-1-0-8-b1v2`.
- Semana: `…-0-8-b1v1` → `…-0-8` (sin bloque).

Los resúmenes ya guardados de entrenos enlazados al plan, y las revisiones de sus semanas, pasan a «obsoleto». El usuario acaba de leer que sus entrenos se conservan y la app le dice que cambió series. La firma se ha comprobado ejecutando; que el aviso salga se deduce de `datos.firma !== fresco.firma` y de las plantillas. Cambiar o cerrar el plan desde el chat ya tenía este efecto; el botón lo hace mucho más accesible.

Arreglo:
1. Quitar `Version = Version + 1` del borrado. No hace falta para la concurrencia: `Estado = 'activo'` ya protege los demás UPDATE. Esto resuelve el resumen del entreno.
2. Para la semana, cambiar el texto por uno que sea cierto en ambos casos («Han cambiado los entrenos o el plan desde que se generó esta revisión») o no contar como obsoleto que el bloque haya desaparecido.

## Menores

### M1. El plan borrado puede reaparecer si había una lectura en vuelo y se pierde la red
`mypr-fr/src/composables/usePlan.ts:101-105`. **Reproducido.** Un `GET /api/block` anterior al borrado termina después y vuelve a poner el plan y su copia guardada; si la relectura siguiente falla, se ve «Plan borrado» junto al plan, también sin conexión. Se corrige con la siguiente lectura buena.
Arreglo: tras `cargar(true)`, si `r.ok` y `estado.value?.bloque?.id === id`, volver a quitar el bloque y la copia.

### M2. Una propuesta de cambio puede quedar huérfana
`src/bloques/db.ts:86` y `:99`; `src/coachTools.ts:651`. Si el coach está creando un cambio justo mientras se borra (leyó el bloque antes e inserta después), queda pendiente para un plan que ya no existe. **Reproducido insertándola tras el borrado:** se devuelve con `bloque: null` y aceptarla da 409. Se puede descartar a mano y la ventana es muy corta.
Arreglo: que `leerPropuestaPendiente` ignore las propuestas con `BlockId` cuyo bloque no esté activo.

### M3. Da por borrado un plan que no lo está si la relectura responde «no disponible»
`mypr-fr/src/composables/usePlan.ts:107`. **Reproducido:** el borrado responde 500, la relectura `disponible: false` (o 404), y se anuncia «Plan borrado». Solo pasaría con el servidor a medio desplegar o sin migración.
Arreglo: exigir además `estado.value.disponible`.

### M4. La hoja se queda en «Se quita «»» mientras se relee
`mypr-fr/src/views/Plan.vue:174`, `HojaBorrarPlan.vue:13`. El bloque pasa a `null` antes de `cargar(true)`, pero la hoja sigue abierta hasta que acaba. Con red lenta son hasta 15 s, o más si había otra lectura en vuelo, con el nombre vacío y sin poder cerrar. La sonda confirma el estado intermedio (ocupado y sin bloque); el texto se deduce de la plantilla.
Arreglo: guardar el nombre al abrir la hoja, o cerrarla en cuanto el servidor confirma y releer después.

### M5. Tras un fallo de red, el botón sigue desactivado aunque vuelva la conexión
`mypr-fr/src/views/Plan.vue:32` y `:168`. Deducido. `sinRed` solo se limpia con otra lectura y la pantalla no la repite al recuperar la red ni ofrece «Reintentar» en ese aviso. El mensaje dice «Inténtalo de nuevo cuando vuelva la red», pero hay que salir y volver a entrar. La limitación es anterior; ahora afecta también a borrar.
Arreglo: llamar a `plan.cargar()` cuando `online` pase a `true`.

### M6. Una propuesta de plan nuevo conserva un aviso que ya no es cierto
`src/coachTools.ts:621`. Deducido. La propuesta de «crear» sobrevive al borrado, lo cual es correcto, pero su tarjeta sigue diciendo «Ya hay un bloque activo («X»): al activar este se cerrará el actual».
Arreglo: calcular ese aviso al mostrar la propuesta, o quitarlo de `Avisos` al borrar.

### M7. Foco y lectura de la hoja
`HojaBorrarPlan.vue:13` y `:17`. Deducido. Al pulsar «Borrar plan» el botón enfocado se desactiva y, si falla, nadie devuelve el foco a la hoja; `BottomSheet` no lo retiene, así que el tabulador puede ir al fondo. Además, al abrir se anuncia el título pero no lo que se pierde, porque falta `aria-describedby`.
Arreglo: usar `aria-disabled` e ignorar la pulsación en lugar de `disabled` mientras está ocupado, o enfocar el mensaje de error; asociar la explicación al diálogo. Al terminar bien, el foco pasa al `h1`: correcto.

## Correcto

- **Usuarios:** todas las lecturas y escrituras filtran por `UserId`; el plan de otra persona da 404 y sin acceso al entrenador, 403.
- **Transacción:** cancelar y descartar van en el mismo lote. Repetir el borrado no falla. Un plan ya sustituido da 409 y no afecta al nuevo.
- **Índice único:** el bloque sale de «activo» y se puede activar otro.
- **Datos:** `Entreno` y `Series` no se tocan. El resumen de un entreno antiguo sigue encontrando su bloque cancelado.
- **Textos de la hoja:** «no podrás recuperarlo» y «tus entrenos y series se conservan» son ciertos.
- **Respuesta perdida:** si el servidor borró pero la respuesta no llegó, la relectura lo detecta.
- **App Android instalada:** la ruta es nueva y la forma de `GET /api/block` no cambia, así que la versión anterior sigue funcionando sin el botón. Con un Worker sin la ruta sale «No se pudo borrar el plan» (reproducido): desplegar antes el Worker.

## Nota

Durante la revisión cambió también `src/coachPrompt.ts` (se quitó «Tras actuar, resume brevemente lo que hiciste»). No tiene relación con borrar el plan y no se ha evaluado su efecto en el coach; las pruebas de la raíz se repitieron con ese cambio incluido y siguen en verde.
