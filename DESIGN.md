---
name: MyPR
description: Registro de entrenos de fuerza con entrenador IA, leído como el marcador de un rack de competición sobre pizarra oscura: lima sobre carbón (paleta D «pizarra y lima»).
colors:
  n0: "#0E1014"
  n1: "#171A21"
  n2: "#12151B"
  n3: "#2A2F3B"
  n4: "#3A4150"
  n5: "#6F7889"
  n6: "#8F98A8"
  n7: "#AEB6C4"
  n8: "#F2F4F8"
  led-amber: "#C8F23A"
  led-amber-hover: "#B4DB2E"
  led-amber-dim: "rgba(200, 242, 58, 0.12)"
  on-amber: "#0E1014"
  led-red: "#FF7A6B"
  led-red-dim: "rgba(255, 122, 107, 0.12)"
  on-red: "#0E1014"
  judge-white: "#F2F4F8"
  seg-off: "#232733"
  cmp-yo: "#C8F23A"
  cmp-yo-area: "rgba(200, 242, 58, 0.20)"
  cmp-otro: "#5B9DFF"
  cmp-otro-area: "rgba(91, 157, 255, 0.22)"
  on-cmp: "#0E1014"
  cmp-chapa: "#14233F"
  cmp-chapa-hover: "#1A2D50"
  cmp-borde: "#4472C0"
  cmp-tinta: "#B9D3FF"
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

MyPR se lee como el reloj LED de una competición de fuerza montado en el rack: una carcasa de pizarra oscura con paneles de chapa carbón, cifras de siete segmentos dibujadas que se leen a un brazo de distancia, y tres pilotos de jueces que se encienden en tinta clara cuando la marca es buena. Todo está pensado para el gimnasio: una mano, el móvil apoyado, manos sudadas, prisa entre series. El tema es oscuro y fijo (`color-scheme: dark`): lima sobre pizarra. No existe variante clara (ver "Tema" más abajo).

La densidad es la de un instrumento, no la de una app de tarjetas: rótulos condensados en mayúsculas espaciadas nombran cada lectura, las cifras son el elemento monumental (la serie actual ocupa el 88 % del ancho útil), y el resto es chapa neutra. La profundidad viene de biseles de 1 px y alojamientos hundidos, no de luz. Hay tres luces de señal y cada una significa una sola cosa.

El sistema rechaza explícitamente los halos, resplandores o degradados del acento lima (el lima es plano, sin glow) y la app de fitness de tarjetas redondeadas (esquinas de hardware de 3 a 6 px).

**Key Characteristics:**
- Carcasa de pizarra fría y escala tonal fija de 9 pasos (de oscuro a claro); no hay grises sueltos.
- Tres pilotos con significado único: lima vivo/accionable, coral alarma/borrar/descanso, tinta de jueces hecha/válida/PR.
- Cifras en display de 7 segmentos dibujado en SVG, con los segmentos apagados visibles.
- Barlow Condensed para rótulos y botones, Barlow para cuerpo y cifras de texto.
- Esquinas casi rectas, bisel superior de 1 px, nada de brillo.
- Hojas inferiores en lugar de modales; todo control táctil mide 44 px o más.

## Colors

Una carcasa de neutros fríos de pizarra con ligero tinte azul y tres señales (lima, coral y tinta) que solo se usan cuando significan algo.

### Primary
- **Lima** (`led-amber`, el nombre del token se conserva por historia): lo vivo o accionable y nada más. Botón principal ("Hecha"), cifras de la serie en curso, tiempo de sesión, pestaña activa de la navegación, filtro o segmento seleccionado, foco de teclado (contorno de 2 px), cursor y selección de texto. Su hover es **Lima Oscuro** (`led-amber-hover`, `#B4DB2E`); el texto sobre lima es **Carbón** (`on-amber`, `#0E1014`, 14,7:1; el blanco sobre lima solo da 1,2:1 y no se usa). **Lima Tenue** (`led-amber-dim`, 12 %) marca el destino al soltar una fila arrastrada. `accent-primary-dark` (`#9FC21F`) es el lima más oscuro.

### Secondary
- **Coral** (`led-red`, `#FF7A6B`, 6,8:1 sobre `n1`; el texto sobre coral es `on-red`, `#0E1014`): alarma, error, borrar y descanso. La cuenta atrás del descanso y su barra de progreso, los errores de formulario y chat, el botón de borrar. **Coral Tenue** (`led-red-dim`, 12 %) es el relleno de los botones y avisos destructivos.

### Tertiary
- **Tinta de Jueces** (`judge-white`, `#F2F4F8`, el nombre se conserva): hecha, válida, récord; sobre pizarra "encendido" se lee como tinta clara llena. Además de por color, hecha y PR se distinguen por forma o texto: la luz de serie hecha es un disco con check, la celda actual de la tira es más alta (10 px) que la hecha (6 px), la tarjeta lleva la etiqueta «HECHA» con check y el PR una insignia «PR»; nunca solo por tono. Los pilotos encendidos, la luz de serie hecha, las celdas hechas de la tira de progreso, el recuento de series hechas en el marcador, la etiqueta PR y la tarjeta de récord. Comparte valor con `n8`, pero se usa solo para esas señales; el texto usa `n8`. `pr-strong` (`#FFFFFF`) es su variante para énfasis.

### Neutral
- **Carcasa** (`n0`, `#0E1014`): fondo de la app, barra de navegación, interior de campos.
- **Chapa** (`n1`, `#171A21`): paneles, filas, hojas inferiores, botón secundario.
- **Chapa Pulida** (`n2`): panel de la serie actual y fondo de la tarjeta de récord; pilotos apagados; relleno de los alojamientos hundidos (`well-bg`).
- **Junta** (`n3`): borde por defecto de paneles y divisores; segmentos vacíos de las barras de progreso; (los segmentos apagados de los displays usan el token propio `seg-off`, `#232733`, casi invisible).
- **Junta Marcada** (`n4`): borde de chips y botón secundario (llevan texto, no necesitan 3:1); asa de la hoja.
- **Remache** (`n5`, `#6F7889`, 3,9:1 sobre `n1`): borde de campos y controles de formulario (`border-control`, WCAG 1.4.11), aro de la serie pendiente, aro de los pilotos apagados, borde en hover del secundario. No se usa para texto.
- **Serigrafía** (`n6`): rótulos, metadatos, unidades, iconos de navegación inactivos, texto de ejes de gráficas.
- **Serigrafía Clara** (`n7`): texto secundario, iconos de acción, chips, datos de la gráfica.
- **Pantalla** (`n8`): texto principal y títulos.

### Named Rules
**The One Meaning Rule.** Cada luz significa una sola cosa en toda la app. Lima es vivo o accionable; coral es alarma, borrar o descanso; tinta de jueces es hecha, válida o PR. Si un elemento no es ninguna de esas cosas, es neutro.

**The Nine Steps Rule.** Los neutros salen solo de `n0`..`n8`. Un gris que no está en la escala es un defecto.

**The Grey Data Rule.** Los datos de las gráficas se dibujan en `n7` y los récords en tinta de jueces; el lima no pinta datos porque no son accionables (salvo las barras por día de «Últimos 7 días», que van en lima por decisión del propietario). Chart.js necesita literales: `src/utils/chartTheme.ts` los repite con un comentario que nombra el token de cada uno. **La otra excepción: la página Comparar** (ver «Comparar (excepción de color)»).

**The Contrast Rule.** Todo texto cumple 4,5:1 (sobre `n0`: `n8` 17,3:1, `n7` 9,3:1, `n6` 6,6:1, lima 14,7:1, coral 7,5:1; sobre `n1`: `n8` 15,8:1, `n7` 8,5:1, `n6` 6,0:1; carbón sobre lima 14,7:1) y los límites de controles 3:1 (`n5` sobre `n1` 3,9:1). `n6` baja a 4,6:1 sobre `n3`: no usar `n6` sobre fondos más claros que `n3`.

## Tema

La app es **solo oscura** (paleta D «pizarra y lima»): lima `#C8F23A` sobre pizarra `#0E1014` (`color-scheme: dark`, `<meta name="color-scheme" content="dark">` y `theme-color` / `background_color` del manifiesto PWA, el splash de Capacitor y el fondo del splash de Android en `#0E1014`; barras de sistema con iconos claros, `Style.Dark`). La escala `n0`..`n8` conserva su significado (`n0` fondo ... `n8` texto principal) y va de oscuro a claro. Los tres roles son: lima = vivo o accionable, coral = alarma o borrar, tinta = hecha, válida o récord. El fondo y el texto base se aplican directamente a `html, body`; ya no existe la clase `dark`. **No se ofrece variante clara**: la anterior paleta C (violeta sobre blanco roto) queda sustituida; recuperarla exigiría redefinir los tokens bajo `prefers-color-scheme` o un atributo de tema, sin tocar componentes. El grosor de segmento del display es 14 sobre una caja de 60×100. En modo de colores forzados los segmentos apagados del display se distinguen por opacidad.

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
- **Alojamiento hundido** (`--well-bg` + `--well-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.55)`): caja de los pilotos, sello de marca, display del temporizador, carril del interruptor.
- **Capa flotante** (`--shadow-lg: 0 0 0 1px var(--n4)`): toasts, tarjeta de récord, desplegables, hoja inferior y descanso: contorno plano, sin sombra difusa.
- **Fila levantada**: la serie mientras se arrastra, con fondo `n3` y borde `n6`.

### Named Rules
**The No Glow Rule.** Ninguna luz emite halo: ni `text-shadow`, ni sombras de color, ni degradados. Una señal encendida es un relleno plano.

## Shapes

Esquinas de hardware: 3 px en campos, chips y botones de icono; 4 px en botones, filas, lecturas y la hoja inferior (solo arriba); 6 px en paneles. Las barras de progreso y celdas usan 1 px y el asa de la hoja 2 px. Lo único redondo son los pilotos de jueces y la luz de estado de cada serie (círculos). Los bordes son siempre de 1 px; el estado activo de la navegación es una barra lima de 3 px en el borde superior, como el piloto de una consola.

## Components

### Buttons
Rótulo condensado en mayúsculas sobre esquina de hardware; se hunde al pulsar (ver «Movimiento»).
- **Shape:** casi recto (4 px), alto mínimo de 44 px; grande de 52 px.
- **Primary:** lima con texto carbón. Uno por vista: la acción viva (Hecha, Terminar, Enviar).
- **Hover / Focus:** lima oscuro; foco de teclado con contorno lima de 2 px y 2 px de separación; deshabilitado al 55 %.
- **Secondary:** chapa `n1` con borde `n4`; hover `n3` con borde `n5`.
- **Danger:** relleno coral tenue, texto coral, borde coral. **Quiet danger:** solo texto coral, para que borrar no compita con la principal.
- **Icon button:** 44 × 44 px, sin fondo, icono Lucide `n7`; hover `n3`.

### Chips
- **Style:** contorno `n4`, texto condensado en mayúsculas `n7`, 3 px; los grupos musculares.
- **State:** el filtro activo se rellena de lima con texto carbón; el inactivo es contorno `n4` y pasa a lima en hover. El chip de respuesta rápida del chat sigue el mismo patrón.

### Cards / Containers
- **Corner Style:** 6 px en paneles, 4 px en filas.
- **Background:** `n1`; el panel de la serie actual pasa a `n2` y el hover a `n3`.
- **Shadow Strategy:** solo el bisel (ver Elevation & Depth).
- **Border:** 1 px `n3`; la fila de la serie en curso lleva borde lima.
- **Internal Padding:** 1rem a 1.25rem en paneles; 0.9rem × 1rem en filas de lista.

### Inputs / Fields
- **Style:** fondo carcasa `n0`, borde `n5` (`--border-control`), 3 px, texto `n8`, 0.75rem × 1rem.
- **Focus:** borde lima más un anillo lima de 1 px; sin halo.
- **Error:** borde coral; aviso en caja de coral tenue con borde coral.
- **Label:** rótulo condensado en mayúsculas `n6` encima del campo.

### Navigation
Barra inferior fija de tres destinos (Entrenos, Ejercicios, Perfil; el entrenador vive solo dentro de cada entreno, en la cabecera) sobre carcasa `n0` con junta superior `n3`. Cada destino apila un icono Lucide de 22 px y un rótulo condensado de 0.72rem en `n6`; el hover pasa a `n8` y el activo se enciende en lima con una barra lima de 3 px en el borde superior.

### Segment Display (signature)
Display de 7 segmentos dibujado en SVG, en caja de 60 × 100 con segmentos hexagonales de grosor 14; 1em es la altura del dígito. La coma y el punto se dibujan como una coma decimal (cuadro con rabo, en la misma celda estrecha) y los dos puntos como separador de reloj. Tonos: lima (en curso), tinta (hechas, récord), coral (descanso en marcha), apagado `n6` (descanso en pausa); los segmentos sin encender se dibujan en `seg-off` (`#232733`), casi invisibles sobre `n0`, `n1` y `n2`. Siempre lleva `role="img"` con una etiqueta legible ("82,5 kilos"). Se monta dentro de una lectura hundida `n0` con su rótulo encima.

### Judge Lights (signature)
Tres pilotos circulares: apagados en `n2` con aro `n5`, encendidos en tinta de jueces. Al batir un récord se encienden en secuencia (escalonado de 0.22 s, encendido en seco con `steps`), sin animación con reduced-motion. Con rótulo se alojan en una caja hundida `n0`.

### Movimiento
Corto, seco y sin rebotes (100-260 ms, curva `--mov-curva`); solo transform y opacity (más trazo y color al marcar una serie). Tiempos en los tokens `--mov-*` de `style.css`; con `prefers-reduced-motion` no hay movimiento.
- **Cambio de pantalla:** entrar en un nivel más profundo desliza la vista nueva 24 px desde la derecha con fundido; volver, desde la izquierda; entre pestañas, solo fundido. Login, registro, carga inicial y cambios de query no animan. La vista se monta al momento (`utils/movimiento.ts`). Los elementos `position: fixed` dentro de una vista se recolocan mientras dura la entrada: no mostrarlos nada más montar.
- **Barra inferior:** el indicador lima se desliza de una pestaña a otra.
- **Serie hecha:** solo al marcarla el usuario, el check se dibuja y las cifras cambian de tono.
- **Respuesta al toque:** botones, enlaces y tarjetas pulsables se hunden a `scale: var(--pulsado-escala)`, definido una sola vez. Las tarjetas con enlace que las cubre usan `.pulsable`.

### State Vocabulary
Un vocabulario de estado fijo para cada serie: **pendiente** (aro `n5` vacío), **en curso** (luz y borde lima), **hecha** (disco de tinta con check, cifras atenuadas a `n7`; en tarjetas, etiqueta «HECHA»), **PR** (etiqueta con contorno de tinta de jueces). La tira del marcador repite el código: `n3` pendiente, lima en curso (celda de 10 px), tinta hecha (6 px). Además es la navegación del entreno: la banda es fija arriba, tocar o arrastrar sobre la tira lleva a esa serie (scroll en lista, tarjeta en tarjetas), un cursor más alto marca la que se está viendo, los tramos de distinto ejercicio se separan con un hueco y una etiqueta con el nombre acompaña al dedo. El descanso ocupa la segunda lectura de la banda (toca para iniciar o pausar; −15/+15/cerrar cuelgan bajo la banda sin empujar el contenido) y el tiempo de sesión se consulta en Datos del entreno. Ambos relojes sobreviven a recargar la página.

### Constancia (portada y Estadísticas)
La portada de Entrenos lleva la fecha de hoy bajo el título y, a la derecha, el botón «Nuevo entreno» (nunca flotante: tapaba la tarjeta Plan), y abre con **Últimos 7 días** (`UltimosSieteDias.vue`, unos 249 px a 412 de ancho): sesiones, series y toneladas en una fila de tres `SegDisplay` iguales, sin comparaciones ni rango de fechas (los números de los días ya lo dicen). Debajo, hoy y los 6 días anteriores, hoy siempre a la derecha con letra y número en lima: cada día son 4 barras de 3 px separadas 4 px, encendidas en lima según su nivel; los días sin datos, con contorno discontinuo. Cierra una sola línea centrada, «Racha 6 semanas · 2 récords», que solo nombra lo que hay (sin racha ni récords no aparece). La comparación y la mejor racha se leen en Estadísticas: la portada no debe volver a saturarse. Toda la tarjeta es un enlace a `/estadisticas` con una sola parada de tabulador (el título lleva el `RouterLink` y su `::after` cubre la tarjeta).

Debajo va la tarjeta **Plan** (`TarjetaPlanPortada.vue`, solo con entrenador): con un bloque en curso, nombre, semana, tipo y RIR, la tira de semanas (sin letras; la actual, más alta y en lima; más de 12 semanas saltan de fila), la caja «Hoy toca» o «Siguiente entreno» con sus ejercicios y las sesiones de la semana (hecha: rellena de tinta con check; la de hoy: contorno lima; saltan de línea). Sin bloque (también con propuesta pendiente y sin bloque), próximo o terminado se queda en una línea; con un bloque en curso se ve el detalle aunque haya una propuesta. Con la semana completa la sugerida es «Siguiente entreno» y ninguna sesión se marca. Con una copia de otro día no hay caja ni sesión de hoy y la cabecera dice «Datos del …». Sin ningún dato aún, esqueleto; si la carga falla sin copia, «No se pudo cargar · Ábrelo para reintentar». Se recarga al vaciarse la cola, al volver a la app y al cambiar de día. Después, la tarjeta **Comparar** (solo si el resumen trae el campo `comparar`), la única azul (ver «Comparar (excepción de color)»), y la lista de entrenos, con fechas «lun 21 dic» (ver «Cifras y fechas»).

En la pantalla **Plan**, «Borrar plan» es un botón discreto en rojo al final de la página (solo con bloque) y se confirma en `HojaBorrarPlan.vue`, que dice qué se pierde y qué se conserva. Cambiar el plan por otro se pide en el chat: no lleva botón propio.

La página **Estadísticas** (`/estadisticas`, 30 días por defecto) reúne lo que antes estaba en la portada, gobernado por un solo selector de rango (7 d, 30 d, 90 d, 1 año, todo o fechas a mano): cifras del rango frente al período anterior, el calendario de constancia, los récords, el reparto por grupo muscular (cinco barras LED de series o volumen; una serie cuenta en cada grupo de su ejercicio; la mayor en `n8`, el resto en `n7`) y, al final, la Revisión semanal del entrenador. La racha (semanas seguidas, de lunes a domingo, con 2 o más días de entreno; la actual y la mejor son de todo el historial y no cambian con el rango) se lee en el propio calendario y en el pie de Últimos 7 días; los antiguos tres marcadores de dígitos se eliminaron.

El **calendario** (`CalendarioConstancia.vue`) tiene una única vista, **solo color** (celda lisa, como GitHub; ya no existe la vista «Detallada» ni la preferencia `mypr_calendario_modo`), con tantas semanas como pida el rango: 12 columnas hasta 12 semanas, repartidas hasta 16, celdas fijas de 14 px con desplazamiento hasta 53 semanas y, más allá, un año natural por vista con «Año anterior» y «Año siguiente» de 44 px. Los días fuera del rango se atenúan y lo dicen en su etiqueta. Niveles por series del día: 0 / 1 a 6 / 7 a 12 / 13 a 18 / 19 o más. Rampa lima `--cal-0..4` (luminosidad creciente, mismo tono que `--led-amber`); contraste de cada paso contra la tarjeta `n1`:

| Token | Valor | Contraste vs `n1` |
|---|---|---|
| `--cal-0` | `#232733` (`seg-off`) | día sin entreno, sin requisito |
| `--cal-1` | `#64791D` | 3,6:1 |
| `--cal-2` | `#7C9624` | 5,2:1 |
| `--cal-3` | `#A0C22E` | 8,5:1 |
| `--cal-4` | `#C8F23A` | 13,4:1 |

Entre pasos contiguos la relación es de ~1,5:1 (con 5 pasos entre 3,6 y 13,4 no cabe 3:1), por eso el nivel se repite en la etiqueta de cada celda («mié 16 dic: 14 series, nivel 3») y en la tabla alternativa («Ver tabla», la vía táctil cómoda cuando las celdas son menores de 44 px). Rejilla con foco itinerante (flechas, Inicio y Fin), lectura en dígitos con día anterior y siguiente de 44 px, entrada escalonada solo con `prefers-reduced-motion: no-preference`.

### Cifras y fechas
Los decimales van **siempre con coma** (texto, display, ejes de gráficas y campo de peso, que acepta coma y punto). Las fechas de listas y detalles se escriben «lun 21 dic» y los rangos «22 nov – 22 dic», con año si no es el actual; nunca «22/11/2026» (helpers de `utils/constancia.ts` y `utils/rango.ts`). Lo que se envía a la API y el JSON exportado no cambian.

### Selectores discretos
Rango de Estadísticas y Comparar, «En estas fechas / Siempre», «Series / Volumen», «Semana pasada / Esta semana» y «Recientes / A–Z» usan `.tab-sobria`: sin caja, rótulo de 0.85rem en `n6`, 44 px de zona táctil y estado en `aria-pressed`. El activo pasa a `n8` y lleva un subrayado de 2 px (forma, no solo color): lima, o tinta en Comparar (`--tab-marca`). No deben pesar más que los datos. El período de la portada de Entrenos mantiene su interruptor ranurado.

### Lista de ejercicios
Junto al recuento, «Recientes» (por defecto: último entreno con serie hecha; los nunca usados al final, por nombre) o «A–Z», recordado en el dispositivo. Las filas no tienen acciones: editar está en el detalle.

### Detalle de ejercicio
Récord, entreno del PR, **Últimas sesiones** (las 5 más recientes con series hechas: fecha, nombre, «80 × 8», RIR y PR; cada una abre su entreno) y gráficas. El eje Y se ajusta al rango de los datos con margen y nunca baja de 0 (`rangoEje`).

### Perfil
Tres secciones con encabezado: **Entreno** (descanso, vibración, RIR, widget), **Entrenador** (modelo, consumo, memoria; solo con entrenador) y **Cuenta** (correo, datos, cerrar en todos los dispositivos y, lo último, «Cerrar sesión»). La vibración es compacta: nivel junto al título, deslizador y «Probar» en una fila, y las notas en «Más información».

### Comparar (excepción de color)
La página `/comparar` es la **única** donde existe un segundo color de datos (y donde el lima pinta la marca «tú»). El azul sale de ella en dos sitios, ambos sobre la chapa azul: la **tarjeta Comparar de la portada** (placa azul con el icono, texto `--cmp-tinta` y, con alguien conectado y sin avisos, la pareja ● continua / ◆ discontinua) y el **encabezado de `/comparar`** (banda a todo el ancho con volver, título, gestionar y las fichas «Tú frente a…»).

| Token | Valor | Uso | Contraste |
|---|---|---|---|
| `--cmp-chapa` | `#14233F` | fondo de la tarjeta y del encabezado | `n8` encima 14,2:1 |
| `--cmp-chapa-hover` | `#1A2D50` | hover | |
| `--cmp-borde` | `#4472C0` | borde de la chapa, fichas e iconos | |
| `--cmp-tinta` | `#B9D3FF` | texto secundario sobre la chapa | 10,3:1 |

El azul vivo `--cmp-otro` sobre la chapa da 5,8:1. La comparación vive aislada en `styles/comparar.css` (clases `cmp-*`, importada solo por `views/Comparar.vue`):

| Token | Valor | Significa | Contraste |
|---|---|---|---|
| `--cmp-yo` | `#C8F23A` | **tú** (el mismo lima de la app) | 13,4:1 sobre `n1` |
| `--cmp-yo-area` | `rgba(200, 242, 58, 0.20)` | relleno de áreas; la información está en el trazo | |
| `--cmp-otro` | `#5B9DFF` | **la otra persona**, siempre con trama | 6,4:1 sobre `n1`; 4,9:1 sobre `n3` |
| `--cmp-otro-area` | `rgba(91, 157, 255, 0.22)` | relleno de áreas | |
| `--on-cmp` | `#0E1014` | texto sobre lima (14,7:1) o azul (7,0:1) | |

Entre sí lima y azul contrastan 2,1:1 (< 3:1), así que **el color nunca es la única señal**: tú = círculo ●, trazo continuo de 2,5 px y relleno liso; la otra persona = rombo ◆, trazo discontinuo `6 4` y relleno con trama diagonal (`repeating-linear-gradient` de cortes duros o `<pattern>` en el radar); además, el texto «Tú» o el apodo. En `forced-colors: active` los trazos pasan a `CanvasText` y se distinguen por continuo o discontinuo y por la marca. Para que el lima signifique solo «tú», los controles activos de la vista comparada (botón principal, selector de rango con `tono="tinta"`) usan tinta `n8` y el foco `judge-white`. Coral solo para terminar una conexión y para errores; nada de «pierdes», calaveras ni medallas de último puesto (se nombra a quien va por delante).

**Comparación con consentimiento** (ver PRODUCT.md): código de invitación, aceptación y confirmación de identidad; solo agregados por semanas cerradas; nada de la otra persona se guarda en el dispositivo. El radar es SVG propio (`RadarZonas.vue`, geometría en `utils/radar.ts`), con resumen en `role="img"` y tabla equivalente en «Ver tabla».

### Bottom Sheet
Sustituye a todos los modales. Sube desde abajo (0.28s, `cubic-bezier(0.22, 1, 0.36, 1)`) sobre un fondo `--scrim` (`rgba(0, 0, 0, 0.65)`, negro translúcido); chapa `n1`, junta superior, esquinas de 4 px solo arriba, asa de 4 px en `n4`, título condensado y botón de cierre de 44 px. Se cierra con el fondo, Escape o el botón y devuelve el foco. Alto automático o casi completo para el chat.

### Rest Timer
Barra acoplada encima de la navegación: progreso coral de 6 px que mide lo que queda, cuenta atrás en segmentos coral, controles de ±15 s y pausa de 44 px. En pausa todo pasa a `n6`; al terminar la barra y el aviso pasan a lima, porque toca actuar.

### Long-press Reorder
Las series se reordenan manteniendo pulsado 450 ms sin moverse más de 10 px; moverse antes es scroll normal. La fila levantada pasa a `n3` con borde `n6` y sombra de fila levantada, el destino se marca en lima tenue con borde lima y la página se desplaza sola cerca de los bordes. Con ratón es arrastre HTML5. No hay botón de mover.

## Do's and Don'ts

### Do:
- **Do** reservar el lima para lo vivo o accionable: una acción principal por vista, la serie en curso, la pestaña activa y el foco.
- **Do** dibujar las cifras protagonistas con el display de 7 segmentos y sus segmentos apagados en `seg-off` (`#232733`), con etiqueta accesible.
- **Do** usar solo `n0`..`n8` para neutros y biseles de 1 px para separar paneles.
- **Do** dar a todo control táctil al menos 44 px y poner las acciones del entreno al alcance del pulgar.
- **Do** abrir formularios, datos y el chat en una hoja inferior.
- **Do** marcar el estado de una serie solo con pendiente, en curso, hecha o PR y su código de luces.
- **Do** usar iconos Lucide de un solo grosor (2 a 3 px de trazo) y respetar reduced-motion en toda animación.

### Don't:
- **Don't** usar halos, `text-shadow`, sombras de color ni degradados; una señal encendida es un relleno plano.
- **Don't** redondear más de 6 px un contenedor ni usar formas de píldora; solo los pilotos son círculos.
- **Don't** usar el lima para datos, decoración o estado "hecha"; ni la tinta de jueces como color de texto general. Excepciones: las barras por día de «Últimos 7 días» y la página Comparar, donde lima = tú y azul con trama = la otra persona.
- **Don't** usar el azul `--cmp-otro`, la chapa azul ni las tramas fuera de `/comparar` y de la tarjeta Comparar de la portada, ni usar uno de los dos colores de Comparar sin su forma (círculo/rombo, continuo/discontinuo, liso/trama).
- **Don't** abrir modales centrados.
- **Don't** usar emojis como iconos ni imágenes de ejercicios.
- **Don't** añadir un botón de mover para reordenar; se reordena con pulsación larga.
- **Don't** añadir una variante clara sin decisión del propietario: el tema es oscuro y fijo (lima sobre pizarra).
