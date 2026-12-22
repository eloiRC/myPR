# Home v3 (mockup)

Archivo: `home-v3.html`. En móvil las tres pantallas van una tras otra; en escritorio, en tres marcos: home, encabezado de Comparar y otros estados. Los datos son de ejemplo. Mismos tokens, tipografías, biseles y display de segmentos que la app.

## Decisiones

- **Últimos 7 días**: estructura del Expresivo (cifra enorme de sesiones, datos al lado, días y pie) con la estética actual. Mide 321 px a 412 de ancho; la actual, unos 215 (estimado del CSS).
- **«antes 51»** es el valor de los 7 días anteriores. Sin flechas ni color: informa, no juzga.
- **Barras por día**: hueco de 2 a 4 px, barra igual (3 px). La tira solo crece 6 px. Hoy sigue en lima y los días sin datos, discontinuos.
- **Plan** pasa de una línea a 310 px: bloque y semana, tira de semanas, sesión que toca y sesiones de la semana. Con más detalle, Comparar quedaba tapada por el botón flotante en 412 × 915.
- **Comparar** es la única tarjeta azul. También la distinguen el icono, el título y la pareja ● línea continua / ◆ línea discontinua.
- **«Nuevo entreno»** sigue siendo el único botón lima relleno.

## El azul

Se reutiliza `#5B9DFF` (`--cmp-otro`), que ya significa «la otra persona», sobre una chapa azul oscura. Tokens nuevos: `--cmp-chapa #14233F`, `--cmp-chapa-hover #1A2D50`, `--cmp-borde #4472C0`, `--cmp-tinta #B9D3FF`.

| Par | Contraste |
|---|---|
| Título `#F2F4F8` sobre chapa | 14,2:1 |
| Texto `#B9D3FF` sobre chapa | 10,3:1 |
| Azul `#5B9DFF` sobre chapa | 5,8:1 |
| Icono y aviso `#0E1014` sobre azul | 7,0:1 |

## De dónde sale cada dato

| Elemento | Origen |
|---|---|
| Sesiones, series, toneladas | `ultimosDias` + `totalesCeldas` (ya se usan) |
| «antes N» | las mismas funciones, con la ventana terminada 7 días antes; `resumen.dias` cubre 12 semanas |
| Racha y mejor racha | `resumen.racha.actual` y `.mejor` |
| Récords | `resumen.prs.ultimos7` (opcional: si falta, se oculta la celda) |
| Entrenos del mes | `resumen.entrenosMes` |
| Bloque, semana, tipo, RIR, fin | `usePlan()`: `bloque.nombre`, `semanaActual`, `totalSemanas`, `estaSemana.tipo` y `.rir`, `fechaFin` |
| Tira de semanas | `bloque.semanas[]` con `letraTipo` y `etiquetaSemana` |
| Hoy toca / Siguiente entreno | `bloque.hoy.nombre`, `.ejes[].nombre` y `rotuloSesionSugerida` |
| Sesiones de la semana | `estaSemana.sesiones[]`, `.hechas`, `.previstas` |
| Comparar | `resumen.comparar` con `textoComparar`; sin red no hay apodo y dice «Con 1 persona» |

No hace falta tocar el Worker.

## Al implementarlo

- `components/principal/UltimosSieteDias.vue`, `components/plan/TarjetaPlanPortada.vue`, `components/principal/TarjetaCompararPortada.vue`.
- `views/Entrenos.vue`: fecha bajo el título, fechas de la lista como «lun 21 dic» y alto del esqueleto (`.sk-ult`).
- `views/Comparar.vue` (encabezado) y `style.css` (tokens).
- `utils/constancia.ts`: totales de la ventana anterior, con su test.
- `DESIGN.md`: hoy prohíbe `--cmp-otro` fuera de `/comparar`; hay que ampliar la excepción a esta tarjeta.
- Casos por resolver: bloques de más de 6 semanas o de 5 a 6 sesiones (los chips saltan de línea) y bloque próximo o terminado (mantener el texto actual).

## Descartado

- **Plan y Comparar en dos columnas**, como en el Expresivo: con más información, el Plan no cabe en media pantalla.
- **Fondo `#5B9DFF` pleno en Comparar**: competía con «Nuevo entreno».
