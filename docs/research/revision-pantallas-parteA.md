# Revisión de los cambios sin commit: Parte A (pantallas)

Fecha: 2026-12-21. Solo lectura del código; no se ha editado, desplegado ni tocado producción. La Parte B (coach) queda fuera.

## Veredicto: GO con arreglos

No hay críticos: nada pierde datos ni rompe la cola offline. Hay 7 mayores que conviene arreglar antes de publicar. Dos son regresiones de estos cambios (M1, M2) y tres dejan a medias la corrección del tiempo (M3, M4, M5).

**Comprobado**: raíz `yarn vitest run` y, en mypr-fr, `yarn vue-tsc -b`, `yarn test` y `yarn build`, todo en verde (cifras al final).
**No comprobado**: nada en un móvil real. Lo que depende de Android (banner con la app abierta, duración del tono de alarma) sale de leer el código.

Etiquetas: **[ejecutado]** = reproducido llamando a las funciones reales desde un script temporal fuera del repo. **[lectura]** = deducido del código.

## Críticos (NO-GO)

Ninguno.

## Mayores

### M1. La última serie marcada desde la notificación ya no muestra «Entreno completado» (regresión)
`mypr-fr/src/views/DetalleEntreno.vue:323` · [ejecutado el `cerrar`; el lado Kotlin por lectura]

- Al marcar la última serie, `restTimer.cerrar()` también se ejecuta cuando la orden viene de «Hecha» en la notificación o el widget. El nativo recibe `cerrar` antes que `confirmarHecha`.
- `confirmarHecha` (`DescansoControl.kt:236-245`) solo llama a `mostrarCompletado` si aún había descanso. Ya no lo hay, así que el aviso no sale.
- Contradice la prueba 6 de `docs/APK-pruebas-P6.md:75`. Con otra pantalla abierta sigue bien, porque `crearEjecutorCola` no cierra.

**Arreglo** (junto con M2):
```ts
if (info.proxima) restTimer.iniciarAuto(serieHecha, ejercicioHecho, info);
else if (!opciones.sinDescansoSiUltima) restTimer.cerrar(); // en la orden nativa cierra confirmarHecha
```

### M2. El aviso de fin se queda colgado y su sonido no se puede parar desde la app
`mypr-fr/src/composables/useRestTimer.ts:408-414` y `DetalleEntreno.vue:323`

1. **Aviso viejo tras la última serie** [ejecutado]. Secuencia normal: acaba el descanso, la UI se oculta a los 4 s (`estado = null`), haces la última serie y la marcas. Como `restTimer.estado.value` ya es null, no se cierra nada y el aviso, que habla de la serie ya hecha, sigue hasta 5 min. Con `cerrar()` sin condición sí se envía `quitarAvisoFin`. Lo mismo pasa al marcar una serie con descanso 0 o con el inicio automático apagado, porque ahí no se llama a `iniciar`.
2. **Sonido** [lectura, probar en móvil]. El sonido por defecto es el tono de alarma del sistema (`SonidoDescanso.kt:36`). Antes la retirada a los 4 s también lo cortaba. Ahora suena entero, y pasados esos 4 s la app no ofrece cómo callarlo: tocar la celda arranca otro descanso.

**Arreglo**:
- Usar `cerrar()` sin mirar `estado` (código de M1).
- Al marcar una serie sin que arranque descanso, llamar a `quitarAvisoFin`.
- En `ocultarTrasFin`, con la app visible, programar `quitarAvisoFin` a unos 15 s y cancelarlo en `iniciar`/`cerrar`. El banner se ve y no queda nada colgado.
- Añadir la aserción que falta: el test de `descansoNativo.test.ts:312` solo comprueba que no se envía `cerrar`.

No hay sonido duplicado: `RestTimer.vue:79` solo pita si `avisoNativoActivo()` es falso, y eso no ha cambiado. `iniciar`, `cerrar` y «Saltar» retiran bien el aviso. El Kotlin no necesita cambios.

### M3. El tiempo sigue corriendo si queda una serie sin hacer
`mypr-fr/src/utils/tiempoSesion.ts:53`, `DetalleEntreno.vue:199-201` · [ejecutado]

- Con `hechas < total` se cuenta hasta *ahora*, con tope de 6 h. Con 19 de 20 series hechas en 1 h, abrir el resumen 2 h después da **3 h**. Es la queja original («no para»).
- También pasa al desmarcar una serie de un entreno acabado: el reloj vuelve a correr.

**Arreglo**: en el resumen («Terminar») y en «Datos», usar siempre `ultima − primera`, que es lo que pidió el usuario. Si se quiere un reloj en vivo, que sea otro valor y solo durante la sesión.

### M4. Un entreno empezado sin conexión pierde el tiempo al sincronizar
`DetalleEntreno.vue:597-606` · [ejecutado]

- `alResolverIds` traslada la vista guardada del id local (negativo) al real, pero no las marcas.
- La siguiente serie crea marcas nuevas en el id real: el contador vuelve a 0:00. Si no se marca ninguna más, al reabrir no hay tiempo.
- Es el caso típico de un gimnasio sin cobertura.

**Arreglo**: función `trasladarMarcas(local, real)` (fusiona con `min(primera)` y `max(ultima)`, borra la antigua) y llamarla junto a `guardarVista(real, guardada)`. Llamarla también en `cargarRuta` (`:563-567`), por si se resolvió con la pantalla cerrada.

### M5. Las marcas locales no recogen bien cuándo se hizo cada serie
`DetalleEntreno.vue:311-312`, `useHechaNativa.ts:134-144`, `tiempoSesion.ts:32-39`

| Caso | Resultado |
|---|---|
| «Hecha» desde notificación o widget con otra pantalla abierta [lectura] | No se registra ninguna marca: tiempo corto o ausente |
| «Hecha» con la app muerta; se abre 2 h después [lectura] | Se usa la hora de apertura, no `o.ts`: tiempo inflado |
| Marcar al día siguiente una serie olvidada [ejecutado] | Se borra el tiempo bueno y queda 0:00 |
| Desmarcar y volver a marcar la última más tarde (< 6 h) [lectura] | `ultima` salta a ahora |
| Desmarcar la primera o la última [lectura] | Las marcas no retroceden |
| Entreno antiguo u otro dispositivo [lectura] | Sin tiempo: se oculta. Correcto, mejor que un dato falso |
| Pasar de medianoche [lectura] | Correcto: usa segundos absolutos |

**Arreglo mínimo**: llevar `registrarMarca` a un punto común a la pantalla y a `crearEjecutorCola`, pasando `o.ts` de la orden. No sustituir marcas de más de 6 h si el entreno ya tenía series hechas.

**Recomendación: guardar la hora en el servidor.** Resuelve M4, M5 y el multidispositivo a la vez:
1. Migración aditiva `Series.FetaEl INTEGER NULL` (la 0022 ya está cogida: usar la 0023).
2. `toggleSerieCompletada` acepta `fetaEl` opcional. El cliente lo fija **al pulsar** y viaja en la operación de la cola; la orden nativa usa su `ts`.
3. En el Worker: al desmarcar, NULL. Al marcar, escribir solo si la serie no estaba ya hecha, porque elegir el RIR reenvía `completada: true` (`DetalleEntreno.vue:289`) y movería la hora. Si el cliente no lo manda, dejar NULL; no usar la hora del servidor, que con la cola offline sería falsa.
4. Duración = `MAX(FetaEl) − MIN(FetaEl)`; sin datos, no se muestra.
5. Orden: migración, Worker, front. El esquema actual ignora campos desconocidos, así que un front adelantado no rompe.

Para publicar ya bastan M3, M4 y el arreglo mínimo; la columna puede ir en la siguiente tanda.

### M6. «Siguiente entreno» aparece aunque hoy no se haya hecho ninguna serie
`src/bloques/estado.ts:165` con `SERIE_VALIDA_SQL` (`src/coachResumen.ts:448`) · [lectura]

- Esa condición da por válidas **todas** las series de un entreno en el que no hay ninguna marcada (compatibilidad con entrenos antiguos).
- Si el coach prepara el entreno de hoy y se vuelve a Plan sin empezar, `hoyEntrenado` es true: rótulo «Siguiente entreno» y la sesión **posterior** a la que toca. También cuenta como sesión y volumen hechos.
- La sugerencia ya se adelantaba antes; ahora además el rótulo lo da por hecho.

**Arreglo**: en `cargarDatosEstado` (`src/bloques/db.ts:253`), para el entreno del día local de hoy exigir al menos una `Completada = 1`; los días anteriores siguen igual. Añadir un test con SQLite, porque los actuales parten de filas ya filtradas. Decidir también si una sola serie marcada basta para «ya entrenado»; hoy basta.

### M7. El botón bajo «Siguiente entreno» abre el entreno de hoy y el coach repite la sesión
`mypr-fr/src/components/plan/HoyToca.vue:27`, `mypr-fr/src/views/Plan.vue` (`prepararEntreno`) · [ejecutado el cálculo; el flujo por lectura]

- El botón va a `/entreno/actual?prompt=hoy`, es decir, al entreno que se acaba de terminar.
- El chat calcula el estado excluyendo ese entreno (`excluirEntrenoId`). Con Torso hecho hoy, la pantalla dice «Siguiente entreno: Pierna» y el coach recibe **Torso** como sugerida. Si se acepta, las series nuevas se añaden al entreno terminado.
- Ya ocurría, pero el rótulo nuevo invita a pulsarlo.

**Arreglo**: con `yaEntrenadoHoy`, ocultar o desactivar el botón («Podrás prepararlo el día que entrenes») o mandar al chat del plan.

## Menores

**Siguiente entreno**
1. `estado.ts:211-222`: tras la última sesión de la semana, o en domingo, la sugerida sale con la semana y el RIR de la semana que acaba, y el motivo dice «sesión extra (ya hiciste las 3 de la semana)» [ejecutado]. Si `hoyEntrenado` y no quedan pendientes o es domingo, usar `proxima` como semana de referencia.
2. `estado.ts:171-173`: los días de descanso se miden hasta hoy. Con `hoyEntrenado` la referencia debería ser mañana; si no, se descarta una sesión que mañana ya sería viable.
3. `utils/bloque.ts:215-218`: el plan guardado en caché o abierto de un día para otro conserva el rótulo de ayer. Comparar `raw.hoy` con `fechaLocalHoy()`.
4. `HoyToca.vue:21`: la etiqueta accesible sigue diciendo «objetivo de hoy».
5. Un entreno aún en la cola offline no lo conoce el servidor: seguirá «Hoy toca» hasta sincronizar. Aceptable.

**RIR**
6. `RirRapido.vue`: el selector necesita unos 325 px y la tarjeta deja 302 en pantallas de 360 y 317 en 375 (medido en Edge con las mismas medidas y otra fuente). La X queda cortada y aparece scroll horizontal; desde 390 cabe. Arreglo: ocultar el rótulo «RIR» y bajar el hueco a 0,15 rem por debajo de ~21 rem, con `@container`.
7. `DetalleEntreno.vue:325`: mientras no se elige ni se omite, la tarjeta no avanza y donde estaba «Hecha» ahora está «Desmarcar». Quien ignore el RIR puede desmarcar la serie anterior al volver. Propuesta: avanzar al terminar el descanso, o cambiar ese botón por «Siguiente» mientras el selector está abierto.
8. `DetalleEntreno.vue:258`: si la serie pasa de id local a real, o el entreno se resuelve (`:893`), el selector desaparece y la tarjeta no avanza. Traducir `rirOferta` con `mapa.series`.
9. `DetalleEntreno.vue:296`: al cambiar entre lista y tarjetas sin que cambie el índice, la oferta queda viva pero invisible. Observar también `modoVisualizacion`.
10. `SerieForm.vue:161`: al cambiar una serie con RIR a un ejercicio de metros o segundos se conserva el RIR viejo, y ya no hay campo para borrarlo. Enviar `null` si cambió a un ejercicio sin RIR. `textoRir` tampoco filtra por unidad en `SerieItem` y `ModoTarjetas`.
11. `RirRapido.vue:12`: Escape se escucha en todo el documento; con una hoja abierta cierra las dos cosas. Comprobar `hojasAbiertas()`.
12. Al elegir, el botón enfocado desaparece y el foco cae en `body`. Devolverlo al botón principal de la tarjeta o a la fila.
13. `rir-en-fila` (`DetalleEntreno.vue:1038`) no tiene CSS. Definirla o quitarla.

**Tiempo y descanso**
14. `stores/auth.ts:91`: al cerrar sesión no se borran las claves `mypr_entreno_marcas:`. Añadir el prefijo.
15. `DetalleEntreno.vue:339`: si falla guardar, se relee la marca ya escrita, así que no se deshace. Guardar la previa y restaurarla.
16. `DetalleEntreno.vue:323`: completar un entreno antiguo cierra el descanso en marcha del de hoy. Limitarlo con `esDeHoy()`.
17. `inicioSesion` y `abiertoPersistido` ya solo los usan sus tests: borrar. El comentario de `sinDescansoSiUltima` (`:250`) está lejos de su función.

**Textos**
18. En `components/plan/*`, `views/Plan.vue` y `chatPlan.ts` **no queda** ninguna cadena equivalente a «Volumen por grupo». Fuera del plan sí: `RevisionSemanal.vue:87` («Volumen por grupo…») y `BarrasGrupos.vue:14,16` («Series por grupo»). Conviene unificarlas.

## Lo que está bien

- **Última serie**: desmarcar y volver a marcar, marcar fuera de orden y series añadidas después por el coach funcionan, porque se mira si queda alguna pendiente y no la posición. Con el descanso en marcha, `cerrar` cancela alarma, notificación y aviso de fin.
- **Zona horaria**: el día de hoy y el del entreno usan el mismo `tzOffsetMin`, y el front calcula el suyo con la hora local.
- **Despliegue desfasado**: front nuevo con Worker viejo deduce el dato de las sesiones hechas; Worker nuevo con front viejo ignora el campo.
- **Cola offline y RIR**: elegir el RIR se funde con la marca pendiente, y desmarcar lo borra.
- **RIR**: el selector está fuera de la zona de botones y no los tapa; quitar el límite de tiempo mejora la accesibilidad.

## Orden propuesto

1. M1 y M2 (el mismo punto del código) y M3.
2. M4 y el arreglo mínimo de M5.
3. M6 y M7.
4. Menores 6, 7 y 14.
5. Después: columna `FetaEl`.

Los cambios de front llegan a Android solo con un **APK nuevo** (la web va empaquetada). En el móvil, probar: fin de descanso con la app abierta y sonido «alarma», última serie desde la app y desde la notificación, y un entreno en modo avión que luego sincroniza.

## Comprobaciones

| Comando | Resultado |
|---|---|
| raíz: `yarn vitest run` | 29 ficheros, 519 tests en verde |
| mypr-fr: `yarn vue-tsc -b` | sin errores |
| mypr-fr: `yarn test` | 43 ficheros, 514 tests en verde |
| mypr-fr: `yarn build` | correcto (regenera `dist`, ignorado por git) |

Los tests no cubren M1, M2, M4, M6 ni M7. Durante la revisión otro proceso siguió editando la Parte B en el mismo árbol; las cifras son de la última pasada.
