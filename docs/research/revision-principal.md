# Revisión: rediseño de la página principal (B «Constancia» + tira semanal de A)

Fecha: 2026-12-18. Alcance: cambios sin commitear (backend `src/resumen.ts`, ruta `/api/getResumenEntrenos`, `src/schema.ts`, `src/__tests__/resumen.test.ts`; frontend `components/principal/*`, `composables/useResumenEntrenos.ts`, `utils/constancia.ts`, `views/Entrenos.vue`, `style.css`, `DESIGN.md`). Revisión solo de lectura: no se ha tocado código, no se ha hecho commit ni despliegue y en producción solo se han ejecutado SELECT.

## Veredicto: **GO-CON-CAMBIOS**

No hay bloqueantes. Los números que calcula el endpoint coinciden exactamente con la recomputación independiente sobre los datos reales del usuario 13. Antes de desplegar conviene corregir tres cosas: qué cuenta el marcador «PRs 30 d» (más de la mitad son empates), el total de «Series por grupo», que cuenta varias veces la misma serie, y los índices que faltan, porque cada carga de la portada lee unas 86 000 filas de D1.

## Verificación realizada

| Comprobación | Resultado |
|---|---|
| Raíz `yarn vitest run` | 15 ficheros, 258 tests en verde |
| mypr-fr `yarn vue-tsc -b` | sin errores |
| mypr-fr `yarn test` | 20 ficheros, 183 tests en verde |
| mypr-fr `yarn build` | correcto. `index` 181 KB (57,8 KB gzip), `chart` 155 KB (53,7 KB gzip), y esta última sigue con *modulepreload* |
| Código real `calcularResumen` ejecutado sobre una copia local de los datos del usuario 13 (node:sqlite, `ahora` = 2026-12-18, offset +60) | `racha {actual 4, mejor 12}`, `prs {total 278, ultimos30 21}`, `entrenosMes 7`, `entrenosTotal 166`, 21 días en la ventana, 13 grupos. Payload de 2,2 KB |
| SELECT independientes en producción (otra formulación: rangos sobre `Data`, `julianday` para semanas, `LEFT JOIN` para series, despivotado con CTE para grupos) | **Todo coincide**: los 21 días con sus series; semanas que cumplen 2968 a 2971 (racha 4; la 2967 solo tiene el 17-nov); mejor racha de 12 (2908 a 2919 y 2929 a 2940); 7 entrenos en diciembre; PR 278/21; grupos idénticos (Hombros 62, Quadriceps 61, …) |
| Calidad de los datos | 0 series huérfanas, 0 series con `UserId` distinto del de su entreno, 0 ejercicios con grupos repetidos, 0 series sin grupo en 30 días. Un `Entreno.Data = 0` (usuario 1), que no afecta. 369 de las 371 series de la ventana están `Completada` |
| DST | 0 entrenos del usuario 13 entre las 00:00 y las 01:00 en horario de verano (son los únicos que el offset fijo movería de día) |
| Pantallas con API simulada local y token falso (375x812; 360, 414 y 320 de ancho) | Sin desbordamiento horizontal a 360, 375 y 414. A 320 hay 3 px de desbordamiento (`.ver-tabla`). Celdas de 20,4 px (360), 21,7 px (375) y 24,9 px (414). Botones de día anterior y siguiente de 44 px. Teclado: flechas, Inicio y Fin funcionan, con una sola parada de tabulador y los días futuros bloqueados. Estados de error y de cuenta vacía correctos. El modo se guarda en `mypr_calendario_modo` |
| Contrastes (calculados con la fórmula WCAG) | cal-1 3,56; cal-2 5,18; cal-3 8,50; cal-4 13,45 contra n1. Entre pasos contiguos: 3,05 (0→1), 1,45, 1,64 y 1,58. **Lo que dice DESIGN.md es correcto** |
| Signo del offset | `-getTimezoneOffset()` devuelve +60 en España (comprobado en el navegador). Es correcto |
| Filtro por `UserId` | Todas las consultas filtran por `UserId`, también en los JOIN (`E.UserId = S.UserId`, `X.UserId = S.UserId`). `off` sale de un entero validado por zod (−840..840), así que no hay inyección |

## Hallazgos

### 1. «PRs 30 d · Vigentes» cuenta sobre todo empates, no récords nuevos. **Alta**
- Evidencia: `src/resumen.ts:105-113`. La serie lleva `PR=1` si **iguala o supera** la marca máxima (`src/index.ts:170-180`, `>=`) y la marca es solo el peso (o la cantidad si no usa peso), sin contar las repeticiones. En producción, **12 de los 21** «PRs» del usuario 13 en 30 días repiten una marca que ya había alcanzado en un entreno anterior. Además, si un ejercicio se queda varias sesiones en su máximo, suma una vez por sesión.
- Impacto: el marcador más visible de la portada infla los récords aproximadamente al doble. El usuario lo leerá como «he batido 21 récords».
- Arreglo: contar como récord del período cada (ejercicio, entreno) con `PR=1` cuando **no existe un entreno anterior** del mismo ejercicio con una marca igual o mayor. Equivale a quedarse, por ejercicio, con el primer entreno que alcanzó la marca vigente:
  ```sql
  SELECT COUNT(*) FROM (
    SELECT S.ExerciciId, MIN(E.Data) AS primera
    FROM Series S JOIN Entreno E ON E.EntrenoId = S.EntrenoId AND E.UserId = S.UserId
    WHERE S.UserId = ? AND S.PR = 1 GROUP BY S.ExerciciId
  ) WHERE date(primera + off, 'unixepoch') BETWEEN ? AND ?
  ```
  Si se prefiere mantener «vigentes», hay que cambiar el texto y el `aria-label` para que digan «marcas máximas igualadas o batidas». Hay que añadir un test con un empate entre entrenos distintos.

### 2. Sin índices: unas 86 000 filas leídas en D1 por cada carga de la portada. **Alta**
- Evidencia: en producción, `Series` y `Entreno` solo tienen los índices parciales de `ClientId`. `EXPLAIN QUERY PLAN` da `SCAN S` en la subconsulta correlacionada de `dias` (`src/resumen.ts:89-96`) y en los 5 UNION de `grupos` (`:117-127`). `rows_read` medido en producción: `dias` 52 781 (21 entrenos × 2 504 series de **todos** los usuarios), `grupos` 26 424, PR 3 010 ×2, el resto menos de 200. El tiempo es bajo (unos 2-3 ms por consulta), pero el coste crece con *entrenos en la ventana × series totales de la tabla*, y además se recarga tras cada borrado. En el plan gratuito de D1 (5 M filas/día) bastan unas 58 cargas de la portada al día.
- Arreglo: migración `0015` con `CREATE INDEX idx_series_user_entreno ON Series(UserId, EntrenoId);` y `CREATE INDEX idx_entreno_user_data ON Entreno(UserId, Data);`. Además, filtrar la ventana con rangos sobre la columna (`E.Data >= ? AND E.Data < ?`, con los límites calculados en JS a partir de `desde`, `hoy` y el offset) en lugar de `date(E.Data + off) >= ?`, para que se use el índice. `grupos` se puede reescribir con una sola pasada por Series y un despivotado `CASE`/`VALUES` en vez de 5 escaneos.

### 3. El total de «Series por grupo · 30 días» cuenta varias veces la misma serie. **Media**
- Evidencia: `BarrasGrupos.vue:11,18` suma `series` de **todos** los grupos. Con datos reales muestra «515» (`aria-label` «515 series en total»), cuando en 30 días hay 197 series: cada serie cuenta en cada grupo de su ejercicio (`resumen.ts:117-127`, que lo hace a propósito para las barras).
- Arreglo: quitar ese total o devolver desde el backend `seriesUltimos30` (un `COUNT(*)` real) y mostrar ese número. Las barras pueden seguir con la multiplicidad, pero hay que explicarlo en el título o en la ayuda.

### 4. Si falla un refresco, el error sustituye a datos buenos. **Media**
- Evidencia: `useResumenEntrenos.ts:12-17` pone `error` aunque ya haya `resumen`, y `Entrenos.vue:207` evalúa `errorResumen` **antes** que `resumen`. Tras borrar un entreno (`Entrenos.vue:159`), un fallo de red hace desaparecer marcadores, tira y calendario y deja «error sql query».
- Arreglo: mostrar el cuadro de error solo si `resumen === null`. En un refresco fallido, conservar los datos y avisar con un toast. De paso, sustituir el mensaje crudo del servidor por uno de producto («No se pudo cargar el resumen»).

### 5. Carrera entre cargas concurrentes. **Baja**
- Evidencia: `useResumenEntrenos.ts:11-21` no tiene número de petición. Si hay dos borrados seguidos (o montaje y borrado), gana la respuesta que llega **la última**, que puede no ser la última que se pidió, y la portada se queda con datos antiguos.
- Arreglo: un contador `const id = ++seq` y descartar la respuesta si `id !== seq`. Opcionalmente, `AbortController`.

### 6. Accesibilidad de la tira semanal: los `li` solo tienen `aria-label` y todo su contenido está oculto. **Media**
- Evidencia: `TiraSemanal.vue:23-28`. `aria-label` en un `listitem` no interactivo se ignora a menudo (TalkBack y VoiceOver) y los hijos son `aria-hidden`: el lector puede anunciar 7 elementos vacíos.
- Arreglo: poner el texto de `etiquetaCelda(c)` en un `<span class="sr-only">` dentro de cada `li` y quitar el `aria-label`.

### 7. Lectura del día: el anuncio sale duplicado y repite «series». **Baja**
- Evidencia: `CalendarioConstancia.vue:128-131`. Al moverse con flechas, el lector lee la etiqueta del botón enfocado y además la región `role="status"` («0 series, series, vie 11 dic · sin entreno»). La unidad `.lectura-ud` no está oculta.
- Arreglo: `aria-hidden="true"` en `.lectura-ud`. Desactivar la región viva cuando el cambio viene de un foco de teclado, o dejarla solo para los botones de día anterior y siguiente (`aria-live` solo cuando `pasoDia`).

### 8. En «Solo color», el marco de «hoy» no contrasta con el nivel 2. **Baja**
- Evidencia: `CalendarioConstancia.vue:203-204`. El aro `--led-amber` sobre `--cal-2` da 2,60:1, por debajo de 3:1. El cambio a `--on-amber` solo se aplica en los niveles 3 y 4.
- Arreglo: aplicar también `--on-amber` en `[data-nivel='2']` (5,66:1).

### 9. El offset es fijo por petición, así que el DST desplaza días históricos. **Baja**
- Evidencia: `resumen.ts:84-87` aplica el offset actual a todo el historial. Un entreno de verano entre las 00:00 y las 01:00 (CEST) cae en el día anterior con el +60 de invierno. Eso puede alterar la racha si cruza de domingo a lunes y mueve celdas del calendario de finales de septiembre y octubre. En producción afecta hoy a 0 entrenos.
- Arreglo: aceptarlo y documentarlo en el comentario del módulo, o enviar la zona IANA (`Intl.DateTimeFormat().resolvedOptions().timeZone`) y calcular el día local en JS a partir de una lista `(EntrenoId, Data)`, que con 166 filas es trivial.

### 10. El esqueleto de la lista reserva 200 px para la gráfica eliminada. **Baja**
- Evidencia: `Entrenos.vue:243` (`.sk-chart`) y `:375`. Provoca un salto de maquetación al cargar la lista.
- Arreglo: quitar `sk-chart` de ese esqueleto.

### 11. Chart.js no se ha aligerado y `roundedBarDataset` ha quedado muerto. **Baja**
- Evidencia: `DetalleEjercicio.vue:4-6` sigue usando Chart.js. Las rutas se importan de forma estática (`router/index.ts:2-9`), así que `dist/index.html:14` precarga `chart-*.js` (53,7 KB gzip) también en la portada. `chartTheme.ts:116` (`roundedBarDataset`) ya no tiene usos.
- Arreglo: cargar `DetalleEjercicio` de forma diferida (`component: () => import(...)`) y borrar `roundedBarDataset`. Así Chart.js sale del arranque, que es lo que pesa en el WebView del APK.

### 12. Objetivos táctiles del calendario. **Baja (aceptado con alternativa)**
- Evidencia: las celdas miden 20,4 px a 360 de ancho (paso de 23,4 px, que no llega al espaciado de 24 px de WCAG 2.5.8) y 21,7 px a 375. Los botones de día anterior y siguiente de 44 px son el control equivalente que permite la excepción de 2.5.8, así que se cumple.
- Arreglo: ninguno obligatorio. Sí arreglar el desbordamiento de 3 px a 320 de ancho (`.ver-tabla`: permitir que se ajuste a dos líneas o reducir el padding).

### 13. La preferencia de vista se guarda en localStorage, no «en las preferencias del usuario». **Baja**
- Evidencia: `constancia.ts:136-142` frente a `PLAN-apk.md` §5. En el APK se pierde si se borran los datos del WebView y no viaja entre dispositivos.
- Arreglo: aceptarlo (y actualizar el plan) o reflejarlo en Capacitor Preferences como ya se hace con el token.

### 14. Umbrales de nivel poco discriminantes para el usuario real. **Baja (diseño)**
- Evidencia: en la ventana, 11 de 21 días son nivel 4 (19 series o más) y solo 3 están por debajo del nivel 3. La parte alta de la rampa se satura.
- Arreglo: valorar umbrales relativos (cuartiles del propio historial) o subir el nivel 4 a 22 o más.

### 15. Cosas que se calculan y no se usan; `hoy` caduca. **Baja**
- Evidencia: `prs.total` y `dias[].cargaTotal` viajan en el payload pero no se muestran, y con la gráfica se ha perdido la carga diaria. `hoy` lo da el servidor y no se recalcula: si la app vuelve del segundo plano al día siguiente sin remontarse, marca «hoy» en el día anterior.
- Arreglo: recargar el resumen en `visibilitychange` o `App resume` si ha cambiado la fecha local. Decidir si la carga se muestra en la lectura del día («14 series · 7,8 t») o se elimina del payload.

## Tests: calidad y huecos
- Backend: buena cobertura de la racha (semana en curso, ruptura, mejor racha, lunes y domingo), de la ventana, del mes, del offset positivo, de PR en el mismo entreno, de grupos, del aislamiento por usuario, del 401 y del 400.
- Huecos: offset **negativo** (América) que cruce el día y el mes; ruta sin `tzOffsetMin`; empate de PR **entre entrenos distintos** (hallazgo 1); ejercicio archivado y ejercicio sin grupos; entreno con `Data` NULL o 0; que la mejor racha incluya la semana en curso; `hoy` en domingo y en lunes en el servidor.
- Frontend: buena cobertura de la lógica pura (niveles, rejilla, cambio de año, etiquetas, localStorage). **No hay tests de componentes**: teclado del calendario, cambio de modo, tabla alternativa, `useResumenEntrenos` (error, refresco, carrera), estados de `Entrenos.vue` (vacío, error, lista oculta con `entrenosTotal = 0`), ni del total de grupos (hallazgo 3).

## Lista previa al despliegue
1. Corregir los hallazgos 1, 2 (migración `0015` con índices, aplicada en `mypr-eu` **antes** del Worker) y 3. Recomendados también el 4 y el 6.
2. Añadir los tests de los huecos indicados (como mínimo, empate de PR entre entrenos y offset negativo).
3. `yarn vitest run` (raíz); en mypr-fr, `yarn vue-tsc -b`, `yarn test` y `yarn build`.
4. Desplegar **primero el Worker** (endpoint nuevo y aditivo; los clientes antiguos no lo usan) y **después** el frontend (Pages) y el APK. Con el orden inverso, la portada muestra el cuadro de error hasta que el Worker se actualice.
5. Comprobar el CSP del APK: `connect-src` ya incluye la URL de la API y no hace falta nada nuevo.

## Pruebas de humo tras el despliegue
1. `POST /api/getResumenEntrenos {tzOffsetMin: 60}` con sesión del usuario 13: `racha.actual` 4 (o la que corresponda ese día), `mejor` 12, `entrenosMes` coincide con un `SELECT COUNT(*)` del mes, `entrenosTotal` 166 o más.
2. La misma petición sin sesión devuelve 401, y con `tzOffsetMin: 99999` devuelve 400.
3. En D1, ver `rows_read` de la consulta de `dias` en el panel o con `wrangler d1 execute ... --json`: tras los índices debe bajar de unas 52 000 a menos de 1 000.
4. En la portada del móvil (web y APK): los tres marcadores, la tira con «hoy» enmarcado, el calendario con el último día entrenado en su nivel, el interruptor Detallada / Solo color que persiste al recargar, «Ver tabla», y las flechas con teclado externo o TalkBack.
5. Borrar un entreno, dejar pasar el plazo de deshacer y comprobar que la racha, el calendario y los entrenos del mes se actualizan. Borrar y deshacer y comprobar que no cambia nada.
6. Cuenta nueva sin entrenos: aparece el estado vacío con «Crear tu primer entreno» y no la lista.
7. Desconectar la red y recargar: el cuadro de error con «Reintentar» funciona al reconectar.
