# Revisión: mejoras de diseño (6, 7, 9, 10, 11) y modelos 5.6

Fecha: 2026-12-22. Alcance: cambios sin commit. Solo lectura; sin llamadas de pago ni producción.

**Veredicto: sin bloqueantes. Conviene corregir los 4 importantes antes de desplegar.**

Comprobado: raíz 756/756, mypr-fr 732/732, `vue-tsc -b` limpio. Además: EXPLAIN y tiempos en SQLite local con 5 usuarios × 6000 series, `rangoEje` con el generador de marcas de Chart.js, y guía oficial de migración a Sonnet 5.6. No se ha probado en un móvil, contra D1 real ni contra la API de Anthropic.

## Importantes

### I1. Cada serie marcada puede relanzar un recorrido completo de Series
`src/index.ts:732`, `src/usoEjercicios.ts:19`, `mypr-fr/src/views/DetalleEntreno.vue:468, 513, 632`, `mypr-fr/src/composables/useOffline.ts:139`
- `UltimoUso` se calcula siempre, aunque solo lo usa la lista. El detalle del entreno pide `getExercicis` con `{}` al abrir y cada vez que se vacía la cola, es decir, normalmente tras cada serie marcada con red. Los APK antiguos también lo pagan.
- El plan usa `idx_series_user_entreno` solo por `UserId`: recorre todas las series del usuario dos veces (CTE y consulta) y busca el entreno de cada una. Con 6000 series son del orden de 18.000 filas por llamada (estimado del plan, no medido en D1); 20 series marcadas, unas 360.000. En local tarda 4,7 ms: el problema es la cuota de filas leídas, no la espera.
- Arreglo: calcularlo solo si llega `tzOffsetMin` (la lista ya lo envía y es el único cliente que lo hace). Sin índice ni migración.

### I2. Editar desde el detalle estropea nombres con mayúsculas
`mypr-fr/src/views/DetalleEjercicio.vue:173`, `mypr-fr/src/utils/ejercicioUtils.ts:6`
- `formatearTexto` pasa a minúsculas el resto de cada palabra. Antes el detalle guardaba el nombre tal cual; ahora, cambiar solo el descanso de «Curl Barra EZ» lo renombra a «Curl Barra Ez» («Remo TRX» → «Remo Trx»). El coach crea nombres con siglas porque su `capitalizeName` (`src/coachTools.ts`) las conserva. El usuario ya no puede corregirlo desde la app.
- Arreglo: capitalizar solo la primera letra sin tocar el resto, o enviar el nombre sin formatear si no ha cambiado.

### I3. «Historial recalculado con la nueva medida» sale en cualquier edición
`mypr-fr/src/views/DetalleEjercicio.vue:181`, `src/index.ts:308, 314`
- El servidor devuelve `recalculat: true` siempre que recibe `unitat` o `usaPes`, cambien o no, y el detalle los envía siempre. Cambiar el nombre o el descanso muestra un aviso falso. La lista ya tenía este fallo; ahora ha pasado al detalle.
- Arreglo: guardar `medidaCambiada.value` antes de enviar y mostrar el aviso solo si era cierto. Mejor aún, comparar con `actual` en el servidor (evita también el recálculo).

### I4. `schema_enforcement_failed` no se reintenta y en modo plan no activa el respaldo
`src/llm/loop.ts:121-124`, `src/index.ts:1561`
- El mapeo es correcto y no se ejecuta nada de ese turno. Pero la guía oficial pide descartar la salida y reintentar un número limitado de veces; aquí se termina a la primera.
- Escenario: Sonnet 5.6 elegido como modelo del plan, falla el esquema de `propose_block`. `propuestasFallidas` sigue en 0, no hay excepción, no entra el respaldo y el usuario solo ve «No he podido completar esa acción». La frecuencia real no se conoce.
- Si una vuelta anterior ya añadió series, «Pídemela otra vez» invita a duplicarlas.
- Arreglo: un reintento en el bucle con los mismos `messages`, sin añadir el turno fallido; en modo plan, tratar `schema_failed` sin propuesta creada como fallo que activa el respaldo; y, si ya hubo herramientas ejecutadas, un texto que pida revisar el entreno.

## Menores

- **M1. Fechas sin año cuando no es el actual.** `mypr-fr/src/utils/bloque.ts:434, 485` (`fechaConDia`, `textoHyrox`), `components/principal/UltimosSieteDias.vue:94, 112`. Hoy, una carrera del 14 de marzo de 2027 se lee «Hyrox 14 mar» y «Empieza el lun 4 ene», mientras el rango de la misma cabecera sí lleva año. Contradice la regla nueva de DESIGN.md. Arreglo: usar `fechaLista` y `fechaCorta(f, conAnio)` de `rango.ts`.
- **M2. Marcas con medias repeticiones.** `mypr-fr/src/utils/chartTheme.ts:95`. Con marcas de 8 y 9 reps el eje enseña 7,5 · 8 · 8,5 · 9 · 9,5; con un solo valor de 8, 7 · 7,5 · 8… Arreglo: paso mínimo 1 y `ticks.precision: 0` cuando la medida no usa peso.
- **M3. Marcas irregulares en algunos rangos.** Misma función. [82,5] da 70 · 80 · 90 · 95 y [7, 8, 10] da 6 · 8 · 10 · 11. Arreglo: devolver también el paso y pasarlo como `ticks.stepSize`, limitando a 4 intervalos.
- **M4. Doble envío al editar.** `mypr-fr/src/views/DetalleEjercicio.vue:157`. La lista desactivaba «Guardar» mientras guardaba; el detalle no. Dos toques lanzan dos ediciones y dos recálculos (mismo resultado final). Arreglo: `guardando`.
- **M5. El error de carga del detalle no se borra (ya existía).** `mypr-fr/src/views/DetalleEjercicio.vue:309, 332`. `error` nunca vuelve a vacío: si la recarga tras guardar falla, «Reintentar» sigue mostrando el error aunque la carga vaya bien. Pesa más ahora que el detalle es el único sitio para editar. Arreglo: `error.value = ''` al empezar `loadEjercicio`.
- **M6. Intro en el campo de peso no resuelve lo escrito (ya existía).** `mypr-fr/src/components/SerieForm.vue:153`. Enviar con Intro no dispara `blur`: con «=20x2+20» o el campo vacío se guarda el peso anterior sin avisar. Deducido del código. Arreglo: resolver `kgCampo` al principio de `enviar`.

## Correcto

- Aislamiento: `getUltimasSesiones` y `UltimoUso` filtran por el `UserId` del JWT en Series y Entreno; un ejercicio ajeno devuelve lista vacía (con prueba).
- SQL: sin duplicados (unión por clave primaria), series sin marcar igual que en historial, día local del cliente y sin `Rir` sigue funcionando. `ultimasSesiones` recorre las series del usuario, 0,9 ms en local, y solo se pide al abrir un ejercicio.
- Compatibilidad: APK antiguo con `{}` válido y campo extra inocuo; con el Worker antiguo se ignora `tzOffsetMin`, la lista queda alfabética y «Últimas sesiones» se oculta con el 404.
- Copia offline: solo gana un campo opcional; no cambia su forma.
- Peso con coma: al escribir y con los botones no se pierde ni cambia el valor, «0,5» funciona, las fórmulas admiten coma, `type="text"` con `inputmode="decimal"`, y a la API sigue yendo un número.
- Decimales: no quedan puntos visibles en el grep; los `toFixed` restantes van al display, que dibuja coma. No queda ninguna fecha «22/12/2026» en la interfaz.
- Eje: nunca baja de 0, y un punto, valores iguales y sin datos están cubiertos.
- Perfil: h1 → h2 → h3 sin saltos, cerrar sesión al final. Selectores con `aria-pressed`, foco visible y 44 px de alto.
- Comparar: `SelectorRango` conserva props y eventos; el subrayado usa tinta.
- Sonnet 5.6: aparece en el selector; el 5.5 solo lo ve quien lo tiene y sigue funcionando; ninguna elección se reescribe. Sin `disabled`, `budget_tokens`, muestreo, prefill ni `tool_choice` forzado. Los bloques thinking se reenvían intactos y el bucle solo añade. Los esquemas no usan palabras no admitidas (`type: ['integer','null']` es JSON Schema estándar).
- `model_context_window_exceeded` se trata como respuesta cortada.
- Pruebas: ninguna debilitada; las expectativas cambiadas siguen el formato nuevo. Faltan pruebas de la edición desde el detalle y de `SerieForm` montado.
- No aparece nada de lo no aprobado.
