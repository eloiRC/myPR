# Revisión P0: cimientos de Estadísticas y Comparar

Fecha: 2026-12-22. Alcance: cambios sin commit de la parte P0 de `docs/DISENO-estadisticas-comparar.md`. Solo lectura: no se ha tocado código, producción ni la base local del proyecto. Quedan fuera `DetalleEntreno.vue` y `detalle-entreno.css`.

## Veredicto: GO CON CAMBIOS

La base es correcta: las migraciones coinciden con el diseño y la aritmética de fechas no tiene fallos. Hay **3 hallazgos mayores y 13 menores**, ninguno en las migraciones. Conviene corregir antes de seguir los de `rango.ts` y `SelectorRango.vue`: según §7, esos dos ficheros no son de ninguna parte posterior.

### Comprobaciones ejecutadas

| Comprobación | Resultado |
|---|---|
| `yarn vitest run` (raíz) | 33 ficheros, 589 pruebas, todas pasan |
| `yarn test` (`mypr-fr`) | 46 ficheros, 556 pruebas, todas pasan |
| `vue-tsc --noEmit -p tsconfig.app.json` | sin errores |
| `rango.test.ts` con TZ de Kiritimati, Los Ángeles y Madrid | 17 de 17 en las tres |
| Barrido de 20.000 días desde 2000 (validez, lunes a domingo, último domingo cerrado) | 0 fallos |
| 0023 y 0024 con `wrangler d1 execute --local --file`, en una base temporal | se aplican; 0024 dos veces no falla; 0023 dos veces da `duplicate column name`, como avisa su comentario |
| Pareja invertida (1,2) y (2,1) en esa base | `UNIQUE constraint failed: idx_compara_pareja` |
| Contrastes `--cmp-*` recalculados | coinciden con el diseño |

**No comprobado**: el selector en un navegador real ni con lector de pantalla (el teclado y los 360 px se han revisado leyendo el código y calculando anchos), `yarn build`, la comprobación de tipos de la raíz (no tiene `tsc` instalado) ni la aplicación en D1 remoto.

---

## Mayores

### M1. `/comparar/datos` acepta fechas imposibles, rangos invertidos y peticiones mezcladas
- **Dónde**: `src/comparar/schema.ts:16-21`.
- **Prueba**: pasan la validación `2026-02-30`, `2026-99-99` y `desde: 2026-12-10, hasta: 2026-01-01`. Con `semanas: 7` más fechas se ignora `semanas` y valen las fechas; con `semanas: 12` más fechas se ignoran las fechas. No da error en ninguno de los dos casos.
- **Por qué importa**: es el endpoint que lee datos ajenos. `2026-99-99` produce `NaN` en `numeroDia` y acaba en un 500 o en una consulta con límites inválidos. `getEstadisticas` sí valida todo esto.
- **Arreglo**: compartir `fechaLocal` de `src/estadisticas/schema.ts` (exportarla), poner `.strict()` en las dos ramas y añadir a la segunda `refine(v => v.desde <= v.hasta)`. Añadir pruebas de los cuatro casos.

### M2. El apodo admite nombres invisibles y caracteres que cambian el texto
- **Dónde**: `src/comparar/schema.ts:4`.
- **Prueba**: se aceptan dos espacios de ancho cero (`\u200b\u200b`), dos `\u3164`, `\u202eatraM` (invierte la escritura) y `Ma\nrta`. `trim()` no los quita.
- **Por qué importa**: el apodo es lo único que ve quien invita al confirmar «¿Es la persona que esperabas?». Un apodo vacío a la vista o manipulado debilita ese control.
- **Arreglo**: normalizar con NFC, rechazar `\p{C}`, saltos de línea (`\p{Zl}`, `\p{Zp}`) y `\u3164`, y exigir al menos una letra o número (`/[\p{L}\p{N}]/u`, comprobado después de quitar `\u3164`, que Unicode clasifica como letra). Si se quieren emojis compuestos, permitir U+200D solo entre emojis.

### M3. Los rangos de años anteriores se muestran sin el año
- **Dónde**: `mypr-fr/src/utils/rango.ts:151-163`; también `views/Comparar.vue:19`.
- **Prueba**: `textoRango({ desde: '2024-11-01', hasta: '2024-11-30' })` da «1 nov – 30 nov · 30 días», igual que en 2026. El comentario de `fechaCorta` promete el año «si difiere del actual», pero la función no conoce el año actual.
- **Por qué importa**: con fechas a mano no se sabe qué año se está viendo. En Comparar, «Se comparará del 29 dic al 6 dic» puede abarcar varios años.
- **Arreglo**: `textoRango(r, hoy)`, con año si los extremos difieren entre sí o si alguno no es del año de `hoy`. Exportar una función equivalente para el texto de Comparar. Añadir una prueba con un rango completo de un año pasado.

---

## Menores

### Contratos entre partes

**m1. Falta el paso de `'12s'` a `semanas: 12`.** `rango.ts:21-26` frente a `src/comparar/schema.ts:19`. El selector maneja `'4s' | '12s' | '52s' | 'todo'` y la API `4 | 12 | 52 | null`; nada los une. Arreglo: exportar `semanasDeValor(valor): 4 | 12 | 52 | null` con su prueba.

**m2. `recortado` significa dos cosas.** En `ampliarASemanas` (`rango.ts:135-138`) indica que se cortó el **final** en el último domingo. En `periodo.recortado` del servidor (§4.5 y §5.7) indica que se retrasó el **inicio** hasta que ambos usaban la app. Si B3 los confunde, enseñará «Desde el…, cuando los dos ya registrabais entrenos» sin ser cierto. Arreglo: renombrar el del cliente a `finRecortado`.

**m3. Las fechas a mano de Comparar no tienen tope.** `rango.ts:130`. `ampliarASemanas('2015-01-01', '2026-12-01', …)` da 623 semanas, mientras que «Todo» se limita a 156. El diseño no aclara si el tope también rige aquí. Arreglo: aplicar 156 en cliente y servidor, conservando el final, y mostrarlo en el texto de la hoja.

**m4. Los handlers deben usar `c.req.valid('json')`.** Buena parte de `src/index.ts` valida con zod y luego lee `c.req.json()`, que devuelve el cuerpo original. Si A3 copia ese patrón, el `trim()` del apodo se pierde. Arreglo: indicarlo en los comentarios de `src/comparar/rutas.ts` y `src/estadisticas/rutas.ts`, y en el encargo de A1 y A3.

**m5. `SelectorRango` tiene dos nodos raíz.** `SelectorRango.vue:66` y `:78`. Un `class` o `aria-busy` puesto por B2 o B3 no se aplicaría y Vue avisaría en consola. Arreglo: `defineOptions({ inheritAttrs: false })` y `v-bind="$attrs"` en el `div` del grupo.

**m6. `hoy` se fija al abrir la vista.** `views/Estadisticas.vue:14` y `views/Comparar.vue:11`. Con la app abierta de un día a otro, «7 D» sigue terminando ayer y el máximo del calendario también. Arreglo en B2 y B3: `hoy` como `ref`, actualizado en `visibilitychange`, igual que hace `useResumenEntrenos`.

### Accesibilidad del selector

**m7. El error siempre se asigna a «Desde».** `SelectorRango.vue:45` y `:82-86`. Con «Hasta» vacío, el campo marcado con `aria-invalid` y borde rojo es «Desde», y «Hasta» no queda asociado al mensaje. Tampoco se mueve el foco al campo con error. Arreglo: que `validarRangoManual` devuelva `campo: 'desde' | 'hasta'`, marcar ese campo y enfocarlo al fallar «Aplicar».

**m8. Texto ampliado al 200 %.** `SelectorRango.vue`, `.sel-btn` y su `@media (max-width: 339px)`. A 360 px salen unos 53 px por botón y el texto cabe. Con el texto al doble, «1 AÑO» no cabe: `min-width: 0` con `nowrap` hace que se monte sobre el botón contiguo, y la consulta en píxeles no reacciona. Es un cálculo, no una medida en navegador. Arreglo: `flex-wrap: wrap` siempre, `flex: 1 1 auto` y `min-width: max-content`; comprobar a 360 px que al 100 % sigue en una línea.

**m9. El nombre accesible de «1 AÑO» no contiene el texto visible.** `rango.ts:16` y `:24`: el nombre es «Último año» (WCAG 2.5.3, control por voz). Viene del propio diseño. Arreglo: «1 año: último año». Los demás presets cumplen.

**m10. En Comparar, la hoja de fechas usa lima.** `SelectorRango.vue:93`: «Aplicar» es `btn-primary`, y el foco de los botones de la hoja también es lima. §1.1 pide tinta en los controles activos de `/comparar`, para que el lima signifique solo «tú». Arreglo: aplicar la clase de `tono` también dentro de la hoja.

### Validación y pruebas

**m11. Fechas absurdas pero válidas.** `src/estadisticas/schema.ts` acepta `0001-01-01`, y `esFechaValida` acepta `0200-01-01`, también desde la URL. Con eso el calendario por años de B2 tendría más de 1.800 vistas. Arreglo: mínimo `2000-01-01` en ambos lados. Además, A1 y B2 deben dibujar desde `primeraSesion`, no desde `desde`.

**m12. Pruebas que prueban poco o son frágiles.**
- `cimientosEstadisticasComparar.test.ts:41-50`: el 401 sale del middleware para cualquier ruta, exista o no, y «no responde 401» se cumple con un 404. A1 y A3 deben cambiarlas por pruebas del estado esperado.
- `cimientosEstadisticasComparar.test.ts:29-30`: `toThrow()` sin mensaje aceptaría cualquier error. Comprobar `/UNIQUE/` y `/CHECK/`. Falta probar un `Estado` inválido y un `CodigoHash` repetido.
- `rutasNuevas.test.ts:17-32`: lee el código del router como texto, con su sangría exacta. Un cambio de formato la rompe y no comprueba la redirección. Mejor exportar `requireAuth` y probarlo con sesión y sin ella.
- La hoja de fechas no tiene ninguna prueba: `BottomSheet` está sustituido por un componente vacío. Quedan sin cubrir abrir, error, «Aplicar» y el teclado, que son criterio de aceptación de P0. Hay que comprobarlos al menos a mano.

**m13. Funciones de fecha duplicadas.** `rango.ts:43-57` repite `sumarDias`, `lunesDe` y `diaSemanaLunes` de `utils/constancia.ts`. Además, `fechaCorta` y `textoRango` ya existen con el mismo nombre en `coachResumen.ts` y `bloque.ts`, y ese `textoRango` hace otra cosa. Es fácil importar el equivocado. Arreglo: que `constancia.ts` reexporte las de `rango.ts` (en B1) y renombrar aquí a `textoRangoFechas`.

---

## Comprobado y correcto

- **Migraciones**: columnas, tipos, valores por defecto, `CHECK` e índices iguales a §5.5 y §5.6. Sin `;` dentro de comentarios, que ya rompió el helper de pruebas en la 0022. Ningún `INSERT INTO Series` del código depende del número de columnas.
- **Autorización**: el registro va después del middleware de `/api/*`. Ningún esquema acepta un id de usuario. `onError` se aplica igual aunque se declare antes.
- **`rango.ts`**: 29 de febrero, cambio de año, domingo en curso no cerrado, `hasta` futuro recortado y rango entero futuro devuelto a 30 días. El cálculo es en UTC, sin efecto del cambio de hora.
- **Tokens `--cmp-*`**: valores idénticos al diseño. Sobre `--n1`, lima 13,4:1 y azul 6,4:1; azul sobre `--n3`, 4,9:1; entre sí, 2,1:1.
- **Guard y navegación**: las dos rutas usan `requireAuth`. La barra marca «Entrenos» en `/estadisticas`, `/comparar` y `/plan`. El botón de volver usa `push('/entrenos')`, como Plan.
- **Logout**: borra `mypr_estadisticas:*` y conserva las claves ajenas.
- **Teclado**: botones nativos con `aria-pressed`, foco visible, 44 px de alto y envío del formulario con Intro. `BottomSheet` no retiene el foco dentro de la hoja; es anterior a P0 y afecta a todas las hojas.

---

## Qué corregir antes de lanzar las partes siguientes

**Antes de B2 y B3** (ficheros sin dueño posterior):
1. M3: año en `textoRango` y en el texto de Comparar.
2. m1, m2 y m3: `semanasDeValor`, `finRecortado` y tope de 156 semanas.
3. m5, m7, m8, m9 y m10: `SelectorRango.vue` y etiquetas.
4. m11, parte de cliente: fecha mínima.
5. Probar a mano el selector y la hoja a 360 px, con teclado y con texto al 200 %.

**Antes de A3, o como primer paso de A3**:
1. M1: validación de `comparaDatos`.
2. M2: caracteres del apodo.

**No bloquean, pero deben ir en los encargos**:
- **A1**: usar `c.req.valid('json')` (m4), fecha mínima en el servidor (m11) y sustituir las pruebas vacías de rutas (m12).
- **A3**: m4 y las pruebas de m12.
- **B1**: unificar las funciones de fecha (m13).
- **B2**: `hoy` reactivo (m6). Quitar el `aria-live` provisional de `Estadisticas.vue:38` al añadir el anuncio de §3.2, o se leerá dos veces. No guardar en caché una respuesta que llegue después de cerrar sesión, porque volvería a crear la clave ya borrada.
- **B3**: `hoy` reactivo (m6). Si `useComparar` guarda estado a nivel de módulo, vaciarlo con `alLimpiarUsuario` (`native/descanso.ts:236`), porque `logout()` solo limpia `localStorage`.

**A1, A2 y B1 pueden empezar ya**: ningún hallazgo las bloquea.
