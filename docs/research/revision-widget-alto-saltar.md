# Revisión: «Saltar descanso» y layout alto del widget (versionCode 15, sin commitear)

Fecha: 2026-12-19 · Revisión solo lectura, sobre `git diff` del árbol de trabajo (base `d0cbd5d`).

## Veredicto

**NO-GO tal como está.** El layout alto (`widget_entreno_alto.xml`) no cabe en los altos con los que se activa: en el propio 4x3 del usuario (≈380×210 dp), con el descanso en marcha, **HECHA se queda entero fuera del widget**. Es un arreglo acotado (solo XML más un umbral). Con C1 y M1 corregidos pasa a **GO-CON-CAMBIOS**.

El «Saltar» de la app, la notificación y el chip del widget están bien en lo funcional: cierra todo, no suena ni vibra el aviso de fin, respeta OrigenAccion y su PendingIntent no choca con ningún otro. Queda solo un problema de ancho en la app (M2).

## Verificado y correcto

- **Ids**: los 13 ids que enlaza `WidgetEntreno` existen en los tres layouts (compacto, normal y alto): `w_raiz`, `w_kicker`, `w_titulo`, `w_detalle`, `w_estado`, `w_fila_descanso`, `w_crono`, `w_pausa`, `w_accion_descanso`, `w_saltar_descanso`, `w_hecha`, `w_hecha_icono` y `w_hecha_texto`. Esto también vale para `partiallyUpdateAppWidget` tras un redimensionado que cambie de layout.
- **Validez en RemoteViews (minSdk 26)**: solo se usan LinearLayout, FrameLayout, TextView, Chronometer e ImageView. `layout_weight` funciona porque es un LayoutParam inflado del XML. El espaciador FrameLayout con weight es válido; lint solo da `UselessLeaf`. Los atributos `autoSize*` existen desde API 26. Lint (informe `app/build/reports/lint-results-debug.txt`, 12:17) no da ningún error en los layouts. Sus 5 errores son previos y están en `HapticoMotor.kt` (NewApi y WrongConstant), fuera del alcance.
- **PendingIntent**: `PI_SALTAR = 25` es único. Ni el widget (20–25) ni la notificación (1–4 y 10), la alarma (0) o el coach (11) lo repiten. Además, el intent del widget lleva `origen=widget` y el de la notificación no.
- **Lock / OrigenAccion**: `accionReceptor` añade `OrigenAccion.EXTRA=WIDGET` (`WidgetEntreno.kt:219`). El receptor aplica `OrigenAccion.permitir` antes del `when` (`DescansoReceiver.kt:26`), así que «Saltar» sigue `PERMITIR_HECHA_BLOQUEADO` igual que HECHA, +15 s y Seguir. Hoy esa constante vale `true`, con lo que se puede saltar con el móvil bloqueado; es inocuo.
- **Saltar no hace sonar el fin**: `ACCION_CERRAR` → `DescansoControl.cerrar` → `limpiar` (`DescansoAlarma.cancelar`, `quitarEnCurso`, `DescansoAlmacen.borrar`) y después `quitarFin` (`DescansoControl.kt:255-259`). Si aun así llegara una alarma rezagada, `fin()` lee un estado nulo y la ignora. En la app, `cerrar()` pone `estado=null`. El watcher de `RestTimer` para el intervalo, de modo que `finalizar()` (pitido y háptica de la web) no se ejecuta, y el observador manda `cerrar` al nativo (`useRestTimer.ts:609-614`).
- **Anuncio aria-live**: `cerrar()` → watcher `estado` (flush `pre`, pone `anuncio=''`). Después `await nextTick()` espera a que termine el flush y el render, y se escribe «Descanso saltado» (`RestTimer.vue:128-135`). El orden es correcto, y como el DOM pasa por `''`, se vuelve a anunciar en cada salto. El `aria-label="Saltar descanso"` contiene el texto visible «Saltar» (label-in-name).
- **MAX_HEIGHT en vertical** y MIN_HEIGHT en horizontal (`WidgetEntreno.kt:66-67`): coincide con la semántica de las opciones del widget.
- **Tests**: Android `testDebugUnitTest` de las 12:17 sin fallos: 100 tests, entre ellos los nuevos `laAccionDeSaltar…`, `chipSaltar…` y `elLayoutAlto…`. No los relancé para no pisar el daemon de Gradle activo. Frontend `yarn vitest run`: 441/441. `vue-tsc --noEmit`: 0 errores.

## Críticos

### C1. El layout alto no cabe en 150–260 dp: HECHA se corta o desaparece
`widget_entreno_alto.xml:12,27-42,71-75,136-140` y `TextosWidget.kt:82`.

Las alturas se calculan con Roboto y `includeFontPadding` (≈1,33 × sp). Con 1,17 × sp la conclusión es la misma.

| Elemento | dp |
|---|---|
| padding 16 + 16 | 32 |
| `w_kicker` 12sp | 16 |
| `w_titulo` 40sp, 1 línea (+4 de margen) | 57 (2 líneas: 110) |
| `w_detalle` 16sp (+2) | 23 |
| `w_fila_descanso` 64 + margen 12 | 76 |
| `w_hecha` 60 + margen 12 | 72 |
| **Total con descanso** | **276** (329 con el dato en 2 líneas) |
| **Total sin descanso** | **200** |

En un LinearLayout vertical, el exceso solo se resta a los hijos con weight: el espaciador queda en 0 y las vistas de alto fijo se salen por abajo. Resultados:
- **A 150 dp** (umbral, 118 útiles): sin descanso ya se corta HECHA; con descanso, HECHA y casi todo el panel quedan fuera.
- **A 210 dp** (el 4x3 del usuario, 178 útiles) con descanso: el panel termina en 172 dp y HECHA empezaría en 184, así que **HECHA es invisible** en el estado principal del entreno. Sin descanso caben justas con 22 dp de margen.
- **A 260 dp** con descanso: sobran 16 dp y HECHA sigue cortado.
- Un dato que a 40sp no cabe en una línea («102,5 kg × 12 reps» ≈ 18 caracteres frente a unos 15 por línea con 348 dp) ocupa 2 líneas a 40sp, porque el autosize uniforme no prefiere una línea más pequeña. Eso suma 53 dp más.

Además, el umbral de 150 deja solo unos 10 dp de margen sobre el 4x2 (≈140 dp si 3 filas son 210). Un launcher que informe MAX_HEIGHT ≥ 150 para 4x2 caería en este layout.

**Arreglo** (objetivo: que el 4x3 de ≈210 dp con descanso quepa entero):
1. Sustituir el espaciador por el propio título: `w_titulo` con `layout_height="0dp"` y `layout_weight="1"`, `gravity="center_vertical|start"`, autosize de 18sp a 40sp y `maxLines="2"`. El título absorbe la altura sobrante y se encoge solo cuando falta (también resuelve M1). Quitar el FrameLayout.
2. Bajar las alturas fijas: padding de 12–14 dp; `w_fila_descanso` de 56 dp con `marginTop` de 8 (cronómetro de 30sp; los chips de 48 dp caben con el inset de 4); `w_hecha` de 52 dp con `marginTop` de 8 (texto de 18sp).
3. Con descanso y alto < ~250 dp, ocultar `w_detalle` en el layout alto. Se puede reutilizar `pintarSecundario` con un umbral propio, por ejemplo `TextosWidget.esBajoAlto(alto) = alto < 250`, también en la ruta `parcial` de `WidgetEntreno.kt:79-83`. Otra opción es llevar el ejercicio al kicker («SERIE 3/4 · PRESS BANCA»).
   Cuentas a 210 dp con descanso: 28 + 16 + 64 + 60 = 168, así que al título le quedan unos 42 dp (≈30–32sp en una línea), aceptable. Sin descanso: 28 + 16 + 22 + 60 = 126, y al título le quedan unos 84 dp (40sp, 1–2 líneas).
4. Subir `ALTO_ALTO_DP` a **≈200**, de modo que entre 150 y 199 siga el layout normal, que ahí cabe. Actualizar `TextosWidgetTest.elLayoutAltoSoloConAltoHolgadoYNoCompacto` (149/150 → 199/200) y el punto 10g de `docs/APK-pruebas-P6.md`.

## Medios

### M1. Autosize de `w_titulo` con alto `wrap_content`: el textSize base no basta
`widget_entreno_alto.xml:29-41` y también `widget_entreno.xml:39-44` (este ya venía de antes).

El `textSize` base igual al máximo resuelve el arranque: ya no se mide a 14sp ni se queda en el mínimo. Persisten dos riesgos:
- **Efecto trinquete**: el autosize se ejecuta en `onLayout`, con el alto que se midió con el tamaño actual del Paint. En las actualizaciones completas con el mismo layout, AppWidgetHost **reaplica** los RemoteViews sobre la vista existente en lugar de reinflarla. Si un texto largo baja el tamaño (por ejemplo EN COLA, donde `principal()` devuelve el nombre del ejercicio porque `detalle=null`), el siguiente dato corto se mide ya con ese tamaño menor y no vuelve a crecer hasta que cambie el layout. `setTextViewTextSize` no sirve para resetearlo, porque `TextView.setTextSize` se ignora con el autosize activo.
- **2 líneas a 40sp**: un texto que a 40sp necesita 2 líneas se queda a 40sp en 2 líneas (110 dp) en vez de encogerse a una línea.

**Arreglo**: darle al título una caja de alto fijo o con weight (punto 1 de C1). En el layout normal, `0dp` con weight dentro de una columna `match_parent`, o un alto fijo (≈2 líneas de 28sp = 74 dp). Verificar en el dispositivo: EN COLA con un ejercicio largo y después HECHA en la serie siguiente; el dato debe volver a su tamaño grande.

### M2. App: con «Saltar» el reloj de segmentos no cabe a 360 px (ni en el Pixel 7 con texto ≥ 125 %)
`RestTimer.vue:195,257-271`, con `MarcadorSesion.vue:237` como contexto.

Cálculo a 360 px y 100 %: la banda deja 328 px para `.lecturas`; menos SERIES (116) y el gap (8), la celda mide 204 (202 sin bordes). `.ajustes` ocupa 49 y `.saltar` 53 (min 3,25rem + borde), así que `.principal` se queda en 100, que son **80 px de contenido** tras su padding de 12 + 8. El `SegDisplay` «01:30» mide 2,88 em; a 30 px son **≈86 px**, más la inclinación. Desborda unos 6–8 px hacia la columna ±15: el grid tiene `minmax(0,1fr)` y `.principal` no recorta, así que los dígitos invaden el separador y quedan debajo de «+15/−15», que tienen fondo transparente.
- A 412 px (Pixel 7) y 100 % cabe (≈132 px de contenido).
- Con texto del sistema al 125 % (rem a 20 px), los anchos en rem crecen y las cifras siguen topadas a 30 px. Incluso a 412 px quedan ≈63 px de contenido para 86 px de reloj. El propio CSS (`RestTimer.vue:233`) dice que el reloj debe caber a 150 %+.
- El modo compacto (tarjetas sin scroll) **sí cabe**: el reloj mide 21,6 px × 2,88 ≈ 62 px dentro de 80. El botón de 44 px de alto no aumenta la fila (≈46 px), así que no rompe el «sin scroll».

**Arreglo** (cualquiera de estos):
- `.lectura { container-type: inline-size; }` y `@container (max-width: 15rem) { .saltar-texto { display: none } .saltar { min-width: 44px } }`, con 44 en px y no en rem.
- Fijar `.saltar { min-width: 44px }` en px y el texto a 0,65rem.
- Bajar `--rt-seg` en la banda cuando la celda es estrecha.

Comprobar en DevTools a 360 px con 100 % y 130 % de zoom de texto.

### M3. Layout normal a 330 dp: el cronómetro o «En pausa» no caben junto a los dos chips
`widget_entreno.xml:71-134`.

A 330 dp de ancho quedan 298 útiles; menos la columna de HECHA (92 + 12) quedan 194, y la fila de contenido mide 180. Los chips «+15 s» (≈56) y «Saltar» (≈62) más 4 dp de margen suman ≈122, y al cronómetro le quedan **≈58 dp**:
- «1:30» a 24sp mide unos 47 dp y cabe. «10:00» o más (descansos de hasta 15 min) mide ≈60 dp y **parte la línea**, porque el `Chronometer` no tiene `maxLines`; se ve una cifra cortada en la fila de 44 dp.
- En pausa, «Seguir» (≈64 dp) deja unos 50 dp a `w_pausa` y «En pausa · 1:23» se queda en «En p…», ilegible.
- A 380 dp todo cabe (cronómetro ≈108 dp).

**Arreglo**:
- `android:maxLines="1"` en `w_crono`, en los tres layouts; en el alto no es necesario pero es una protección barata.
- En el widget, un texto de pausa corto: «Pausa 1:23» o «‖ 1:23», con una constante nueva en `TextosWidget.descanso` en vez de `TextosDescanso`.
- Si el ancho conocido (`MIN_WIDTH`) es < 360 dp, ocultar el texto de «Saltar» o dejar solo el chip de acción.

## Menores

- **m1. Objetivo táctil del layout normal**: los chips miden 40 dp de alto (pintados 32 por el inset) y como mínimo 48 dp de ancho, separados 4 dp (`widget_entreno.xml:108,123-124`). Cumple el mínimo de 40 pero queda por debajo de 48. En el alto miden 48 × ≥56, bien. Si sobra ancho, subir `marginStart` a 6–8 dp para evitar toques cruzados entre +15 s y Saltar.
- **m2. «Sin entreno en curso» y «Entreno completado» a 40sp en 2 líneas** (≈106 dp): en el layout alto quedan muy gritones y entre 150 y 177 dp cortan `w_detalle`. Con la caja con weight de C1 se ajustan solos.
- **m3. Layout normal entre 130 y 149 dp** con descanso y detalle: la columna necesita ≈146 dp y recorta unos pocos dp arriba y abajo (`gravity=center_vertical`). Venía de antes y es casi imperceptible. Si `ALTO_ALTO_DP` pasa a 200, entre 150 y 199 cabe de sobra.
- **m4. Nombres confusos**: `alto` es un `Int` (dp) en `actualizar` y un `Boolean` en `construir(..., alto: Boolean)` (`WidgetEntreno.kt:67,120`); `alto3` para el layout alto. Renombrar a `altoDp` y `layoutAlto`.
- **m5. Tamaño de HECHA en el layout alto**: `setTextViewTextSize` 20/16sp está fijado en el código (`WidgetEntreno.kt:136`). Si se adopta C1 (HECHA de 52 dp), bajarlo a 18/15sp.
- **m6. Texto fijo «Saltar» en el XML** (lint HardcodedText): se sobrescribe en tiempo de ejecución y no tiene impacto. El `w_saltar_descanso` del compacto no tiene estilo, pero siempre está GONE, así que no importa.
- **m7. Vista previa**: `widget_entreno_preview.xml` solo muestra la variante 4x2. No hace falta cambiarlo; se anota por si el selector de widgets se ve distinto del 4x3 real.
- **m8. Documentación**: `docs/APK-pruebas-P6.md` 10g describe el layout alto con 40sp, 34sp y HECHA de 60 dp desde 150 dp. Hay que actualizarlo si se aplica C1.

## Estados revisados (layout alto, tras C1)

| Estado | Qué se ve | Comentario |
|---|---|---|
| Serie + descanso corriendo | kicker, dato, [detalle si ≥ 250 dp], panel, HECHA | hoy HECHA se corta (C1) |
| Serie + pausa | panel con «En pausa · m:ss» + Seguir + Saltar | en el alto cabe (≈125 dp para el texto a 330 dp) |
| Sin entreno | «MyPR», «Sin entreno en curso», «Toca para abrir MyPR»; sin panel ni HECHA | m2 |
| Descanso manual sin serie | «Descanso» + panel, sin HECHA | bien |
| Completado | título y texto, sin HECHA | m2 |
| Ocultar pesos | kicker GONE, título «Serie 24/25», detalle GONE | bien |
| MARCANDO… | kicker «Marcando…», botón inactivo 16sp, toque → abre la app | bien |
| EN COLA | kicker «Hecha», título = **nombre del ejercicio**, estado de 2 líneas | dispara el trinquete de M1 |
