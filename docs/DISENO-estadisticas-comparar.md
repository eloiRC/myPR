# DISEÑO: portada de Entrenos, página Estadísticas y página Comparar

Fecha: 2026-12-21; puesto al día el 2026-12-22 tras implementar y revisar P0, A1, A2, A3, B1, B2 y B3 (informes en `docs/research/revision-*.md`). Estado: **implementado y revisado, sin desplegar ni commit**. El documento describe lo REALMENTE implementado: donde la implementación se aparta del diseño original lo dice el propio texto («Implementado»). Despliegue: `docs/DESPLIEGUE-estadisticas-comparar.md`.

Fuentes: `PRODUCT.md`, `DESIGN.md`, `mypr-fr/src/views/Entrenos.vue`, `components/principal/*`, `components/plan/TarjetaPlanPortada.vue`, `utils/constancia.ts`, `utils/tiempoSesion.ts`, `offline/*`, `src/resumen.ts`, `src/index.ts`, `src/coachResumen.ts`, `src/medidas.ts`, `src/sesiones.ts` y las migraciones 0010-0022. Las consultas de §5.3 y el índice de pareja de §5.6 se han ejecutado en un SQLite local con datos mínimos; no se ha consultado producción.

---

## 0. Resumen y decisiones

1. **La portada se queda con cuatro cosas**: últimos 7 días, Plan, Comparar y la lista de entrenos . La Revisión semanal pasa al final de Estadísticas (se respondió con la recomendación de §9.1). Marcadores, calendario y barras por grupo se van a Estadísticas.
2. **«Últimos 7 días» = hoy y los 6 días anteriores** en la hora local del dispositivo. Hoy es siempre la última columna; no hay días futuros. Toda la tarjeta abre `/estadisticas`.
3. **Estadísticas (`/estadisticas`)** es una página con un solo rango que gobierna todo: 7 d, 30 d, 90 d, 1 año, todo o fechas a mano. Un único endpoint agregado, `POST /api/getEstadisticas`.
4. **Una serie cuenta si está hecha.** Hoy la portada cuenta también las planificadas sin hacer. Se unifica con la regla que ya usa el entrenador (`SERIE_VALIDA_SQL`), más una excepción para el día de hoy (§1.3).
5. **Récord = superar la mejor marca anterior del ejercicio** (kg si usa peso; reps, segundos o metros si no). La primera vez que se hace un ejercicio es «primera marca», no récord.
6. **Comparar (`/comparar`) exige tres pasos**: una persona crea un código, la otra lo acepta y la primera confirma quién es. No hay buscador de usuarios ni se muestran correos o ids. Cualquiera de las dos corta cuando quiere.
7. **Solo se comparten agregados por semanas cerradas** (lunes a domingo). Así ninguna combinación de fechas permite averiguar qué hizo la otra persona un día concreto.
8. **«Más constante» = más semanas cumplidas**, con al menos 2 días de entreno por semana, la misma regla que la racha de la app.
9. **Colores de Comparar**: tú, lima `#C8F23A`; la otra persona, azul `#5B9DFF`. Siempre acompañados de forma: círculo y trazo continuo frente a rombo, trazo discontinuo y trama.
10. **La duración pasa al servidor** con `Series.FetaEl` (migración 0023), la hora real en que se marcó cada serie. Los entrenos anteriores no tendrán duración: se enseña «sin datos», nunca una estimación.
11. **Estética**: decisión del usuario, **todas las pantallas nuevas usan la estética ACTUAL de la app** (paleta D, solo oscura), no el layout «Expresivo» que se llegó a explorar. Las únicas excepciones están en §1.1 y §4.7.
12. **Huso fijo en Comparar**: el servidor usa `Europe/Madrid` e IGNORA el `tzOffsetMin` del cliente (§4.5). Con un desfase elegible por quien consulta se averiguaba la hora exacta de los entrenos de la otra persona (hallazgo 1 de la revisión A3).
13. **Privacidad reforzada tras la revisión A3**: duración redondeada (5 min la media, 30 min el total), espera de 24 h para reactivar las marcas, límites de uso en códigos y en `datos`, apodo sin caracteres invisibles ni alfabetos mezclados (§4.1, §4.2, §5.7).

---

## 1. Reglas comunes

### 1.1 Estética

- **Implementado: la estética actual de la app en las tres pantallas** (decisión del usuario): paleta D, solo oscura, esquinas de 3 a 6 px, `SegDisplay` para las cifras protagonistas, Barlow Condensed en rótulos, sin halos ni degradados. No hay layout «Expresivo» ni nada del posible rediseño pixel y pastel.
- **Dos excepciones, ya escritas en `DESIGN.md`**, limitadas a `/comparar` (`views/Comparar.vue` importa `styles/comparar.css`, con clases `cmp-*`): el lima pinta datos (los tuyos) y aparece un azul con trama para la otra persona. Para que el lima signifique solo «tú» en la vista comparada, sus controles activos usan tinta `--n8` y el foco `--judge-white`.
- Datos de Estadísticas en `--n7` y el mayor en `--n8`; el calendario conserva la rampa `--cal-0..4`.

### 1.2 Días, zona horaria y rangos

- **Estadísticas y portada**: el cliente envía `tzOffsetMin = -new Date().getTimezoneOffset()` como hasta ahora (`desplazamientoLocalMin()`). El servidor convierte con `diaLocal`, `numeroDia` y `fechaDeNumero` de `src/resumen.ts`.
- Todos los rangos son **fechas locales inclusivas** `YYYY-MM-DD`. En SQL: `Data >= inicio(desde) AND Data < inicio(hasta + 1)`.
- Límite conocido, igual que hoy: se aplica el desplazamiento actual a todo el historial. Un entreno del otro horario estacional a menos de una hora de la medianoche puede caer en el día contiguo. Se acepta.
- **Comparar es la excepción**: el servidor decide el huso (`Europe/Madrid`, +60 o +120 min según el horario de verano real) y no hace caso del `tzOffsetMin` que reciba (§4.5).
- Un entreno pertenece al día de `Entreno.Data`, aunque se termine pasada la medianoche.

### 1.3 Qué cuenta (fuente única: `src/estadisticas/sesiones.ts`)

| Concepto | Definición |
|---|---|
| **Serie que cuenta** | `Completada = 1`; o cualquier serie de un entreno **de un día anterior a hoy** en el que no se marcó ninguna (entrenos antiguos o de quien no marca). En un entreno de hoy solo cuentan las marcadas. |
| **Sesión** | Entreno con al menos una serie que cuenta. Un entreno vacío no es una sesión. |
| **Día de entreno** | Día local con al menos una sesión. Dos sesiones el mismo día son un día. |
| **Volumen** | Suma de `Series.Carga` (kg × repeticiones equivalentes, `medidas.ts`) de las series que cuentan. Se muestra en toneladas con un decimal. |
| **Semana** | De lunes a domingo. |
| **Racha** | `calcularRacha` sin cambios: semanas seguidas con 2 o más días de entreno; la semana en curso no la rompe. |

Efecto visible: si alguien dejó un entreno vacío o tiene hoy series planificadas sin hacer, sus cifras pueden bajar respecto a las actuales. Los días pasados sin marcar siguen contando.

`Entreno.CargaTotal` (la lista de entrenos) no cambia y puede superar el volumen de Estadísticas si el entreno tiene series sin hacer.

---

## 2. Portada de Entrenos

### 2.1 Orden

1. Cabecera: «Mis entrenos» y «Nuevo entreno».
2. **Últimos 7 días** (pulsable, abre Estadísticas).
3. **Plan** (solo con acceso al entrenador, como ahora), justo debajo.
4. **Comparar**.
5. Lista por período, con su selector 7/30/90 actual.

**Implementado**: la Revisión semanal (`RevisionSemanal.vue`, solo con acceso al entrenador, mismo componente y comportamiento) ya no está en la portada: vive al final de `/estadisticas`.

Para quien no tiene entrenador, Comparar queda directamente bajo los 7 días.

### 2.2 Wireframe (360-412 px)

```
┌────────────────────────────────────────┐
│ MIS ENTRENOS          [+ NUEVO ENTRENO]│  lima: única acción principal
│                                        │
│ ┌────────────────────────────────────┐ │
│ │ ÚLTIMOS 7 DÍAS     ESTADÍSTICAS  › │ │  toda la tarjeta es el enlace
│ │                                    │ │
│ │  ▁▁   ▁▁   ▁▁   ▁▁   ▁▁   ▁▁  ┌──┐ │ │
│ │  ▁▁   ▆▆   ▁▁   ▆▆   ▁▁   ▁▁  │▁▁│ │ │  4 barras por día = nivel 0-4
│ │  ▁▁   ▆▆   ▁▁   ▆▆   ▁▁   ▆▆  │▆▆│ │ │
│ │  ▁▁   ▆▆   ▁▁   ▆▆   ▁▁   ▆▆  │▆▆│ │ │
│ │  M    X    J    V    S    D   │L │ │ │  hoy, siempre a la derecha
│ │  15   16   17   18   19   20  └21┘ │ │
│ ├───────────┬───────────┬────────────┤ │
│ │ SESIONES  │ SERIES    │ VOLUMEN    │ │
│ │  4        │  58       │  21.4 T    │ │  SegDisplay en tinta
│ ├───────────┴───────────┴────────────┤ │
│ │ Racha: 6 semanas · 2 récords       │ │
│ └────────────────────────────────────┘ │
│ ┌────────────────────────────────────┐ │
│ │ ▦  PLAN                          › │ │
│ │    Base Hyrox · Semana 3 de 6      │ │
│ └────────────────────────────────────┘ │
│ ┌────────────────────────────────────┐ │
│ │ ⇄  COMPARAR            [1 AVISO] › │ │
│ │    Tus semanas frente a las de otra│ │
│ │    persona                         │ │
│ └────────────────────────────────────┘ │
│ ────────────────────────────────────── │
│ [‹]  7 DÍAS  [30 DÍAS]  90 DÍAS    [›] │
│  12 ENTRENOS                           │
│  ENTRENO #84   20/12/2026   5.2 T  › ⋮ │
└────────────────────────────────────────┘
```

### 2.3 Tarjeta «Últimos 7 días» (`UltimosSieteDias.vue`, nuevo)

- **Ventana**: `hoy` es el mayor entre `resumen.hoy` y el día local del dispositivo. Función pura `ultimosDias(dias, hoy, 7)` en `utils/constancia.ts`; devuelve 7 `CeldaDia` del más antiguo a hoy.
- **Datos**: salen de `resumen.dias` (84 días, ya en la respuesta y en la instantánea offline). Sesiones = suma de `entrenos`; series = suma de `series`; volumen = suma de `cargaTotal` / 1000.
- **Tira**: dibujo propio de 4 barras por día según `nivelDeSeries`, encendidas en `--n7`; hoy con marco de 2 px y barras lima. La inicial de cada columna sale de su fecha (`INICIALES_SEMANA[c.fila]`), no de su posición. Debajo, el número del día.
- **Pie**: `Racha: N semanas`; si es 0, `Racha: 2 días esta semana para empezarla`. Añade `· N récords` si llega `prs.ultimos7 > 0`; si el campo no llega, se omite.
- **Pulsable sin anidar controles**: `<section>` con posición relativa; el título contiene un `RouterLink` cuyo `::after` cubre la tarjeta. Nombre accesible: «Últimos 7 días: ver estadísticas». Hover `--n2` y borde `--n5`; foco de 2 px en `--judge-white` alrededor de toda la tarjeta; al pulsar, `translateY(1px)`.
- Lista `<ul>` con `etiquetaCelda(c)` para lectores de pantalla en cada día.
- Destino: `/estadisticas`, con 30 días por defecto.

### 2.4 Tarjeta «Comparar» (`TarjetaCompararPortada.vue`, nuevo)

- Misma construcción que `TarjetaPlanPortada.vue`: enlace completo, mínimo 44 px, icono Lucide `ArrowLeftRight` en `--n7`. El icono no va en lima para no competir con «Nuevo entreno».
- Texto secundario:
  - sin relaciones: «Tus semanas frente a las de otra persona»;
  - con una activa: «Con Marta»; con varias: «Con 3 personas»;
  - con algo por confirmar: «Marta ha usado tu código» y la etiqueta «1 aviso».
- El estado llega en `resumen.comparar = { activas, porConfirmar, apodo }`. **Si el campo no llega, la tarjeta no se muestra**: el Worker o la migración aún no están.

### 2.5 Estados

| Estado | Qué se ve |
|---|---|
| **Cargando** sin nada guardado | Esqueletos: 11 rem para los 7 días y 4 rem para Plan. Los de marcadores y calendario desaparecen. |
| **Con instantánea** | Se pinta al instante y se refresca detrás, como hoy. |
| **Sin conexión** | Datos guardados y la píldora «Sin conexión». Si la instantánea es de un día anterior, la ventana se mueve a hoy, los días sin información quedan apagados y bajo la tira se lee «Datos del 19 dic». Un entreno sin sincronizar aparece en la lista como «Pendiente» y entra en la tira al confirmarse. |
| **Error** sin datos | Caja de error actual con «Reintentar». Plan, Comparar y la lista no dependen de ella. |
| **Usuario nuevo** (`entrenosTotal === 0`) | El vacío actual: «Aún no hay entrenos: empieza el primero» y el botón. Debajo, Plan y Comparar si proceden. |
| **7 días sin entrenar**, con historial | Tira apagada, ceros y «Último entreno: vie 4 dic». Si no hay ninguno en 84 días: «Último entreno: hace más de 12 semanas». Sin reproche ni color de alarma. |

**Cambio estructural obligatorio**: `TarjetaPlanPortada` y `RevisionSemanal` están hoy dentro del `v-else-if="resumen"`. Salen de ese bloque para que un fallo del resumen no las oculte.

---

## 3. Página Estadísticas

Ruta `/estadisticas`, nombre `estadisticas`, título «Estadísticas», `requireAuth`. En la barra inferior queda activa «Entrenos».

### 3.1 Wireframe

```
┌────────────────────────────────────────┐
│ [←] ESTADÍSTICAS                       │
│ ┌────────────────────────────────────┐ │
│ │ 7 D │[30 D]│ 90 D │1 AÑO│TODO│ [▦] │ │  ▦ = elegir fechas
│ └────────────────────────────────────┘ │
│        22 nov – 21 dic · 30 días       │
│                                        │
│ ┌─────────────────┬──────────────────┐ │
│ │ SESIONES        │ SERIES           │ │
│ │  14             │  212             │ │
│ │ +2 que antes    │ −8 que antes     │ │
│ ├─────────────────┼──────────────────┤ │
│ │ VOLUMEN         │ TIEMPO MEDIO     │ │
│ │  78.3 T         │  62 MIN          │ │
│ │ +4,1 t que antes│ 9 de 14 medidas  │ │
│ └─────────────────┴──────────────────┘ │
│ ┌────────────────────────────────────┐ │
│ │ CONSTANCIA          14 de 30 días  │ │
│ │ L ▪▪▫▪▫▪▪▫▪▪▪▪                     │ │
│ │ M ▫▫▪▫▪▫▫▪▫▫▫▫   fuera del rango:  │ │
│ │ …                atenuado          │ │
│ │ Racha 6 semanas · Mejor 11         │ │
│ │ Menos ▫▪▪▪▪ Más       [VER TABLA]  │ │
│ └────────────────────────────────────┘ │
│ ┌────────────────────────────────────┐ │
│ │ RÉCORDS   [EN ESTAS FECHAS│SIEMPRE]│ │
│ │ [TODOS] [PESO] [REPS] [TIEMPO]     │ │
│ │ SENTADILLA            100 KG × 5 › │ │
│ │ 12 dic · +5 kg                     │ │
│ │ PLANCHA                   1:45   › │ │
│ │ 3 dic · +15 s                      │ │
│ │ [VER LOS 7 RÉCORDS]                │ │
│ │ Primeras marcas: Hip thrust, Remo  │ │
│ └────────────────────────────────────┘ │
│ ┌────────────────────────────────────┐ │
│ │ POR GRUPO      [SERIES│VOLUMEN]    │ │
│ │ PECTORAL   ▮▮▮▮▮▮▮▮▮▮▮▯  48     ⌄ │ │
│ │ DORSAL     ▮▮▮▮▮▮▮▮▮▯▯▯  39     ⌄ │ │
│ │   Remo en polea          21 series │ │  fila desplegada
│ │   Dominadas              18 series │ │
│ │ [VER LOS 11 GRUPOS]                │ │
│ │ Una serie cuenta en cada grupo de  │ │
│ │ su ejercicio.                      │ │
│ └────────────────────────────────────┘ │
└────────────────────────────────────────┘
```

### 3.2 Selector de rango (`SelectorRango.vue`, compartido con Comparar)

| Preset | Rango | Nombre accesible |
|---|---|---|
| `7 D` | hoy y 6 días antes | «Últimos 7 días» |
| `30 D` (por defecto) | hoy y 29 antes | «Últimos 30 días» |
| `90 D` | hoy y 89 antes | «Últimos 90 días» |
| `1 AÑO` | hoy y 364 antes | «Último año» |
| `TODO` | desde la primera sesión | «Todo el historial» |

- Mismo dibujo que el interruptor de período actual, con texto de 0,95 rem y botones de 44 px de alto. El sexto botón, de 44 px, lleva el icono `CalendarRange` y se llama «Elegir fechas». A 360 px quedan unos 52 px por preset; por debajo de 340 px el calendario pasa a la línea siguiente.
- **Personalizado**: `BottomSheet` con dos `<input type="date">` nativos («Desde», «Hasta»), «Aplicar» y «Cancelar». `max` = hoy; `hasta` se ajusta a hoy; si `desde > hasta`, el error aparece bajo el campo y «Aplicar» no cierra.
- **Estado en la URL**: `?r=7d|30d|90d|1a|todo` o `?desde=…&hasta=…`. Se cambia con `router.replace`, así volver atrás sale de la página. Un valor inválido equivale a `30d`.
- Al cambiar, se mantiene lo anterior atenuado con `aria-busy="true"` hasta que llega la respuesta. Las respuestas atrasadas se descartan con el contador de `useResumenEntrenos`. Se anuncia una vez: «Últimos 90 días: 38 sesiones, 590 series».

### 3.3 Cifras del rango (`CifrasRango.vue`)

- Sesiones, series, volumen y tiempo medio por sesión, con `SegDisplay` en tinta.
- **Comparación** con el período inmediatamente anterior de igual longitud: «+2 que antes», «Igual que antes». Texto neutro `--n6`, sin verde ni rojo: menos volumen puede ser una descarga. No aparece en «Todo» ni si el período anterior empieza antes de la primera sesión.
- **Tiempo medio**: solo con 3 o más sesiones medidas (§5.5). Siempre dice la cobertura, «9 de 14 medidas». Sin datos: «—» y «Se mide desde ahora al marcar cada serie». Ayuda bajo la tabla: «De la primera a la última serie marcada».

### 3.4 Calendario (`CalendarioConstancia.vue`, ampliado)

Props nuevas, todas opcionales para no romper el uso actual: `rango?: { desde, hasta }`, `semanas?: number`, `fin?: string`, `titulo?: string`.

| Rango | Calendario |
|---|---|
| Hasta 12 semanas | 12 columnas que terminan en la semana de `hasta`. Días fuera del rango: mismo nivel al 35 % de opacidad y «fuera de las fechas» en la etiqueta. |
| 13 a 16 semanas (incluye 90 d) | Las semanas necesarias, repartidas en el ancho. |
| 17 a 53 semanas (incluye 1 año) | Celdas fijas de 14 × 14 px y 3 px de hueco, con desplazamiento horizontal que empieza en la semana más reciente. La columna L-D queda fija a la izquierda. |
| Más de 53 semanas o «Todo» | Un año natural por vista, con «Año anterior» y «Año siguiente» de 44 px y el año en medio. |

- El recuento «14 de 30 días» se refiere siempre al rango. `diasEntrenados` recibe solo las celdas de dentro.
- La racha actual y la mejor son de todo el historial y no cambian con el rango; por eso llevan su propio rótulo.
- Se conservan la rejilla `role="grid"` con foco itinerante, la leyenda y «Ver tabla». La tabla lista los días del rango y es la vía táctil cómoda en la vista de un año, donde las celdas son menores de 44 px.
- Al enfocar una celda con teclado en la vista ancha se desplaza hasta ella (`scrollIntoView({ block: 'nearest', inline: 'nearest' })`). La animación de entrada se desactiva con más de 16 columnas.

### 3.5 Récords (`RecordsRango.vue`)

**Definición.** La marca de un ejercicio es la que ya usa la app (`columnaMarca`): kg si usa peso; si no, reps, segundos o metros. Dentro del rango hay récord cuando la mejor marca de una sesión **supera estrictamente** la mejor de todas las sesiones anteriores, también las previas al rango. Igualar no cuenta. Más repeticiones con el mismo peso tampoco: se conserva la regla actual.

**«En estas fechas»**
- Una fila por ejercicio, con su último récord del rango: nombre, marca, fecha y mejora respecto a la marca con la que empezó el rango. Si mejoró varias veces: «3 veces».
- Con peso se muestra también la cantidad de esa serie: «100 kg × 5», «40 kg × 30 m». A igual peso se elige la serie con más cantidad.
- Orden: más reciente primero. Cinco filas y «Ver los N récords».
- **Primeras marcas**: línea aparte con los ejercicios hechos por primera vez, sin sumar al recuento.
- Vacío: «Sin récords en estas fechas.» y el último anterior al rango, si existe: «El último: Sentadilla, 3 nov».

**«Siempre»**
- Marca vigente de cada ejercicio y el día en que se alcanzó por primera vez. No depende del rango y lo dice: «De todo el historial».
- Se pide al pulsar la pestaña (`POST /api/getRecords`). Incluye archivados con la etiqueta «Archivado». Buscador por nombre a partir de 12 ejercicios.

Filtro por medida (Todos, Peso, Reps, Tiempo, Distancia): solo aparecen las medidas presentes y solo si hay más de una. Cada fila abre `/ejercicio/:id`. Las marcas usan `utils/medidas.ts`. Los récords van en tinta de jueces.

La cifra puede diferir de `Exercici.PR`: esa columna también se actualiza al **crear** una serie pesada que luego no se hace. Aquí solo cuentan las hechas.

### 3.6 Por grupo muscular (`BarrasGrupos.vue`, ampliado)

- Props nuevas opcionales: `titulo`, `limite` (5), `modo: 'series' | 'volumen'`, `ejercicios`, `semanas`. Se quita el texto fijo «30 días».
- Cinco grupos y «Ver los N grupos».
- **Cada fila se despliega** (`<button aria-expanded>`) con los ejercicios que la componen y sus series. Se calcula en el cliente.
- Interruptor Series / Volumen. En volumen no se muestran grupos con 0 kg y se avisa: «Los ejercicios sin peso no suman volumen».
- Con rangos de 14 días o más, cada fila añade la media semanal en texto: «48 · 11 por semana».
- Se mantiene la nota: una serie cuenta en cada grupo de su ejercicio. El total de la cabecera son series distintas.

### 3.7 Carga, caché y sin conexión

- **Un endpoint para el rango y otro para «Siempre»** (§5). Cambiar entre Series y Volumen, filtrar o desplegar no pide nada al servidor.
- `useEstadisticas.ts`: enseña primero lo guardado y refresca detrás. Guarda los **6 últimos** rangos en `localStorage`, clave `mypr_estadisticas:<userId>:<rango>`, con `guardadoEn`. No se toca IndexedDB, para no cambiar la versión de la base. Si el almacenamiento está lleno, sigue solo en memoria.
- La clave se añade a la limpieza de `logout()` en `stores/auth.ts`.
- Al vaciarse la cola offline (`offline.alVaciarse`) se vuelve a pedir el rango visible.
- Sin red y con copia: se muestra con «Actualizado el 19 dic, 18:40». Sin copia: «Necesita conexión para ver estas fechas» y se ofrecen los rangos guardados.
- **Worker antiguo** (404): «Las estadísticas estarán disponibles en breve», sin error rojo.

### 3.8 Otros estados

- Sin ningún entreno: vacío con «Tus estadísticas empiezan con el primer entreno» y el botón que lo crea.
- Rango sin sesiones: cifras a cero, calendario visible, Récords y Grupos con su frase de vacío y el botón «Ver 90 días».
- Primera carga: esqueletos con la forma de los cuatro bloques.

### 3.9 Accesibilidad

- `h1` y un `h2` por bloque; al entrar, el foco va al `h1` (`tabindex="-1"`), como en Plan.
- Toda gráfica tiene equivalente en texto: tabla del calendario y cifras en las filas de grupos.
- Objetivos de 44 px salvo las celdas del calendario, cuya alternativa es la tabla.
- Zoom de texto al 200 %: las cuatro cifras pasan a una columna. Nada se recorta con `ellipsis` si no tiene el texto completo en otro sitio.
- `prefers-reduced-motion`: sin entradas escalonadas.

---

## 4. Página Comparar

Ruta `/comparar`, nombre `comparar`, título «Comparar», `requireAuth`. Una sola ruta: la persona elegida va en estado de memoria, no en la URL.

### 4.1 Modelo de privacidad

Hoy no existe relación alguna entre cuentas. Principios:

1. **Nadie encuentra a nadie.** Sin buscador, sugerencias ni lista de usuarios. Solo se conecta quien recibe un código por fuera de la app.
2. **Consentimiento de los dos y confirmación de identidad.** Crear el código y aceptarlo son los dos consentimientos. La confirmación final evita que un código reenviado conecte a quien no se esperaba.
3. **Simétrico.** Cada parte ve de la otra exactamente lo mismo que comparte.
4. **Mínimo.** Agregados por semanas cerradas y ejercicios que hacen los dos.
5. **Revocable al momento**, por cualquiera, sin que la otra parte pueda impedirlo.

**Qué se comparte y qué no** (este texto, resumido, se muestra antes de crear y antes de aceptar un código):

| Se comparte | No se comparte nunca |
|---|---|
| Apodo elegido para comparar | Correo, id de usuario, fecha de alta |
| Sesiones y series totales del período | Entrenos, sus nombres, notas o puntuación |
| Qué semanas llegaron a 2 días de entreno | Qué días u horas se entrenó |
| Duración media y total **redondeadas** (la media a 5 min, el total a 30 min) y cuántas sesiones la tienen | Duración de una sesión concreta |
| Series por zona del cuerpo | Volumen en kg, RIR, descansos |
| Mejor marca y mejora **en ejercicios que hacen los dos** (se puede desactivar) | Ejercicios que solo hace una persona, ni siquiera cuántos son |
| | Plan, memoria, chat o resúmenes del entrenador |

- **Marcas opcionales y recíprocas**: cada persona tiene el ajuste «Compartir mis marcas». Si cualquiera lo desactiva, ninguna ve la sección de ejercicios. El resto sigue.
- **Implementado, espera de 24 h**: apagar las marcas es inmediato; volver a encenderlas solo se puede 24 h después de apagarlas (409 `marcas_espera`, con `reintentarEnSeg`). Sin ella se podían activar un instante, ver las marcas de la otra persona y apagarlas otra vez. La cuenta atrás empieza al apagarlas, también si se apagaron al crear el código o al aceptarlo.
- **Semanas cerradas**: el servidor redondea cualquier rango a semanas completas ya terminadas (lunes a domingo, hasta el último domingo pasado; la semana en curso nunca entra, ni siquiera un domingo). Restar dos consultas nunca da menos de una semana. **Implementado**: la duración se redondea en el servidor (media a 300 s, total a 1.800 s) para que restar dos rangos no dé la duración exacta de una sesión.
- **El entrenador IA no accede** a la relación ni a los datos de la otra persona. No se crea ninguna herramienta para ello.
- **Riesgo residual que se acepta**: quien esté conectado puede crear un ejercicio con un nombre concreto y registrar una serie para saber si la otra persona también lo hace. Se limita a relaciones confirmadas y a ejercicios con al menos **2 sesiones de cada una** en el período.

### 4.2 Estados de una relación

```
 (nada) ──A crea código──> INVITADA ──B lo acepta──> POR_CONFIRMAR ──A confirma──> ACTIVA
                              │  caduca a las 72 h        │  caduca a los 7 días        │
                              └────── A cancela ──────────┴── A rechaza / B retira ─────┴─ cualquiera termina
                                                   │
                                                   v
                                             fila BORRADA
```

- Solo `ACTIVA` da acceso a datos. En `POR_CONFIRMAR` cada parte ve únicamente el apodo de la otra.
- Terminar **borra** la fila. A la otra persona la relación deja de aparecerle, sin aviso. Volver a comparar exige un código nuevo.
- **Implementado, `terminar` NO es idempotente**: la primera llamada borra y responde `{ ok: true }`; la segunda (o la de quien llega tarde porque la otra persona ya cortó) recibe **404**, igual que una relación ajena o inexistente. El cliente trata ese 404 como éxito: quita la relación de pantalla y refresca el estado.
- **Límites de uso** (cada uno con su motivo estable en el cuerpo del error):

| Límite | Valor | Respuesta |
|---|---|---|
| Códigos abiertos por cuenta | 3 | 409 `limite_abiertos` |
| Códigos creados al día | 10 | 409 `limite_diario` |
| Relaciones (por confirmar o activas) por cuenta | 10 | 409 `limite_relaciones` |
| Intentos fallidos de código (`codigo` y `aceptar`) | 10 cada 15 minutos por cuenta; la reserva es atómica, una ráfaga no lo supera | 429 con `Retry-After` y `reintentarEnSeg` |
| Consultas a `datos` | 60 cada 15 minutos por cuenta (solo cuentan las peticiones autorizadas) | 429 con `motivo: "uso"` y `reintentarEnSeg` |

- **Apodo**: de 2 a 20 **caracteres** (puntos de código, igual en cliente y servidor), normalizado a NFC y recortado. Se rechazan caracteres de control y de formato, separadores de línea, las letras «relleno» invisibles (U+115F, U+1160, U+3164, U+FFA0), el braille en blanco, el unión de grafemas, los selectores de variación, más de dos marcas combinantes seguidas y mezclar latino con cirílico o griego; debe haber una letra o un número. Un apodo no válido da 400 y el cliente lo valida antes con la misma regla (`errorApodo`). No identifica a nadie: quien intercepte un código puede llamarse «Marta»; por eso la confirmación pide comprobar fuera de la app que es quien se esperaba.

### 4.3 Conectar: wireframes

```
 SIN NADIE                                CREAR CÓDIGO (hoja inferior)
┌──────────────────────────────────┐    ┌──────────────────────────────────┐
│ [←] COMPARAR                     │    │ TU APODO                         │
│                                  │    │ [ Eloi__________________ ]       │
│   TÚ ●━━━━━━   ◆╌╌╌╌╌╌ ?        │    │ Es lo único que se verá de tu    │
│                                  │    │ cuenta.                          │
│ Compara tu constancia, tus       │    │                                  │
│ marcas y tu reparto con alguien  │    │ OS ENSEÑARÉIS                    │
│ de confianza.                    │    │ · Sesiones, series y duración    │
│                                  │    │   por semanas                    │
│ [      INVITAR A ALGUIEN     ]   │    │ · Series por zona del cuerpo     │
│ [      TENGO UN CÓDIGO       ]   │    │ [x] Marcas en ejercicios comunes │
│                                  │    │ Nunca: correo, notas, días ni    │
│ Nadie puede buscarte. Solo se    │    │ conversaciones con el entrenador.│
│ conecta quien tenga tu código.   │    │ [        CREAR CÓDIGO        ]   │
└──────────────────────────────────┘    └──────────────────────────────────┘

 CÓDIGO CREADO                            CONFIRMAR (quien invitó)
┌──────────────────────────────────┐    ┌──────────────────────────────────┐
│ TU CÓDIGO                        │    │ MARTA HA USADO TU CÓDIGO         │
│   K7QM-3XRT-9P                   │    │ ¿Es la persona que esperabas?    │
│ Caduca el jue 24 dic, 18:40.     │    │ Aún no ve ninguno de tus datos.  │
│ Sirve para una sola persona.     │    │ [     SÍ, COMPARAR           ]   │
│ [COPIAR] [COMPARTIR] [ANULAR]    │    │ [     NO ES QUIEN ESPERABA   ]   │
└──────────────────────────────────┘    └──────────────────────────────────┘
```

- **Tengo un código**: campo único que acepta minúsculas, espacios y guiones. «Continuar» muestra el apodo de quien invita y la lista de lo que se comparte; ahí se escribe el apodo propio, se decide sobre las marcas y se pulsa «Aceptar». Después: «Falta que Eloi confirme. Te aparecerá aquí».
- Código inválido, caducado o usado: el mismo mensaje, «Ese código no vale o ha caducado. Pide uno nuevo». El propio: «Ese código es tuyo: envíaselo a la otra persona».
- «Compartir» usa `navigator.share` si existe; si no, el botón no aparece. El texto incluye el código e instrucciones, sin enlace: hoy el APK no abre enlaces de la app y el login no conserva el destino.
- El código se guarda solo como hash: al cerrar la hoja no se puede volver a ver. La hoja lo avisa y siempre se puede anular y crear otro.
- El apodo tiene de 2 a 20 caracteres (reglas en §4.2) y no tiene que ser único. El servidor no dice si otro usuario lo tiene.

### 4.4 Comparación: wireframe

```
┌────────────────────────────────────────┐
│ [←] COMPARAR                       [⚙] │  ⚙ = gestionar conexiones
│ [● TÚ]  frente a  [◆ MARTA ⌄]          │  ⌄ solo si hay varias
│ [4 SEM│[12 SEM]│1 AÑO│TODO│ ▦ ]        │
│ 28 sep – 20 dic · 12 semanas cerradas  │
│                                        │
│ ┌────────────────────────────────────┐ │
│ │ QUIÉN ES MÁS CONSTANTE             │ │
│ │ MARTA, POR UNA SEMANA              │ │
│ │ ● TÚ     9 de 12                   │ │
│ │ ■■□■■■□■■□■■                       │ │  lleno = 2 días o más
│ │ ◆ MARTA  10 de 12                  │ │
│ │ ▨▨▨□▨▨▨▨▨□▨▨                       │ │  trama = azul
│ │ Racha más larga: 3 · 5 semanas     │ │
│ │ [VER TABLA]                        │ │
│ └────────────────────────────────────┘ │
│ ┌────────────────────────────────────┐ │
│ │ RITMO              ● TÚ    ◆ MARTA │ │
│ │ Entrenos/semana     3,1      2,8   │ │
│ │ ▬▬▬▬▬▬▬▬▬▬▬▬ / ▨▨▨▨▨▨▨▨▨▨▨        │ │
│ │ Series/semana       52       47    │ │
│ │ Duración media    62 min   48 min  │ │
│ │ Duración total    38 h     26 h    │ │
│ │ Medidas: 37 de 37 · 33 de 34       │ │
│ └────────────────────────────────────┘ │
│ ┌────────────────────────────────────┐ │
│ │ TRABAJO POR ZONA [SERIES│REPARTO %]│ │
│ │              Pecho                 │ │
│ │     Espalda    ·    Hombros        │ │
│ │            ╱●━━◆╲                  │ │
│ │ Femoral   ◆  ╳   ●   Brazos        │ │
│ │ y glúteo   ╲●╌╌◆╱                  │ │
│ │     Gemelos    ·    Core           │ │
│ │            Cuádriceps              │ │
│ │ [VER TABLA]                        │ │
│ └────────────────────────────────────┘ │
│ ┌────────────────────────────────────┐ │
│ │ EJERCICIOS EN COMÚN · 6            │ │
│ │ PRESS BANCA                        │ │
│ │ ● 82,5 kg × 6      ◆ 55 kg × 8     │ │
│ │ +2,5 kg            +5 kg           │ │
│ │ [VER LOS 6]                        │ │
│ └────────────────────────────────────┘ │
│ ┌────────────────────────────────────┐ │
│ │ ENTRE LOS DOS                      │ │
│ │ 71 SESIONES · 1.188 SERIES         │ │
│ │ 8 semanas cumplidas a la vez       │ │
│ └────────────────────────────────────┘ │
└────────────────────────────────────────┘
```

Las dos marcas que identifican a cada persona (● y ◆) van en todas las secciones, así que no hace falta recordar el color.

### 4.5 Período

- Presets: 4 semanas, **12 semanas** (por defecto), 1 año (52 semanas), Todo (máximo 156 semanas) y fechas a mano.
- El final es siempre el último domingo pasado. Texto fijo bajo el selector: «Semanas cerradas, hasta el domingo 20 dic».
- Las fechas a mano se amplían al lunes y al domingo de sus semanas y se recortan al último domingo cerrado. La hoja enseña el resultado antes de aplicar: «Se comparará del 2 nov al 13 dic».
- **Inicio justo**: el período empieza como pronto en la primera semana **completa** en la que ambos ya usaban la app; es decir, el lunes igual o posterior a la primera sesión de quien empezó más tarde. Si recorta, se explica: «Desde el 9 nov, cuando los dos ya registrabais entrenos».
- **Implementado: huso fijo `Europe/Madrid`**. Los límites de semana y día los decide el servidor (`offsetMadridMin`, +60 en invierno y +120 en verano, con el desfase de «ahora» aplicado a todo el período, como en el resto de la app). El `tzOffsetMin` de la petición se sigue aceptando por compatibilidad pero **se ignora**: la respuesta es idéntica con cualquier valor. Consecuencia conocida: en verano, lo entrenado entre las 00:00 y la 01:00 locales cuenta en el día anterior; y quien viva en otro huso verá los límites en hora de Madrid. No se guarda la zona horaria de nadie.
- `periodo.recorte` explica por qué el inicio no es el pedido: `"inicio"` (empezó más tarde la persona que se incorporó después) o `"maximo"` (más de 156 semanas, se conserva el final); `recortado` es verdadero si hay cualquiera de los dos. Si no hay una semana común completa, `periodo` es `null` y `disponibleDesde` trae el lunes en que habrá una.

### 4.6 Métricas

**Quién es más constante** (primera tarjeta)

- Semana cumplida: 2 días de entreno distintos o más (`MIN_DIAS_SEMANA_RACHA`). Entrenar 6 días una semana no compensa otra en blanco.
- Gana quien tiene más semanas cumplidas. Desempate: racha más larga dentro del período. Si persiste: «Vais iguales».
- Con menos de 4 semanas comunes no hay veredicto: «Con 4 semanas en común diremos quién es más constante». Se enseña el recuento.
- Tira de una celda por semana: cumplida llena, no cumplida solo con borde. Con más de 26 semanas se sustituye por una barra «41 de 52». La tabla da semana y sí/no de cada persona.

**Ritmo**

- Entrenos por semana = sesiones / semanas del período, con un decimal. Es la media que pidió el usuario e incluye las semanas en blanco.
- Series por semana, igual.
- Duración media y total solo con 3 sesiones medidas o más por persona (con menos, `mediaSeg` y `totalSeg` llegan `null` y `medidas` indica cuántas hay). Si alguien no llega: «Sin datos suficientes». Si la cobertura es menor del 80 %, el total lleva «al menos». **Implementado: llegan redondeadas** (media a múltiplos de 5 min, total a múltiplos de 30 min); por eso las cifras de Comparar no coinciden al minuto con las de Estadísticas.
- **La duración no declara ganador**: más tiempo no es mejor.

**Trabajo por zona**

- Ocho zonas fijas; con los 14 grupos del catálogo las etiquetas no caben en 360 px. En el sentido de las agujas del reloj: Pecho, Hombros, Brazos, Core, Cuádriceps, Gemelos, Femoral y glúteo, Espalda.
- **Implementado**: `src/comparar/zonas.ts` (propio de Comparar; no existe `src/estadisticas/zonas.ts`) asigna por **nombre normalizado** del grupo, sin depender de ids y aceptando las grafías históricas:

| Zona | Patrón sobre el nombre sin acentos, en minúsculas |
|---|---|
| Pecho | `pector\|pecho` |
| Hombros | `hombro\|deltoid` |
| Brazos | `bicep\|tricep\|antebraz` |
| Core | `core\|abdom\|oblicu` |
| Cuádriceps | `quadri\|cuadri` |
| Gemelos | `bessons\|gemel\|soleo` |
| Femoral y glúteo | `femor\|isquio\|glut\|gltui\|abductor\|aductor` |
| Espalda | `dorsal\|espalda\|trapez\|trapec\|lumbar` |

- Un grupo que no encaja va a «Otros»: solo aparece en la tabla. Una serie cuenta **una vez por zona**, aunque su ejercicio tenga dos grupos de la misma.
- **Vista «Series»** (por defecto): series por semana, con la misma escala para los dos. Responde a «quién trabaja más cada zona».
- **Vista «Reparto %»**: porcentaje de cada persona sobre sus propias asignaciones a las 8 zonas. Compara el enfoque aunque el volumen sea muy distinto.
- No se ofrece en kg: dependería del peso corporal y del tipo de ejercicio.

**Ejercicios en común**

- Se emparejan por `normalizeExerciseName` (`src/coachTools.ts`) **exacto** y la **misma medida** (`Unitat` y `UsaPes`). «Press de banca» y «Press banca» coinciden; los parecidos no se unen. Si una cuenta tiene dos ejercicios con el mismo nombre normalizado y medida, se combinan.
- Requisito: 2 sesiones de cada persona en el período.
- Se muestra el nombre de quien consulta, nunca la variante escrita por la otra persona.
- Cifra: mejor marca del período, con la misma definición de §3.5. **La mejor marca desempata por cantidad**: con peso, más kg y, a igual peso, más repeticiones (o segundos o metros); sin peso, más cantidad. `mejor` es `yo`, `otro` o `igual` (solo si coinciden kg y cantidad). La mejor lleva la etiqueta «Mejor marca».
- **Mejora**: diferencia con la mejor marca de cada uno anterior al período. Sin marca previa no se muestra (`mejora: null`); nunca es negativa (`max(0, …)`). Es el dato más justo entre personas de distinto nivel y por eso va en ambas columnas.
- Orden: por el menor número de sesiones de los dos, de más a menos, y luego por nombre. Tres filas y «Ver los N»; máximo 30.
- Pie: «Kilos levantados, sin ajustar por peso corporal ni máquina».

**Entre los dos**: sesiones y series sumadas y semanas en las que ambos cumplieron. Cierra la página en tono de equipo.

### 4.7 Color y formas

| Token (en `style.css`) | Valor | Contraste |
|---|---|---|
| `--cmp-yo` | `#C8F23A` | 13,4:1 sobre `--n1`; 14,7:1 sobre `--n0` |
| `--cmp-yo-area` | `rgba(200, 242, 58, 0.20)` | relleno; la información está en el trazo |
| `--cmp-otro` | `#5B9DFF` | 6,4:1 sobre `--n1`; 7,0:1 sobre `--n0`; 4,9:1 sobre `--n3` |
| `--cmp-otro-area` | `rgba(91, 157, 255, 0.22)` | relleno |
| `--on-cmp` | `#0E1014` | 14,7:1 sobre lima; 7,0:1 sobre azul |

- Ambos sirven para texto normal (AA, 4,5:1). Entre sí contrastan 2,1:1, menos de 3:1, así que **el color nunca es la única señal**.

| Señal | Tú | Otra persona |
|---|---|---|
| Marca | círculo ● | rombo ◆ |
| Trazo | continuo, 2,5 px | discontinuo `6 4`, 2,5 px |
| Relleno de barras y celdas | liso | trama diagonal (`<pattern>` o `repeating-linear-gradient` de cortes duros) |
| Texto | «Tú» | apodo |

- **Modo claro**: la app no lo tiene y no se añade. Si algún día existe, valores de partida ya comprobados sobre blanco: lima `#56720A` (5,5:1) y azul `#1F5FD6` (5,7:1).
- `forced-colors: active`: trazos en `CanvasText`; se distinguen por continuo o discontinuo y por la marca.

### 4.8 Gráfico radar (`RadarZonas.vue`)

- **SVG propio**, sin Chart.js: ocho ejes, tramas, textos reales y nada de canvas. Geometría pura en `utils/radar.ts`.
- `viewBox="0 0 340 300"`, centro (170, 150), radio 100. Ángulo del eje `i`: `-90° + 45° · i`. Etiquetas a radio 118, ancladas según el lado, en dos líneas si hace falta.
- Escala lineal desde 0, común: `max` = siguiente múltiplo «bonito» (1, 2, 4, 5, 8, 10, 15, 20, 30, 40…) del valor mayor. Cuatro anillos en `--n3`, con el máximo y la mitad rotulados en `--n6`.
- Orden de pintura: anillos, área y trazo de la otra persona, área y trazo tuyos, y por último todas las marcas. Las dos áreas son translúcidas y ambos trazos quedan visibles.
- Si una persona no tiene series, solo se pinta la otra y se dice en texto. Si ninguna tiene, frase de vacío sin gráfico.
- **Alternativa**: `role="img"` con un resumen: «Series por semana y zona. Donde más diferencia hay: espalda, tú 14 y Marta 9». La tabla (zona, tú, otra persona) se abre con «Ver tabla» y es la fuente exacta; el gráfico no tiene interacción oculta.
- El área exagera las diferencias porque crece al cuadrado. Por eso la escala es común y las cifras están a un toque.
- Entrada: solo opacidad, 200 ms, y nada con `prefers-reduced-motion`.

### 4.9 Tono

- Se nombra a quien va por delante, nunca a quien va por detrás: «Marta, por una semana». Prohibido: «pierdes», «peor», calaveras, medallas de último puesto, coral.
- Con una diferencia grande (el doble o más de semanas), la frase se queda en «Marta lleva más semanas cumplidas», sin cifra en el titular.
- Coral solo para terminar una conexión y para errores.
- Sin notificaciones del tipo «Marta te ha superado».

### 4.10 Estados

| Estado | Qué se ve |
|---|---|
| Sin red | «Comparar necesita conexión». **No se guarda copia** de los datos de la otra persona: seguiría en el móvil tras revocar. Solo memoria, y se vacía al salir de la cuenta. |
| La relación ya no existe (404) | «Esta comparación ya no está disponible.» y vuelta al inicio de Comparar. No se dice quién la terminó. |
| Falta una semana en común | «Aún no hay una semana completa en común. Vuelve el lunes 28 dic.» |
| Sin ejercicios en común | «No coincide ningún ejercicio en estas fechas. Tienen que llamarse igual y medirse igual.» |
| Marcas desactivadas | Si las desactivaste tú: «Tienes desactivado compartir tus marcas» y un botón. Si fue la otra persona: «La comparación de marcas no está activada». |
| Worker antiguo o migración sin aplicar | La portada oculta la tarjeta. Si se entra por URL: «Comparar estará disponible en breve». El Worker nuevo sin 0024 responde 503. |

Traducción de errores en el cliente (`errorDeAccion`, por `status` y `motivo`, nunca por el texto del servidor): 404 `invalido` → «Ese código no vale o ha caducado»; 409 `propio` → «Ese código es tuyo»; 409 `pareja` → «Ya os estáis comparando o falta confirmarlo»; 409 `limite_abiertos`, `limite_diario`, `limite_relaciones` → su propio texto; 409 `marcas_espera` → «Podrás volver a activarlas en …»; 409 `estado` → se refresca sin mensaje; 403 al confirmar → «Solo puede confirmar quien envió el código»; 429 → «Prueba dentro de N min» con `reintentarEnSeg`; 400 → apodo no válido; 404 en una conexión → «Esta conexión ya no está disponible». Lo comprueba `src/__tests__/compararContratoFront.test.ts` contra el Worker real.

**Nada de la otra persona se guarda en el dispositivo**: ni `localStorage`, ni IndexedDB, ni la cola offline. El resumen de la portada trae `comparar.apodo`, que solo vive en memoria: `resumenParaGuardar` lo quita antes de escribir la instantánea (en `useResumenEntrenos` y, como segunda barrera, en `aplicarRespuestaServidor`). El estado de `useComparar` es de módulo, solo en memoria, y se vacía al cambiar de usuario, al cerrar sesión y al salir de la página.

**Gestionar** (hoja del engranaje): apodo propio; lista de conexiones con «Compartir mis marcas» y «Dejar de comparar»; códigos abiertos con «Anular»; «Invitar» y «Tengo un código». «Dejar de comparar» pide confirmación en la misma hoja: «Marta y tú dejaréis de ver vuestros datos ahora mismo».

### 4.11 Extras propuestos

| Prioridad | Extra | Motivo |
|---|---|---|
| **Imprescindible** | Mejora de cada uno en los ejercicios comunes | Hace justa la comparación entre niveles distintos. |
| **Imprescindible** | Tabla alternativa de radar y semanas | Accesibilidad. |
| **Bueno** (en esta tanda) | «Entre los dos» | Equilibra la parte competitiva; sin coste. |
| **Bueno** (en esta tanda) | Series por semana | Completa los entrenos por semana. |
| **Opcional** (después) | 1RM estimado en ejercicios de reps con peso | Compara mejor 100 × 1 con 90 × 6, pero es una estimación. |
| **Opcional** (después) | Reto común: «8 semanas cumplidas entre los dos» | Requiere guardar estado nuevo. |
| **Descartado** | Clasificaciones, volumen en kg como ganador, avisos de adelantamiento, última conexión | Premian el exceso o revelan rutina. |

---

## 5. Datos y backend

### 5.1 Ficheros nuevos

| Fichero | Contenido |
|---|---|
| `src/estadisticas/sesiones.ts` | `leerFilas`, `construirSesiones`, `duracionValida`; regla de §1.3 |
| `src/estadisticas/records.ts` | `recordsEnRango`, `recordsHistoricos`, codificación de la marca |
| `src/estadisticas/fechas.ts` | aritmética de días locales compartida con `src/resumen.ts` |
| `src/comparar/zonas.ts` | `zonaDeGrupo`, `ZONAS` (las ocho zonas de Comparar) |
| `src/estadisticas/calcular.ts` | `calcularEstadisticas` |
| `src/estadisticas/schema.ts`, `rutas.ts` | zod y `registrarRutasEstadisticas(app)` |
| `src/comparar/codigo.ts` | generar, normalizar y hacer hash del código |
| `src/comparar/db.ts` | relaciones, estados y autorización |
| `src/comparar/calcular.ts` | `calcularComparacion` |
| `src/comparar/schema.ts`, `rutas.ts` | zod y `registrarRutasComparar(app)` |

`src/index.ts` solo recibe dos importaciones y dos llamadas, **después** del middleware de `/api/*`. Todos los endpoints toman el usuario de `c.get('jwtPayload').UserId`; ninguno acepta un id de usuario en la petición.

### 5.2 `POST /api/getEstadisticas`

Petición. `desde: null` significa todo el historial:

```json
{ "desde": "2026-11-22", "hasta": "2026-12-21", "tzOffsetMin": 60 }
```

Validación: fechas reales `YYYY-MM-DD`, `desde <= hasta`, `tzOffsetMin` entero de -840 a 840. `hasta` posterior a hoy se recorta a hoy; `desde` anterior a la primera sesión no es un error.

Respuesta:

```json
{
  "v": 1,
  "hoy": "2026-12-21",
  "rango": { "desde": "2026-11-22", "hasta": "2026-12-21", "dias": 30 },
  "primeraSesion": "2025-02-20",
  "totales": {
    "sesiones": 14, "dias": 14, "series": 212, "volumenKg": 78300,
    "duracion": { "mediaSeg": 3720, "totalSeg": 33480, "medidas": 9 }
  },
  "anterior": { "sesiones": 12, "dias": 11, "series": 220, "volumenKg": 74200 },
  "racha": { "actual": 6, "mejor": 11, "minDias": 2 },
  "dias": [{ "fecha": "2026-12-20", "entrenos": 1, "series": 16, "cargaTotal": 5230 }],
  "diasDesde": "2026-10-05",
  "grupos": [{ "grupoId": 1, "nombre": "Pectoral", "series": 48, "volumenKg": 21400 }],
  "ejercicios": [{
    "ejercicioId": 31, "nombre": "Press Banca", "archivado": false,
    "unitat": "reps", "usaPes": true, "grupos": [1, 4],
    "sesiones": 6, "series": 24, "volumenKg": 11800
  }],
  "records": [{
    "ejercicioId": 12, "fecha": "2026-12-12", "veces": 1,
    "marca": { "kg": 100, "cantidad": 5 }, "previa": { "kg": 95, "cantidad": 6 }
  }],
  "primeras": [{ "ejercicioId": 77, "fecha": "2026-12-02", "marca": { "kg": 60, "cantidad": 10 } }],
  "ultimoRecordPrevio": { "ejercicioId": 12, "fecha": "2026-11-03" }
}
```

- `dias` cubre también las semanas del calendario que quedan fuera del rango; `diasDesde` es su primer día (un lunes) y **`dias` llega hasta el domingo de la semana de `hasta`**, con tope en hoy. El cliente debe pintar «sin información» fuera de ese tramo (`cubiertoDe`).
- `getEstadisticas` usa el `tzOffsetMin` del cliente (a diferencia de Comparar). La fecha mínima admitida es `2000-01-01` (`FECHA_MINIMA`): un entreno con `Data` anterior queda fuera de los rangos.
- `anterior` es `null` según §3.3. `duracion.mediaSeg` es `null` con menos de 3 sesiones medidas.
- Todo id de `records` y `primeras` está en `ejercicios`. `ultimoRecordPrevio` incluye además `nombre` si su ejercicio no aparece en el rango; se calcula solo cuando `records` está vacío y puede ser `null`.
- Sin sesiones: 200 con ceros, listas vacías y `primeraSesion: null`.

`POST /api/getRecords` con `{ "tzOffsetMin": 60 }` devuelve `{ "v": 1, "records": [{ "ejercicioId", "nombre", "archivado", "unitat", "usaPes", "marca": { "kg", "cantidad" }, "fecha" }] }`.

### 5.3 Cálculo

**Consulta de detalle**: una fila por entreno y ejercicio. Empieza en el mínimo entre `diasDesde` y el inicio del período anterior; acaba al final de `hasta`.

```sql
SELECT E.EntrenoId, E.Data, S.ExerciciId,
  COUNT(S.SerieId) AS n,
  SUM(CASE WHEN S.Completada = 1 THEN 1 ELSE 0 END) AS nHechas,
  SUM(COALESCE(S.Carga, 0)) AS carga,
  SUM(CASE WHEN S.Completada = 1 THEN COALESCE(S.Carga, 0) ELSE 0 END) AS cargaHechas,
  MAX(ROUND(S.Kg * 100) * 1000000 + S.Reps) AS topPeso,
  MAX(CASE WHEN S.Completada = 1 THEN ROUND(S.Kg * 100) * 1000000 + S.Reps END) AS topPesoHechas,
  MAX(S.Reps) AS topCant,
  MAX(CASE WHEN S.Completada = 1 THEN S.Reps END) AS topCantHechas,
  COUNT(CASE WHEN S.Completada = 1 THEN S.FetaEl END) AS nHoras,
  MIN(CASE WHEN S.Completada = 1 THEN S.FetaEl END) AS primera,
  MAX(CASE WHEN S.Completada = 1 THEN S.FetaEl END) AS ultima
FROM Entreno E
LEFT JOIN Series S ON S.UserId = E.UserId AND S.EntrenoId = E.EntrenoId
WHERE E.UserId = ? AND E.Data >= ? AND E.Data < ?
GROUP BY E.EntrenoId, S.ExerciciId
```

- En JS se suma `nHechas` por entreno. Si es mayor que 0 se usan las columnas `…Hechas`; si es 0 y el día es anterior a hoy, las totales; si es hoy, nada.
- `topPeso` codifica «más peso y, a igual peso, más cantidad» en un entero exacto: con los límites de la app (1.000 kg y 100.000 de cantidad) no pasa de ~10^11. Decodificar: `kg = Math.floor(v / 1e6) / 100`, `cantidad = v % 1e6`. Se redondea a 0,01 kg.
- Nombres, medida y grupos: segunda consulta a `Exercici` del usuario, más `GrupMuscular`. Un ejercicio que ya no exista se muestra como «Ejercicio eliminado».

**Mejor marca anterior** (para distinguir récord de primera marca):

```sql
WITH V AS (
  SELECT S.EntrenoId AS id, MAX(COALESCE(S.Completada, 0)) AS hay
  FROM Entreno E JOIN Series S ON S.UserId = E.UserId AND S.EntrenoId = E.EntrenoId
  WHERE E.UserId = ?1 AND E.Data < ?2
  GROUP BY S.EntrenoId
)
SELECT S.ExerciciId, MAX(ROUND(S.Kg * 100) * 1000000 + S.Reps) AS topPeso, MAX(S.Reps) AS topCant
FROM V JOIN Series S ON S.UserId = ?1 AND S.EntrenoId = V.id
WHERE S.Completada = 1 OR V.hay = 0
GROUP BY S.ExerciciId
```

- `?2` es el inicio del **detalle**; las sesiones entre ese punto y el inicio del rango salen de las propias filas de detalle. Con «Todo» no se ejecuta.
- El CTE evita el `NOT EXISTS` por serie de `SERIE_VALIDA_SQL`, que crece mucho en cuentas que no marcan series.
- `recordsEnRango` recorre las sesiones por `Data`, `EntrenoId`. Con peso compara **solo kg**; la cantidad de `topPeso` se usa para mostrar. Dos sesiones del mismo instante se ordenan por id.
- Racha: `calcularRacha` sobre los días de entrenos con `EXISTS` de alguna serie, quitando hoy si no tiene ninguna que cuente.

**Coste.** Cada llamada lee aproximadamente los entrenos y series del rango, más dos pasadas por el historial previo. Estimación para una cuenta de 3 sesiones semanales de 17 series: 30 días sobre un año de historial, unas 6.000 filas; «Todo» con 5 años, unas 14.000. Con unas 15 cuentas es poco para D1. Las dos consultas usan `idx_entreno_user_data` e `idx_series_user_entreno`, comprobado con `EXPLAIN QUERY PLAN` en local. **No hacen falta índices nuevos sobre `Series`.** Sin caché en el servidor: los datos cambian al marcar cada serie. Se usa `console.warn` si `meta.rows_read` supera 100.000.

### 5.4 Cambios en `POST /api/getResumenEntrenos`

Compatibles: no se quita ningún campo, porque hay APK antiguos instalados.

- `dias[].series`, `dias[].cargaTotal`, `dias[].entrenos` y la racha pasan a la regla de §1.3 usando `src/estadisticas/sesiones.ts`.
- `prs.ultimos7` (opcional): ejercicios con récord en los últimos 7 días según §3.5. Candidatos: los `records` ya leídos con `primera` en la ventana. Se descarta el que no tenga una sesión anterior; esa comprobación solo se consulta si hay candidatos.
- `comparar` (opcional): `{ "activas": 1, "porConfirmar": 0, "apodo": "Marta" }`; `apodo` solo si hay una persona. Va en su propio `try/catch`: si falta la tabla, se omite y el resumen responde igual.
- `grupos`, `seriesDistintas`, `entrenosMes` y `prs.ultimos30` siguen por compatibilidad.

### 5.5 Duración: migración `0023_series_feta_el.sql`

```sql
-- Hora (segundos Unix) en que se marcó como hecha cada serie. NULL = desconocida (series antiguas o cliente antiguo).
-- Solo aditiva. ALTER sin IF NOT EXISTS: se aplica UNA vez. NUNCA `migrations apply`.
--   yarn wrangler d1 execute mypr-eu --remote --file=./migrations/0023_series_feta_el.sql
ALTER TABLE Series ADD COLUMN FetaEl INTEGER;
```

**Servidor**, `toggleSerieCompletada`: campo opcional `fetaEl` (entero positivo).

| Petición | `FetaEl` |
|---|---|
| `completada: true` con `fetaEl` entre hace 7 días y dentro de 5 min | ese valor |
| `completada: true` con `fetaEl` fuera de ese margen o no válido | **no se toca la columna** (si había valor, se conserva; si no, sigue `NULL`) |
| `completada: true` sin `fetaEl` (cliente antiguo) | no se toca; si no había, sigue `NULL` |
| `completada: false` | `NULL` |

- **Implementado**: `resolverFetaEl` acepta milisegundos o segundos y exige estar entre hace 7 días y dentro de 5 minutos; sin hora válida no se escribe nada en la columna (nunca se inventa con la hora del servidor).
- No se usa la hora del servidor como respaldo: un cliente antiguo sin cobertura enviaría de golpe marcas de hace horas. Falta de dato antes que dato falso.
- `resolverDataCliente` no sirve tal cual porque devuelve «ahora» cuando el valor es inválido. Se añade `resolverFetaEl` en `src/offline.ts`.
- **Sin la columna**, la marca nunca se pierde: se construye el `SET` con las columnas opcionales y, si el error nombra `FetaEl` o `Rir`, se reintenta sin esa columna. Se amplían `columnaFaltante` y el patrón que ya existe para `Rir`. La consulta de §5.3 repite sin las tres columnas de hora ante el mismo error.

**Cliente**
- `OpMarcarSerie.fetaEl?: number` en `offline/tipos.ts`; se envía en `sync.ts` y `transporte.ts`.
- `DetalleEntreno.vue` lo rellena al marcar con el mismo instante que ya pasa a `registrarMarca` (`opciones.tsMs ?? Date.now()`); el camino nativo de `useHechaNativa.ts`, con su `tsMs`. Al desmarcar no se envía.
- `outbox.ts`, compactación de `marcarSerieCompletada`: gana el `fetaEl` de la última marca; si la última es desmarcar, se elimina el campo.
- `localStorage` sigue siendo la fuente de la duración en la pantalla del entreno. No se migra a servidor lo ya guardado.

**Duración válida de una sesión** (`duracionValida`): `ultima - primera` si hay 3 horas o más, al menos el 80 % de las series hechas tienen hora y el resultado está entre 10 minutos y 4 horas. Fuera de eso la sesión no se mide: se marcó todo al final o se olvidó una serie hasta más tarde. No se recorta el valor.

### 5.6 Comparar: migración `0024_comparar.sql`

```sql
-- Comparación entre dos cuentas con consentimiento mutuo. Solo aditiva e idempotente. NUNCA `migrations apply`.
--   yarn wrangler d1 execute mypr-eu --remote --file=./migrations/0024_comparar.sql
CREATE TABLE IF NOT EXISTS ComparaPerfil (
  UserId INTEGER PRIMARY KEY,
  Apodo TEXT NOT NULL,
  ActualizadoEn INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS ComparaRelacion (
  RelacionId TEXT PRIMARY KEY,              -- UUID aleatorio: lo único que sale por la API
  UserInvita INTEGER NOT NULL,
  UserAcepta INTEGER,
  CodigoHash TEXT,                          -- HMAC-SHA256 (clave del servidor) del código; NULL en cuanto se usa
  Estado TEXT NOT NULL CHECK (Estado IN ('invitada', 'por_confirmar', 'activa')),
  MarcasInvita INTEGER NOT NULL DEFAULT 1,
  MarcasAcepta INTEGER NOT NULL DEFAULT 1,
  MarcasCambioInvita INTEGER,               -- última vez (s) que se apagaron las marcas: no se reactivan hasta 24 h después
  MarcasCambioAcepta INTEGER,
  CreadaEn INTEGER NOT NULL,
  CaducaEn INTEGER,                         -- NULL cuando está activa
  ActivaDesde INTEGER,
  CHECK (UserAcepta IS NULL OR UserAcepta <> UserInvita)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_compara_codigo ON ComparaRelacion (CodigoHash) WHERE CodigoHash IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_compara_pareja
  ON ComparaRelacion (MIN(UserInvita, UserAcepta), MAX(UserInvita, UserAcepta)) WHERE UserAcepta IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_compara_invita ON ComparaRelacion (UserInvita, Estado);
CREATE INDEX IF NOT EXISTS idx_compara_acepta ON ComparaRelacion (UserAcepta, Estado) WHERE UserAcepta IS NOT NULL;
```

- **Código**: 10 caracteres de `ABCDEFGHJKMNPQRSTVWXYZ23456789` (30 símbolos, sin los que se confunden), con `crypto.getRandomValues` y descarte de sesgo; unos 49 bits. Se muestra `XXXX-XXXX-XX`. Normalizar: mayúsculas y quitar todo lo que no sea letra o número.
- **Intentos**: `LoginIntentos` con clave `cmp:<UserId>`; un UPSERT condicional **reserva** el intento antes de mirar el código (una ráfaga no pasa del tope) y lo devuelve si el código era válido o propio: 10 fallos en 15 minutos dan 429 con `Retry-After` y `reintentarEnSeg`. La clave es la cuenta, no la IP. Un acierto no reinicia el contador. Los contadores `cmpc:<UserId>` (códigos al día) y `cmpd:<UserId>` (consultas a `datos`) usan la misma tabla con ventanas desplazadas.
- El hash del código es un HMAC con `jwt_secret`; sin secreto el Worker lanza un error en vez de usar una clave vacía.
- **Caducidad**: toda lectura filtra por `CaducaEn`; las filas caducadas se borran al crear un código o al pedir el estado.
- Si se añade el borrado de cuentas (hoy no existe), debe eliminar `ComparaPerfil` y sus relaciones.

### 5.7 Endpoints de Comparar

Todos `POST` con sesión. Los ids y códigos viajan en el cuerpo, porque `logger()` escribe las rutas. Ninguna respuesta contiene `UserId`, correo ni `EntrenoId` ajenos.

| Ruta | Petición | Respuesta |
|---|---|---|
| `/api/comparar/estado` | `{}` | `{ v, apodo, relaciones: [{ id, estado, rol, apodo, misMarcas, marcasActivas, caducaEn }] }` |
| `/api/comparar/perfil` | `{ apodo }` | `{ apodo }` |
| `/api/comparar/invitar` | `{ apodo, marcas }` | `{ id, codigo, caducaEn }`; 409 si supera un límite |
| `/api/comparar/codigo` | `{ codigo }` | `{ apodo, caducaEn }`; no cambia nada |
| `/api/comparar/aceptar` | `{ codigo, apodo, marcas }` | `{ id, estado: "por_confirmar" }` |
| `/api/comparar/confirmar` | `{ id }` | `{ id, estado: "activa" }`; solo quien invitó |
| `/api/comparar/ajustes` | `{ id, marcas }` | `{ id, misMarcas, marcasActivas }` |
| `/api/comparar/terminar` | `{ id }` | `{ ok: true }`; anula, rechaza, retira o termina. **No es idempotente**: la segunda llamada da 404 |
| `/api/comparar/datos` | `{ id, semanas }` o `{ id, desde, hasta }`, con `tzOffsetMin` (se acepta e **ignora**) | comparación |

- `rol` es `invita` o `acepta`. En `estado: "invitada"`, `apodo` es `null`. `marcasActivas` es verdadero solo si las dos partes las comparten. **`caducaEn` va en SEGUNDOS Unix** (el cliente lo pasa a milisegundos; `null` si está activa). `confirmar` repetido (o dos a la vez) responde `activa` sin error; `ajustes` con marcas ya apagadas o ya encendidas es inocuo.
- Errores con cuerpo `{ error, motivo?, reintentarEnSeg? }`: 400 petición no válida (sin eco de lo recibido), 403 solo quien invitó puede confirmar, 404 inexistente/ajena/caducada o `invalido` en un código, 409 con `motivo` ∈ `propio`, `pareja`, `limite_abiertos`, `limite_diario`, `limite_relaciones`, `estado`, `marcas_espera`; 429; 503 sin la migración 0024.
- **Aceptar es atómico** para que un código sirva una vez:

```sql
UPDATE ComparaRelacion
SET UserAcepta = ?1, MarcasAcepta = ?2, Estado = 'por_confirmar', CodigoHash = NULL, CaducaEn = ?3
WHERE CodigoHash = ?4 AND Estado = 'invitada' AND CaducaEn > ?5 AND UserInvita <> ?1
RETURNING RelacionId
```

- Si ya existe relación entre las dos cuentas, el índice único hace fallar el `UPDATE`: 409 «Ya os estáis comparando» y el código sigue sin usar.
- **Autorización**: una única función `relacionDe(db, id, userId, { soloActiva })` con `WHERE RelacionId = ? AND (UserInvita = ? OR UserAcepta = ?)`. Inexistente, caducada y ajena responden el mismo 404 JSON. `/datos` la llama **antes** de leer nada de la otra cuenta y en cada petición.
- El UserId ajeno solo sale de esa función; nunca de la petición.
- `semanas` admite `4`, `12`, `52` o `null` (todo, máximo 156).
- El servidor responde con `Cache-Control: no-store`.

Respuesta de `/datos`:

```json
{
  "v": 1,
  "otro": { "apodo": "Marta" },
  "periodo": { "desde": "2026-09-28", "hasta": "2026-12-20", "semanas": 12, "recortado": false, "recorte": null },
  "constancia": {
    "minDias": 2, "ganador": "otro", "motivo": "semanas",
    "yo": { "cumplidas": 9, "racha": 3, "porSemana": [true, true, false] },
    "otro": { "cumplidas": 10, "racha": 5, "porSemana": [true, true, true] }
  },
  "ritmo": {
    "yo": { "sesiones": 37, "series": 624, "duracion": { "mediaSeg": 3720, "totalSeg": 137640, "medidas": 37 } },
    "otro": { "sesiones": 34, "series": 564, "duracion": { "mediaSeg": 2880, "totalSeg": 95040, "medidas": 33 } }
  },
  "zonas": [{ "id": "pecho", "nombre": "Pecho", "yo": 132, "otro": 96 }],
  "ejercicios": {
    "activo": true, "total": 6,
    "lista": [{
      "nombre": "Press Banca", "unitat": "reps", "usaPes": true, "mejor": "yo",
      "yo": { "kg": 82.5, "cantidad": 6, "mejora": 2.5 },
      "otro": { "kg": 55, "cantidad": 8, "mejora": 5 }
    }]
  },
  "juntos": { "sesiones": 71, "series": 1188, "semanasALaVez": 8 }
}
```

- Los arrays del ejemplo están abreviados: `porSemana` tiene un valor por semana y `zonas` las ocho, más `otros` si existe. Las medias por semana y los porcentajes se calculan en el cliente.
- `ganador`: `yo`, `otro`, `empate` o `null` si faltan semanas. `motivo`: `semanas` o `racha`. `mejora` es `null` sin marca previa.
- Con `activo: false`, `total` es 0 y `lista` está vacía, además de `"motivo": "yo" | "otro"` (quién las tiene apagadas). Con `activo: true` no hay `motivo`.
- `zonas` usa los ids `pecho`, `hombros`, `brazos`, `core`, `cuadriceps`, `gemelos`, **`femoral_gluteo`**, `espalda` (y `otros` si alguien tiene series ahí). Un id distinto en el cliente dejaba «Femoral y glúteo» a 0: el contrato lo comprueba `compararContratoFront.test.ts`.
- `ritmo.*.duracion` llega con `mediaSeg` y `totalSeg` redondeados o `null` (menos de 3 medidas).
- Sin una semana común: 200 con `periodo: null`, `disponibleDesde: "2026-12-28"` y el resto en `null`.
- `calcularComparacion` llama a `leerFilas` una vez por cuenta. La regla de «hoy» no interviene porque solo hay semanas cerradas.

### 5.8 Versiones desfasadas

| Situación | Resultado |
|---|---|
| Front nuevo, Worker antiguo | `/estadisticas` avisa; la tarjeta Comparar no sale; `fetaEl` lo descarta zod |
| Front antiguo (APK), Worker nuevo | Sigue igual; sus marcas no tienen hora |
| Worker nuevo sin 0023 | Marcar funciona; la duración sale «sin datos» |
| Worker nuevo sin 0024 | `/api/comparar/*` responde 503 «Comparar aún no está disponible»; el resumen omite el campo |

Orden recomendado: 0023 y 0024, después el Worker, después la web y por último el APK (comandos exactos en `docs/DESPLIEGUE-estadisticas-comparar.md`). El cliente debe tolerar campos desconocidos y ausentes mediante `normalizarEstadisticas` y `normalizarComparacion`, como `normalizarEstadoPlan`.

---

## 6. Componentes del front

| Fichero | Acción |
|---|---|
| `views/Estadisticas.vue`, `views/Comparar.vue` | nuevos |
| `components/principal/UltimosSieteDias.vue`, `TarjetaCompararPortada.vue` | nuevos |
| `components/estadisticas/SelectorRango.vue`, `CifrasRango.vue`, `RecordsRango.vue` | nuevos |
| `components/principal/CalendarioConstancia.vue`, `BarrasGrupos.vue` | ampliados con props opcionales |
| `components/comparar/InicioComparar.vue`, `HojaInvitar.vue`, `HojaCodigo.vue`, `HojaGestion.vue`, `TarjetaConstancia.vue`, `TarjetaRitmo.vue`, `RadarZonas.vue`, `TarjetaZonas.vue`, `EjerciciosComunes.vue`, `MarcaPersona.vue` | nuevos; `MarcaPersona` dibuja ● o ◆ con su nombre |
| `composables/useEstadisticas.ts`, `useComparar.ts` | nuevos |
| `utils/rango.ts`, `utils/radar.ts`, `utils/comparar.ts`, `utils/estadisticas.ts` | nuevos, puros |
| `MarcadoresConstancia.vue`, `TiraSemanal.vue` | **borrados** en C1 (nadie los importaba), junto con `construirCalendario`, `construirSemana`, `pluralEntrenos`, `reglaRacha` y la preferencia `mypr_calendario_modo` de `utils/constancia.ts` (el calendario ya solo tiene la vista de color) |
| `components/principal/RevisionSemanal.vue` | se mueve de la portada al final de `views/Estadisticas.vue` |
| `services/compararSimulado.ts`, `compararSimuladoFlag.ts` | simulador solo de desarrollo (`?sim=<escenario>`): se carga tras `import.meta.env.DEV` y no entra en `dist` |

`SelectorRango` recibe `opciones`, `modelValue`, `tono: 'lima' | 'tinta'` y `ajustar?: (desde, hasta) => { desde, hasta, texto }`, que Comparar usa para enseñar el redondeo a semanas.

---

## 7. Plan de implementación

```
P0 (cimientos) ─┬─> A1 (estadísticas, Worker) ─┬─> A3 (comparar, Worker) ───┐
                ├─> A2 (hora de la serie) ─────┘                            │
                ├─> B1 (portada) ───────────────────────────────────────────┤
                ├─> B2 (página Estadísticas) ───────────────────────────────┼─> C1 (cierre)
                └─> B3 (página Comparar) ───────────────────────────────────┘
```

- **En paralelo tras P0**: A1, A2, B1, B2 y B3. El front trabaja contra los contratos de §5 con respuestas de ejemplo.
- A1 y A2 no comparten ficheros: A1 tolera la falta de `FetaEl` y A2 es la única que toca `toggleSerieCompletada`. A3 espera a A1 porque reutiliza `leerFilas`.
- Cada fichero tiene un solo dueño por fase. Quien necesite cambiar uno ajeno lo anota para C1.
- Usar siempre yarn. Ninguna parte aplica migraciones ni despliega.

### P0. Cimientos (pequeña)
- **Ficheros**: `migrations/0023_series_feta_el.sql`, `migrations/0024_comparar.sql`, `src/__tests__/helpers/esquema.ts`; `src/estadisticas/{schema,rutas}.ts` y `src/comparar/{schema,rutas}.ts` con registro vacío; `src/index.ts` (importar y registrar); `mypr-fr/src/router/index.ts`, `components/BottomNav.vue` (prefijos `/estadisticas`, `/comparar` y `/plan` en Entrenos), `stores/auth.ts` (limpiar `mypr_estadisticas:`), `style.css` (tokens `--cmp-*`), `utils/rango.ts`, `SelectorRango.vue`, vistas provisionales.
- **Aceptación**: los esquemas de prueba cargan con 0023 y 0024; las rutas abren y exigen sesión; el selector funciona con teclado y a 360 px; pruebas de `rango.ts`: presets, fechas inválidas, `hasta` futuro, cambio de año, 29 de febrero y redondeo a semanas.

### A1. Estadísticas en el Worker (grande)
- **Ficheros**: `src/estadisticas/*`, `src/resumen.ts` (§5.4, salvo `comparar`), `src/__tests__/estadisticas*.test.ts`, `resumen.test.ts`.
- **Aceptación**, con pruebas de:
  - serie planificada hoy, que no cuenta; entreno antiguo sin marcas, que sí; entreno mixto; entreno vacío;
  - límite del día con `tzOffsetMin` 60 y -300;
  - récord frente a empate y primera marca; récord cuya marca previa está antes del detalle; ejercicios en s, m y sin peso; 82,5 kg y empate de peso con más reps;
  - período anterior y `null` cuando corresponde; «Todo»; cuenta vacía;
  - **aislamiento**: un segundo usuario con datos no altera ningún valor;
  - `EXPLAIN QUERY PLAN` sin `SCAN` de `Series` ni `Entreno`; funciona sin la columna `FetaEl`;
  - los campos antiguos de `getResumenEntrenos` conservan nombre y tipo.

### A2. Hora real de cada serie (mediana)
- **Ficheros**: `src/index.ts` (solo `toggleSerieCompletada` y `columnaFaltante`), `src/schema.ts`, `src/offline.ts`; `mypr-fr/src/offline/{tipos,outbox,sync,transporte}.ts`, `views/DetalleEntreno.vue` (solo el encolado de la marca), `composables/useHechaNativa.ts`; pruebas `offline*.test.ts` y `hechaNotificacion.test.ts`.
- **Aceptación**: marcar sin red a las 18:00 y sincronizar a las 20:00 guarda las 18:00; un reintento no cambia la hora; desmarcar la borra; marcar, desmarcar y marcar antes de enviar deja la última; petición antigua sin el campo, igual que hoy; sin 0023, y también sin 0019, la marca se guarda.

### A3. Comparar en el Worker (grande; revisión de seguridad obligatoria)
- **Ficheros**: `src/comparar/*`, `src/resumen.ts` (solo el campo `comparar`), `src/__tests__/comparar*.test.ts`.
- **Aceptación**, con pruebas de:
  - flujo completo; código usado dos veces, caducado, propio y mal escrito; dos aceptaciones simultáneas, de las que gana una;
  - pareja repetida en los dos sentidos; límites; 429 al undécimo fallo;
  - **una tercera cuenta recibe 404 en cada endpoint** con un id real; `por_confirmar` no da datos; tras terminar, la siguiente petición da 404 a las dos partes;
  - quien acepta no puede confirmar por la otra persona;
  - ninguna respuesta contiene `UserId`, `Email`, `EntrenoId`, fechas de días concretos ni nombres de ejercicios no comunes: prueba que recorre el JSON completo;
  - fechas de un solo día se amplían a su semana; la semana en curso nunca entra;
  - marcas desactivadas por cada lado; ejercicio con distinta medida, que no empareja; inicio recortado; empate y desempate por racha.

### B1. Portada (mediana)
- **Ficheros**: `views/Entrenos.vue`, `UltimosSieteDias.vue`, `TarjetaCompararPortada.vue`, `utils/constancia.ts` (`ultimosDias` y campos opcionales de los tipos), `constancia.test.ts`.
- **Aceptación**: orden de §2.1; hoy a la derecha cualquier día de la semana; ventana correcta con una instantánea de hace 3 días; estados de §2.5; Plan visible aunque falle el resumen; una sola parada de tabulador en la tarjeta de 7 días; sin desbordes a 360 px ni con texto al 200 %.

### B2. Página Estadísticas (grande)
- **Ficheros**: `views/Estadisticas.vue`, `components/estadisticas/{CifrasRango,RecordsRango}.vue`, `CalendarioConstancia.vue`, `BarrasGrupos.vue`, `useEstadisticas.ts`, `utils/estadisticas.ts` y pruebas.
- **Aceptación**: cambiar de rango actualiza todo salvo racha y «Siempre»; recargar conserva el rango; las respuestas atrasadas se ignoran; vistas de 12, 14, 53 semanas y por años; tabla equivalente; sin red con copia y sin copia; 404 del Worker; las props nuevas no cambian el uso anterior.

### B3. Página Comparar (grande)
- **Ficheros**: `views/Comparar.vue`, `components/comparar/*`, `useComparar.ts`, `utils/{radar,comparar}.ts` y pruebas.
- **Aceptación**: flujo de dos cuentas en local; nada de la otra persona en `localStorage` ni IndexedDB; radar con valores 0, iguales y muy dispares; en escala de grises se distinguen las dos personas; textos de §4.9; todas las variantes de §4.10.

### C1. Cierre (pequeña) — hecho
- **Ficheros**: `DESIGN.md` (excepción de Comparar, tokens y sección «Constancia»), `PRODUCT.md` (comparación con consentimiento), borrado de `MarcadoresConstancia.vue` y `TiraSemanal.vue` sin uso, limpieza de `constancia.ts`.
- **Comprobaciones**: `yarn vitest run` en la raíz; `yarn test` y `yarn build` en `mypr-fr`; revisión visual a 360, 412 y 768 px; lector de pantalla en las tres pantallas; revisión de seguridad de A3 por un agente distinto del que la escribió.
- Entregar las órdenes de migración y despliegue para que las ejecute el usuario: `docs/DESPLIEGUE-estadisticas-comparar.md`.
- **Resultado de C1**: raíz 745 pruebas, front 688, `vue-tsc -b` y `build` en verde; `dist` no versionado y sin simulador.

---

## 8. Riesgos

| Riesgo | Mitigación |
|---|---|
| Fuga de datos entre cuentas: es la primera función que lee datos ajenos | Autorización en una sola función, pruebas con una tercera cuenta y revisión aparte |
| Algunas cifras bajan al dejar de contar series sin hacer y entrenos vacíos | Los días pasados sin marcar siguen contando; avisar en las notas de la versión |
| La duración empieza sin historial | Mostrar cobertura y «sin datos»; nada de estimaciones |
| Pocos ejercicios comunes por nombres distintos | Mensaje que explica cómo coincidir; vincular a mano queda para después |
| Un ejercicio con el mismo nombre no es igual en dos gimnasios | Nota al pie y la mejora de cada uno como dato principal |
| Un nombre de grupo no previsto acaba en «Otros» | Antes de desplegar, revisar los nombres de `GrupMuscular` en producción con una lectura (consulta en el documento de despliegue) |
| Quien está conectado puede vigilar las sumas de otra persona restando consultas | Semanas cerradas, huso fijo, duración redondeada y límite de 60 consultas cada 15 min |
| El modelo de comparación incomoda a quien va por detrás | Reglas de tono, sin avisos y salida inmediata |

---

## 9. Preguntas para el usuario

Si no hay respuesta, se implementa la recomendación, salvo en la 1, donde se deja todo como está.

1. **¿La Revisión semanal se queda en la portada?** Recomiendo pasarla al final de Estadísticas: así la lista de entrenos sube bastante. Como no lo pediste, por defecto se queda donde está. **Resuelto en la implementación: se movió al final de Estadísticas.**
2. **¿Te vale que Comparar llegue solo hasta el último domingo?** Recomiendo que sí. Protege los días concretos y hace justa la constancia. A cambio, lo de esta semana se ve el lunes.
3. **¿Quieres el paso de confirmar a la persona después de que use el código?** Recomiendo que sí: es un toque más y evita conectar con alguien a quien le reenviaron el código.
4. **¿Constancia = semanas con 2 días o más?** Recomiendo 2, como la racha actual. Con 3 sería más exigente y las dos cifras de la app dejarían de coincidir.
5. **¿Los kilos se comparten por defecto?** Recomiendo que la casilla venga marcada, visible antes de aceptar y desactivable en cualquier momento.
6. **¿El mejor en un ejercicio es quien mueve más kg?** Recomiendo que sí, como los récords de la app, con la mejora de cada uno al lado. El 1RM estimado quedaría como opción posterior.
7. **¿Los entrenos vacíos dejan de contar para la racha?** Recomiendo que sí. Puede bajar la racha de alguien que creó entrenos sin series.
8. **¿Estadísticas se abre en 30 días?** Recomiendo 30: con 7 casi no hay récords ni reparto que mirar, y los 7 días ya están en la portada.
