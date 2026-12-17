# Revisión de P0 (Base) del plan del APK

Fecha: 2026-12-18. Alcance: cambios sin confirmar del árbol de trabajo (`git diff` + archivos nuevos) frente a `docs/PLAN-apk.md` §P0 y `docs/research/revision-plan-apk.md` H6, H9 y H17. Revisión de solo lectura: no se ha editado código.

## Veredicto: **GO-CON-CAMBIOS**

El código de P0 es correcto y no rompe nada de lo que funciona hoy:
- `apiFetch` con timeout, `ApiError` y manejador de 401;
- `useOnline` y la píldora «Sin conexión»;
- `services/datos.ts`;
- la constante `SESION_SEGUNDOS`.

No hay ningún hallazgo bloqueante en el código. Hay dos cambios de comportamiento que conviene ajustar antes de cerrar P0: el timeout en las escrituras que no son idempotentes (2) y la posición de la píldora durante el entreno (3). Además, la parte de **herramientas** de P0 no está hecha (1), y es un criterio de aceptación.

## Verificación ejecutada

| Comando | Resultado |
|---|---|
| `mypr-fr: yarn vue-tsc -b` | OK, sin errores |
| `mypr-fr: yarn test` | 17 archivos, 135 tests en verde (incluidos `api.test.ts` con 7 y `useOnline.test.ts` con 1) |
| `mypr-fr: yarn build` | OK (PWA generada, 17 entradas en la precaché) |
| raíz: `yarn test` | 12 archivos, 169 tests en verde |
| raíz: `yarn wrangler deploy --dry-run --outdir <scratchpad>` | El bundle compila con `src/sesion.ts` (no se ha desplegado nada) |

## Comprobaciones pedidas

**(1) `api.ts`: timeouts, `ApiError` y 401**
- Un 401 en el login **no** cierra sesión: `login` y `signup` usan su propio `fetch` en `stores/auth.ts:79` y `:96`, no `apiFetch`.
- Una llamada sin token o con `skipAuth` **no** dispara el manejador (`conToken`, `api.ts:51-58` y `:79-81`). Está cubierto por un test.
- Los errores de red y los timeouts nunca llaman al manejador.
- `message` es compatible con lo anterior:
  - `ApiError extends Error` y se conserva el mismo texto del servidor;
  - `Chatbot.vue:209` (`includes('Job no encontrado')`) sigue funcionando;
  - solo cambia el texto de los fallos de red: «Failed to fetch» pasa a «Sin conexión con el servidor.», lo cual es una mejora.
- El servidor responde al 401 en texto plano (`src/index.ts:71`, `:78`). `res.json()` falla y `res.text()` también, porque el cuerpo ya se ha leído, así que el mensaje queda en `Error 401`. Ya pasaba antes. El manejador se llama igualmente, porque va después del try/catch.
- El chat no se rompe:
  - `/api/coach` solo encola el trabajo y responde enseguida (consumidor de cola en `src/index.ts:850`), así que 60 s sobran;
  - el sondeo de `/api/chatStatus` ya reintenta los fallos sueltos (`Chatbot.vue:207-216`), y con 20 s por intento se comporta igual.

**(2) `main.ts`: riesgo de bucle**
- No hay bucle. `logout()` es idempotente y `router.push('/login')` está protegido por la ruta actual.
- Si llegan varios 401 a la vez, hay como mucho navegaciones duplicadas. En vue-router 4 resuelven con un fallo, no lanzan error.
- `/login` no hace llamadas autenticadas, porque `restTimer.cargarDesdeServidor` solo se lanza con `isAuthenticated === true`.

**(3) `datos.ts`: escrituras movidas**
- Se han comparado una a una contra `HEAD`. En el diff solo cambia el nombre de la función; los cuerpos del objeto, el tratamiento de la respuesta y los `catch` quedan idénticos. Todas mantienen el mismo endpoint y el mismo cuerpo:
  - DetalleEntreno: 8 (`toggleSerieCompletada`, `nouEntreno`, `novaSerie`, `editSerie`, `deleteSerie`, `editEntreno` ×2, `reorderSerie`);
  - Entrenos: 2;
  - Ejercicios: 1;
  - DetalleEjercicio: 2;
  - ejercicioUtils: 1;
  - además, memoria ×3, modelo de IA y temporizador.
- `{ memoryId, ...cambios }` mantiene el mismo orden de propagación que el original.
- Las llamadas a `apiFetch` que quedan fuera de `datos.ts` son todas lecturas (`get*`, `memory/list`, `getLlmModels`, `chatStatus`, `downloadHistorial`), salvo `/api/coach`, que no es una escritura de datos encolable. No falta ninguna.

**(5) JWT**
- `SESION_SEGUNDOS = 7 * 24 * 60 * 60`: el mismo valor de 7 días.
- Sustituye las 3 apariciones de `src/index.ts`: `:630` (la comentada), `:633` y `:664`.

## Hallazgos

### 1 · alta (alcance, no es código) · La parte de herramientas de P0 está sin hacer
- **Evidencia**:
  - `node -v` devuelve `v22.20.0`, y el plan exige Node ≥ 24 para Capacitor 9;
  - `JAVA_HOME` y `ANDROID_HOME` están vacíos;
  - `sdkmanager` no está en el PATH.
- El criterio de aceptación de P0 incluye «`gradlew`/`sdkmanager` operativos».
- **Cambio**: no se puede cerrar P0 hasta tener:
  - Node 24 con fnm, y comprobar `yarn install` en la raíz y en `mypr-fr` (yarn 1 hace cumplir `engines`);
  - `cmdline-tools`;
  - `JAVA_HOME` apuntando al JBR de Android Studio;
  - `ANDROID_HOME`;
  - `sdkmanager --list` funcionando.

  Se puede confirmar el código ya y dejar esto como tarea aparte de P0.

### 2 · media · El timeout de 20 s en creaciones no idempotentes puede duplicar datos con mala cobertura
- **Evidencia**:
  - `api.ts:64` aplica `AbortSignal.timeout(20 s)` a todas las llamadas;
  - `DetalleEntreno.vue:435` (`crearSerie`) muestra el mensaje del error en `:454`: «El servidor tarda demasiado en responder. Inténtalo de nuevo.»;
  - si la petición llegó al Worker, la serie ya está guardada y el reintento crea otra;
  - lo mismo pasa con `nouEntreno` (`Entrenos.vue:169` y `DetalleEntreno.vue:353`), `nouExercici` y `memory/create`.
- Antes, `fetch` no tenía límite: se quedaba esperando y acababa guardando una sola vez. En el gimnasio, con poca cobertura, es un caso realista. La deduplicación con `ClientId` llega en P4, no ahora.
- **Cambio** (cualquiera de estas opciones):
  - (a) en `datos.ts`, pasar `{ timeoutMs: 60_000 }` a `crearSerie`, `crearEntreno`, `crearEjercicio` y `crearMemoria`;
  - (b) para `kind === 'timeout'` en una creación, mostrar «Puede que se haya guardado; recargando…» y llamar a `cargarEntreno()` antes de permitir el reintento.

  La opción (a) es una línea por función y mantiene el comportamiento de antes en la práctica.

### 3 · media · La píldora «Sin conexión» tapa el marcador del entreno
- **Evidencia**:
  - `App.vue:50-66`: `position: fixed; top: calc(env(safe-area-inset-top) + 0.5rem); left: 50%; z-index: 10000`;
  - el marcador de sesión es `sticky; top: 0` (`MarcadorSesion.vue:167-169`) y la barra de Ejercicios también (`Ejercicios.vue:473-475`);
  - sin conexión, la píldora se queda encima del centro del marcador, que es lo que se mira durante la serie. En un gimnasio sin cobertura estará ahí toda la sesión;
  - `pointer-events: none` evita que bloquee los toques, pero no que tape el contenido;
  - además queda por encima de las hojas (`BottomSheet.vue:94`, `z-index: 2000`).
- **Cambio**: llevarla abajo, encima de la barra de navegación (`bottom: calc(var(--bottom-nav-h) + env(safe-area-inset-bottom) + 0.5rem)`), sin coincidir con `DeshacerToast`, o dejarla como punto o etiqueta pequeña en una esquina. La paleta C (`--n3`, `--n5`, `--n8`, contraste n8 sobre n3 muy por encima de 4.5:1) es correcta y coincide con `DeshacerToast`.

### 4 · baja · La región `role="status"` se crea con `v-if`, junto con su texto
- **Evidencia**: `App.vue:30`. Muchos lectores de pantalla (TalkBack, VoiceOver) no anuncian una región viva que entra en el DOM ya con contenido.
- **Cambio**: dejar siempre en el DOM un contenedor `<div role="status" class="sr-region">` y poner dentro el texto condicionalmente (`<span v-if="!online" class="sin-conexion">Sin conexión</span>`).

### 5 · baja · Un 401 de una petición antigua puede cerrar una sesión nueva
- **Evidencia**: `api.ts:79-81` decide por `conToken`, no por qué token se envió.
- Si una petición lanzada con el token anterior (antes de un logout y login, o, en P1, antes de `X-Token-Renovado`) vuelve con 401 después del nuevo login, cierra la sesión recién abierta.
- **Cambio**: guardar el token enviado en `enviar()` y llamar al manejador solo si `getToken() === tokenEnviado`.

### 6 · baja · El timeout también cubre la lectura del cuerpo, y ahí el error no es `ApiError`
- **Evidencia**: la señal de `api.ts:64` sigue activa durante `res.json()` (`api.ts:98`) y durante la lectura de errores (`:89-92`).
- Si salta ahí, se propaga una `DOMException` `TimeoutError` sin envolver, sin `kind`.
- Con `apiFetchRaw` (`api.ts:101-109`) el `Response` devuelto se corta a los 20 s si alguien lo lee como un flujo. Hoy no tiene usuarios, pero es una trampa latente.
- **Cambio**: envolver `res.json()` con la misma traducción a `ApiError('timeout')`. En `apiFetchRaw`, documentar el comportamiento o aceptar `timeoutMs: 0` para desactivar el timeout.

### 7 · baja · `AbortSignal.timeout` no existe en navegadores antiguos y se confundiría con «sin red»
- **Evidencia**: `api.ts:64` está dentro del `try`. En Safari < 16 o WebView < 103, el `TypeError` («is not a function») se captura como `'red'` y **todas** las peticiones mostrarían «Sin conexión con el servidor».
- El Pixel 7 y Chrome actual no se ven afectados.
- **Cambio**: calcular la señal fuera del `try`, con una alternativa: `typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(ms) : (() => { const c = new AbortController(); setTimeout(() => c.abort(new DOMException('', 'TimeoutError')), ms); return c.signal; })()`.

### 8 · baja · Huecos en los tests
Los tests de `api.ts` cubren bien lo principal: red, timeout, 401 con token, sin token y con `skipAuth`, y `apiFetchRaw`. Faltan estos casos:
- **401 con cuerpo en texto plano** (`'invalid token'`, que es lo que responde de verdad `src/index.ts:71`): añadir un caso con `new Response('invalid token', { status: 401 })` y comprobar `kind: 'auth'`, el manejador y `message === 'Error 401'`.
- **`datos.ts` no tiene ningún test.** Es la pieza de H6 que debía «probarse por separado». Basta un test tabulado que simule `fetch` y compruebe la ruta y el cuerpo de cada función (19 casos); protege la migración a la cola de P5.
- `useOnline.test.ts` solo prueba `suscribirConexion`, no el valor inicial de `navigator.onLine`. Es aceptable.

### 9 · baja · Tipos laxos en `datos.ts`
- **Evidencia**: `actualizarMemoria(memoryId, cambios: object)` (`datos.ts:66`) y `guardarAjustesTemporizador(cambio: object)` (`datos.ts:75`) aceptan cualquier objeto.
- **Cambio**: usar los tipos ya existentes (`MemoryPatch` de `MemoriaEntrenador.vue` y el tipo de cambio de `useRestTimer`), moviéndolos a `datos.ts` o a un `types` compartido. No cambia el comportamiento.

### 10 · baja (nota) · La línea comentada del JWT
- `src/index.ts:630` también se cambió a `SESION_SEGUNDOS`. No hace daño, pero es código muerto.
- **Cambio**: borrarla. P1 va a reescribir esta zona.

### 11 · nota para P1/P5 · El manejador de 401 borra datos locales
- `auth.logout()` (`stores/auth.ts:62-76`) borra las claves `mypr_coach_*` y otras.
- El plan dice «401 ⇒ cola en pausa, nunca borrada». Cuando exista la cola en IndexedDB (P5), el manejador de `main.ts:26-30` no debe vaciarla. Habrá que distinguir entre logout explícito y sesión caducada.
- Hoy no tiene efecto.
