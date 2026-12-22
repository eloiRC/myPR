# Revisión B3: página Comparar

Fecha: 22-12-2026. Contraste con `docs/DISENO-estadisticas-comparar.md` (§1, §4, §5.6-5.7, §6, §7 B3) y con el Worker real de A3 (`src/comparar/*`, ya terminado). Las rutas del cliente son relativas a `mypr-fr/src/`.

## Veredicto: NO GO en el estado actual

La base es buena: flujo, textos, radar y accesibilidad general cumplen, y el simulador no llega a producción. Pero el cliente se escribió contra el simulador, y **con el Worker real hay datos falsos y mensajes equivocados**. Pasa a **GO** al corregir los hallazgos 1 a 6, que son cambios pequeños y localizados. El restilado va aparte (última sección) y también es necesario por decisión del usuario.

### Comprobaciones

| Prueba | Resultado |
|---|---|
| `yarn test` (mypr-fr) | 52 ficheros, 661 pruebas, todas pasan |
| `yarn vue-tsc -b`, `yarn build` | correctos |
| `src/__tests__/comparar.test.ts` (Worker) | 49 de 49 |
| Simulador en `dist/assets/*.js` | 0 apariciones de `mypr_cmp_sim`, `sim-rel`, `sinsemana` |
| Navegador con `?sim=` | `inicio`, `activa`, `varias`, `iguales`, `dispar`, `marcasyo`, `marcasotra`, `e404` a 412 o 360 px |
| Casos límite del composable | reproducidos con una prueba temporal fuera del repo |

No probado: flujo de dos cuentas contra un Worker en marcha, lector de pantalla real, APK, `forced-colors`, y en el navegador `ered`, `e503`, `largo`, `pocas`, `ceros`, `recortado`. El radar de `dispar` solo se comprobó por su texto.

## Hallazgos

### Bloqueantes

**1. ALTA. «Femoral y glúteo» sale siempre a 0 con el Worker real.** `utils/comparar.ts:227` y `services/compararSimulado.ts:99` usan `femoral`; `src/comparar/zonas.ts` (línea 15) devuelve `femoral_gluteo`. `valoresZonas` busca por id y rellena con 0, sin error. Con 120 y 60 series en esa zona, el radar dice «Sin series en el período». También falsea el reparto en %.
*Arreglo*: `femoral_gluteo` en `ZONAS_RADAR`, en `ZONAS` del simulador y en `compararUtils.test.ts`. Añadir una prueba de contrato con los ocho ids que devuelve el Worker.

**2. ALTA. Los errores se traducen mal con el contrato real.** `composables/useComparar.ts:59-71`. «Tuyo» se busca por texto y solo en 400/403, pero A3 responde **409 `motivo: 'propio'`**. Reproducido:

| Respuesta real | Lo que ve el usuario |
|---|---|
| Código propio (409 `propio`) | «Has llegado al límite de códigos o de personas…» |
| Confirmar, ajustar o terminar algo que ya no existe (404) | «Ese código no vale o ha caducado…» |
| Confirmar dos veces (409 `estado`) | «Has llegado al límite de códigos…» |

*Arreglo*: ver «Contrato con A3».

**3. ALTA. Pantalla en blanco al renovarse el token.** `useComparar.ts:104` vigila `auth.token`. La sesión deslizante (`X-Token-Renovado`, `services/api.ts`) cambia el token **sin cambiar de usuario**. Eso ejecuta `limpiarComparar()` y descarta la propia respuesta de `/estado`: `estado = null`, sin carga ni error. La página queda solo con la cabecera. Si ocurre durante `/datos`, desaparece la comparación. Reproducido.
*Arreglo*: vigilar `auth.userId`, no `auth.token`.

**4. ALTA. El vigilante de sesión muere al salir de la página.** `useComparar.ts:99-106`. El `watch` se crea dentro del `setup` de `Comparar.vue`, así que Vue lo detiene al desmontarla, pero `vigilando` sigue en `true` y no se vuelve a crear. En la segunda visita, cerrar sesión ya no vacía el estado (reproducido). Hoy lo tapa `onBeforeUnmount`, que no cubre el caso 5.
*Arreglo*: `effectScope(true).run(() => watch(() => auth.userId, limpiarComparar, { flush: 'sync' }))`.

**5. ALTA (privacidad). Una acción en vuelo vuelve a llenar el estado después de limpiarlo.** `conRefresco`, `cambiarMarcas` y `terminar` (`useComparar.ts:159-175`) llaman a `cargarEstado()` al terminar, sin comprobar si se salió. Si se pulsa «Sí, comparar» y se sale o se cierra sesión antes de la respuesta, el apodo queda en memoria (reproducido).
*Arreglo*: contador `generacion` que sube en `limpiarComparar()`; guardarlo antes del `await` y no refrescar si cambió.

**6. ALTA (privacidad). La casilla «Compartir mis marcas» puede mentir.** `HojaGestion.vue:62`. Si falla la petición, la casilla se queda desmarcada mientras el modelo sigue en `misMarcas: true` y el texto dice «Las dos partes las comparten». Reproducido: el usuario cree que dejó de compartir y no es así.
*Arreglo*: si `accion` devuelve `false`, `input.checked = r.misMarcas`. Enviar además el error junto a la casilla, porque hoy sale arriba de la hoja y puede quedar fuera de la vista.

### Medias

**7. Datos de una persona con el nombre de otra.** `useComparar.ts:110, 170-174` y `Comparar.vue:41`. Con una selección implícita (`seleccion === null`, el caso normal), `terminar` no borra `datos`. Al dejar a Marta teniendo a Pau, las cifras de Marta aparecen como «Pau» hasta que llega la respuesta nueva (reproducido; unos 200 ms o más con el simulador, más con red lenta). Al terminar la última relación, sus datos siguen en memoria.
*Arreglo*: guardar `datosDe` (id de la relación) con la respuesta y mostrarla solo si coincide con `relacionActual.id`. En `cargarEstado` y `terminar`, borrar `datos` y subir `ultimaDatos` si esa relación ya no está activa.

**8. «Compartir mis marcas» parece no hacer nada si la otra persona también las tiene desactivadas.** `Comparar.vue:70` solo vigila `marcasActivas`, que sigue en `false`. El ajuste se guarda, pero la tarjeta sigue diciendo «Tienes desactivado…» (reproducido).
*Arreglo*: añadir `() => rel.value?.misMarcas` al `watch`.

**9. `terminar` no es idempotente para el usuario.** A3 devuelve 404 en la segunda llamada, aunque §5.7 prometía `{ ok: true }`. Un reintento tras un tiempo de espera agotado, o que la otra persona terminase antes, da error y la tarjeta sigue en pantalla.
*Arreglo*: en el composable, tratar 404 como éxito, limpiar y refrescar. Tras un 404 o 409 en `confirmar` o `ajustes`, refrescar también el estado.

**10. 404 con la relación aún en la lista: página a medias.** `useComparar.ts:146-150`. Con `?sim=e404` se ve el aviso, los selectores y nada más, sin botón. Puede pasar si `/estado` falla justo después.
*Arreglo*: quitar esa relación de `estado.relaciones` al recibir el 404, antes de refrescar.

**11. El apodo de la otra persona se guarda en IndexedDB.** No es del código de B3, pero incumple su regla. `getResumenEntrenos` incluye `comparar.apodo` y `useResumenEntrenos.ts` guarda el resumen entero en la instantánea (`offline/leer.ts:187`). Sin conexión, sigue ahí tras revocar; además nadie llama a `borrarTodo()` al cerrar sesión.
*Arreglo*: quitar `comparar.apodo` antes de guardar; en la copia, «Con 1 persona». Hay que coordinarlo con B1.

**12. Texto de recorte falso con `recorte: 'maximo'`.** `utils/comparar.ts:90` ignora `recorte` y `Comparar.vue:62` siempre dice «…cuando los dos ya registrabais entrenos». Hoy es difícil llegar a él, porque el cliente limita antes a 156 semanas.
*Arreglo*: leer `recorte` y, con `maximo`, decir «Máximo 156 semanas: se compara el tramo más reciente».

**13. «Igual que antes» cuando no es cierto.** `utils/comparar.ts:278`. El Worker hace `Math.max(0, …)`, así que `mejora: 0` también significa «por debajo de su marca». El lector de pantalla añade «de mejora» y se oye «Igual que antes de mejora» (`EjerciciosComunes.vue:38`).
*Arreglo*: «Sin marca nueva», y el texto oculto solo cuando hay mejora positiva.

**14. A igual peso no decide la cantidad (Worker).** `src/comparar/calcular.ts:208-212` compara solo kg: 80 × 5 y 80 × 10 salen «Igual». §4.6 dice «A igual peso decide la cantidad».
*Arreglo en A3*: usar `mejorQue` en los dos sentidos. El cliente ya admite `'igual'` y no cambia.

**15. Series que desaparecen por redondeo.** `utils/comparar.ts:153, 238`. Se redondea a un decimal antes de decidir si hay series. Con 7 series en 156 semanas sale 0 y se afirma «Sin series en el período» (reproducido).
*Arreglo*: valores sin redondear en `valoresZonas`; redondear solo al escribir el texto y mostrar «<0,1».

**16. Al volver otro día no se recargan los datos.** `Comparar.vue:73-77`. Cambia «hasta el domingo X», pero las cifras siguen siendo del período anterior.
*Arreglo*: si cambia `ultimoDomingoCerrado(hoy)`, llamar a `recargar()`.

**17. Foco en las hojas.** Al pulsar «Dejar de comparar», el botón desaparece y el foco cae en `BODY` (comprobado). Lo mismo puede ocurrir al pasar de «Crear código» al código creado. `BottomSheet` tampoco retiene el foco (`#app` no queda `inert`); esto ya existía y afecta a toda la app.
*Arreglo*: llevar el foco a la pregunta de confirmación, al título del código y al paso «hecho»; al cancelar, devolverlo al botón. Tratar la retención de foco en una tarea común.

### Bajas

**18. Peticiones dobles.** Al entrar y al recuperar la red, `Comparar.vue:71, 82` llama a `recargar()` además del `watch`. Quitar la llamada explícita cuando cambie `rel.id`.

**19. Mensaje impreciso con fechas anteriores a la primera semana común.** El Worker devuelve `periodo: null` y `disponibleDesde: null`, y se lee «Aún no hay una semana completa en común», aunque sí la haya en otras fechas. Con período manual: «No hay semanas en común en esas fechas. Prueba con otras.»

**20. Doble toque.** `confirmar`, `terminar`, `crear` y `aceptar` dependen de `:disabled`. En el uso normal basta y el Worker es atómico; añadir `if (ocupado.value) return` como defensa. «Sí, dejar de comparar» no aparece bajo el dedo del primer toque.

**21. Apodo nulo.** `services/comparar.ts:36`: si `/codigo` devuelve `apodo: null`, que A3 permite, se muestra «Comparar estará disponible en breve». Usar «La otra persona».

**22. Ejercicios en una columna a 360 px.** `EjerciciosComunes.vue:55`: `minmax(9rem, 1fr)` no cabe por pocos píxeles y se pierde la comparación lado a lado. Bajar a `8rem`.

**23. Barras de Ritmo con pistas de distinto ancho.** `TarjetaRitmo.vue:57, 60`: el ancho depende del texto de la cifra, así que 10,5 y 9 no comparten escala exacta. Dar a `.valor` un `min-width` de unos `3.5ch`.

**24. ARIA y táctil.** `role="img"` sobre `<ol>` no está permitido (`TarjetaConstancia.vue:31`): usar `<div>`. `aria-controls` apunta a una tabla que no existe mientras está cerrada. «Ver tabla», «Ver los N» y el interruptor Series/Reparto miden 40 px, menos de `--touch-min` (44).

**25. Radar.** Las etiquetas (12) y la escala (10) no crecen con el texto al 200 %; la tabla lo compensa. Los anillos `--n3` contrastan 1,3:1: subir a `--n4`. «…se dibuja solo tú» → «se dibuja solo lo tuyo».

## Contrato con A3: cambios exactos en el cliente

Ninguna decisión debe depender del texto del servidor. A3 ya envía un campo estable, `motivo`; el cliente lo pierde en `apiFetch`.

**`services/api.ts`**: conservar los datos del error (parámetro opcional, no rompe nada):

```ts
constructor(kind, message, status = null, esDeApi = false, readonly motivo: string | null = null, readonly reintentarEnSeg: number | null = null)
// en apiFetch, dentro de !res.ok:
motivo = typeof errData?.motivo === 'string' ? errData.motivo : null;
reintentarEnSeg = typeof errData?.reintentarEnSeg === 'number' ? errData.reintentarEnSeg : null;
```

Leer la espera del cuerpo (`reintentarEnSeg`), no de `Retry-After`: desde el APK la cabecera puede no ser legible por CORS.

**`useComparar.ts`**: `errorDeAccion(e, accion: 'codigo' | 'relacion')`:

| Respuesta | Texto |
|---|---|
| 409 `propio` | «Ese código es tuyo: envíaselo a la otra persona.» |
| 409 `pareja` | «Ya os estáis comparando o falta confirmarlo.» (A3 lo usa también en `por_confirmar`) |
| 409 `limite_abiertos` | «Ya tienes 3 códigos abiertos. Anula alguno para crear otro.» |
| 409 `limite_diario` | «Has creado 10 códigos hoy. Prueba mañana.» |
| 409 `limite_relaciones` | «No se pueden añadir más personas: el máximo es 10.» (al confirmar puede ser el límite de la otra cuenta) |
| 409 `estado` | Sin error: refrescar el estado |
| 404 `invalido`, acción `codigo` | «Ese código no vale o ha caducado. Pide uno nuevo.» |
| 404, acción `relacion` | «Esta conexión ya no está disponible.» y refrescar |
| 404 en `terminar` | Éxito: ya estaba terminada |
| 403 en `confirmar` | «Solo puede confirmar quien envió el código.» |
| 429 | «Demasiados intentos. Prueba dentro de N min.» (`Math.ceil(seg / 60)`) |
| 503 | «Comparar estará disponible en breve.» |

A3 no usa 410; se puede dejar como sinónimo de 404.

**`utils/comparar.ts`**: `Periodo` gana `recorte: 'inicio' | 'maximo' | null`; si falta y `recortado` es cierto, `inicio`. `mejor: 'igual'`, `zonas: null`, `constancia.motivo: null` y las fechas en segundos ya se toleran.

**`compararSimulado.ts`**: debe imitar el contrato real, porque hoy oculta los hallazgos 1, 2 y 9: `femoral_gluteo`, 409 con `motivo`, 404 en la segunda llamada a `terminar`, `kg: 0` en ejercicios sin peso y `periodo.recorte`.

## Lo que está bien

- **Simulador**: solo se importa tras `import.meta.env.DEV`; no hay código ni bandera en el JS de producción, así que `?sim=` y `sessionStorage` no hacen nada allí. Los `.map` web solo contienen comentarios que lo mencionan.
- **Almacenamiento**: los ficheros de B3 no escriben nada de la otra persona en `localStorage`, `sessionStorage`, IndexedDB, cola offline, URL ni consola. Los ids y códigos viajan en el cuerpo. La excepción es el hallazgo 11.
- **Decisiones del usuario**: confirmación de la persona tras usar el código, marcas compartidas por defecto con casilla visible, conexión revocable, último domingo cerrado, ejercicios comunes y mejora de cada uno.
- **Tono**: se nombra a quien va por delante; con el doble o más no hay cifra; empate «Vais iguales»; la duración no tiene ganador.
- **Cálculo**: veredicto con 4 semanas o más, desempate por racha, 0 a 0 como empate, medias con semanas en blanco, duración desde 3 sesiones medidas y «al menos» por debajo del 80 %.
- **Radar**: ocho ejes, escala común desde 0 y recorte correctos.
- **Accesibilidad**: en grises se distinguen ● liso y ◆ con trama. Sin desborde horizontal a 360 y 412 px, tampoco con texto al 200 % (medido con marcas desactivadas). Texto: `--n6` 6,0:1, azul 6,4:1 y coral 6,8:1 sobre `--n1`. Escape cierra la hoja y devuelve el foco. La animación respeta `prefers-reduced-motion`.

## Pruebas que faltan

Las actuales cubren bien las funciones puras, pero fijan supuestos erróneos: `compararUtils.test.ts` espera `femoral` y `compararComposable.test.ts` prueba «es tuyo» con un 400 que A3 no envía. No hay pruebas de las acciones ni de los componentes. Añadir:

1. Contrato: una respuesta literal del Worker para `/datos` y `/estado`, normalizada, con las ocho zonas distintas de 0.
2. Tabla `status` + `motivo` → texto, sin mirar el mensaje.
3. Renovar el token no vacía; cambiar de usuario sí, también en la segunda visita.
4. Acción en vuelo y `limpiar()`: el estado sigue en `null`.
5. Terminar con selección implícita y dos relaciones: nunca se mezclan datos y nombre.
6. `terminar` con 404 es éxito.
7. La prueba de `localStorage` pasa casi sin comprobar nada, porque simula el servicio. Revisar también IndexedDB y la instantánea del resumen.

## Restilado a la estética actual

El usuario ha decidido que Comparar use la estética actual, no el Expresivo. Se conservan lima ● liso y azul ◆ con trama y trazo discontinuo, y la tinta `--n8` en acciones y selección: aquí el lima significa «tú», así que **no** se usa `.btn-primary` lima. El foco sigue en `--judge-white`.

### `styles/comparar.css`

| Regla | Ahora | Cambiar a |
|---|---|---|
| Comentario inicial | «lenguaje Expresivo» | Estética actual, §1.1 |
| `.cmp-card` | `28px 28px 28px 10px` | `var(--radius-lg)`, fondo `--n1`, borde `--n3`, relleno `1rem` |
| `.cmp-card.alt` | forma alterna | eliminar la regla y la clase |
| `.cmp-card.cmp-hero` | `36px…`, fondo `--n2` | igual que la tarjeta; solo más relleno |
| `.cmp-btn` | píldora 99px | `var(--radius-md)`; mejor aún, base `.btn` |
| `.cmp-btn.suave` | transparente | `.btn-secondary`: fondo `--n1`, borde `--n4` |
| `.cmp-btn.principal` | tinta, píldora | tinta, `var(--radius-md)` |
| `.cmp-btn.peligro` | contorno coral | `.btn-danger`; «Anular» y «Retirar» pueden usar `.btn-quiet-danger` |
| `.cmp-icono` | `16px 16px 16px 6px` | `var(--radius-md)` |
| `.cmp-seg` y sus botones | píldora, activo relleno | como `SelectorRango` tono tinta: `--well-bg`, `--border-control`, `--radius-md`; activo `--n3` con borde y texto `--n8`; altura `var(--touch-min)` |
| `.cmp-campo input` | `18px 18px 18px 6px` | `var(--radius-sm)`, como `.form-control` |
| `.cmp-lista.nunca` | sin uso | eliminar |

`.cmp-trama`, `.cmp-lleno`, las tablas y `forced-colors` no cambian.

### Componentes

| Fichero:línea | Cambio |
|---|---|
| `Comparar.vue:211` (`.chip`) | 99px → `var(--radius-md)` |
| `Comparar.vue:118, 209` | quitar `alt`; igualar el tamaño del título al de Estadísticas |
| `EjerciciosComunes.vue:56-57` (`.col`) | radios asimétricos → `var(--radius-md)`; borrar `:nth-child(2)` |
| `EjerciciosComunes.vue:62` (`.ficha`) | 99px → `var(--radius-sm)` |
| `HojaGestion.vue:97` (`.conexion`) | `20px…` → `var(--radius-md)` |
| `HojaInvitar.vue:87` (`.codigo`) | `22px…` → `var(--radius-md)` |
| `TarjetaConstancia.vue:61, 63` (`.celda`) | radios asimétricos → `2px` en las dos personas |
| `TarjetaConstancia.vue:65` (`.barra`) | 99px → `var(--radius-sm)` |
| `TarjetaRitmo.vue:57-59` | 99px → `2px`; borrar `.relleno.otro`, que es redundante |
| `EjerciciosComunes`, `TarjetaRitmo`, `InicioComparar` | quitar `alt` de la plantilla |
| `EjerciciosComunes:63`, `TarjetaConstancia:67`, `TarjetaZonas:62` (`.ver`) | `min-height: var(--touch-min)` |

`MarcaPersona`, `RadarZonas`, `ListaCompartido`, `SelectorRango` y `BottomSheet` ya encajan. No sustituir las tramas por colores planos ni quitar ● y ◆: el lima y el azul solo contrastan 2,1:1 entre sí. La tarjeta de portada (`TarjetaCompararPortada.vue`) no entra en este restilado salvo que el usuario lo pida.

Tras el restilado, repetir la revisión visual a 360 y 412 px, en grises y con texto al 200 %.

## Orden recomendado

1. Hallazgos 1, 2 y 9 junto con el contrato, y a la vez el simulador.
2. Hallazgos 3, 4, 5 y 7, todos en `useComparar.ts`.
3. Hallazgos 6 y 8, después 10 a 17. El 14 es de A3 y el 11 de B1.
4. Restilado y hallazgos bajos.
5. Flujo completo con dos cuentas contra el Worker local, sin simulador.
