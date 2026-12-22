# Revisión B2: página Estadísticas

Fecha: 2026-12-22. Revisor sin cambios de código. Alcance: B2 de `docs/DISENO-estadisticas-comparar.md` (§3, §5.2, §6, §7) contra el Worker real (`src/estadisticas/*`).

## Veredicto: GO con cambios

Antes de publicar: hallazgos 1 a 5 y el «Restilado». El resto puede ir en el cierre (C1).

**Cambio de criterio**: la página se construyó y se revisó con el estilo Expresivo. Después el usuario decidió que Estadísticas y Comparar usen la estética actual de la app. Que sea Expresiva no es un fallo de B2; la sección «Restilado» detalla qué cambiar. Las capturas y medidas de este informe son de la versión Expresiva.

## Comprobaciones

| Qué | Resultado |
|---|---|
| `yarn test` (mypr-fr) | 52 ficheros, 661 pruebas, todo pasa |
| `yarn vue-tsc -b` | sin errores |
| `yarn build` | correcto |
| `yarn vitest run` (raíz) | 36 ficheros, 706 pruebas, todo pasa |
| Navegador, 360 y 412 px | hecho en `http://[::1]:5175` con `fetch` simulado y sesión ficticia |

**No probado**: Worker real de extremo a extremo, lector de pantalla, APK, `prefers-reduced-motion` y colores forzados en vivo (solo leídos en el CSS), y la Revisión semanal con una respuesta correcta (la simulación devolvía 500).

Marca de cada hallazgo: **[V]** reproducido en el navegador, **[C]** deducido del código.

## Hallazgos

### Alta

**1. El calendario anual se queda bloqueado en un año fuera del rango. [V]**
`mypr-fr/src/components/principal/CalendarioConstancia.vue:40` y `:138-143`.
- Pasos: «Todo», retroceder a 2022, elegir a mano 10/01/2025 a hoy. Sigue en 2022 con «0 de 0 días». «Año anterior» está desactivado y «Año siguiente» parece activo, pero no hace nada: 2023 sigue siendo menor que `anioMin`.
- Causa: el `watch` solo mira `finVista` y `anual`, que no cambian entre esos dos rangos.
- Arreglo: vigilar también el inicio, `watch([finVista, () => props.anual, () => props.rango?.desde], …)`, y en `cambiarAnio` acotar el destino: `Math.min(anioMax, Math.max(anioMin, anio + d))`.

### Media

**2. Días sin información se anuncian como «sin entreno». [V]**
`CalendarioConstancia.vue:56-69`, `views/Estadisticas.vue:120-124`. `diasDesde` no se usa en ningún sitio de la vista.
- Con 10/06/2024 a 10/06/2026, el 2 de septiembre de 2026 dice «sin entreno, nivel 0, fuera de las fechas», aunque el Worker no envía ese día. Igual con los días del primer año anteriores a `diasDesde`.
- También con una copia antigua: guardada el 12 dic, el 13 dic dice «sin entreno».
- Arreglo: prop opcional `cubierto?: { desde, hasta }` con `desde = datos.diasDesde` y `hasta = min(domingoDe(datos.rango.hasta), datos.hoy)`. Fuera de ahí, `c.sinDatos = true` (`etiquetaCelda` ya dice «sin datos») y un dibujo distinto del nivel 0. Los días anteriores a `primeraSesion` sí son «sin entreno».

**3. El recuento del calendario anual no es el del rango. [V]**
`CalendarioConstancia.vue:70` y `:159`. En «Todo» se lee «152 de 356 días» junto a «757 sesiones»: cuenta solo el año visible. §3.4 pide que se refiera siempre al rango.
- Arreglo: pasar `totales.dias` y `rango.dias` y mostrarlos en la cabecera. Si se quiere el del año, ponerlo junto al selector: «2026: 152 días».

**4. Sin red, las fechas de la cabecera no son las de los datos. [V]**
`views/Estadisticas.vue:80`. Con una copia de «30 D» del 12 dic, la cabecera dice «23 nov – 22 dic», pero las cifras son del 13 nov al 12 dic. «Actualizado el 12 dic» no lo aclara. El anuncio accesible tiene el mismo problema.
- Arreglo: si `actuales` y hay datos, usar `datos.rango` para el texto (con `desde: null` en «Todo»).

**5. Contraste por debajo de AA en la tarjeta Sesiones. [V]**
`components/estadisticas/CifrasRango.vue:59` y `:68`. «+2 que antes» mide 4,33:1 y necesita 4,5:1 (13,6 px). En Volumen queda justo, 4,55:1.
- Arreglo: se resuelve con el restilado. Sobre `--n1` liso, `--n6` da unos 6:1 (calculado).

**6. «Volumen» sin kilos dice «Sin series en estas fechas». [V]**
`components/principal/BarrasGrupos.vue:39`. Quien solo entrena con peso corporal ve esa frase junto a «2074 series».
- Arreglo: si `volumen` y `grupos.length > 0`, mostrar «Sin volumen en estas fechas».

**7. La columna L-D no tapa bien las celdas al desplazarse. [V]**
`CalendarioConstancia.vue:265` y `:105`.
- La letra es más baja que la fila, así que asoman trozos de celda a su alrededor. Además su fondo es `--n1` y el de la tarjeta lleva un tinte lima (esto último desaparece con el restilado).
- Con teclado, la celda enfocada queda debajo de la columna: 6 veces al recorrer 50 semanas.
- Arreglo: `.letra { align-self: stretch; display: flex; align-items: center; background: var(--n1) }` y `scroll-padding-left: 1.6rem` en `.desplaza-ancho`.

**8. Las pruebas no cubren ningún componente. [C]**
- Los hallazgos 1, 3, 6 y 9 pasan con todo en verde. No se monta la vista, el calendario, los grupos ni los récords.
- `gruposPorModo` (`utils/estadisticas.ts:291`) tiene prueba, pero solo la usa esa prueba: `BarrasGrupos.vue:28-32` repite la lógica.
- La respuesta de ejemplo está escrita a mano y nada la compara con `calcularEstadisticas`: un cambio de nombre en el Worker no haría fallar el front.
- «Almacenamiento lleno» solo prueba el fallo total, no liberar una copia y reintentar.
- Arreglo: usar `gruposPorModo` en el componente; llevar a `utils/estadisticas.ts` el cálculo de años y del recuento, con pruebas; añadir pruebas de renderizado con `@vue/server-renderer` (ya instalado); y en la raíz, validar con `esRespuestaEstadisticas` una salida real de `calcularEstadisticas`.

### Baja

**9. «Ver los N récords» ignora el filtro. [V]** `components/estadisticas/RecordsRango.vue:55` y `:110`. Con «Peso» dice «Ver los 8 récords» y abre 6. Arreglo: usar `filtradas.length` y borrar `total`.

**10. Falta un rango guardado al ofrecer copias. [V]** `views/Estadisticas.vue:46-47`. Compara solo `desde`: guardado 1-20 nov, al pedir 1-25 nov sin red no se ofrece. Arreglo: `g.clave !== claveRango(seleccion.value)`.

**11. Mejoras redondeadas a 0,1 kg. [V]** `utils/estadisticas.ts:220` y `:228`. Con discos de 1,25 kg sale «+1,3 kg» y «+6,3 kg», mientras la marca enseña «81,25 kg». El Worker conserva 0,01 kg. Arreglo: redondear a 0,01.

**12. Con varios récords no se ve la mejora. [C]** `utils/estadisticas.ts:250-251`. «3 veces» sustituye a «+7,5 kg». §3.5 es ambiguo; recomiendo mostrar ambos: «1 dic · +7,5 kg · 3 veces».

**13. Una o dos sesiones medidas parecen ninguna. [C]** `CifrasRango.vue:46-49`. §3.3 pide indicar siempre la cobertura. Arreglo: con `medidas > 0`, «2 de 14 medidas: hacen falta 3».

**14. Rango a mano anterior al historial. [V]** `utils/estadisticas.ts:121`. Desde el 01/01/2000 se pueden recorrer más de 20 años vacíos. Arreglo: si `primeraSesion` es posterior a `rango.desde`, usarla como primer año navegable.

**15. Una copia vieja puede pisar datos nuevos. [C]** `composables/useEstadisticas.ts:78-79`. Si el almacenamiento está lleno, la copia anterior sigue guardada; al recargar sustituye a los datos en memoria, y sin red se queda. Arreglo: no leer la copia si `datosClave.value === k` y `copiaDe.value === null`.

**16. «Siempre» se vacía al sincronizar. [C]** `RecordsRango.vue:81-82`. Al vaciarse la cola offline pasa a «cargando» y la lista desaparece un momento. Arreglo: mostrar «Cargando» solo si `siempre.records.length === 0`.

**17. Validación escasa de la respuesta. [C]** `utils/estadisticas.ts:51-59`. No comprueba `rango.desde`, `rango.dias`, `racha.actual` ni `mediaSeg`; si `mediaSeg` faltara, se vería «NaN». El Worker actual los envía todos. §5.8 pedía `normalizarEstadisticas`. Arreglo: comprobarlos o darles un valor por defecto.

**18. Volumen de más de 1.000 t a 360 px. [V]** `CifrasRango.vue:65`. «1560.4» invade el margen de la tarjeta y la «T» baja de línea. No hay desborde de página. Arreglo: sin decimal a partir de 1.000 t, o cifra más pequeña.

**19. Grupos con menos de 50 kg muestran «0,0». [V]** `BarrasGrupos.vue:41`. Arreglo: «<0,1».

**20. Diferencias menores con el diseño. [V]**
- `CifrasRango.vue:20,25,30,38`: cuatro `h2`, uno por cifra; §3.9 pide uno por bloque. Un `h2` oculto «Cifras» y rótulos `p`.
- `views/Estadisticas.vue:107`: el vacío inicial lleva a Entrenos; §3.8 pide el botón que crea el entreno.

## Restilado a la estética actual

Referencias: `views/Plan.vue`, la portada anterior (`git show HEAD:mypr-fr/src/views/Entrenos.vue`), `MarcadoresConstancia.vue` y `.panel` / `.btn` de `style.css`.

**Reglas**
- Tarjeta: fondo `--n1`, borde `--n3`, `--radius-lg` (6 px) y `--bevel`. Controles: `--radius-md` (4 px); piezas interiores: `--radius-sm` (3 px).
- Fuera los `color-mix`, las esquinas asimétricas y las píldoras de `999px`.
- El lima macizo queda para la acción principal. Una opción activa lleva fondo `--n3`, y borde y texto en `--led-amber`.

| Fichero | Selector | Ahora | Cambiar a |
|---|---|---|---|
| `views/Estadisticas.vue:149` | `.icono` | 18/18/18/6 px | `var(--radius-md)`, igual que Plan |
| `:156` | `.aviso` | 18/18/18/6 px, `--n1` | el `.aviso` de Plan: `--n2`, borde `--n5`, `--radius-md`, texto `--n8` |
| `:158-164` | `.caja`, `.caja.suave` | 28/28/28/8 px | `var(--radius-lg)`; los botones «Reintentar», «Ver 90 días» y rangos guardados, con `btn btn-secondary` (hoy `btn` a secas, sin fondo ni borde visibles) |
| `:171-174` | `.sk-cifras`, `.sk-cal`, `.sk-rec`, `.sk-gru` | asimétricas | quitar los cuatro radios y poner `border-radius: var(--radius-lg)` en `.sk` |
| `:178-180`, `:121`, `:129` | `.exp-cal`, `.exp-grupos` | radio, relleno y tinte propios | **borrar** reglas y clases: los componentes ya traen la tarjeta actual. Conservar solo el margen inferior de 0,75 rem en grupos |
| `:134-137`, `:183-187` | `.modos`, `.modo` | píldoras; activa en lima macizo | interruptor `.switch` de la portada anterior (abajo) |
| `CifrasRango.vue:56-62` | `.cifras`, `.cifra`, `.c1` a `.c4` | cuatro tarjetas sueltas teñidas | una sola tarjeta con separadores (abajo). Borrar `.c1` a `.c4` |
| `:63` | `.rotulo` | `--n7`, 0,9 rem | `--n6`, 0,8 rem, como `.marc-rot` |
| `:65` | `.seg` | sin alojamiento | opcional: fondo `--n0` y `--radius-sm`, como `.marc-seg`. Quita unos 13 px de ancho: resolver antes el hallazgo 18 |
| `RecordsRango.vue:118` | `.records` | 32/32/32/10 px, tinte | tarjeta estándar, relleno 0,85 rem |
| `:121-126` | `.vistas`, `.vista` | píldoras | interruptor `.switch` |
| `:123-125` | `.tipo` | píldoras | botones sueltos con `--radius-md`; activo: `--n3` con borde y texto lima |
| `:129` | `.buscar input` | `999px` | `var(--radius-md)` |
| `:131-134` | `.lista`, `.enlace`, `:nth-child(even)` | burbujas alternas | filas planas: fondo transparente, `border-bottom: 1px solid var(--n3)` (la última sin él), `gap: 0`, hover `--n2`. Borrar la regla de pares |
| `:138` | `.archivado` | `999px` | `var(--radius-sm)` |
| `:145` | `.btn-sec`, `.mas` | `999px` | `var(--radius-md)`, igual que `.grupos-mas` y `.ver-tabla` |

**Sin cambios**: `SelectorRango.vue`, `CalendarioConstancia.vue`, `BarrasGrupos.vue` y `RevisionSemanal.vue` ya siguen la estética actual. El selector sirve tal cual para Comparar.

Cifras, dos columnas con separadores de 1 px que siguen funcionando al pasar a una:

```css
.cifras {
  display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 8.5rem), 1fr)); gap: 1px;
  background: var(--n3); border: 1px solid var(--n3); border-radius: var(--radius-lg);
  overflow: hidden; margin-bottom: 0.75rem;
}
.cifra, .ayuda { background: var(--n1); }
.cifra { min-width: 0; padding: 0.85rem; }
.ayuda { grid-column: 1 / -1; margin: 0; padding: 0.5rem 0.85rem; font-size: 0.75rem; color: var(--n6); }
```

Interruptor para `.modos` y `.vistas`:

```css
.modos { display: flex; gap: 2px; padding: 3px; background: var(--well-bg); border: 1px solid var(--border-control); border-radius: var(--radius-md); box-shadow: var(--well-shadow); }
.modo { flex: 1; min-height: var(--touch-min); border: 1px solid transparent; border-radius: var(--radius-sm); background: transparent; color: var(--n6); }
.modo.activa { background: var(--n3); border-color: var(--led-amber); color: var(--led-amber); box-shadow: var(--bevel); }
```

Mantener `flex-wrap: wrap` en `.vistas` para el texto al 200 %. También hay que cambiar los comentarios que citan el estilo expresivo (`CifrasRango.vue:57`, `Estadisticas.vue:178`).

**Tras el restilado**, repetir en 360 y 412 px y con texto al 200 %: cifras de «Todo», columna fija del calendario y contraste. Estos fragmentos CSS no se han probado.

## Revisado y correcto

- **Contrato**: nombres y tipos coinciden con el Worker. `anterior: null`, `mediaSeg: null`, `ultimoRecordPrevio` con `nombre`, `primeras` aparte y `desde: null` en «Todo» se tratan bien.
- **Vistas del calendario**: 12, 14 y 53 columnas y por años, con su tabla.
- **Regresiones**: el calendario y las barras solo se usan ya en Estadísticas. Ningún CSS ni prueba depende de `li.grupo`; el cambio a `li.grupo-item` no rompe nada. Los valores por defecto conservan el uso anterior.
- **Concurrencia**: se descartan las respuestas atrasadas y las que llegan tras cerrar sesión o cambiar de usuario. `logout()` borra las copias. `hoy` se renueva a medianoche y al volver a la app.
- **Estados**: 404, 500, sin red con y sin copia, y rango vacío muestran el texto esperado.
- **Accesibilidad**: foco inicial en el `h1`, flechas en la rejilla, botones de 44 px, y sin desborde de página a 360 px, 412 px ni con texto al 200 % (a 360 px).
- **Rendimiento**: cambiar a un rango de 26 años tardó unos 25 ms en este PC. Las copias simuladas ocupan entre 1 y 12 KB.
- **Revisión semanal**: ya no está en la portada; aquí aparece solo con entrenador y pide `soloLeer: true` al abrir, así que no gasta. El componente no ha cambiado.

## Para C1

- `MarcadoresConstancia.vue` y `TiraSemanal.vue` ya no se importan: se pueden borrar.
- Sin uso: `claveDeSeleccion` y `PlanCalendario.ancho` (solo en pruebas).
- §2.1 y §9.1 del diseño aún sitúan la Revisión semanal en la portada: actualizar.
