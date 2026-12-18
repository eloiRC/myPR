# Revisión de P5b · Cableado de la capa offline en la interfaz

Fecha: 2026-12-18. Alcance: cambios sin confirmar de `mypr-fr` (`offline/glue.ts`, `composables/useOffline.ts`, `components/IndicadorOffline.vue`, `router/index.ts`, `App.vue`, `views/{User,DetalleEntreno,Entrenos}.vue`, `composables/{useResumenEntrenos,useDeshacer}.ts`, `components/{SerieItem,entreno/ModoTarjetas,entreno/PrToast,listas/FilaEntreno}.vue`, `utils/ejercicioUtils.ts`, `__tests__/offlineUi.test.ts`, `docs/APK-pruebas-P5.md`), contrastados con `docs/research/revision-P5a.md` §4 (las 13 trampas de P5b), `docs/PLAN-apk.md` (P5) y `docs/PLAN-p4-contrato-cola.md`. Revisión de solo lectura: no se ha cambiado código.

Comprobaciones (mypr-fr, Node 24 con fnm, yarn):
- `yarn vue-tsc -b`: OK.
- `yarn test`: 27 ficheros, 345 pruebas, todas en verde.
- `yarn build`: OK (PWA, 26 entradas precacheadas).
- Navegador (vite en local contra una API simulada con token falso, 375×812): reproducidos B1, A1, A3 y A4. Detalle en cada hallazgo.

## Veredicto: **GO-CON-CAMBIOS** (no desplegar tal cual)

El cableado sigue bien casi todas las trampas de P5a:
- todas las escrituras de entreno y serie pasan por la cola, sin escrituras directas a `datos.ts` y sin doble envío;
- `previa` del toggle sale de la vista;
- lecturas con `refrescarLectura` y época;
- `router.replace` al resolver el id;
- «deshacer» con `noAntesDe`;
- `descansoSeg` explícito;
- validación de `puntuacio` y `nom`;
- releer al vaciarse la cola;
- disparadores de Capacitor (app y red);
- coach con id local bloqueado.

No he encontrado ningún camino de **pérdida silenciosa de datos** en el caso normal con IndexedDB, ni de **duplicados**. Pero hay **un bloqueante de interfaz** y **cuatro altos** que el usuario notará el primer día:
- el aviso de récord se rompe con red;
- el indicador tapa botones;
- «Nuevo entreno» ya no crea entrenos;
- el login se queda colgado tras un 401;
- la vista de tarjetas pierde su posición.

Todos tienen arreglo local.

---

## 1. Hallazgos

### B1 · bloqueante · Con red, un récord real se anuncia como «Posible récord» y el aviso se cierra; nunca sale «Nuevo récord»

**Evidencia (reproducido)**
- Con la API simulada en línea, se añade una serie de 130 kg (PR anterior 100). El servidor responde `newPr: true` y la tarjeta muestra la etiqueta `PR`.
- El aviso registrado fue: `Posible récord` a los 15 817 ms, cerrado a los 18 029 ms (2,2 s, antes de los 4 s de `PR_TOAST_MS`). `Nuevo récord` no apareció nunca.

**Causa** (`views/DetalleEntreno.vue:550-566` y `490-510`):
1. `crearSerie` encola y llama a `cargarDesdeVista()`. El envío corre en paralelo, así que en ese momento la serie aún suele ser local y tener `PosibleRecord`. Entonces se muestra «posible» y se guarda en `posiblesPr`.
2. `alResolverIds` busca la serie real en `series.value` justo después de `await cargarDesdeVista()`. Pero esa llamada compite con la que lanza el `watch(offline.version)` (`vistaSeq`), y la más antigua devuelve `false` sin pintar. `s` queda `undefined` y se ejecuta `else if (pr.value.posible) pr.value.open = false` (`:508`).
3. Segunda carrera: si la confirmación llega **antes** de `posiblesPr.set` (red rápida), la entrada no se resuelve nunca. Se resolverá al confirmarse la **siguiente** serie, y entonces se celebrará el récord de la serie anterior en un momento que no toca.

Es una regresión del flujo de récord, que antes era determinista: el aviso salía con la respuesta de `novaSerie`.

**Arreglo**
- No deducir el récord de la vista. Usar la propia confirmación: que el núcleo emita un evento `alConfirmar(op, resp)` (o que `alResolverIds` reciba `{ localId, realId, newPr }`) y que la pantalla celebre con `resp.newPr`.
- Para que el aviso «posible» no parpadee con red, retrasarlo unos 600 ms y mostrarlo solo si la serie sigue sin confirmar.
- Quitar las entradas de `posiblesPr` que no correspondan a ese `localId`.
- Prueba de componente: con red, una serie con `newPr` acaba en «Nuevo récord» y vibra una sola vez.

### A1 · alta · El indicador de pendientes tapa botones: «Añadir serie», «Cancelar» de las hojas y el aviso «Deshacer»

**Evidencia (reproducido a 375×812)**
- `.estado-region` tiene `position: fixed; z-index: 10000` (`App.vue:53-63`), que está por encima de `BottomSheet` (2000) y `PrToast` (3000). `.ind` tiene `pointer-events: auto` también cuando no es un botón (`IndicadorOffline.vue`, estilos).
- En la tarjeta, `document.elementFromPoint(187, 728)` devuelve el `span` del indicador y no el botón «Añadir serie»: el toque no le llega.
- En la hoja «Editar serie», la píldora «1 cambio sin enviar» se pinta sobre el botón **Cancelar** y tapa su texto.
- Tras borrar una serie sin red, la píldora se superpone al centro de `DeshacerToast` (mismo `bottom`, mismo `z-index` y después en el DOM). A 375 px aún se ve «Deshacer» a la derecha; a 360 px con un mensaje más largo puede quedar tapado.
- Antes, la píldora «Sin conexión» no tenía `z-index`, salía solo sin red y quedaba debajo de las hojas. Ahora la píldora sale **también con red** cada vez que hay algo en la cola.

**Arreglo**
- `z-index` por debajo de `BottomSheet` (p. ej. 800, bajo la barra de navegación inferior, que tiene 900) y `pointer-events: none` en la variante no interactiva.
- Ocultarla mientras haya una hoja abierta o un `DeshacerToast` visible (o apilarla encima del toast con un desplazamiento).
- En pantallas con «Añadir serie» al final, reservar `padding-bottom` para la píldora.
- Comprobarlo a 360, 375 y 414.

### A2 · alta · «Nuevo entreno» ya no crea un entreno: abre el de hoy, y no hay forma de hacer un segundo entreno el mismo día

**Evidencia**: `Entrenos.vue:166-181` pasa de `datos.crearEntreno()` (siempre uno nuevo) a `asegurarEntrenoDeHoy()`. También lo usan «Crear tu primer entreno» y el estado vacío. `hoy.ts` adopta el entreno más reciente de hoy (`elegirEntrenoActual`).

**Comparación con antes**
- `/entreno/actual` (`resolverActual`) ya adoptaba el de hoy. Ese comportamiento se mantiene: mismo criterio de día natural local y misma ventana. Ahora pide 60 días en lugar de 30, lo que es inocuo.
- Lo nuevo es que el **botón explícito** «Nuevo entreno» haga lo mismo:
  - quien entrena mañana y tarde, o separa empuje y tirón, ya no puede crear el segundo entreno;
  - el texto del botón promete algo que no hace;
  - el paso 1 de `APK-pruebas-P5.md` lo da por bueno («abre el mismo»), pero es un cambio de producto que nadie ha decidido.

**Medianoche y zona horaria**: igual que antes (`diaLocal` y `toDateString` usan la hora local del dispositivo). Un entreno empezado a las 23:50 y reabierto a las 00:10 por `/entreno/actual` crea otro; es lo mismo que antes (P5a B-5).

**Arreglo**
- «Nuevo entreno» debe encolar un alta nueva: `nuevaAltaEntreno()` y `encolar`. Funciona sin red y tiene `clientId`, así que no duplica en los reintentos.
- Desactivar el botón mientras se crea, para evitar el doble toque.
- Dejar `asegurarEntrenoDeHoy` solo para `/entreno/actual` (barra inferior o portada).
- Corregir el paso 1 de `APK-pruebas-P5.md`.

### A3 · alta · Las tarjetas pierden la posición guardada y abren en la serie 1; entrenos que no se han abierto nunca salen vacíos sin red

**Evidencia (reproducido)**
- La instantánea de la lista (`getEntrenos`) guarda solo las filas de entreno, sin series.
- Al abrir `/entreno/1`, que tiene 2 series y la primera hecha, `cargarDesdeVista` encuentra el entreno con **0 series** (`DetalleEntreno.vue:335`) y devuelve `true`, como si hubiera caché.
- Entonces `restaurarVista()` se ejecuta una sola vez con `series = []` y marca `vistaRestaurada`. Cuando llegan las series del servidor, ya no se vuelve a ejecutar:
  - abre en la tarjeta 1 (la ya hecha) y no en la primera pendiente;
  - el `watch` de `serieActual` **sobrescribe** el `serieId` guardado. Se pierde la posición recordada (P2/«abiertoPersistido»).
- Sin red (reproducido), el mismo entreno muestra «Este entreno aún no tiene series.» con «SERIES 0/0». Parece una pérdida de datos. No sale el texto previsto «todavía no está guardado en el dispositivo», porque `hayCache` es `true`.

**Arreglo**
- Marcar en la instantánea qué entrenos tienen el detalle cargado (p. ej. `snapshot.detalle[entrenoId] = ts` en `aplicarRespuestaServidor('entreno')`, o un conjunto aparte).
- Considerar que «hay caché» solo si el detalle está cargado o si el entreno es local.
- Ejecutar `restaurarVista()` solo cuando las series sean definitivas: caché de detalle, o la primera respuesta del servidor.
- Sin detalle y sin red, enseñar «Necesita conexión: este entreno no está guardado en el dispositivo».

### A4 · alta · Tras un 401, al volver a entrar la navegación espera a que se envíe toda la cola

**Evidencia**
- `asegurarOffline` hace `await cola.value.reanudar(uid)` (`useOffline.ts:86`), y `reanudar` hace `await sync(true)` (`sync.ts:593-601`), que no vuelve hasta vaciar la cola o hasta el primer fallo.
- El guard del router espera a `asegurarOffline` (`router/index.ts`). Tras iniciar sesión con N operaciones pendientes y mala cobertura, la pantalla de login se queda congelada sin aviso: hasta 60 s por alta (`transporte.ts`) multiplicado por N.
- Lo mismo ocurre, en menor medida, la primera vez: `crearCola` espera a abrir IndexedDB. Si la apertura queda `blocked` (versión nueva con una pestaña vieja abierta, P5a M5) o el WebView se cuelga, **la navegación no termina nunca**.

**Arreglo**
- `void cola.value.reanudar(uid).catch(...)`, sin esperar.
- En el guard, un `Promise.race` con un tope (p. ej. 3 s). Si se vence, seguir navegando: las vistas toleran `cola == null` (ver M1).

### M1 · media · Si `asegurarOffline` falla, toda la app deja de funcionar; no hay vuelta al modo solo en línea

**Evidencia**
- `asegurarOffline` captura el error y devuelve `null`.
- `crearCola` solo degrada a `solo-linea` si falla `abrir`. Si falla `db.leerMeta('epoca')`, `BroadcastChannel` o `crearBloqueo`, se lanza el error.
- Además, una sesión con `token` y sin `userId` en `localStorage` también devuelve `null`.
- Después, `colaRequerida()` lanza «La capa offline no está iniciada.» en todas las lecturas y escrituras de Entrenos y Detalle. Se ve como error de pantalla completa. Antes la app funcionaba con red.

**Arreglo**
- Si `crearCola` lanza, volver a intentarlo con `db: crearDbMemoria(uid)`, lo que da modo `solo-linea` garantizado.
- `userId ?? userInfo.UserId` como respaldo.
- Una prueba que inyecte un `crear` que lanza y compruebe que `colaRequerida()` sigue devolviendo una cola.

### M2 · media · El modo solo en línea y los avisos del núcleo no se enseñan nunca

**Evidencia**: `indicadorDe` (`glue.ts`) ignora `estado.modo === 'solo-linea'`, `estado.avisoDb` (conexión `blocking`/`terminated`: todas las transacciones fallan a partir de ahí) y `estado.descartadas` (operaciones tiradas por un 404 de la API). P5a pedía de forma explícita avisar «sin guardado offline» (M6) y de los descartes (A1).

**Arreglo**: añadir los tipos `aviso-db` («Recarga la app para seguir guardando sin conexión»), `solo-linea` (una vez, discreto) y `descartes` («N cambios no se pudieron aplicar porque ya no existían»), con un botón para cerrar. La pausa por `descartes` no tiene acción: añadir «Reintentar», que llame a `reanudar`.

### M3 · media · Sin red no se ve la píldora «Sin conexión» y el estado `offline` de la cola no se muestra

`useOnline` depende de `navigator.onLine`. Con red caída tras un portal o un proxy, o en el WebView, la cola pasa a `status: 'offline'` (backoff), pero el indicador solo dice «N cambios sin enviar», sin dar el motivo. En la prueba, con la API caída y `onLine === true`, no salió «Sin conexión» en ningún momento.

**Arreglo**: con `status === 'offline'` y pendientes, el texto debería ser «Sin conexión · N cambios sin enviar», o la píldora «Sin conexión» debería salir también si `estado.status === 'offline'`.

### M4 · media · Coach: un conflicto antiguo lo bloquea para siempre, con un motivo falso

**Evidencia**
- `coachDisponible` exige `pendingCount === 0 && conflicts.length === 0` de **toda** la cola (`glue.ts`, final). Un conflicto olvidado de otro entreno bloquea el coach con el mensaje «Sincroniza primero: sin conexión», aunque haya red.
- Además, `?chat=1` al recargar se salta `abrirCoach` (el `Chatbot` solo exige `entrenoId > 0`, `DetalleEntreno.vue:975`).
- `coachBloqueado` (`:145`) se asigna pero nunca se usa en la plantilla.

**Arreglo**
- Filtrar por las operaciones de **este** entreno, tanto pendientes como en conflicto.
- Mensajes distintos para cada caso: «Sin conexión», «Enviando cambios…» y «Hay cambios con problemas en este entreno».
- Comprobar también en el `watch` de `route.query.chat`.
- Quitar `coachBloqueado`, o usarlo para desactivar el botón con su motivo.

### M5 · media · El catálogo de ejercicios se pisa con la instantánea: un ejercicio recién creado puede desaparecer y cambiar el ejercicio seleccionado

**Evidencia**
- `loadEjercicios` usa `frescos` aunque `aplicarLectura` se rechace (`:408`).
- Pero cada `version++` ejecuta `cargarDesdeVista`, que hace `ejercicios.value = snap.ejercicios` (`:332`) con la instantánea vieja.
- Entonces `elegirEjercicioPorDefecto` ve que el id elegido no está en `activos` y cambia a otro **sin avisar**. Si el formulario «Nueva serie» está abierto, la serie se guarda con otro ejercicio. Pasa si se crea un ejercicio mientras la cola envía.

**Arreglo**
- Tras crear un ejercicio, repetir `refrescarLectura` hasta que se acepte (o con `alVaciarse`).
- En `cargarDesdeVista`, fusionar los ejercicios que no estén en la instantánea, en lugar de sustituirlos.
- `elegirEjercicioPorDefecto` no debe cambiar la selección con el formulario abierto.

### M6 · media · Entrenos: «Ya no se puede deshacer» y otros errores ocultan toda la lista

`error.value` en `Entrenos.vue` sustituye la lista por una caja de error (`:316-319`). `yaNoSePuede` (`:198`), el conflicto del entreno de hoy (`:171`) y los fallos de borrado usan esa misma variable. **Arreglo**: un aviso aparte (`role="status"`, que se va solo), como `alertWindow` en Detalle.

### M7 · media · Solo en línea: tras crear el entreno de hoy sin red, la siguiente serie con red se descarta en silencio

**Evidencia**
- En `solo-linea`, `asegurarEntrenoDeHoy` sin red devuelve el id local y deja el alta en la base de memoria (`sync.ts:623-628`).
- La primera `encolarDirecto` sin red **borra todas** las operaciones, alta incluida (`sync.ts:329`).
- La siguiente serie, ya con red, apunta a `-N` sin creador. `elegirSiguiente` la trata como huérfana y la borra; la cola queda vacía y `encolarDirecto` devuelve «éxito». La serie desaparece sin error.

Solo afecta a dispositivos sin IndexedDB, pero ese modo debía ser «igual que antes», y antes `crearEntreno` fallaba con error.

**Arreglo**: en `solo-linea`, si el alta de hoy no se confirma, quitarla y lanzar el error («Necesita conexión»). `encolarDirecto` no debe borrar operaciones ajenas a la nueva.

### M8 · media · Fantasma de un entreno borrado en otro dispositivo

**Evidencia**
- `getEntreno` de un entreno que ya no existe devuelve `{entreno: []}`. `refrescarDelServidor` lanza «Entreno no encontrado», pero con caché el error se calla (`loadEntreno`) y la instantánea **no se limpia**.
- Las series añadidas reciben un 404 de la API (`index.ts:342`) y se **descartan** en silencio (ver M2).
- `asegurarEntrenoDeHoy` puede adoptar ese fantasma si la lista no se ha refrescado.

**Arreglo**
- Con `entreno: []`, aplicar una lectura «borrado» que lo quite de la instantánea.
- Mostrar «Este entreno ya no existe» y volver a la lista.

### M9 · media · Accesibilidad del indicador

- La región `role="status" aria-live="polite"` envuelve un **botón** y cambia de texto en cada vuelta («2 cambios sin enviar» → «Sincronizando…» → «1 cambio…»). Con una cola larga, el lector de pantalla anuncia sin parar.
  - **Arreglo**: separar la región viva (solo transiciones relevantes: «Cambios guardados sin conexión», «Todo enviado», «Hay cambios con problemas») del botón visible.
  - No anunciar «Sincronizando».
- La píldora no interactiva mide 28 px de alto (`min-height: 1.75rem`). No es un objetivo táctil, pero con `pointer-events: auto` intercepta toques (ver A1).
- Lo que está bien:
  - la hoja de conflictos usa `BottomSheet`, con foco, Escape y retorno, como el resto de hojas;
  - el estado no depende solo del color (icono y texto distintos, borde discontinuo);
  - el botón de conflictos llega a 44 px;
  - hay `prefers-reduced-motion`.
- En la hoja de conflictos, «Descartar» no pide confirmación aunque se pierden datos. **Arreglo**: segundo toque o confirmación, y decir qué se pierde.
- `ModoTarjetas`, `SerieItem` y la sección de grupo usan `:key` = `SerieId`. Al resolverse el id local, el componente se monta de nuevo y **se pierde el foco** (y un arrastre en curso). **Arreglo**: clave estable (`canon` local, o `clientId` guardado en la fila).

### M10 · media · Pruebas: la integración de las vistas no está cubierta

`offlineUi.test.ts` cubre bien `glue` y `useOffline`: singleton, 401, destruir sin borrar, aviso al salir, `solo-linea`. Pero **no prueba ninguna vista**, y ahí están los fallos B1, A2, A3, M5 y M6. Faltan:
1. DetalleEntreno con un transporte falso: alta → «Nuevo récord» una vez (B1); id local → `router.replace` al real sin volver a montar el componente.
2. Abrir un entreno sin detalle en caché: posición de tarjeta y texto sin red (A3).
3. Toggle → `previa` = valor visible; marcar y desmarcar sin red anula (la cola no envía nada).
4. Reordenar: `fijarOrdenSeries` con los ids actuales; la vista conserva el orden antes de confirmar.
5. Borrar → deshacer en 6 s (la operación desaparece) → borrar y vencer (el servidor la borra) → `deshacer` cuando ya salió («Ya no se puede deshacer»).
6. `useResumenEntrenos`: la instantánea se muestra sin red y no hay error.
7. Router: `asegurarOffline` no bloquea (A4); usuario B tras el 401 de A (cola nueva y base distinta).
8. `IndicadorOffline`: no tapa los botones (prueba visual o de `z-index`) y lo que anuncia.

### B-1 · baja · `confirmarSalida` sin feedback ni tope

`await c.sync(true)` puede tardar mucho con mala red, y «Cerrar sesión» no muestra nada mientras tanto. **Arreglo**: tope de unos 5 s y estado «Enviando cambios…» en el botón. `cerrarEnTodos` no avisa de pendientes; se conservan, pero conviene usar el mismo aviso.

### B-2 · baja · Doble cola si se sale y se vuelve a entrar con el mismo usuario mientras la primera aún se abre

`destruirOffline` pone `arrancando = null`. Un `asegurarOffline` del mismo uid crea una segunda cola. La primera, al terminar, ve `usuarioActual === uid` y se conecta, y luego la segunda la sustituye sin destruirla (disparadores y temporizadores vivos). Lo mismo con HMR en desarrollo. El cerrojo evita envíos en paralelo, pero queda una fuga. **Arreglo**: un token de generación (`gen++`) en lugar de comparar el uid.

### B-3 · baja · Datos del usuario A en el dispositivo tras su logout

La base `mypr-<uid>` (60 días de entrenos) se conserva tras un logout voluntario aunque no haya pendientes. No se mezcla con B, porque cada usuario tiene su propia base y la cola se destruye al cambiar de uid; eso está verificado. Pero en un dispositivo compartido queda legible. **Arreglo**: si `pendingCount + conflicts === 0` al salir de forma voluntaria, `borrarTodo(uid)`.

### B-4 · baja · Ruta con id local tras resolverse

Si se entra en `/entreno/-N` cuando el mapa ya lo resolvió (por ejemplo, desde la lista antes de repintar, o desde el historial), `cargarRuta` se queda con `entrenoId = -N`: el coach queda desactivado y no hay `getEntreno`. **Arreglo**: en `cargarRuta`, traducir con el mapa y hacer `router.replace`.

### B-5 · baja · Etiquetas en la tarjeta a 375 px

Con «HECHA» + «Posible récord» + «Pendiente», la línea de la tarjeta se parte: «Posible récord» ocupa dos líneas y «600 kg en total» tres (reproducido). **Arreglo**: `flex-wrap` con `gap` y textos cortos («¿PR?» como en la lista).

### B-6 · baja · Rango de la lista

`fechaFin = now` al montar. Un entreno creado después, en otra pestaña o en la cola, no entra en el filtro `listaEntrenos({hasta})` hasta que se cambia de rango. **Arreglo**: `hasta = fin del día` cuando `diasDesplazamiento === 0`.

---

## 2. Comprobación de los puntos pedidos

1. **Escrituras**:
   - entreno: crear (hoy), editar nombre, editar datos y borrar;
   - serie: crear, editar, borrar, marcar y reordenar.

   Todas pasan por `encolar`. Los payloads son correctos:
   - `previa` = estado visible;
   - `clientId` y `localId` con `nuevaAltaSerie`;
   - `entrenoId` local o real, que el núcleo traduce;
   - `kg = 0` sin peso;
   - `descansoSeg` explícito;
   - orden completo.

   `datos.ts` ya no se usa en estas vistas, aunque `reordenarSerie` queda sin uso. No hay doble envío. En `solo-linea` el borrado mantiene `eliminarConDeshacer` con `pagehide`.
2. **Lecturas**: todo entra por `refrescarLectura`/`aplicarLectura` y se pinta desde `vista()`. Hay dos excepciones que asignan datos del servidor fuera de la vista: `loadEjercicios` (M5) y el `frescos` de la lista cuando se rechaza la lectura. No he visto que se pierdan series locales. La resolución de id funciona: con red, `/entreno/100` se resolvió sin parpadeo visible. La clave de los componentes cambia (M9).
3. **Sesión**:
   - un 401 pausa sin borrar y no destruye la cola;
   - el mismo usuario la reanuda (con espera bloqueante, A4);
   - otro usuario provoca `destruirOffline` y una base nueva, sin mezcla;
   - el logout voluntario avisa (B-1);
   - la cola se crea en el guard, con la carrera menor de B-2 y la falta de tope de A4.
4. **«Nuevo entreno abre el de hoy»**: es aceptable para `/entreno/actual`, pero no para el botón «Nuevo entreno» (A2).
5. **Deshacer**: si se mata la app durante los 6 s, la operación persiste y se envía al vencer, lo que equivale al `pagehide` de antes. Navegar a otra pantalla no la pierde, porque el toast es global. Si ya salió, se avisa (en Entrenos, mal colocado: M6).
6. **Coach**: id local bloqueado; para lo demás, ver M4.
7. **Accesibilidad y disposición**: A1 y M9.
8. **Solo en línea**: equivale al comportamiento anterior salvo en M7, en el silencio de un 404 (la escritura «funciona» sin error) y en que no hay aviso de modo (M2).
9. **Regresiones**:
   - récord: B1;
   - tarjetas: A3;
   - temporizador de descanso: sin cambios, porque `iniciarAuto` recibe la serie del momento;
   - historial y gráficas: siguen en línea con su mensaje de error de siempre (`ejercicioUtils` añade «Necesita conexión»);
   - resumen de la portada sin red: se enseña la última instantánea sin error (correcto).
10. **Pruebas**: ver M10.

## 3. Lista para desplegar

Antes de desplegar la web:
- [ ] Corregir B1, A1, A2, A3 y A4, como mínimo, y M1 (el fallo de arranque deja la app inservible).
- [ ] Confirmar que **P4 está en producción**:
  - `nouEntreno`/`novaSerie` con `clientId`;
  - `setOrdenSeries`;
  - 404 JSON en `deleteSerie`/`editSerie`;
  - `resolverDataCliente`.

  Si no lo está, el reordenado y las altas fallan (400 → conflicto).
- [ ] Ejecutar `yarn vue-tsc -b && yarn test && yarn build` (hoy en verde) y las pruebas que faltan de M10, al menos los puntos 1, 2 y 5.
- [ ] Probar a 360, 375 y 414 que la píldora no tapa ni «Deshacer» ni los botones de las hojas.
- [ ] **Vuelta atrás**: un despliegue anterior no lee la cola. Las operaciones pendientes en IndexedDB quedarían sin enviar, aunque no se borran, y saldrían al volver a desplegar P5b. Avisarlo y no revertir con pendientes conocidos.
- [ ] Service worker: la nueva versión se activa al recargar. Las pestañas abiertas con el código viejo no usan la cola, así que no hay conflicto de versión de base (sigue en `VERSION_DB = 1`).

¿Es seguro el despliegue web? **Sí, tras los arreglos**. Sin ellos, no se pierden datos en el caso normal, pero la regresión del récord (B1), los botones tapados (A1) y «Nuevo entreno» (A2) se notan en el primer entreno.

APK:
1. `cd mypr-fr && yarn build` con `VITE_API_URL` absoluto y `VITE_CLIENTE=apk`.
2. `npx cap sync android`, o el script de yarn equivalente. `@capacitor/network` y `@capacitor/app` ya están en `capacitor.settings.gradle`; `sync` copia la web y los plugins.
3. Subir `versionCode`/`versionName` en `android/app/build.gradle`.
4. Compilar, firmar e instalar sobre la versión anterior sin desinstalar, para comprobar que la sesión en Preferences se conserva.
5. Seguir `docs/APK-pruebas-P5.md`, corrigiendo el paso 1 según A2 y añadiendo:
   - que la píldora no tape nada;
   - récord con red → «Nuevo récord»;
   - abrir sin red un entreno nunca abierto;
   - login tras un 401 con 20 pendientes y mala red (no debe congelarse);
   - el paso 12 (sin IndexedDB) no se puede reproducir en navegadores modernos: probarlo con un `abrir` que lance en una compilación de depuración.
