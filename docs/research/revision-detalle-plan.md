# Revisión: detalle desplegable de ejercicios principales + seguimiento del plan

Fecha: 2026-12-21. Alcance: cambios sin commitear en `CumplimientoPlan.vue`, `Plan.vue`, `utils/bloque.ts`, `utils/chatPlan.ts`, `Chatbot.vue` (front), `bloques/estado.ts`, `bloques/vista.ts`, `coachPrompt.ts` (Worker) y sus tests. Solo lectura: sin tocar código, commit, despliegue ni producción. No se ha abierto la interfaz en un navegador ni se ha llamado al modelo; lo visual y las respuestas del coach se han revisado leyendo el código.

## Veredicto: **GO con arreglos**

0 críticos, 2 mayores, 9 menores. Conviene corregir M1 y M2 antes de desplegar: en esos casos la pantalla y el coach muestran una unidad falsa o dejan de contar como mejorado un ejercicio que sí progresó. El Worker debe desplegarse antes que el front (m1).

## Verificación

| Comprobación | Resultado |
|---|---|
| Raíz, `yarn vitest run` | 31 ficheros, 571 tests en verde |
| mypr-fr, `yarn test` | 44 ficheros, 526 tests en verde |
| mypr-fr, `vue-tsc -b --noEmit` | sin errores |
| Sonda con el código real (`estadoBloque` → vista → normalización → textos y `renderProgresoBloque`), datos inventados | reproduce M1, M2, m2 y m3 |

## Críticos

Ninguno.

## Mayores

### M1. Unidad falsa en ejercicios que admiten peso pero se hacen a 0 kg
`src/bloques/estado.ts:385` (mismo dato en `src/coachPrompt.ts:193`)

`valorSerie` (`src/coachResumen.ts:53`) devuelve la cantidad (reps, s, m) si `kg` es 0, aunque el ejercicio tenga `usaPes`. La unidad nueva solo mira `usaPes`. Resultado de la sonda:

| Series reales | Se muestra | Debería mostrar |
|---|---|---|
| Dominadas, 0 kg, 8 → 12 reps | `8 → 12 kg`, `+4 kg (+50 %)` | `8 → 12 reps` |
| Plancha, 0 kg, 40 → 60 s | `40 → 60 kg eq.` | `40 → 60 s` |
| Dominadas, 12 reps a 0 kg → 8 reps con +5 kg | `12 → 6,3 kg`, «sin mejora» | no comparable |

El último caso compara dos magnitudes distintas y también altera el «N de M». El cálculo ya mezclaba magnitudes antes; lo nuevo es enseñarlo con unidad y pasárselo al coach como «1RM estimado».

**Arreglo:** decidir con los puntos, que ya traen `kg`:

```ts
const primero = pts[0]; const ultimo = pts[pts.length - 1];
const conPeso = (q: { kg: number }) => !!p?.usaPes && q.kg > 0;
const comparable = pts.length >= 2 && conPeso(primero) === conPeso(ultimo);
const unidad = p && ultimo ? (conPeso(ultimo) ? (p.unitat === 'reps' ? 'kg' : 'carga') : p.unitat) : undefined;
// sube: comparable ? ahora > ini : null
```

Queda una mezcla residual si en una misma semana hay series con y sin peso. Añadir tests para los tres casos de la tabla.

### M2. En la descarga, los ejercicios que habían mejorado dejan de contar
`src/bloques/estado.ts:382-386`

«Ahora» es la mejor marca de la última semana con datos, incluida una de descarga o puesta a punto, donde la carga baja a propósito. Sonda: sentadilla 100 → 105 → 110 kg × 5 (+10 %) y una sesión de descarga con 85 kg. El contador pasa de 3 a 2 y la fila dice `116,7 → 99,2 kg`, «sin mejora». Como los bloques suelen acabar en descarga, el resumen final («N de M ejes suben», `Plan.vue:138`) sale peor de lo real. El cálculo es anterior al cambio, pero ahora se detalla por ejercicio y el coach lo cita.

**Arreglo:** excluir de `pts` las semanas del plan con tipo `descarga`, `puesta_a_punto` o `competicion`. Añadir un test con la última semana en descarga.

En menor medida, la semana en curso con una sola sesión ligera también puede bajar la marca. Alternativa: usar la mejor marca del bloque, a cambio de ocultar los retrocesos.

## Menores

- **m1. Con el Worker anterior sí se despliega, con nombres y unidades por defecto.** `CumplimientoPlan.vue:21`, `bloque.ts:231-243`. El comentario dice que sin detalle no se despliega, pero el Worker de HEAD ya envía `detalle` sin nombre ni unidad. Se vería «Ejercicio 123» y los segundos como kg; también al leer sin conexión una caché antigua. No rompe nada. *Arreglo:* desplegar antes el Worker y tomar el nombre de `bloque.sesiones[].ejes[]`, que ya lo trae; si falta `unidad`, no mostrar el detalle.
- **m2. Mejoras de «+0,1 kg (+0 %)».** `estado.ts:386`, `bloque.ts:542`. Cualquier subida de 0,1 cuenta como mejora. *Arreglo:* exigir un mínimo (p. ej. 0,5 %) en `sube`, para que contador y lista sigan iguales; como mínimo, omitir el porcentaje cuando sea 0.
- **m3. Bloque terminado sin línea de progreso.** `coachPrompt.ts:218` solo la añade en `en_curso`, aunque el chip también sale con el bloque terminado. El coach tendría que llamar a `get_block`. *Arreglo:* `if (e.fase !== 'previo')`.
- **m4. «0 de 11» no distingue «sin mejora» de «aún sin datos».** `coachPrompt.ts:194`, `CumplimientoPlan.vue:37`. En las primeras semanas el coach puede contarlo como mal resultado. *Arreglo:* añadir a la línea «· N aún sin datos para comparar» y, si ninguno es comparable, decirlo en la pantalla.
- **m5. «Sesiones X % de las previstas» solo cuenta semanas cerradas.** `coachPrompt.ts:190-191`. Va junto a «2 de 3 hechas» de esta semana y se puede confundir. *Arreglo:* añadir «(semanas cerradas)».
- **m6. El chip puede verse un instante sin bloque.** `chatPlan.ts:62-65`, `Plan.vue:155`. Mientras carga, `hayBloque` es `undefined` y se muestran los cuatro chips. *Arreglo:* incluir el seguimiento solo si `hayBloque === true`. De paso, ponerlo primero cuando hay bloque: hoy el destacado es «Planificar un bloque». El test de `chatPlan.test.ts:48` fija ese orden.
- **m7. «Cómo voy» sin bloque acaba en una oferta de plan.** `coachPrompt.ts:48`. La regla cubre «cómo voy», que también puede referirse al progreso general o al entreno abierto. *Arreglo:* «Sin bloque activo, responde con PROGRESIÓN y ofrece crear uno».
- **m8. Accesibilidad.** `CumplimientoPlan.vue:50` cambia el texto del botón a la vez que `aria-expanded`, y algunos lectores anuncian «Ocultar el detalle, expandido». *Arreglo:* texto fijo («Detalle por ejercicio»). En la línea 54, añadir `role="list"`: con `list-style: none`, VoiceOver puede no anunciar la lista.
- **m9. Orden con inicio 0.** `coachPrompt.ts:188` divide entre `e1rmInicio`; dos ejes con inicio 0 darían `NaN`. `bloque.ts:528` mezcla % con valor absoluto en ese caso. Es casi inalcanzable, porque las herramientas del coach exigen reps positivas. *Arreglo:* reutilizar una función de mejora relativa que trate el 0 aparte.

Huecos de tests: no hay ninguno que monte `CumplimientoPlan.vue` (abrir y cerrar, `aria-expanded`) ni que compruebe la línea de progreso dentro de `renderPlanActivo`.

## Comprobado y correcto

- **Cálculo y redondeo:** kg con un decimal, porcentaje entero y coma decimal. Con marcas nulas no hay mejora y con inicio 0 el front no muestra porcentaje.
- **Orden en pantalla:** mejoran (porcentaje descendente), no mejoran, sin datos. No muta la entrada.
- **«N de M» y listado:** salen del mismo `detalle` del servidor, con ejercicios sin repetir. Coinciden en los cuatro escenarios de la sonda. El chat de un entreno excluye el entreno abierto, así que puede diferir de la pantalla Plan ese día.
- **Front anterior con Worker nuevo:** solo hay campos añadidos.
- **Desplegable:** botón nativo con `aria-expanded` y `aria-controls` hacia una lista que siempre está en el DOM. `v-show` la oculta también a los lectores, el foco es visible, el alto mínimo es de 44 px y respeta `prefers-reduced-motion`.
- **Diseño:** sin rojo; «sin mejora» y «sin cambios» en gris.
- **Botón del coach:** usa el mismo `abrirChat` y una única instancia de `Chatbot`. No hay ids duplicados.
- **Chip:** en el entreno solo aparece con un bloque no terminado (incluye uno próximo). El texto «¿Cómo va el plan?» se envía literal como `message`.
- **Finales de línea:** `estado.ts` y `vista.ts` están en CRLF en disco y en LF en HEAD. Con `core.autocrlf=true` el diff queda limpio; no hay que hacer nada.
- **Formato:** la regla pide viñetas sin tablas, y `renderChatMarkdown` admite `•`, `-` y `*`.

## Tokens, caché y coste

- **Regla SEGUIMIENTO:** unos 650 caracteres (~190 tokens estimados) en un prefijo de 35 154 (+1,9 %).
- **Línea de progreso:** 375 caracteres con 7 de 11 mejorados (~120 tokens). Está acotada a 6 ejercicios.
- **Caché:** `COACH_PERSONA` solo interpola constantes y la línea va en el contexto variable, después del prefijo. El prefijo se reescribe una vez al desplegar.
- **Coste por turno de la línea, sin caché:** ~0,00001 USD con Haiku 5.5 y ~0,0002 USD con Sonnet 5.5, según los precios de `src/llm/models.ts`. Despreciable, y no añade consultas a D1.
- **Atención al chat del plan:** con un modelo DeepSeek en automático, la pregunta va a V4 Pro con esfuerzo alto (`PLAN_PRO`). Es más caro y lento que pedirla desde un entreno para lo que es un resumen. No bloquea; si se nota, se puede enviar el seguimiento al modelo normal.
