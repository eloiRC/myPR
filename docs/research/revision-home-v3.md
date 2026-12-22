# Revisión de la home v3 (22-12-2026)

Alcance: `git diff` sin commitear y `portadaTarjetas.test.ts`, contra `docs/mockups/home-v3.md` y `.html`. Solo lectura de código. Sin navegador: el aspecto final no se ha comprobado en pantalla.

Comprobado: `yarn vitest run` (54 archivos, 704 tests) y `vue-tsc` pasan. Contrastes calculados. Anchos de texto medidos con las métricas de las fuentes, a tamaño de letra normal.

**Resultado: 0 bloqueantes, 2 importantes, 6 menores.** Rutas relativas a `mypr-fr/src/`.

## Importantes

### 1. «Hoy toca» puede ser de otro día o de antes del último entreno
`components/plan/TarjetaPlanPortada.vue:56` (y `:29`, `:84-88`); `views/Entrenos.vue:279`, `:285`, `:293`

La tarjeta solo pide el plan al montarse. La portada recarga el resumen al vaciarse la cola y a medianoche, y también al volver otro día a la app, pero no el plan. Ya pasaba con «1 de 3 sesiones»; ahora además se afirma qué entreno toca.

- Terminas Pierna A y vuelves a la portada con series aún en la cola. El plan se lee antes de que lleguen. Al vaciarse la cola, «Últimos 7 días» se actualiza y el Plan sigue en «Hoy toca: Pierna A».
- Dejas la app abierta y vuelves al día siguiente: sigue «Siguiente entreno» (ayer ya habías entrenado).
- Sin red, con una copia de hace días: enseña «Hoy toca» y la semana de entonces, sin fecha. `/plan` sí avisa («Actualizado hace…»).

Arreglo, en la tarjeta:
1. `offline.alVaciarse(() => plan.cargar(true))`, y recargar al volver visible y al cambiar de día (pasarle `hoyLocal` como prop). Quitar los oyentes al desmontar.
2. Si `guardadoEn` no es de `hoyLocal`, ocultar la caja «Hoy toca» y la marca de la sesión de hoy, y poner «Datos del 20 dic» en lugar de «hasta el…». Aplicarlo también a `nombreEnlace`.

### 2. Sin datos todavía, la tarjeta afirma «Sin plan» y luego crece
`components/plan/TarjetaPlanPortada.vue:13`, `:49`, `:68`; `utils/bloque.ts:467-471`

`resumenPortada(null)` devuelve «Sin plan · Crea uno con el entrenador».

- Primera carga sin caché, con bloque activo: dice «Sin plan» y pasa de una línea a unos 310 px, empujando Comparar y la lista.
- Primera carga sin red o con error 500: «Sin plan» se queda fijo, aunque haya plan.

El texto falso ya existía; el salto de altura es nuevo.

Arreglo mínimo: distinguir `estado === null` antes de usar `resumenPortada`. No afecta a los casos en que el servidor responde que no hay plan, porque ahí `estado` no es null.
- `estado === null && !cargado`: esqueleto de unos 19rem, como `.sk-ult`, con nombre accesible «Plan: cargando». Quien no tenga plan verá la tarjeta encoger una vez; después ya hay caché.
- `estado === null && cargado`: una línea, «No se pudo cargar · Ábrelo para reintentar».

## Menores

### 3. Semana completa: «Hoy toca» junto a «4 de 4 sesiones»
`components/plan/TarjetaPlanPortada.vue:30`; origen en `src/bloques/estado.ts` (`sugerida.extra`)

Con todas las sesiones hechas, el servidor sugiere una sesión extra (`extra: true`). El front descarta ese campo y la portada no enseña el motivo que en `/plan` lo explica. Arreglo: si `previstas > 0 && hechas >= previstas`, usar «Siguiente entreno» con el rótulo apagado.

### 4. «antes N» puede contar un día a medias
`utils/constancia.ts:120`; `__tests__/constancia.test.ts` (caso `'2026-12-09'`)

Si la instantánea es justo del último día de la ventana anterior, ese día puede estar incompleto: guardada el 9 a las 10:00, entreno a las 18:00, consulta sin red el 16. El «antes» sale bajo sin avisar. Arreglo: devolver también `null` si `hastaDatos < hoy && fin >= hastaDatos`, y cambiar el test, que hoy fija lo contrario.

### 5. Fecha inválida en la lista
`views/Entrenos.vue:86`

0, null y NaN dan «-». Un valor fuera de rango da «undefined NaN undefined NaN-»; `formatDate` sí lo protege con `isNaN`. Improbable. Arreglo: misma comprobación en `fechaFila`.

### 6. Anchos justos en «Últimos 7 días»
`components/principal/UltimosSieteDias.vue`, `.lect` y `@media (max-width: 359px)`

- A 320 px, con 100 t o más, la cifra mide 73,7 px en una columna de 60,8: se sale 13 px por la izquierda y pisa el separador (hueco de 11,2 px).
- A 360 px, «TONELADAS» ocupa 67,0 px de 68,7 disponibles. Cabe, pero sin margen si el sistema agranda la letra (no comprobado).

Arreglo: subir el corte a 374 px y omitir el decimal desde 100 t.

### 7. DESIGN.md no es exacto con la propuesta pendiente
`DESIGN.md`, sección «Constancia», párrafo de la tarjeta Plan

Dice que con propuesta pendiente la tarjeta se queda en una línea. Solo ocurre sin bloque: con un bloque en curso y una propuesta de cambio se ve el detalle y la propuesta no se menciona (igual que antes). Arreglo: «con propuesta pendiente y sin bloque».

### 8. Huecos en los tests
`__tests__/portadaTarjetas.test.ts`

Los tests prueban comportamiento real (HTML renderizado y límites de fechas). Faltan:
- Plan sin caché: cargando, sin red y error (hallazgo 2).
- Plan con `estaSemana` u `hoyToca` nulos, y semana completa (hallazgo 3).
- Encabezado de `/comparar`: una o varias personas, y sin fichas cuando no hay nadie.
- `fechaFila` con 0 y con un valor inválido; hoy vive dentro de la vista y conviene extraerla.

## Correcto

- **Barras**: 3 px de alto, 4 px de hueco, lima; hoy resaltado a la derecha; días sin datos discontinuos. Medidas y colores coinciden con el mockup.
- **Ventana de 7 días**: excluye la actual, usa aritmética UTC (sin efecto del cambio de hora) y devuelve `null` si falta cobertura. El mes del pie es el de la instantánea.
- **Plan**: se conservan sin plan, próximo, terminado y propuesta sin bloque. Con `estaSemana` u `hoyToca` nulos se omite su bloque. Los bloques de más de 12 semanas saltan de fila.
- **Comparar, portada**: sin red no hay apodo (`resumenParaGuardar`) y dice «Con 1 persona».
- **Comparar, página**: el diff sin espacios solo mueve las fichas al encabezado; `conQuien` equivale a la condición anterior y el foco inicial sigue en el `h1`.
- **Lista**: el margen inferior (barra + 5,5rem, más el de `.app-main`) deja libre el botón flotante. `.sk-ult` (320 px) encaja con los 321 px previstos.
- **Accesibilidad**: un enlace por tarjeta; zonas táctiles de 44 px o más; texto secundario sobre la chapa 10,3:1, azul 5,8:1, borde de los iconos 3,3:1; hay reglas de `forced-colors`.
