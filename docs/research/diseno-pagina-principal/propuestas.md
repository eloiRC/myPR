# Rediseño de la página principal (Entrenos): tres direcciones

Mockups (375 px a 2x, datos de ejemplo, generados con `mypr-fr/scripts/maqueta-principal.mjs`):
`direccion-A.png`, `direccion-B.png`, `direccion-C.png` en esta carpeta.

## Punto de partida y datos disponibles

- Hoy la página pide `POST /api/getEntrenos {dataInici, dataFi}` y recibe filas de `Entreno`: `EntrenoId, UserId, Data, CargaTotal (kg, el cliente divide entre 1000), Nom`. Nada más. Un rango de 90 días ya funciona, así que 12 semanas (84 días) se puede pedir sin cambios.
- La gráfica actual (Chart.js, barras grises de 22 px máx., una por día, eje en t) solo usa `Data` y `CargaTotal`.
- Lo que NO llega hoy a la lista: número de series y de hechas, PRs por entreno, grupos musculares, ejercicios, duración. Están en `Series` (`PR`, `Kg`, `Reps`, `Carga`, `ExerciciId`; la hecha sale de `toggleSerieCompletada`) y en `Exercici` (`GrupMuscular1..5`).
- `getCargaHistorial` y `getPesosHistorial` son por ejercicio, no sirven para la portada.
- Endpoint nuevo único para todo lo que falta (una sola consulta agregada, sin tocar el actual):
  `POST /api/getResumenEntrenos {dataInici, dataFi}` devuelve por entreno `{EntrenoId, Data, Nom, CargaTotal, nSeries, nHechas, nPR, grupos: [{GrupMuscularId, series}]}`. Son un `LEFT JOIN Series` + `Exercici` con `GROUP BY EntrenoId` (y las series por grupo salen de explotar las cinco columnas `GrupMuscularN`; si pesa en D1 se hace en el cliente a partir de `getExercicis`, que ya trae los grupos). Racha, media, totales y niveles de calor se calculan en el cliente.
- Los tres diseños mantienen la identidad: lima solo para lo vivo (entreno de hoy, selección, filtro activo, botón principal), tinta `n8` para PR, datos en `n7` (Grey Data Rule), sin halos ni degradados, esquinas de 3 a 6 px, cifras con `SegDisplay`.

## Pieza central común: la gráfica como «ecualizador de LED»

Cada día es una columna de segmentos apagados (`seg-off`) que se enciende de abajo arriba: 1 segmento = 1 t (el valor se redondea; el tooltip y la tabla dan el valor exacto). Día con PR: columna en tinta `n8` y triángulo ▼ encima (no solo color). Hoy: columna lima (vivo, en curso). Línea discontinua `n8` de media. Selección: marco lima y lectura en dígitos. Se implementa como SVG propio (30 columnas x 11 segmentos = 330 `<rect>`; ver riesgos) en lugar de Chart.js, o con un plugin de Chart.js que dibuje los segmentos sobre el canvas.

Accesibilidad de la gráfica: contenedor `role="img"` con `aria-label` resumen («Carga de los últimos 30 días: 17 entrenos, media 6,5 t, máximo 10,4 t el 4 de diciembre»); selector «Gráfica / Tabla» (visible en el mockup) que cambia a una tabla real `<table>` con día, entreno, t y PR; ejes con texto `n6` (6,6:1 sobre n0; 6,0:1 sobre n1); segmentos encendidos `n7` sobre `n1` 8,5:1 y `n8` 15,8:1 (>= 3:1 para gráficos); estados distinguibles por forma (▼ PR, marco de selección, línea discontinua) y por texto; navegación con teclado (flechas izquierda y derecha mueven la selección y la lectura es `aria-live="polite"`).

Animación (todas con `prefers-reduced-motion: reduce` = estado final sin movimiento): entrada escalonada de 12 ms por columna, cada columna enciende sus segmentos en `steps()` de abajo arriba en 320 ms (clase CSS en cada `<rect>` o `stroke-dashoffset` por columna, solo `opacity`/`transform`); cifras con cuenta ascendente de 400 ms (se redibujan los dígitos de `SegDisplay`, ~10 fotogramas, no interpolación continua); fundido escalonado de 40 ms por tarjeta; al pulsar, `translateY(1px)` como los botones. El PR se enciende el último, con los tres pilotos en secuencia de 0,22 s ya existentes.

Háptica (P6 del plan del APK, `useHaptica()`): TICK suave al desplazar la selección por la gráfica (una vez por columna, con limitador de 60 ms), CLICK al tocar columna/fila/botón principal, doble pulso ascendente al entrar en la gráfica si el último entreno trajo PR o al abrir un entreno con PR, THUD corto al eliminar con deshacer (ya existe el flujo). Nada vibra en la carga inicial.

---

## Dirección A · «Hoy» y ecualizador (`direccion-A.png`)

- **Hero «HOY»**: tarjeta con el entreno de hoy (nombre, 3 ejercicios, serie en curso en dígitos lima grandes `6/14`, tira de 14 celdas con el código del marcador: tinta hechas, lima actual más alta, `n3` pendientes) y un único botón lima «CONTINUAR ENTRENO». Sin entreno hoy: «EMPEZAR ENTRENO» con el último («Pierna · hace 2 días») y la sugerencia del entrenador.
- **Tira semanal** L a D: por día un mini apilado de 3 segmentos (nivel de carga), hoy con marco lima, total de la semana en dígitos y «3 de 4 sesiones».
- **Gráfica** ecualizador de 30 días con media, PR y selector Gráfica/Tabla.
- **Lista**: las filas actuales con etiqueta PR; el botón «+ Nuevo» pasa a icono porque el hero es la acción.
- Por qué: la portada responde primero «¿qué toca ahora?», que es la tarea real en el gimnasio; la gráfica mantiene su lugar pero con vida.
- **Datos**: el hero necesita `nSeries/nHechas` del entreno de hoy y los nombres de sus ejercicios; con `getEntreno(hoy)` (ya existe) basta para ese único entreno, sin el endpoint nuevo. PR en la lista y en la gráfica: endpoint nuevo (o solo `nPR` en el agregado). Tira semanal y media: cliente, con `getEntrenos` actual.
- **Esfuerzo**: 4 a 5 días (hero 1, tira 0,5, ecualizador SVG + tabla + animación 2, filas y pulido 1, háptica 0,5). Sin endpoint nuevo si el PR se pospone: 3,5 días.
- **Riesgos**: coste moderado (330 rects, aceptable en WebView; evitar animar `fill`); el hero depende de saber qué entreno está «en curso» (hoy no hay estado: se infiere como entreno de hoy con series sin hacer); con el mismo día con dos entrenos hay que decidir cuál es el hero; contraste ok.

## Dirección B · Constancia: calendario de calor (`direccion-B.png`)

- **Marcadores de la parte alta**: tres lecturas en dígitos 7 segmentos: racha de semanas con >= 3 sesiones, entrenos del mes, PRs de los últimos 30 días (con comparación).
- **Calendario de 12 semanas** (7 filas x 12 columnas, semanas en columnas, L arriba): cada día es una celda con 0 a 3 barritas encendidas según la carga (no solo tono: la altura/número de barras es el dato), esquina marcada con triángulo si hubo PR, hoy con marco lima, días futuros con borde discontinuo. Leyenda «menos / más carga». Tocar una celda abre el entreno o una hoja inferior con el día.
- **Series por grupo** (30 días): cinco barras horizontales de 24 segmentos con porcentaje en dígitos, la mayor en tinta.
- **Lista** de entrenos debajo (filas con PR); pierde el selector 7/30/90 en favor del calendario fijo (o se mantiene como filtro de la lista).
- Por qué: premia la constancia (el valor real a largo plazo en fuerza) y da «vida» con densidad de información, a costa de que la carga diaria detallada se lea menos.
- **Datos**: calendario solo con `getEntrenos` pidiendo 84 días (ya posible; la carga de 84 días son ~40 filas). Grupos musculares y PR: endpoint nuevo `getResumenEntrenos`. Racha y mes: cliente.
- **Esfuerzo**: 5 a 6 días (calendario 2, marcadores y racha 1, barras por grupo 1, endpoint + consulta + pruebas 1, tabla/aria y animación 1).
- **Riesgos**: 84 celdas x 3 barras = 252 rects (ligero); a11y de una rejilla: usar `role="grid"` con `aria-label` por celda («lunes 7 dic, Pierna, 9,8 t, récord») o tabla alternativa; el modelo mental de «semana empieza en lunes» y zonas horarias (calcular con día local); más ruido visual si hay pocos datos (cuentas nuevas: estado vacío propio).

## Dirección C · Progreso: gráfica protagonista (`direccion-C.png`)

- **Cabecera**: selector 7/30/90 días (el actual) justo bajo el título.
- **Gráfica grande** (~190 px) con lectura al deslizar: arriba, un marcador con dígitos de la columna seleccionada (`10,4 t`, nombre, fecha, series, etiqueta «3 PR» con tres pilotos), media y columna de hoy en lima. La selección inicial es el último entreno; al tocar o arrastrar se mueve (con háptica TICK).
- **Tres lecturas** en dígitos: total del periodo, sesiones, récords.
- **Anillo de grupos** de 48 marcas (como un anillo de LED) con leyenda lateral y porcentaje; los grupos se distinguen por longitud de marca y tono alternos y por el orden de lectura (no solo color), y tocar un tramo lo etiqueta.
- **Lista** con mini sparkline por fila (últimas 4 a 6 cargas del mismo nombre de entreno, última en tinta), para ver si ese tipo de sesión sube.
- Por qué: es la respuesta más directa a «la gráfica queda muy simple»: la gráfica pasa a ser la pantalla.
- **Datos**: sparkline por nombre de entreno: se calcula en el cliente agrupando las filas ya cargadas por `Nom` (con 90 días hay material; con 7 días no, así que el sparkline pide siempre 90 días). Anillo, PRs y series por entreno: endpoint nuevo.
- **Esfuerzo**: 6 a 8 días (gráfica interactiva con selección y teclado 3, anillo 1, sparklines 1, lecturas 0,5, endpoint 1, animación y pulido 1,5).
- **Riesgos**: es la más pesada: gestos de arrastre sobre un SVG dentro de una página con scroll vertical (riesgo de conflicto de gestos: usar `touch-action: pan-y` y empezar el scrub solo tras 150 ms o con barra de selección dedicada); anillo con 48 líneas (barato); densidad alta en 375 px: la lista queda casi fuera de la primera pantalla; hay que cuidar que no compita con el botón «Nuevo entreno».

---

## Comparativa rápida

| | A Hoy | B Constancia | C Progreso |
|---|---|---|---|
| Lo primero que ves | qué toca hoy | tu racha | tu carga |
| Gráfica | ecualizador 30 d | calendario 12 sem. + barras de grupo | ecualizador grande interactivo + anillo |
| Endpoint nuevo | opcional (solo PR) | sí (PR y grupos) | sí |
| Esfuerzo | 3,5 a 5 días | 5 a 6 días | 6 a 8 días |
| Riesgo | bajo | medio (a11y rejilla) | medio-alto (gestos) |

## Recomendación

Hacer **A como base** y tomar de C la gráfica interactiva en una segunda fase, más una pieza de B:

1. Fase 1 (3,5 días, sin backend): hero «Hoy» + tira semanal + ecualizador (con tabla alternativa, animación y háptica). Es lo que más cambia la sensación de la portada y la tarea real (continuar o empezar) queda a un toque del pulgar.
2. Fase 2 (+2 días): `getResumenEntrenos`, marca PR en columnas y filas, selección con lectura de C (sin el anillo).
3. Fase 3 opcional: el calendario de 12 semanas de B como pestaña «Constancia» o bloque plegable, y el anillo de grupos; ambos son aditivos.

Orden de recorte si hay prisa: primero la animación de entrada, luego las sparklines; no recortar la tabla alternativa ni `prefers-reduced-motion`.

## Notas de implementación comunes

- `SegDisplay` ya admite cifras y punto; añadir una prop `animate` (cuenta ascendente por redibujado de dígitos) y respetar reduced-motion.
- Para Chart.js: o abandonar Chart.js en esta vista (SVG propio, más control y menos peso) o un plugin `afterDatasetsDraw` que dibuje segmentos; el SVG propio es más sencillo de animar y de hacer accesible.
- Mantener el skeleton de carga con la forma de la gráfica (columnas apagadas) para evitar saltos de maquetación.
- Si se quiere probar de verdad antes: construir A tras una bandera de ajuste y medir fotogramas en el Pixel 7 (WebView) con la animación de entrada.
