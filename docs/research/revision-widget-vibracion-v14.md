# Revisión v14: aviso de fin con peso, rediseño del widget y slider de vibración

Fecha: 2026-12-18. Revisión **solo lectura** de los cambios sin commitear (`git diff` contra `0e7bcd7`, versionCode 13 → 14).
No se ha tocado código ni el árbol de trabajo (sin `git stash`).

Evidencias usadas:
- `app/build/reports/lint-results-debug.txt` generado a las 23:17, **posterior** a la última edición de fuentes (23:16): 5 errores, 68 avisos.
- `app/build/test-results/testDebugUnitTest` a las 23:18: PatronesHapticoTest 18/18, TextosWidgetTest 23/23, TextosDescansoTest 9/9, EfectosSistemaAndroidTest 4/4, sin fallos.
- `yarn vitest run src/__tests__/haptico.test.ts`: 26/26 en verde (ejecutado en esta revisión).
- No se ha lanzado Gradle para no pisar builds del otro agente (los informes ya estaban al día).

## Veredicto: **GO-CON-CAMBIOS**

No hay nada crítico: el widget no puede quedarse en «Problema al cargar el widget» por el XML nuevo, los ids coinciden y la lógica háptica es correcta. Antes de instalar conviene arreglar **M1** (el texto grande probablemente sale pequeño) y **M3** (el botón «MARCANDO…» queda cortado), que son de una línea. M2, M4 y M5 son recomendables.

---

## Críticos

Ninguno.

## Medios

### M1. Autoajuste con `wrap_content` y sin `textSize` base: el texto «GRANDE» probablemente sale al mínimo
`mypr-fr/android/app/src/main/res/layout/widget_entreno.xml:36-49` y `widget_entreno_compacto.xml:32-45`.
`w_titulo` usa `autoSizeTextType="uniform"` con `layout_height="wrap_content"` y se ha quitado `android:textSize`. TextView mide el alto con el tamaño inicial (el del tema, unos 14sp) y después busca el tamaño más grande que cabe en **ese** alto. Por eso suele acabar en `autoSizeMinTextSize`: 16sp en el normal y **12sp en el compacto** (antes eran 18sp y 14sp fijos). La documentación de Android desaconseja `wrap_content` con autoajuste. RemoteViews no lo rechaza (no rompe el inflado), pero el objetivo del rediseño (dato de 26-28sp, como en `docs/APK-pruebas-P6.md` §9.x) no se cumpliría.
**Arreglo** (una de estas):
- Añadir el tamaño inicial igual al máximo: `android:textSize="28sp"` (normal) y `android:textSize="22sp"` (compacto) junto a los `autoSize*`. Así se mide al máximo y solo encoge si no cabe.
- O quitar el autoajuste y dejar un tamaño fijo con `ellipsize`, como la vista previa (26sp / 20sp).
Comprobar en el Pixel 7 con «64 kg × 58 m», con un nombre de ejercicio largo (estado sin serie) y con la fuente grande del sistema.

### M2. `esBajo` usa `OPTION_APPWIDGET_MIN_HEIGHT`: en vertical casi siempre da «bajo» y el ejercicio se oculta durante todo el descanso
`mypr-fr/android/app/src/main/java/com/eloirebollo/mypr/WidgetEntreno.kt:62` y `TextosWidget.kt:74-77`.
En los teléfonos, `MIN_HEIGHT` es el alto en **horizontal** (el más pequeño); en vertical el alto real es `MAX_HEIGHT`. En un 4x2 del Pixel 7, `MIN_HEIGHT` ronda o baja de 110-120dp, por debajo de `ALTO_HOLGADO_DP = 130`. Resultado: con la cuenta atrás en marcha `w_detalle` (el nombre del ejercicio) desaparece aunque sobre sitio, y en el widget solo se ve «64 kg × 58 m» y el cronómetro.
**Arreglo:** calcular el alto según la orientación, por ejemplo
`val alto = if (app.resources.configuration.orientation == ORIENTATION_PORTRAIT) o.getInt(OPTION_APPWIDGET_MAX_HEIGHT, 0) else o.getInt(OPTION_APPWIDGET_MIN_HEIGHT, 0)`,
y pasar `alto` a `esBajo`. En API 31+ también se puede usar `OPTION_APPWIDGET_SIZES`. Conviene registrar una vez los cuatro valores (`Log.i`) en el Pixel 7 para fijar el umbral con datos reales. `esCompacto` tiene el mismo sesgo, pero ya existía.

### M3. «MARCANDO…» no cabe en el botón de 88dp y se corta sin puntos suspensivos
`widget_entreno.xml:132-146` (`w_hecha_texto`: 88dp de ancho, `maxLines="1"`, sin `ellipsize`, 14sp en negrita con `letterSpacing="0.06"`).
`TextosWidget.BOTON_MARCANDO = "MARCANDO…"` mide unos 90dp o más con esa fuente, y más aún con la fuente grande del sistema. Antes el texto podía pasar a dos líneas en 104dp; ahora `maxLines=1` lo corta («MARCAND»). «EN COLA» y «HECHA» sí caben. En el compacto (ancho completo) no pasa.
**Arreglo:** en `WidgetEntreno.construir` (línea 119), después de `setTextViewText`:
`rv.setTextViewTextSize(R.id.w_hecha_texto, TypedValue.COMPLEX_UNIT_SP, if (boton.length > 7) 11f else 14f)`
(`setTextViewTextSize` está en RemoteViews desde API 16). Además, añadir `android:ellipsize="end"` y unos 4dp de `paddingHorizontal` al `LinearLayout`, como red de seguridad.

### M4. El aviso de fin ahora muestra siempre ejercicio y pesos en la pantalla de bloqueo e ignora «Ocultar pesos»
`DescansoNotificaciones.kt:242` (`VISIBILITY_PUBLIC`, sin `publicVersion`) y el canal de fin (`:75`, `lockscreenVisibility = PUBLIC`).
La notificación en curso usa `PRIVATE` y `publicVersion` a propósito (comentario en `:134`), y el widget tiene el ajuste «Ocultar pesos» (`WidgetAjustes`). El aviso de fin, en cambio, ahora pone «Descanso terminado · Peso muerto / 64 kg × 58 m · serie 24/25» en la pantalla de bloqueo. Ya había fuga en parte (el texto libre `siguiente` de JS podía llevar pesos), pero ahora pasa siempre que se conoce la próxima serie.
**Arreglo (decisión de producto):** o bien `setVisibility(PRIVATE)` más `setPublicVersion(...)` con «Descanso terminado / ¡A por la siguiente serie!», o bien, si `WidgetAjustes.ocultarPesos(ctx)`, llamar a `vistaFin(null, null, null)` (o pasar solo el contador). Si se decide que verlo bloqueado es justo lo que se quiere, dejarlo escrito en `APK-pruebas-P6.md`.

### M5. Si la próxima serie ya está marcada (orden HECHA pendiente), el aviso de fin la anuncia como siguiente
`DescansoControl.kt:279`.
Caso real: está corriendo el descanso de la serie N-1 y la próxima es la N. Con la app muerta, el usuario pulsa HECHA en el widget o en la notificación para la N, y queda «En cola» (`OrdenesHecha`; `proxima` no avanza hasta que JS confirme). Al acabar el descanso, el aviso dice «Descanso terminado · … serie N», que ya está hecha.
**Arreglo:**
```kotlin
val proxima = DescansoAlmacen.proxima(ctx)
    ?.takeIf { TextosWidget.proximaVigente(DescansoAlmacen.proximaTs(ctx), ahora) }
    ?.takeIf { OrdenesHecha.estado(DescansoAlmacen.ordenes(ctx, ahora), it.serieId, ahora) == EstadoOrden.NINGUNA }
```
(Con esto se vuelve al texto libre de JS.) Y añadir un test de `vistaFin` o de la decisión con una orden pendiente.

## Menores

- **m1. Errores de lint de `HapticoMotor.kt`: ya existían, no son de este cambio.** El informe marca `:59` (WrongConstant), `:90`, `:91`, `:92` (API 30) y `:98` (API 29). Comparado con `git show HEAD:…/HapticoMotor.kt`, esas líneas son idénticas; el diff solo toca `:73-74` (comentario y `efectoSistema(..., intensidad)`) y `:87` (`viaPara(..., intensidad)`). En ejecución están protegidas: `COMPOSICION` solo con `sdk >= 30` y `primitivasSoportadas` (que comprueba `R`); `PREDEFINIDO` solo con `sdk >= 29`. El nuevo camino de `MAXIMA` (`ONDA_AMPLITUD`, `createWaveform` con amplitudes) es API 26. Para dejar `lintDebug` en verde: sacar la composición a una función `@RequiresApi(30)`, la de predefinido a `@RequiresApi(29)`, y añadir `@SuppressLint("WrongConstant")` en `primitivasSoportadas` (o anotar `primitiva()` con el IntDef). No bloquea: `assembleDebug` no ejecuta lint.
- **m2. Lint de recursos del widget: sin errores.** Avisos nuevos: `colors.xml:4` `widget_fondo` sin uso (lo sustituye el degradado; borrarlo o usarlo como `centerColor`); `widget_entreno_compacto.xml:29` SmallSp 10sp en el kicker (subir a 11sp); `DisableBaselineAlignment` en `widget_entreno.xml:4` y en la vista previa (`android:baselineAligned="false"`); `HardcodedText` («+15 s», «HECHA», textos de la vista previa), como antes.
- **m3. Comentario falso en `res/drawable/ic_widget_check.xml:2`:** dice que «se tiñe desde WidgetEntreno con setColorFilter», pero no se tiñe: en estado inactivo se oculta (`WidgetEntreno.kt:120`). Corregir el comentario.
- **m4. Transitorio tras instalar encima de v13.** Al añadir `w_hecha_icono` y `w_hecha_texto` se desplazan los ids que van después en orden alfabético (`w_kicker`, `w_pausa`, `w_raiz`, `w_titulo`), y `w_hecha` pasa de TextView a LinearLayout. Si el lanzador vuelve a aplicar el RemoteViews de v13 guardado antes de que llegue el `APPWIDGET_UPDATE` posterior a la actualización, puede verse «Problema al cargar el widget» un instante; el `onUpdate` lo repinta entero. Añadir a la prueba: «tras instalar, el widget se recupera solo en segundos; si no, abrir la app o quitarlo y volver a ponerlo».
- **m5. En «En cola» el texto grande salta del peso al nombre del ejercicio.** `TextosWidget.kt:161` pasa `detalle = null` y `principal()` cae a `titulo`. Si se quiere estabilidad visual, en `EN_COLA` mantener el detalle (`serie.texto`, o null si `ocultarPesos`) y dejar `estado = COLA` debajo.
- **m6. `vistaFin` con `proxima.ejercicio` en blanco** da «Descanso terminado · » (`TextosDescanso.kt:31`). Usar `proxima.ejercicio.takeIf { it.isNotBlank() }` como en la rama sin próxima.
- **m7. Web: «Fuerte» cambia de comportamiento.** Con el nuevo tope `PULSO_MAX_MS = 120` en `patronWeb` (`haptico.ts:45-48`), en el navegador «Fuerte» ya no alarga `finDescanso` (antes 600/600/1050 ms; ahora 400/400/700) y recorta a 120 ms los pulsos que pasaban de ahí al multiplicar. Es intencional según el test, pero es un cambio respecto a v13 (solo web). En la web, «Muy fuerte» y «Máxima» tampoco cambian el fin del descanso.
- **m8. Pixel 7: «Muy fuerte» puede notarse casi igual que «Fuerte».** Con `COMPOSICION` (la vía del Pixel) solo sube el factor de las primitivas flojas, sin alargue; p. ej. HECHA pasa de 0.5/1/0.9/0.6 a 0.675/1/1/0.81, y en ERROR (THUD 1/1) solo cambia que se deja el efecto del sistema. Validarlo en el dispositivo; si no se distingue, usar también `ONDA_AMPLITUD` en `MUY_FUERTE` o subir su factor.

## Verificado sin problemas

**1) Aviso de fin**
- `vistaFin` da prioridad a la próxima serie (ejercicio + `detalle()` con contador) y, si no la hay, vuelve exactamente al texto anterior (los tests lo cubren).
- `DescansoControl.fin` lee `proxima` **antes** de `limpiar()` y respeta la vigencia de 3 h (`proximaVigente`; un `ts <= 0` heredado se acepta, como en el resto).
- `mostrarFin` mantiene el mismo título en `contentTitle` y el `BigTextStyle`, y la misma lógica de canal mudo.

**2) Widget**
- Todas las vistas son `@RemoteView` (LinearLayout, TextView, ImageView, Chronometer).
- Atributos válidos en minSdk 26: `autoSize*` (API 26), `fontFeatureSettings` y `letterSpacing` (21), `textAllCaps`. Drawables: `<inset>`, `<gradient>` lineal y el vector en `ImageView@src` (sin AppCompat, nativo desde 21). Colores con alfa (`#26FF7A6B`). Lint no marca ningún error en estos recursos. El XML no puede provocar un fallo de inflado.
- Ids: los 12 que usa `WidgetEntreno` (`w_raiz`, `w_kicker`, `w_titulo`, `w_detalle`, `w_estado`, `w_fila_descanso`, `w_crono`, `w_pausa`, `w_accion_descanso`, `w_hecha`, `w_hecha_icono`, `w_hecha_texto`) existen en **los dos** layouts.
- No queda ningún `setTextViewText`/`setTextColor` sobre `w_hecha`: pasaron a `w_hecha_texto`, que habría dado ActionException en un LinearLayout.
- `setOnClickPendingIntent`, `setContentDescription` y `setBackgroundResource` (método remotable de View) siguen en el contenedor `w_hecha`. Los hijos no son clicables y la `ImageView` lleva `importantForAccessibility="no"`, así que TalkBack lee un único elemento con la descripción del botón.
- Estado inactivo: fondo `widget_boton_inactivo`, sin check, texto suave y el toque abre la app.
- «Ocultar pesos»: `detalle = null`, así que el texto grande es «Serie 24/25» / «Próxima serie», sin pesos.
- Compacto: `esBajo` = true, por lo que con descanso se oculta la línea secundaria; el chip `w_accion_descanso` queda GONE.
- La actualización parcial repinta `w_detalle` y la fila del descanso con los mismos ids.

**3) Vibración**
- Claves nuevas `muyfuerte`/`maxima` iguales en JS (`INTENSIDADES`) y en Kotlin (`Intensidad.clave`).
- Las claves antiguas siguen siendo válidas. Una clave desconocida cae a `normal` en los dos lados (JS estricto con mayúsculas; Kotlin con `trim().lowercase()`). `HapticoPlugin.configurar` usa `Intensidad.desde`, sin lista blanca aparte.
- Quitar `/ FUERTE.factor` no cambia nada (valía 1).
- Topes: escala `coerceIn(0.1, 1)`, amplitud `coerceIn(12, 255)`. Alargue `maxOf(t, minOf(t*alargue, 120))`: no acorta, no toca pausas ni alarmas. TICK en `MAXIMA` = 12 ms a 126.
- `efectoSistema` devuelve null con `propio`, así que va por el vibrador con `debeVibrar` (sigue respetando «Vibración al tocar»).
- `viaPara(MAXIMA)` usa `ONDA_AMPLITUD` solo si hay control de amplitud; la alarma no cambia.
- Orden de llamadas: `configurar` y `reproducir` van por el mismo plugin de Capacitor, en serie, así que el «hecha» al soltar suena ya con el nivel nuevo.
- Slider accesible: `input type=range` nativo, etiquetado por el `h2`, con `aria-valuetext` («Muy fuerte»), `aria-describedby`, zona de toque ≥ 44px, `touch-action: pan-y`, foco visible en el pulgar y la etiqueta visible `aria-hidden` (no se lee dos veces). El índice se acota en `alMover` (`Number.isFinite` y `min`/`max`).
- versionCode 14 en `variables.gradle`.

## Orden sugerido
1. M1 y M3 (XML + una línea en `construir`), recompilar y mirar el widget en el Pixel 7 (4x2, 2x2, fuente grande).
2. M2 con un `Log.i` de los tamaños para calibrar `ALTO_HOLGADO_DP`.
3. M5 (+ test) y decidir M4.
4. Menores cuando convenga (m1 para tener `lintDebug` en verde).
