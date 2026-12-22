# Revisión B1: portada de Entrenos

Fecha: 2026-12-22. Alcance: `views/Entrenos.vue`, `components/principal/{UltimosSieteDias,TarjetaCompararPortada}.vue`, `utils/constancia.ts` y `constancia.test.ts` (rutas relativas a `mypr-fr/src`). No se ha tocado código fuente.

## Veredicto: GO con cambios

Hay que arreglar el **1** antes de publicar: pulsar la flecha, la cifra o los días de la tarjeta no abre Estadísticas. Conviene arreglar 2 a 6 en la misma pasada. El resto puede ir a C1.

## Comprobaciones

| Qué | Resultado |
|---|---|
| `yarn test` (mypr-fr) | 48 ficheros, 589 pruebas, todo correcto |
| `yarn vue-tsc -b` | correcto |
| `yarn build` | correcto |
| Navegador, 412 y 360 px | Vite local con una API simulada: normal, instantánea de 3 y de 9 días, 7 días sin entrenar, usuario nuevo, error del resumen, sin conexión, deshacer y texto al 200 % |

Sin fallos en zonas de otros agentes al ejecutarlo. No se ha probado en el APK, con lector de pantalla ni contra el Worker real.

## Hallazgos

### Alta

**1. La mitad de la tarjeta «Últimos 7 días» no responde al toque.** `components/principal/UltimosSieteDias.vue:95`
- El `::after` del enlace es `position: absolute` sin `z-index`. Todo lo posicionado o transformado que viene después en el DOM queda encima: `.ult-ir` (la flecha), `SegDisplay` (tiene `transform`), `.dia` y `.forma`.
- Comprobado con clics reales a 412 px: en la flecha y en un día la ruta sigue en `/entrenos`; en una zona vacía sí abre `/estadisticas`. La flecha es justo lo que parece el botón. Incumple §2.3 y la petición del usuario («que sea pulsable»).
- Arreglo: `.ult-enlace::after { content: ''; position: absolute; inset: 0; z-index: 1; border-radius: inherit; }` y `isolation: isolate` en `.ult`, para que el `z-index` no salga de la tarjeta.

### Media

**2. La píldora «Sin conexión» tapa el FAB.** `views/Entrenos.vue:427-436` con `App.vue` (`.estado-region`)
- A 360 px la píldora ocupa x 126-234 y el FAB x 159-344, a la misma altura: tapa el icono y parte de «Nuevo entreno». Al 200 % tapa casi todo el botón. Afecta también a «1 cambio sin enviar». La píldora de conflictos o de reintento sí recibe toques y le quitaría área al FAB.
- Antes no pasaba porque el botón estaba en la cabecera.
- Arreglo: en esta vista, subir `.estado-region` por encima del FAB (por ejemplo una variable `--fab-h` que sume al `bottom`), o alinear la región a la izquierda con un ancho máximo que no llegue al FAB. `App.vue` es compartido: coordinar en C1.

**3. Una instantánea sin ningún dato de la ventana afirma «0 sesiones».** `UltimosSieteDias.vue:24-37, 49-57`
- Con un resumen de hace 7 días o más, los siete días son `sinDatos`, pero se lee «0 sesiones · 0 series · 0,0 t», también en el nombre accesible. Es una ausencia de datos presentada como inactividad. Se ha visto con una instantánea de hace 9 días.
- Con 1 a 6 días de desfase los totales son parciales; ahí la nota «Datos del 19 dic» basta.
- Arreglo: `const sinInfo = computed(() => celdas.value.every(c => c.sinDatos))`; en ese caso mostrar «–» y ocultar las pastillas, y usar «sin datos recientes» en `resumenVoz`. Valorar omitir también racha y récords, que son de la fecha de la instantánea.

**4. «Último entreno: hace más de 12 semanas» puede ser falso.** `UltimosSieteDias.vue:28`
- `entrenosTotal` del Worker cuenta todos los entrenos (`SELECT COUNT(*) FROM Entreno`), pero `dias` solo trae sesiones con alguna serie que cuente. Quien acaba de crear su primer entreno y aún no ha marcado series tiene `entrenosTotal = 1` y `dias = []`, y lee que entrenó hace más de 12 semanas.
- Deducido del código de `src/resumen.ts`; no reproducido con el Worker.
- Arreglo: texto que siempre sea cierto, por ejemplo «Sin entrenos en las últimas 12 semanas».

**5. Contraste por debajo de AA (4,5:1) en texto pequeño.**

| Texto | Contraste | Sitio | Arreglo |
|---|---|---|---|
| Número de día, nivel 1 | 3,64 | `UltimosSieteDias.vue:118,122` | subir la opacidad a 0,7 (4,85) y reescalonar los niveles 2 y 3 |
| Fecha de la fila, verde `#1F3A2D` | 4,25 | `views/Entrenos.vue:422` | `.entrenos-list :deep(.fila-fecha), .entrenos-list :deep(.fila-unidad) { color: var(--n7); }` |
| Fecha de la fila, ocre `#3B3418` | 4,27 | `views/Entrenos.vue:423` | igual |
| Número de día sin datos | 4,42 | `UltimosSieteDias.vue:127` | quitar `opacity: 0.7` (7,43); el borde discontinuo ya lo distingue |

Pasan: fila azul (4,61), niveles 2 a 4 (4,85 / 6,33 / 8,07), `--e-suave` (7,43) y detalle de Plan (10,45). La forma del nivel 1 sobre el fondo da 3,19, por encima de 3:1.

**6. Al 200 % no se leen los días entrenados.** `UltimosSieteDias.vue:114-122`
- La forma está limitada por el ancho de la columna y el número crece con el texto: se sale del rombo y queda tinta oscura `#1E1740` sobre fondo oscuro. No hay desborde horizontal de la página.
- Arreglo: limitar el número al tamaño de la forma con `container-type: inline-size` en `.forma` y `font-size: min(0.8rem, 38cqi)`, o sacar el número debajo de la forma en tinta clara, que además respeta el aumento de texto. Mejor lo segundo.

**7. La fecha y la ventana no avanzan a medianoche sin red.** `views/Entrenos.vue:34, 269`
- `hoyLocal` solo se actualiza al montar. `useResumenEntrenos` recarga al volver del segundo plano, pero no toca `hoyLocal`. Con red, la tarjeta avanza por `resumen.hoy` y la cabecera sigue mostrando el día anterior; sin red no avanza ninguna de las dos. En el APK la app puede quedar abierta de un día a otro.
- Arreglo: actualizar `hoyLocal.value = fechaLocal()` en `visibilitychange` cuando la página sea visible (quitar el oyente al desmontar) y también en `alVaciarse`.

**8. Comparar no anuncia el aviso.** `TarjetaCompararPortada.vue:24`
- `aria-labelledby` apunta solo al título: el nombre accesible es «Comparar» y se pierden «Marta ha usado tu código» y «1 aviso». Plan tiene el mismo problema de antes (`TarjetaPlanPortada.vue`).
- Arreglo: quitar `aria-labelledby` y separar los textos para que el nombre no salga pegado, o apuntar a los ids del título, el detalle y el aviso.

### Baja

**9. El vacío y las tarjetas se tocan.** `views/Entrenos.vue:509`. `.vacio` no tiene margen inferior y queda pegada a Plan y Comparar. Añadir `margin-bottom: 0.75rem`. Conserva además el estilo cuadrado anterior: darle radio de 28 a 40 px como al resto.

**10. Foco recortado en las filas.** `views/Entrenos.vue:421`. El radio de 28 px con `overflow: hidden` corta las esquinas izquierdas del contorno de `.fila-main`, que conserva 6 px de radio. Añadir `.entrenos-list :deep(.fila-main) { border-radius: 28px 0 0 28px; }` y `:deep(.fila-menu) { border-radius: 0 28px 28px 0; }`. El foco de la tarjeta de 7 días se ve bien.

**11. `:deep` sobre Plan y las filas.** `views/Entrenos.vue:407-425`. Funciona y gana por especificidad, pero depende de siete clases internas (`.ico`, `.tit`, `.det`, `.flecha`…). Si alguien las renombra, el estilo se pierde sin error de compilación ni de prueba. Mejor una prop `variante="expresivo"` en `TarjetaPlanPortada` con los estilos dentro, y variables CSS (`--fila-fondo`, `--fila-radio`) en `FilaEntreno`. `.dos-plan` (línea 311) no se usa.

**12. Peso 800 sin fuente.** Se usa en `Entrenos.vue` y `TarjetaCompararPortada.vue`, pero `main.ts` solo carga Barlow hasta 700, así que se ve en 700. Importar `@fontsource/barlow/latin-800.css` o declarar 700.

**13. Botón sin bloqueo.** `views/Entrenos.vue:344`. El botón del período vacío no lleva `:disabled="creando"`. La función ya evita el doble envío; solo falta la señal visual. Dice «Crear tu primer entreno» aunque haya historial (ya era así): mejor «Nuevo entreno».

**14. Documentación desfasada.** El comentario de `style.css` limita `--cmp-*` a `/comparar`, y ahora también están en la portada. Los colores expresivos están escritos a mano en tres ficheros. Pasarlos a tokens y actualizar `DESIGN.md` en C1. Los párrafos de §1.1, §2.2 y §2.3 (barras LED, esquinas de 3 a 6 px) ya no describen lo elegido.

**15. Diferencias con el mockup, para decidir.** Falta la onda de progreso en Plan, y sus columnas son 1:1 en lugar de 1,2:1. La cifra usa `SegDisplay` (lo pide §2.3) en vez de la tipografía gruesa del mockup.

### Pruebas

**16. Falta probar lo que se rompió.** Las seis pruebas de `ultimosDias` y de sus totales son correctas: siete días de la semana, cambio de año, instantánea de 3 días, totales y último entreno. Faltan:
- instantánea más antigua que toda la ventana (hallazgo 3) y límite exacto de 6 y 7 días;
- cambio de año con las siete fechas, no solo la primera, y cambio a marzo en año bisiesto;
- textos de la tarjeta Comparar (0, 1 y varias personas, por confirmar con y sin apodo) y del pie de racha. Hoy están dentro de los `.vue`: extraerlos a funciones puras permite probarlos sin montar componentes, como hace el resto del proyecto;
- `ultimos7` ausente o 0.

El hallazgo 1 no lo detecta una prueba de `node`: añadir a la lista de C1 «pulsar la flecha, la cifra y un día».

## Comprobado y correcto

- **Orden y Revisión semanal**: 7 días, Plan y Comparar, lista. `RevisionSemanal` ya no está en la portada, pero la monta `views/Estadisticas.vue:142`. Es la recomendación de §9.1, y el usuario respondió «adelante con lo recomendado». **B1 y B2 deben publicarse juntas**; si no, esa función y el calendario desaparecen.
- **Fechas**: `ultimosDias` trabaja con días locales en texto y aritmética UTC, así que el cambio de hora no le afecta. Hoy queda siempre a la derecha. Si `resumen.hoy` va por delante del dispositivo, gana el mayor, como pide §2.3.
- **Estados**: Plan y la lista se ven aunque falle el resumen; con usuario nuevo hay un solo botón de crear y no hay FAB; el FAB queda por encima de `BottomNav` y por debajo de las hojas.
- **Accesibilidad**: una sola parada de tabulador en la tarjeta y foco visible; círculo, rombo y borde discontinuo distinguen sin color; las transiciones y el esqueleto respetan `prefers-reduced-motion`. Sin desborde a 360 px ni al 200 %.
- **Crear, abrir y borrar**: la lógica se conserva. Se ha ejecutado el borrado con «Deshacer»; el aviso tapa el FAB mientras dura. El cambio de `isLoading` a `creando` es una mejora: la lista ya no parpadea al crear.
- **Contrato con el Worker**: `prs.ultimos7` coincide en nombre y tipo (`src/resumen.ts:26, 119`) y en ventana (hoy y 6 días antes); `cargaTotal` va en kg. `comparar` todavía no existe en el Worker (es de A3): hoy la tarjeta no saldrá, que es lo previsto. El tipo del cliente coincide con §5.4.
- **Huérfanos**: solo `MarcadoresConstancia.vue` y `TiraSemanal.vue` (con `construirSemana`), que §6 deja para C1.

## Anterior a este cambio

Si el resumen guardado dice `entrenosTotal = 0` y se crea el primer entreno sin red, la lista sigue oculta y ese entreno «Pendiente» no se ve en la portada (`views/Entrenos.vue:316, 330`). Deducido del código. Arreglo: añadir `|| entrenos.length > 0` a las condiciones de la lista y del FAB, y exigir `entrenos.length === 0` para el vacío.
