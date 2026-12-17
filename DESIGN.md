---
name: MyPR
description: Registro de entrenos de fuerza con entrenador IA, leído como el marcador de un rack de competición sobre papel claro: violeta sobre blanco roto.
colors:
  n0: "#F6F2EA"
  n1: "#FBF9F4"
  n2: "#EFE9DD"
  n3: "#E2DACB"
  n4: "#CFC6B6"
  n5: "#8C8296"
  n6: "#6B6078"
  n7: "#463C54"
  n8: "#241B2F"
  led-amber: "#7A40B5"
  led-amber-hover: "#6A33A3"
  led-amber-dim: "rgba(122, 64, 181, 0.10)"
  on-amber: "#FFFFFF"
  led-red: "#B3342A"
  led-red-dim: "rgba(179, 52, 42, 0.10)"
  judge-white: "#241B2F"
typography:
  display:
    fontFamily: "'Barlow Condensed', 'Arial Narrow', system-ui, sans-serif"
    fontSize: "clamp(1.6rem, 6vw, 2.1rem)"
    fontWeight: 700
    lineHeight: 1.05
    letterSpacing: "0.02em"
  headline:
    fontFamily: "'Barlow Condensed', 'Arial Narrow', system-ui, sans-serif"
    fontSize: "clamp(1.6rem, 7vw, 2.2rem)"
    fontWeight: 700
    lineHeight: 1.05
    letterSpacing: "0.03em"
  title:
    fontFamily: "'Barlow Condensed', 'Arial Narrow', system-ui, sans-serif"
    fontSize: "1.2rem"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "0.02em"
  body:
    fontFamily: "'Barlow', system-ui, -apple-system, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  figure:
    fontFamily: "'Barlow', system-ui, -apple-system, sans-serif"
    fontSize: "1.45rem"
    fontWeight: 600
    lineHeight: 1.1
    fontFeature: "tnum"
  label:
    fontFamily: "'Barlow Condensed', 'Arial Narrow', system-ui, sans-serif"
    fontSize: "0.8rem"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0.14em"
  button:
    fontFamily: "'Barlow Condensed', 'Arial Narrow', system-ui, sans-serif"
    fontSize: "0.95rem"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "0.06em"
rounded:
  sm: "3px"
  md: "4px"
  lg: "6px"
spacing:
  page-x: "1rem"
  footer: "1.5rem"
  touch-min: "44px"
  bottom-nav: "3.75rem"
  max-content: "44rem"
components:
  button-primary:
    backgroundColor: "{colors.led-amber}"
    textColor: "{colors.on-amber}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    padding: "0.6rem 1.1rem"
    height: "44px"
  button-primary-hover:
    backgroundColor: "{colors.led-amber-hover}"
  button-secondary:
    backgroundColor: "{colors.n1}"
    textColor: "{colors.n8}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    padding: "0.6rem 1.1rem"
    height: "44px"
  button-secondary-hover:
    backgroundColor: "{colors.n2}"
  button-danger:
    backgroundColor: "{colors.led-red-dim}"
    textColor: "{colors.led-red}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    padding: "0.6rem 1.1rem"
    height: "44px"
  button-quiet-danger:
    backgroundColor: "transparent"
    textColor: "{colors.led-red}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
  input:
    backgroundColor: "{colors.n0}"
    textColor: "{colors.n8}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "0.75rem 1rem"
  panel:
    backgroundColor: "{colors.n1}"
    textColor: "{colors.n8}"
    rounded: "{rounded.lg}"
    padding: "1rem"
  readout:
    backgroundColor: "{colors.n0}"
    textColor: "{colors.led-amber}"
    rounded: "{rounded.md}"
    padding: "0.45rem 0.75rem 0.55rem"
  chip:
    backgroundColor: "transparent"
    textColor: "{colors.n7}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "0 0.5rem"
  chip-filter-active:
    backgroundColor: "{colors.led-amber}"
    textColor: "{colors.on-amber}"
    rounded: "{rounded.sm}"
  pr-tag:
    backgroundColor: "transparent"
    textColor: "{colors.judge-white}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "0 0.4rem"
  nav-item:
    backgroundColor: "{colors.n0}"
    textColor: "{colors.n6}"
    height: "3.75rem"
  nav-item-active:
    textColor: "{colors.led-amber}"
  bottom-sheet:
    backgroundColor: "{colors.n1}"
    textColor: "{colors.n8}"
    rounded: "{rounded.md}"
    padding: "1rem"
---

# Design System: MyPR

## Overview

**Creative North Star: "El marcador del rack"**

MyPR se lee como el reloj LED de una competición de fuerza montado en el rack: una carcasa de papel blanco roto con paneles de chapa clara, cifras de siete segmentos dibujadas que se leen a un brazo de distancia, y tres pilotos de jueces que se encienden en tinta cuando la marca es buena. Todo está pensado para el gimnasio: una mano, el móvil apoyado, manos sudadas, prisa entre series. El tema es claro y fijo (`color-scheme: light`): violeta sobre blanco roto. No existe variante oscura (ver "Tema" más abajo).

La densidad es la de un instrumento, no la de una app de tarjetas: rótulos condensados en mayúsculas espaciadas nombran cada lectura, las cifras son el elemento monumental (la serie actual ocupa el 88 % del ancho útil), y el resto es chapa neutra. La profundidad viene de biseles de 1 px y alojamientos hundidos, no de luz. Hay tres luces de señal y cada una significa una sola cosa.

El sistema rechaza explícitamente el acento neón brillante con halos o degradados y la app de fitness de tarjetas redondeadas (esquinas de hardware de 3 a 6 px).

**Key Characteristics:**
- Carcasa de blanco roto cálido y escala tonal fija de 9 pasos (de claro a oscuro); no hay grises sueltos.
- Tres pilotos con significado único: violeta vivo/accionable, rojo alarma/borrar/descanso, tinta de jueces hecha/válida/PR.
- Cifras en display de 7 segmentos dibujado en SVG, con los segmentos apagados visibles.
- Barlow Condensed para rótulos y botones, Barlow para cuerpo y cifras de texto.
- Esquinas casi rectas, bisel superior de 1 px, nada de brillo.
- Hojas inferiores en lugar de modales; todo control táctil mide 44 px o más.

## Colors

Una carcasa de neutros cálidos de blanco roto con ligero tinte violeta y tres señales (violeta, rojo y tinta) que solo se usan cuando significan algo.

### Primary
- **Violeta** (`led-amber`, el nombre del token se conserva por historia): lo vivo o accionable y nada más. Botón principal ("Hecha"), cifras de la serie en curso, tiempo de sesión, pestaña activa de la navegación, filtro o segmento seleccionado, foco de teclado (contorno de 2 px), cursor y selección de texto. Su hover es **Violeta Profundo** (`led-amber-hover`, `#6A33A3`); el texto sobre violeta es **Blanco** (`on-amber`, `#FFFFFF`, 6,5:1). **Violeta Tenue** (`led-amber-dim`) marca el destino al soltar una fila arrastrada. `accent-primary-dark` (`#5F2D94`) es el violeta más oscuro.

### Secondary
- **Rojo** (`led-red`, `#B3342A`): alarma, error, borrar y descanso. La cuenta atrás del descanso y su barra de progreso, los errores de formulario y chat, el botón de borrar. **Rojo Tenue** (`led-red-dim`, 10 %) es el relleno de los botones y avisos destructivos.

### Tertiary
- **Tinta de Jueces** (`judge-white`, `#241B2F`, el nombre se conserva): hecha, válida, récord; sobre papel claro "encendido" se lee como tinta llena. Los pilotos encendidos, la luz de serie hecha, las celdas hechas de la tira de progreso, el recuento de series hechas en el marcador, la etiqueta PR y la tarjeta de récord. Comparte valor con `n8`, pero se usa solo para esas señales; el texto usa `n8`. `pr-strong` (`#3A2F49`) es su variante para énfasis.

### Neutral
- **Carcasa** (`n0`, `#F6F2EA`): fondo de la app, barra de navegación, interior de campos.
- **Chapa** (`n1`, `#FBF9F4`): paneles, filas, hojas inferiores, botón secundario.
- **Chapa Pulida** (`n2`): hover de filas y botones fantasma; panel de la serie actual y fondo de la tarjeta de récord; pilotos apagados; relleno de los alojamientos hundidos (`well-bg`).
- **Junta** (`n3`): borde por defecto de paneles y divisores; segmentos vacíos de las barras de progreso; segmentos apagados de los displays de 7 segmentos.
- **Junta Marcada** (`n4`): borde de chips y botón secundario (llevan texto, no necesitan 3:1); asa de la hoja.
- **Remache** (`n5`, `#8C8296`, 3,3:1 sobre `n0`): borde de campos y controles de formulario (`border-control`, WCAG 1.4.11), aro de la serie pendiente, aro de los pilotos apagados, borde en hover del secundario. No se usa para texto.
- **Serigrafía** (`n6`): rótulos, metadatos, unidades, iconos de navegación inactivos, texto de ejes de gráficas.
- **Serigrafía Clara** (`n7`): texto secundario, iconos de acción, chips, datos de la gráfica.
- **Pantalla** (`n8`): texto principal y títulos.

### Named Rules
**The One Meaning Rule.** Cada luz significa una sola cosa en toda la app. Violeta es vivo o accionable; rojo es alarma, borrar o descanso; tinta de jueces es hecha, válida o PR. Si un elemento no es ninguna de esas cosas, es neutro.

**The Nine Steps Rule.** Los neutros salen solo de `n0`..`n8`. Un gris que no está en la escala es un defecto.

**The Grey Data Rule.** Los datos de las gráficas se dibujan en `n7` y los récords en tinta de jueces; el violeta no pinta datos porque no son accionables. Chart.js necesita literales: `src/utils/chartTheme.ts` los repite con un comentario que nombra el token de cada uno.

**The Contrast Rule.** Todo texto cumple 4,5:1 (`n8` 14,8:1, `n7` 9,2:1, `n6` 5,3:1 sobre `n0`; violeta 5,8:1; rojo 5,5:1; blanco sobre violeta 6,5:1) y los límites de controles 3:1. `n6` baja a 4,2:1 sobre `n3`: no poner texto `n6` sobre `n3`.

## Tema

La app es **solo clara**: violeta `#7A40B5` sobre blanco roto `#F6F2EA` (`color-scheme: light`, `<meta name="color-scheme" content="light">` y `theme-color` / `background_color` del manifiesto PWA en `#F6F2EA`). La escala `n0`..`n8` conserva su significado (`n0` fondo ... `n8` texto principal) y ahora va de claro a oscuro. Los tres roles son: violeta = vivo o accionable, rojo = alarma o borrar, tinta = hecha, válida o récord. El fondo y el texto base se aplican directamente a `html, body`; ya no existe la clase `dark`. **No se ofrece variante oscura**: añadirla es una decisión del propietario y exigiría redefinir los tokens bajo `prefers-color-scheme` o un atributo de tema, sin tocar componentes. En modo de colores forzados los segmentos apagados del display se distinguen por opacidad.

## Typography

**Display Font:** Barlow Condensed (con Arial Narrow, system-ui)
**Body Font:** Barlow (con system-ui, -apple-system)

**Character:** La condensada es la serigrafía del aparato: rótulos y botones en mayúsculas espaciadas, estrechos para caber en un panel. Barlow, de la misma familia, lleva el cuerpo y las cifras de texto con números tabulares. Ambas están autoalojadas (pesos 400 a 700 de Barlow, 500 a 700 de la condensada, subconjunto latino) y precacheadas por el PWA para que sin cobertura no caiga a una fuente del sistema.

### Hierarchy
- **Display** (700, clamp(1.6rem, 6vw, 2.1rem), 1.05, mayúsculas): título de página.
- **Headline** (700, clamp(1.6rem, 7vw, 2.2rem), 1.05, mayúsculas): nombre del ejercicio en curso.
- **Title** (700, 1.2rem a 1.4rem, mayúsculas): nombre de entreno en el marcador, filas de lista, título de hoja (1.15rem).
- **Body** (Barlow 400, 1rem, 1.5): texto corrido; los campos suben a 16 px en móvil para que iOS no haga zoom.
- **Figure** (Barlow 600, 1.45rem, números tabulares): kg y reps en las filas de serie.
- **Label / rótulo** (700, 0.75rem a 0.85rem, 0.12em a 0.16em, mayúsculas, `n6`): nombra la lectura o el campo que tiene justo al lado o debajo ("SERIES", "DESCANSO", "KG").
- **Button** (700, 0.95rem, 0.06em, mayúsculas): todos los botones; 1.15rem a 1.4rem en las acciones grandes de la serie actual.

### Named Rules
**The Drawn Numerals Rule.** Las cifras protagonistas (serie actual, marcador, descanso, récord, sello de marca) no son una fuente: son el display de 7 segmentos en SVG, inclinado -6°, con los segmentos apagados en `n3` como construcción visible. El tono del segmento sigue The One Meaning Rule.

**The Nameplate Rule.** Un rótulo nombra una lectura, un campo o un panel. No se apila sobre un titular como etiqueta de categoría.

## Layout

Columna única mobile-first de 44rem como máximo, centrada, con 1rem de margen lateral y 1.25rem arriba. La barra de navegación inferior es fija (3.75rem más el área segura) y en pantallas de 768 px o más se ciñe al ancho de la columna con bordes laterales. El temporizador de descanso se acopla a todo el ancho justo encima de la navegación, siempre al alcance del pulgar.

El ritmo es compacto, en pasos de 0.25rem: 0.5rem entre filas, 0.6rem a 0.75rem entre controles, 1rem a 1.25rem de relleno de panel y entre secciones, 1.75rem bajo la cabecera de página.

La cifra de la serie actual se escala con container queries: el 88 % del ancho útil se reparte según los caracteres reales, con un tope de 6rem. La duración es longitud: el descanso se dibuja como una barra proporcional de 4 px al pie de su celda y la tira del marcador tiene una celda por serie.

### Named Rules
**The Thumb Floor Rule.** Todo control táctil mide al menos 44 px (`touch-min`). Los tamaños compactos de 36 px suben a 44 px con `pointer: coarse`. Las acciones principales del entreno miden 3.75rem.

## Elevation & Depth

El sistema es plano y de chapa: la profundidad se construye con tono (de `n0` a `n2`), bordes de junta de 1 px y un bisel superior, no con sombras. Lo hundido (displays, cajas de pilotos, campos de ajuste, interruptores) se dibuja con un relleno `n2` (`well-bg`) y una sombra interior tenue de tinta (`well-shadow`). Solo lo que flota sobre la página (hoja inferior, temporizador de descanso, toasts, desplegables, fila levantada al arrastrar) lleva un contorno plano de 1 px en `n4` (`shadow-sm/md/lg`), nunca una sombra de color.

### Shadow Vocabulary
- **Bisel** (`--bevel`: `inset 0 1px 0 rgba(255, 255, 255, 0.7)`, un realce blanco superior): borde superior de todo panel, fila y marcador.
- **Alojamiento hundido** (`--well-bg` + `--well-shadow: inset 0 1px 3px rgba(36, 27, 47, 0.18)`): caja de los pilotos, sello de marca, display del temporizador, carril del interruptor.
- **Capa flotante** (`--shadow-lg: 0 0 0 1px var(--n4)`): toasts, tarjeta de récord, desplegables, hoja inferior y descanso: contorno plano, sin sombra difusa.
- **Fila levantada**: la serie mientras se arrastra, con fondo `n3` y borde `n6`.

### Named Rules
**The No Glow Rule.** Ninguna luz emite halo: ni `text-shadow`, ni sombras de color, ni degradados. Una señal encendida es un relleno plano.

## Shapes

Esquinas de hardware: 3 px en campos, chips y botones de icono; 4 px en botones, filas, lecturas y la hoja inferior (solo arriba); 6 px en paneles. Las barras de progreso y celdas usan 1 px y el asa de la hoja 2 px. Lo único redondo son los pilotos de jueces y la luz de estado de cada serie (círculos). Los bordes son siempre de 1 px; el estado activo de la navegación es una barra violeta de 3 px en el borde superior, como el piloto de una consola.

## Components

### Buttons
Rótulo condensado en mayúsculas sobre esquina de hardware; se hunde 1 px al pulsar.
- **Shape:** casi recto (4 px), alto mínimo de 44 px; grande de 52 px.
- **Primary:** violeta con texto blanco. Uno por vista: la acción viva (Hecha, Terminar, Enviar).
- **Hover / Focus:** violeta profundo; foco de teclado con contorno violeta de 2 px y 2 px de separación; `translateY(1px)` al pulsar; deshabilitado al 55 %.
- **Secondary:** chapa `n1` con borde `n4`; hover `n2` con borde `n5`.
- **Danger:** relleno rojo tenue, texto rojo, borde rojo al 40 %. **Quiet danger:** solo texto rojo, para que borrar no compita con la principal.
- **Icon button:** 44 × 44 px, sin fondo, icono Lucide `n7`; hover `n2`.

### Chips
- **Style:** contorno `n4`, texto condensado en mayúsculas `n7`, 3 px; los grupos musculares.
- **State:** el filtro activo se rellena de violeta con texto blanco; el inactivo es contorno `n4` y pasa a violeta en hover. El chip de respuesta rápida del chat sigue el mismo patrón.

### Cards / Containers
- **Corner Style:** 6 px en paneles, 4 px en filas.
- **Background:** `n1`; el panel de la serie actual y el hover pasan a `n2`.
- **Shadow Strategy:** solo el bisel (ver Elevation & Depth).
- **Border:** 1 px `n3`; la fila de la serie en curso lleva borde violeta al 55 %.
- **Internal Padding:** 1rem a 1.25rem en paneles; 0.9rem × 1rem en filas de lista.

### Inputs / Fields
- **Style:** fondo carcasa `n0`, borde `n4`, 3 px, texto `n8`, 0.75rem × 1rem.
- **Focus:** borde violeta más un anillo violeta de 1 px; sin halo.
- **Error:** borde rojo; aviso en caja de rojo tenue con borde rojo.
- **Label:** rótulo condensado en mayúsculas `n6` encima del campo.

### Navigation
Barra inferior fija de tres destinos (Entrenos, Ejercicios, Perfil; el entrenador vive solo dentro de cada entreno, en la cabecera) sobre carcasa `n0` con junta superior `n3`. Cada destino apila un icono Lucide de 22 px y un rótulo condensado de 0.72rem en `n6`; el hover pasa a `n8` y el activo se enciende en violeta con una barra violeta de 3 px en el borde superior.

### Segment Display (signature)
Display de 7 segmentos dibujado en SVG, en caja de 60 × 100 con segmentos hexagonales; 1em es la altura del dígito. La coma y el punto se dibujan como punto decimal y los dos puntos como separador de reloj. Tonos: violeta (en curso), tinta (hechas, récord), rojo (descanso en marcha), apagado `n6` (descanso en pausa); los segmentos sin encender se dibujan en `n3`, visibles pero tranquilos sobre `n0`, `n1` y `n2`. Siempre lleva `role="img"` con una etiqueta legible ("82,5 kilos"). Se monta dentro de una lectura hundida `n0` con su rótulo encima.

### Judge Lights (signature)
Tres pilotos circulares: apagados en `n2` con aro `n5`, encendidos en tinta de jueces. Al batir un récord se encienden en secuencia (escalonado de 0.22 s, encendido en seco con `steps`), sin animación con reduced-motion. Con rótulo se alojan en una caja hundida `n0`.

### State Vocabulary
Un vocabulario de estado fijo para cada serie: **pendiente** (aro `n5` vacío), **en curso** (luz y borde violeta), **hecha** (luz de tinta, cifras atenuadas a `n7`), **PR** (etiqueta con contorno de tinta de jueces). La tira del marcador repite el código: `n3` pendiente, violeta en curso, tinta hecha. Además es la navegación del entreno: la banda es fija arriba, tocar o arrastrar sobre la tira lleva a esa serie (scroll en lista, tarjeta en tarjetas), un cursor más alto marca la que se está viendo, los tramos de distinto ejercicio se separan con un hueco y una etiqueta con el nombre acompaña al dedo. El descanso ocupa la segunda lectura de la banda (toca para iniciar o pausar; −15/+15/cerrar cuelgan bajo la banda sin empujar el contenido) y el tiempo de sesión se consulta en Datos del entreno. Ambos relojes sobreviven a recargar la página.

### Bottom Sheet
Sustituye a todos los modales. Sube desde abajo (0.28s, `cubic-bezier(0.22, 1, 0.36, 1)`) sobre un fondo `--scrim` (`rgba(36, 27, 47, 0.45)`, tinta translúcida); chapa `n1`, junta superior, esquinas de 4 px solo arriba, asa de 4 px en `n4`, título condensado y botón de cierre de 44 px. Se cierra con el fondo, Escape o el botón y devuelve el foco. Alto automático o casi completo para el chat.

### Rest Timer
Barra acoplada encima de la navegación: progreso rojo de 6 px que mide lo que queda, cuenta atrás en segmentos rojos, controles de ±15 s y pausa de 44 px. En pausa todo pasa a `n6`; al terminar la barra y el aviso pasan a violeta, porque toca actuar.

### Long-press Reorder
Las series se reordenan manteniendo pulsado 450 ms sin moverse más de 10 px; moverse antes es scroll normal. La fila levantada pasa a `n3` con borde `n6` y sombra de fila levantada, el destino se marca en violeta tenue con borde violeta y la página se desplaza sola cerca de los bordes. Con ratón es arrastre HTML5. No hay botón de mover.

## Do's and Don'ts

### Do:
- **Do** reservar el violeta para lo vivo o accionable: una acción principal por vista, la serie en curso, la pestaña activa y el foco.
- **Do** dibujar las cifras protagonistas con el display de 7 segmentos y sus segmentos apagados al 7 %, con etiqueta accesible.
- **Do** usar solo `n0`..`n8` para neutros y biseles de 1 px para separar paneles.
- **Do** dar a todo control táctil al menos 44 px y poner las acciones del entreno al alcance del pulgar.
- **Do** abrir formularios, datos y el chat en una hoja inferior.
- **Do** marcar el estado de una serie solo con pendiente, en curso, hecha o PR y su código de luces.
- **Do** usar iconos Lucide de un solo grosor (2 a 3 px de trazo) y respetar reduced-motion en toda animación.

### Don't:
- **Don't** usar halos, `text-shadow`, sombras de color ni degradados; una señal encendida es un relleno plano.
- **Don't** redondear más de 6 px un contenedor ni usar formas de píldora; solo los pilotos son círculos.
- **Don't** usar el violeta para datos, decoración o estado "hecha"; ni la tinta de jueces como color de texto general.
- **Don't** abrir modales centrados.
- **Don't** usar emojis como iconos ni imágenes de ejercicios.
- **Don't** añadir un botón de mover para reordenar; se reordena con pulsación larga.
- **Don't** añadir una variante oscura sin decisión del propietario: el tema es claro y fijo (violeta sobre blanco roto).
