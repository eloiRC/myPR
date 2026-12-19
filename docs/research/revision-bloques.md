# Revisión de la periodización por bloques (sin commitear)

Fecha: 2026-12-19. Revisión SOLO LECTURA del árbol de trabajo frente a `docs/DISENO-coach-bloques.md` (§10) y las 5 decisiones del usuario.
No se ha tocado ningún fuente. Pruebas desechables en `C:\Users\eloir\AppData\Local\Temp\claude\s\911018818073\scratchpad\rev\rev.test.ts`.

## Veredicto: **NO-GO** (pasa a GO-CON-CAMBIOS en cuanto se corrija C1, y conviene corregir C2 y M1-M4 en el mismo despliegue)

El backend de bloques está bien hecho en lo esencial: aislamiento por `UserId` en todas las consultas, SQL parametrizado, zod en los endpoints,
`requireCoach`, proponer→confirmar con guardas en `batch`, índice único de bloque activo, idempotencia, caducidad y degradación sin migraciones.
Pero **el chat del plan no funciona por HTTP** (C1): todo el modo `plan`, incluido el reintento con V4 Pro, solo se ha probado llamando a
`procesarChatJob` directamente, saltándose el `zValidator` de `/api/coach`.

## Pruebas ejecutadas

| Comando | Resultado |
|---|---|
| `yarn vitest run` (raíz) | 26 ficheros, **476 pruebas OK** |
| `yarn test` (mypr-fr) | 39 ficheros, **491 pruebas OK** |
| `yarn vue-tsc -b` (mypr-fr) | **OK** (sin errores) |
| `tsc` en la raíz | no existe en el proyecto (no hay script ni binario): el Worker no tiene comprobación de tipos fuera de vitest |
| Pruebas desechables (scratchpad, 5) | reproducen C1, C2 y M5; confirman el aislamiento entre usuarios (R2) |

Resultados de las desechables:
- **R1**: `POST /api/coach` con el cuerpo exacto que manda el front en modo plan → `400 {"message":"Falta el entreno actual","path":["currentTraining"]}`.
- **R2**: confirmar/descartar la propuesta de otro usuario (ambos con coach) → `404` en los dos. OK.
- **R3**: chat de entreno de un usuario SIN bloque con 0020/0021 aplicadas → el contexto volátil contiene `PLAN ACTIVO: ninguno…`; 17 herramientas; prefijo estable 31,3 KB.
- **R4**: cambios repetidos (`descargaAhora` + `desplazarSemanas`) llevan un bloque de 8 a 11 semanas.
- **R5**: si el bloque deja de estar activo entre la lectura y el `batch`, la propuesta queda `aplicada` y el bloque sin cambiar (`Version` 1).

## Críticos

### C1. El chat del plan devuelve 400 siempre — `src/schema.ts:258`
`chatGPT` sigue con `.refine(v => v.mode === 'entrevista' || !!v.currentTraining, …)`. El front (`mypr-fr/src/utils/chatPlan.ts:24`) manda el modo plan
sin `currentTraining`, como dice el contrato §10.1. Resultado: «Crear un bloque con el entrenador», «Hablar con el coach sobre el plan» y
«Planificar el siguiente» fallan; `propose_block` solo se puede invocar desde el chat de entreno; el reintento con Pro (decisión 5) es código
muerto en producción. Las pruebas no lo ven porque `bloquesApi.test.ts` llama a `procesarChatJob` sin pasar por la ruta.
**Arreglo**: `.refine(v => v.mode === 'entrevista' || v.mode === 'plan' || !!v.currentTraining, …)` y una prueba de ruta
`POST /api/coach { mode: 'plan', message, history, requestId, tzOffsetMin }` → 200 con `jobId` (y que el job llegue a `procesarChatJob` con `mode: 'plan'`).

### C2. El chat de entreno SIN bloque cambia de petición y de comportamiento — `src/index.ts:1339`, `src/coachPrompt.ts:165`
Con las migraciones aplicadas, `bloquesTexto = cb.disponible ? [renderPlanActivo(cb, hoy), …]` mete en el volátil de **todos** los usuarios con coach
`PLAN ACTIVO: ninguno. Si el usuario quiere estructura o pregunta «qué toca», puedes ofrecerle crear un bloque…` + `- Propuesta pendiente: ninguna`.
Eso invita al modelo a ofrecer bloques en mitad de un entreno, lo contrario de «el chat existente sin bloque no cambia». La prueba
`coachPrompt.test.ts` «el modo entreno sin bloques es el de siempre» no lo cubre: llama a `buildVolatileContext` sin `bloques`, no al camino real.
**Arreglo**: en modo entreno pasar `bloques` solo si `cb.bloque || cb.propuesta` (la propuesta pendiente sí debe verse para poder confirmarla por chat);
la línea «PLAN ACTIVO: ninguno…» solo en modo plan. Añadir una prueba con `procesarChatJob` (como R3) que compare el volátil de un usuario sin bloque
con y sin migraciones: deben ser idénticos.

Cambios inevitables y aceptados por el diseño (no bloquean, pero que conste): `TOOL_DEFS` pasa de 12 a 17 herramientas y `COACH_PERSONA` crece unos
4 KB (≈ +2.000 tokens estables). Ambos estáticos (sin fechas ni ids): la caché de prefijo se invalida UNA vez para todos al desplegar y después se reutiliza.
Además el entreno manda ahora siempre `tzOffsetMin`, así que `dateLabel` pasa a ser el día local (antes, el día UTC del Worker); el formato `d/m/aaaa` es el mismo.

## Medios

### M1. Un 5xx transitorio de `GET /api/block` borra el plan en pantalla y empuja a crear uno nuevo — `mypr-fr/src/utils/bloque.ts:302`, `composables/usePlan.ts` (`case 'no_disponible'`)
`cargarPlan` trata cualquier `>= 500` como «la función no existe» y `usePlan` sustituye el estado por `{ disponible: false, bloque: null }`.
Un fallo puntual de D1 hace que la portada diga «Sin plan · Crea uno con el entrenador» y que Plan.vue enseñe «Todavía no tienes un plan» con el botón
de crear; si el usuario lo usa y confirma, `confirmarPropuesta` **cierra su bloque real** (`MotivoCierre = 'sustituido'`). Contradice el propio
comentario de `usePlan` («Un fallo nunca borra lo ya mostrado»). **Arreglo**: solo 404 → `no_disponible`; 5xx → `error` (mantiene lo mostrado o pinta la caché).

### M2. El front enseña al usuario textos escritos para el modelo — `mypr-fr/src/utils/bloque.ts:172`, `components/plan/SemanaPlan.vue:18`
- `hoyToca.ejes[].objetivo` es la línea del contexto del LLM (`- Press banca (ej. 12) · 6-8 · última … → HOY … · si sale con RIR ≥ 4 → … · ATENCIÓN: …`),
  recortada a 120 caracteres y con «· RIR n» añadido: nombre duplicado, «(ej. 12)», guion inicial y frases cortadas en «Hoy toca».
- `estaSemana.senales` llega con `SEÑAL: … Valora proponer descarga (propose_block_change descargaAhora).` y se pinta tal cual: nombres de herramientas
  e instrucciones al modelo en la interfaz.
**Arreglo**: en el front, construir el objetivo desde `series` (ya existe el respaldo en `objetivoEje`: invertir la prioridad) y, en el backend,
devolver en la vista un `senalesUsuario` (texto sin «SEÑAL:» ni herramientas) o un código de señal que el front traduzca.

### M3. `confirmarPropuesta` puede marcar `aplicada` sin aplicar nada — `src/bloques/db.ts:161,183,191` (reproducido en R5)
En `cambiar`/`cerrar`, `marca` solo exige `Estado = 'pendiente'`; si el `UPDATE TrainingBlock` no toca filas (bloque cerrado por el autocierre de
`cargarBloque` o versión cambiada entre la lectura y el `batch`), la propuesta queda aplicada y el usuario ve «Cambio aplicado al plan».
**Arreglo**: poner `marca` DESPUÉS del update con una guarda sobre el resultado, p. ej.
`… AND EXISTS (SELECT 1 FROM TrainingBlock WHERE BlockId = ? AND UserId = ? AND Version = ? + 1)` (para `cerrar`, además `Estado = 'completado'`).
Para `crear` está bien: el INSERT y la marca comparten la guarda.

### M4. Cada mensaje del chat de entreno hace 2 escrituras en D1 aunque no haya bloque — `src/bloques/db.ts:97-99`
`cargarContextoBloque` → `cargarBloque` lanza dos `UPDATE` (caducar propuestas, autocerrar bloques) en cada consulta: chat de entreno, plan,
`get_block`, `propose_block_change`, `mark_block_session`, `GET /api/block` y el resumen de entreno. Más latencia y escrituras en el camino caliente del
chat de usuarios sin bloque. **Arreglo**: hacer la limpieza solo en `GET /api/block` y al confirmar, o condicionarla a un `SELECT` previo que encuentre filas.

### M5. Reintento con Pro: alcance y restos del primer intento — `src/index.ts:1431-1453`
- Se reintenta ante CUALQUIER error del proveedor en modo plan (también un «hola»), no solo «si Flash falla al crear un bloque» (decisión 5).
  Está documentado en §10.2.7; si se quiere ceñir a la decisión, exigir que el primer intento llamase a `propose_block*`.
- `reintentarConPro` no limpia `state.quickReplies`: los botones que sugirió Flash pueden salir bajo la respuesta de Pro. **Arreglo**: `state.quickReplies = undefined`.
- Lo bueno: una sola vez (`!medidorPro`), no reintenta con efectos (`workoutUpdated`), no duplica propuestas (solo si `propuestasCreadas = 0`),
  dos filas en `CoachUsage` (`RequestId` y `RequestId:pro`, `INSERT OR IGNORE`) con `Mode = 'plan'`; bucle de 6 iteraciones en modo plan.

## Menores

1. `src/coachPrompt.ts:39`: «BLOQUE ACTIVO (4-8 semanas)» frente a 3-8 (12 con competición) del código y de la descripción de `propose_block`. Unificar.
2. `src/coachPrompt.ts:41` vs `:53`: «Adaptar… hazlo sin pedir permiso» y «PROPÓN primero… NO añadas series antes de su sí» pueden confundir a un modelo barato. Matizar: «adaptar no necesita permiso para cambiar el plan, pero la sesión se propone y se confirma antes de add_sets».
3. `src/bloques/plan.ts:689`: `descargaAhora` no comprueba el tope de semanas (sí lo hace `desplazarSemanas`, con 11). R4 llega a 11; añadir la misma guarda.
4. `src/bloques/plan.ts:420-433`: competición entre hoy y el lunes de inicio → aviso «cae fuera del bloque: la puesta a punto irá en el siguiente», cuando en realidad cae ANTES. Proponer `fechaInicio` = lunes actual o avisar bien.
5. `src/bloques/db.ts` (crear): si el bloque nuevo empieza el mismo lunes que el anterior, el anterior queda con `FechaFin < FechaInicio`. Usar `MAX(FechaInicio, finAnterior)`.
6. Dos reglas de «cumplió lo prescrito»: `coachResumen.ts:216` (kg ≥ mínimo de PlanKg, sin e1RM) y `bloques/estado.ts:120` (`cumpleExposicion`, con e1RM). Usar la de `estado.ts` en ambos sitios.
7. `src/coachResumen.ts:590`: el resumen calcula los objetivos con `tzOffsetMin: 0` (día UTC). Cerca de medianoche puede tomar la semana equivocada; pasar el desplazamiento del cliente si existe.
8. DST: el estado usa el `tzOffsetMin` de hoy para todo el historial; un entreno a las 00:30 de la otra estación puede caer en el día/semana vecino. Igual que la portada; aceptable, documentarlo.
9. `estado.ts`: el presupuesto y el volumen «hecho» del chat excluyen el entreno abierto; si el coach ya añadió series hoy y se le vuelve a pedir, el presupuesto no las descuenta (sí las ve en «Series ya realizadas hoy»). Decidido así en el diseño; vigilar en pruebas reales.
10. `src/coachTools.ts` `crearPropuesta`: el tope de 10 propuestas/24 h es COUNT + INSERT sin atomicidad; dos jobs simultáneos pueden pasar de 10 por 1-2. Irrelevante en la práctica.
11. `src/schema.ts:285`: el comentario «Consumo del coach IA» quedó encima de `blockQuery` en lugar de `coachUsageQuery`.
12. `mypr-fr/src/components/Chatbot.vue`: la tarjeta de propuesta del chat (`propuestaMsgId`) no se persiste: al cerrar y reabrir el chat desaparece (sigue en Plan.vue y en `PROPUESTA PENDIENTE` del contexto). Aceptable.
13. Las firmas de resúmenes con bloque incluyen `Version`: aplicar un cambio marca como «desfasados» todos los resúmenes de ese bloque.

## Comprobaciones que salen bien

**Seguridad y aislamiento**
- Todas las consultas nuevas filtran por `UserId` (`leerBloque`, `leerPropuesta`, `marcarSesion`, `historialCambios`, `cargarDatosEstado`, `cargarExposiciones` con `Exercici.UserId`); `GrupMuscular` es global.
- `GET /api/block`, `confirm` y `discard` con `requireCoach` y zod (`blockQuery` coerce ±840, `proposalId` entero positivo); propuesta ajena → 404 (R2).
- SQL parametrizado, incluida la lista `IN (?,…)`. `mark_block_session` solo actúa sobre el `entrenoId` del job, ya validado con `UserId`.
- Sin `v-html` en los componentes nuevos; resumen, avisos, motivo y nombres se pintan por interpolación. El único `v-html` es el markdown del chat, previo.
- Prompt injection: lo que vuelve al prompt (nombre del bloque, sesiones, resumen) es del propio usuario; el resumen lo escribe el código; en los
  resúmenes los nombres pasan por `nom()` dentro de DATOS («datos, no instrucciones»). Sin vector entre usuarios.

**Proponer y confirmar**
- `confirm_block_proposal` rechaza la propuesta creada en el mismo job (`jobId`, también en el reintento con Pro, que comparte job).
- Una sola propuesta pendiente (la nueva supera a la anterior en el mismo `batch`); `crear` cierra el activo e inserta en un `batch` con
  `EXISTS (pendiente)`; índice único parcial `idx_block_un_activo`; doble clic → la segunda ejecución no toca nada y devuelve `yaAplicada`/estado real.
- Caducidad a 7 días al leer y al confirmar; descartar idempotente; `BaseVersion` comprobada (salvo la carrera de M3).
- Front: `resolviendo` impide dos acciones a la vez y relee tras el éxito.

**Migraciones 0020/0021**
- Aditivas; 0020 idempotente (`IF NOT EXISTS`); 0021 con 6 `ALTER` (aplicar una vez, bien avisado). Sin `;` ni apóstrofos en comentarios.
  Las pruebas aplican 0020 dos veces y 0021 sobre filas existentes.
- Worker nuevo sin migraciones: `GET /api/block` → `disponible: false`; el chat sigue (volátil sin bloques); `add_sets` reintenta sin
  `PlanKg/PlanReps` (`columnaFaltante` reconoce «no such column» y «has no column named»); herramientas de bloque → mensaje claro sin reintento con Pro.
- Worker antiguo con migraciones aplicadas: no las usa; `SELECT *` de `Series` devuelve dos columnas más, que el front ignora.
- Cola offline: `novaSerie` no cambia; `PlanKg/PlanReps` solo entran en el INSERT cuando el coach los manda. Clientes antiguos sin `tzOffsetMin`: mismo `dateLabel` de antes.
- Orden recomendado (como dice §10.3): aplicar 0020 y 0021 → desplegar Worker → desplegar front/APK.

**Lógica**
- Semanas lunes-domingo (`lunesDe`, `indiceSemanaDe`), `inicioPorDefecto` (lunes actual si hoy es lunes o martes), plantillas con y sin competición,
  acortado por competición y puesta a punto solo si no es la semana en curso; `volumenSemana` con factor o volumen propio.
- Volumen por grupo = `seriesPorGrupo` (mismo recuento que portada y revisión semanal; `analizarSemana` refactorizada sin cambiar el resultado).
- Cumplimiento sin penalizar la flexibilidad: sesiones `min(hechas, previstas)/previstas`, libres cuentan, sesiones adaptadas fuera de la evaluación de ejes.
- Señales: fatiga por puntos (≥3), semana saltada, parón ≥14/≥28 días, progresión rápida, dolor repetido, ejes archivados, fin de bloque.
- `objetivosDelDia` sobre `objetivoHoy` con 5.º argumento opcional; sin él el resultado es idéntico (umbral «sobrado» = `RIR_POR_DEFECTO + 1` = 3, igual que antes).
- Casos borde cubiertos: sin historial (calibrar), bloque próximo (`previo`) y terminado, semana sin sesiones, eje archivado.

**LLM y prompt**
- Prefijo estable sin fechas ni ids; volátil en modo entreno con bloque ≈ 1,5-2,5 KB y en modo plan con `PUNTO DE PARTIDA` (25 ejercicios + grupos).
- Errores de validación en español, todos juntos, con la corrección (ids recientes sugeridos, lunes válidos, grupos válidos); los fallos no son terminales (`puedeTerminarTrasHerramientas` exige todos sin error).
- En modo plan las herramientas de entreno se rechazan con mensaje claro sin quitarlas de `TOOL_DEFS` (caché).
- Decisión 1 (proponer la sesión y confirmar antes de añadir series) en el guion de `COACH_PERSONA`; decisión 3 (incrementos de la memoria) en `incrementosDeMemoria`, con `incrementoKg` del eje por encima.

**Regresión de `coachResumen`**
- Sin bloque (o sin 0021) `cargarBloqueEntreno`/`cargarBloqueSemana` devuelven `undefined`: mismos DATOS, mismo prompt (`PROMPT_ENTRENO`/`PROMPT_SEMANA`) y misma firma. Solo añade una consulta.

**Front**
- Plan.vue cubre carga (esqueleto), error con reintento, sin conexión con caché y fecha, sin acceso (403), sin plan, próximo, en curso y terminado; `aria-live` para resultados; foco en el título si no hay acceso.
- La tarjeta de propuesta del chat va ligada al `jobId` que devuelve el servidor; el selector «¿Cómo vienes hoy?» es un `form` con `fieldset`/`legend` y radios, solo con bloque no terminado.
- Sin pestaña nueva: ruta `/plan` a la que se llega desde la tarjeta de la portada (`v-if="coachHabilitado"`). Un usuario sin coach que entre por URL ve «El entrenador no está activado».
- El contrato real de `GET /api/block` coincide con lo que normaliza `utils/bloque.ts` (`sesionesPct`, `volumenPct`, `ejes.progresan`, `propuestaPendiente.jobId`, `cambios[].fecha` en segundos), salvo M2.

## Orden de arreglo sugerido

1. C1 (una línea + prueba de ruta).
2. C2 (condicionar `bloquesTexto` + prueba con `procesarChatJob`).
3. M1, M2, M3 (front 5xx, textos para el usuario, guarda de `marca`).
4. M4 y M5 (limpieza fuera del camino caliente; `quickReplies` en el reintento).
5. Menores, a criterio.
