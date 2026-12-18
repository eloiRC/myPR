# Revisión del cambio a la paleta D «pizarra y lima»

Fecha: 2026-12-18 · Alcance: cambios sin confirmar en `main` (style.css, SegDisplay.vue, SerieItem.vue, chartTheme.ts, index.html, vite.config.ts, capacitor.config.ts, native/index.ts, android res, script de iconos, User.vue, DESIGN.md, PRODUCT.md). Referencia: `docs/research/maqueta-paleta-entreno.png`.

## Veredicto: **GO-CON-CAMBIOS**

No hay nada bloqueante. La migración está limpia: no quedan colores de la paleta C en `src/`, `index.html`, el manifiesto PWA, `capacitor.config.ts` ni `android/res`. Todos los colores pasan por tokens, salvo los literales documentados de `chartTheme.ts`, que coinciden con los tokens. El toast de error ya usa `--on-red` y `Style.Dark` está bien. Antes de dar el tema por cerrado conviene arreglar el hallazgo de severidad alta (1) y los de severidad media (2 a 5).

Verificación:
- `yarn vue-tsc -b`: OK.
- `yarn test`: 18 ficheros y 145 tests superados.
- `yarn build`: OK, PWA generada.
- Pantallas vistas a 375×812 con un API simulado en local y un token falso: entreno en tarjetas y en lista, hoja «Nueva serie», detalle de ejercicio con gráficas, lista de entrenos con gráfica, perfil y login.

## Contrastes calculados (WCAG 2.x, sRGB)

| Par | Ratio | Estado |
|---|---|---|
| n8 sobre n0 / n1 / n3 | 17,29 / 15,81 / 12,16 | OK |
| n7 sobre n0 / n1 / n3 | 9,33 / 8,53 / 6,56 | OK |
| n6 sobre n0 / n1 / n2 / n3 | 6,55 / 5,99 / 6,29 / 4,61 | OK |
| n5 (borde de control) sobre n0 / n1 | 4,28 / 3,92 | OK (≥3) |
| lima sobre n0 / n1 / n3 | 14,70 / 13,45 / 10,34 | OK |
| coral sobre n0 / n1 / n3 | 7,48 / 6,84 / 5,26 | OK |
| n0 sobre lima / lima hover / coral | 14,70 / 11,89 / 7,48 | OK |
| lima sobre lima-dim (12 % sobre n1) | 9,99 | OK |
| coral sobre coral-dim (12 % sobre n1) | 5,68 | OK |
| n6 sobre lima-dim (sobre n1) | **4,45** | Falla por poco (fila destino al arrastrar) |
| n8 sobre coral-dim (sobre n1) | 13,14 | OK |
| Botón primario deshabilitado (opacidad 0,55, sobre n1): texto / fondo | 5,16 | OK |
| Botón enviar deshabilitado: n6 sobre n3 | 4,61 | OK |
| Placeholder por defecto del UA `#757575` sobre n0 / n1 | **4,13 / 3,78** | Falla |
| Segmento apagado `seg-off` sobre n1 / n0 | 1,17 / 1,28 | Decorativo, intencionado |
| n3 (borde, celda pendiente) sobre n1 | 1,30 | Ya era así en la paleta C |
| n2 (hover) frente a n1 | 1,05 | Hover casi invisible |
| **lima frente a blanco de jueces** (en curso frente a hecha) | **1,18** | En la paleta C era 2,54 |
| Contorno de foco lima sobre relleno n8 | **1,18** | Foco invisible |

Las cifras de DESIGN.md («The Contrast Rule») son correctas.

## Hallazgos

### 1. «En curso» y «hecha» casi solo se distinguen por el tono, y DESIGN.md dice lo contrario — **alta**
- Evidencia: lima `#C8F23A` frente a blanco de jueces `#F2F4F8` da 1,18:1 de luminancia; en la paleta C, violeta frente a tinta daba 2,54:1. Dónde se nota:
  - las celdas de la tira, de 6 px de alto, con solo el color como diferencia (`mypr-fr/src/components/entreno/MarcadorSesion.vue:268-269`);
  - la luz de cada serie (`mypr-fr/src/components/SerieItem.vue:303-304`);
  - el tono de las cifras en tarjetas (`mypr-fr/src/components/entreno/ModoTarjetas.vue:112,118`).
- Con reflejos en el gimnasio, en escala de grises o con deuteranopía, ambos estados se ven como «claro brillante».
- `DESIGN.md:182` afirma que hecha y PR se distinguen por texto, con una «etiqueta "hecha"», y nunca solo por tono. Esa etiqueta no existe en la vista lista ni en la tira; la maqueta sí la dibuja.
- Arreglo:
  - Dar forma propia a la luz hecha: un aro lleno con un `Check` de Lucide en `--n0` dentro, o un relleno n7 con check.
  - En la tira, dibujar la celda hecha a 6 px y la actual a 10 px, o la actual con un aro.
  - Añadir el rótulo «HECHA» en `n6` en `.fila-meta` cuando `completada`, como en la maqueta.
  - Si no se hace nada de esto, corregir `DESIGN.md:182`.

### 2. El foco de teclado es invisible en el botón activo del control segmentado — **media**
- Evidencia:
  - `mypr-fr/src/components/ControlMedida.vue:87-88`: el activo es `background: var(--n8)` con `outline: 2px solid var(--led-amber); outline-offset: -3px`. Lima sobre n8 da 1,18:1.
  - Pasa lo mismo en `mypr-fr/src/styles/detalle-entreno.css:104-110`, el conmutador LISTA/TARJETAS, que hereda el contorno lima global.
  - Además, ese relleno blanco es ahora el bloque más brillante de la pantalla (se ve en la captura del entreno). Compite con la señal de «hecha» y rompe la *One Meaning Rule*: en la paleta C era un relleno discreto de tinta oscura.
- Arreglo: pasar el activo a lo que ya usa `.switch-btn` en Entrenos, o a `.segment-btn.active` de `style.css:497`. Es decir, `background: var(--n3); color: var(--n8); box-shadow: inset 0 0 0 1px var(--n5)`, o lima con `--on-amber`. Para el foco, usar `outline-color: var(--n0)` con desplazamiento negativo, o un desplazamiento positivo de 2 px.

### 3. El WebView no tiene color de fondo propio — **media**
- Evidencia: `mypr-fr/capacitor.config.ts:8-11` no define `android.backgroundColor` (sí existe en `@capacitor/cli/dist/declarations.d.ts:128-135`). El tema nativo es oscuro (`styles.xml:16`, `windowBackground` = `#0E1014`), pero el WebView pinta blanco por defecto. Puede verse un destello blanco si el WebView se recarga, si el sistema mata y restaura la actividad, al redimensionar con el teclado o si el splash se oculta por el *timeout* de 3 s (`native/index.ts:98`) antes de que pinte la web.
- Arreglo: `android: { allowMixedContent: false, backgroundColor: '#0E1014' }`, o `backgroundColor` global.

### 4. `android/app/src/main/assets/capacitor.config.json` sigue con la paleta C — **media (proceso)**
- Evidencia: ese fichero es generado y no está en git. Aún tiene `SplashScreen.backgroundColor: "#F6F2EA"` y `SystemBars.style: "LIGHT"`. Un APK compilado desde Android Studio sin sincronizar tendría el splash del plugin claro e iconos oscuros sobre la barra oscura, que no se ven hasta que el JS llama a `setStyle`.
- Arreglo: ejecutar siempre `yarn cap:sync` antes de compilar el APK (ya incluye `build:apk` y `cap sync android`). Conviene anotarlo en `DEPLOY.md` o en el plan del APK.

### 5. Placeholder fuera de la escala y con poco contraste — **media**
- Evidencia: el login y casi todos los campos usan el placeholder del UA. Su valor calculado es `rgb(117,117,117)`, un gris que no está en n0..n8, con 4,13:1 sobre n0 y 3,78:1 sobre n1. Solo `chatbot.css:240` y `Ejercicios.vue:496` lo fijan a n6.
- Arreglo: en `style.css`, añadir `::placeholder { color: var(--n6); opacity: 1; }` (6,55:1 sobre n0).

### 6. DESIGN.md tiene valores desfasados — **baja**
- `DESIGN.md:246`: `--well-shadow` sigue en `rgba(36, 27, 47, 0.18)`; el valor real es `rgba(0,0,0,0.55)`.
- `DESIGN.md:298`: `--scrim` sigue en `rgba(36, 27, 47, 0.45)` («tinta translúcida»); el valor real es `rgba(0,0,0,0.65)`.
- `DESIGN.md:310`: dice «segmentos apagados al 7 %»; ahora `seg-off` es un color fijo, `#232733`.
- `DESIGN.md:280`: dice que los campos tienen «borde `n4`»; el código usa `--border-control` = n5. Esto ya venía de antes.
- `DESIGN.md:301`: dice que la barra del descanso es coral; el código la pinta en n7 (`RestTimer.vue:257`). También venía de antes.
- Arreglo: actualizar el texto.

### 7. Los hover a n2 apenas se ven — **baja**
- Evidencia: n2 frente a n1 da 1,05:1. Lo usan `.list-card:hover` (`style.css:213-216`), `.btn-secondary:hover`, `.fe:hover`, `.fila:hover`, `.icono:hover` y otros. En un tema oscuro, n2 queda por debajo de la tarjeta.
- Arreglo: usar n3 como fondo del hover, o subir n2 a algo como `#1D2129`. Esto último afecta también a los alojamientos hundidos, así que hay que decidirlo.

### 8. Texto n6 sobre lima tenue en la fila destino del arrastre — **baja**
- Evidencia: `SerieItem.vue:236` pone `.serie-drop-target` sobre `--led-amber-dim`. El número de fila y las unidades en n6 quedan a 4,45:1. Es un estado transitorio.
- Arreglo: `.serie-drop-target .fila-num, .serie-drop-target .uds { color: var(--n7); }`.

### 9. `.fila--hecha .fila-num` ya no hace nada — **baja**
- Evidencia: `SerieItem.vue:307` lo pone en n6, que ya es el color base de `.fila-num` (`:260`). La fila hecha pierde ese atenuado; solo se atenúan kg y reps (n8 → n7, 1,85:1).
- Arreglo: quitar la regla. Para que la fila hecha se distinga, usar las señales de forma del hallazgo 1.

### 10. El tooltip de las gráficas se funde con el panel — **baja**
- Evidencia: `chartTheme.ts:46-47`: fondo n1, el mismo que `.chart-panel`, con borde n4 (1,70:1).
- Arreglo: tooltip con `backgroundColor` n3 (`#2A2F3B`) y borde n5. La rejilla en n3 (1,30:1) es aceptable porque es decorativa; los ejes en n6 dan 5,99:1.

### 11. La hoja inferior apenas se separa del fondo atenuado — **baja**
- Evidencia: la hoja n1 frente a n1 tapado con `--scrim` da 1,14:1. La separación descansa en el borde n3 y en el asa (en la captura de «Nueva serie» funciona, pero sin margen).
- Arreglo: borde superior de la hoja en n4, o `box-shadow: 0 -1px 0 var(--n4)`.

### 12. Tokens sin uso o fuera de la escala — **baja**
- Evidencia: `--pr-strong: #FFFFFF`, `--accent-primary-dark: #9FC21F`, `--success` y `--warning` (`style.css:52-60`) no se usan en ningún sitio. `#FFFFFF` incumple la *Nine Steps Rule*. El comentario de `SegDisplay.vue:13` («sobre fondos claros») ha quedado viejo.
- Arreglo: quitarlos, o igualar `--pr-strong` a n8, y actualizar el comentario.

### 13. Checkbox y otros controles nativos sin `accent-color` — **baja**
- Evidencia: no hay ningún `accent-color` en el proyecto. Hoy no se nota: el checkbox de `NuevoEjercicioSheet.vue:81` está oculto y `color-scheme: dark` resuelve selects, spinners y la barra de desplazamiento. Pero cualquier control nativo nuevo saldrá azul.
- Arreglo: añadir `accent-color: var(--led-amber);` en `:root`.

### 14. Splash de Android 12+: la ficha del icono desaparece — **baja (cosmético)**
- Evidencia: la ficha `#15161F` sobre el fondo `#0E1014` da 1,06:1. Solo se ve el logo, sin su cuadrado.
- Arreglo: aceptarlo, o regenerar `splash_icon` con borde n4. El icono adaptativo y el monocromo no se ven afectados.

### 15. User.vue oculta la descarga del historial en el APK — **baja (alcance)**
- Evidencia: `User.vue:114` (`v-if="!esNativo"`). Es razonable, porque en el WebView de Capacitor la descarga de un blob con `<a download>` no funciona. Pero los usuarios del APK se quedan sin exportar y nada lo indica. Además, el cambio no es de paleta y va mezclado en el mismo diff.
- Arreglo: hacerlo en un commit aparte. Más adelante, exportar con `@capacitor/filesystem` y Share.

## Comprobado sin incidencias
- **Grosor del segmento (T=14):** en la caja 60×100, los polígonos van de x 3 a 57 y de y 3 a 97, dentro de la caja. Entre segmentos vecinos queda un hueco perpendicular de unos 2,8 unidades y los segmentos no se solapan. El hueco interior del «0» mide 26×26.
  - El punto mide 14×14 en la celda de 16 (y 81 a 95, alineado con el segmento d, que va de 83 a 97).
  - Los dos puntos son simétricos respecto a y=50.
  - El ancho de las celdas no cambia (0,6 em y 0,16 em), así que el ajuste `--ancho-em` de ModoTarjetas sigue valiendo.
  - Se ve bien en todos los usos: de 1,4 rem (`fila-pr-seg`) a 9 rem (`seg-enorme`).
- **Barras del sistema:** `Style.Dark` significa texto claro sobre fondo oscuro (`@capacitor/status-bar/dist/esm/definitions.d.ts:46-52`). `SystemBarsStyle.Dark` igual (`@capacitor/core/types/core-plugins.d.ts:242-248`).
- **`index.html`:** `<meta name="color-scheme" content="dark">` hace que el lienzo se pinte oscuro antes de cargar el CSS. `theme-color` y el manifiesto PWA están en `#0E1014`.
- **Android:** `windowBackground` y `windowSplashScreenBackground` están en `#0E1014`. No hay recursos `values-night` que lo contradigan.
- **Toasts:** el de error es n0 sobre coral (7,48:1); el de éxito y el de aviso, n0 sobre lima. El toast de PR es n2 con borde blanco. El de deshacer es n3 con la acción en lima (10,34:1).
- **Interruptor, selección y autorrelleno:** el pulsador n0 sobre la pista lima se ve; `::selection` es lima con texto n0; el autorrelleno usa n0 y n8.
- **Barra del descanso:** n7 sobre n2 (8,96:1); en pausa, n5 (4,11:1).
- **Chat:** cifras revisadas sobre el CSS: burbuja del usuario n8 sobre n3, errores en coral tenue, botón de enviar deshabilitado n6 sobre n3 (4,61:1).
- **Colores forzados:** la regla de opacidad de los segmentos apagados sigue igual.
- **Maqueta:** la implementación difiere a propósito en dos cosas. Los datos y la insignia PR van en blanco de jueces y no en lima (*One Meaning Rule*), y no existe la etiqueta «hecha» (ver hallazgo 1).

## Fuera de alcance (aviso)
`database.sql` (raíz del repo) lleva contraseñas de usuarios reales en el control de versiones. Conviene sacarlo del repositorio y cambiar esas credenciales.
