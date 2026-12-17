# Revisión P1 (mismo dominio + sesiones) · antes de producción

Revisión adversarial de los cambios sin commit de P1 (`docs/PLAN-apk.md` P1, `docs/research/revision-plan-apk.md` H9/H10, `docs/PLAN-p1-despliegue.md`). Solo lectura: no se ha editado código, desplegado ni migrado. En producción solo se han hecho SELECT y listados (`sqlite_master`, `COUNT(*) Users` = 14, `wrangler pages project list`, `wrangler pages deployment list`).

## Veredicto: **GO-CON-CAMBIOS**

El código del Worker es correcto en lo esencial. Un token revocado, caducado, falsificado o de otro usuario no pasa. Los tokens sin `sid` siguen valiendo. Los fallos de D1 no echan a nadie (dan 500, no 401). La migración es aditiva y compatible con el esquema real. CORS y el preflight están bien. Las pruebas pasan.

Antes de desplegar hay que resolver **un bloqueante de procedimiento** (#1: el proyecto de Pages está conectado a Git y el plan no lo tiene en cuenta) y **dos altas** (#2 renovación que se pierde para siempre, #3 IP del límite de intentos sin verificar). El resto puede ir después.

### Resultado de las comprobaciones

| Comando | Resultado |
|---|---|
| raíz `yarn tsc --noEmit -p .` | **No existe**: `typescript` no está instalado en la raíz («Command "tsc" not found»). Con el `tsc` 5.7 de `mypr-fr`: `src/` de producción limpio; 2 errores nuevos en pruebas de P1 (`node:module`, `node:fs` sin tipos de Node). El resto de errores son de `mypr-fr/` porque el `tsconfig.json` raíz no tiene `include` (no es de P1). |
| raíz `yarn test` | 13 archivos, 193 pruebas OK (24 en `sesiones.test.ts`). |
| `mypr-fr` `yarn vue-tsc -b` | OK. |
| `mypr-fr` `yarn test` | 18 archivos, 145 pruebas OK. |
| `mypr-fr` `yarn build` | OK. `dist/_routes.json` = `include ["/api/*"]`. No queda `localhost:8787` ni `workers.dev` en el JS (solo en el texto fuente del `.map`): `VITE_API_URL=` vacío en `.env.production` sí pisa al `.env`. |

## Hallazgos

### 1 · BLOQUEANTE · El proyecto de Pages `myprfr` está conectado a Git: un `git push` puede desplegar el front antes que el Worker, o desplegarlo sin la Function

**Evidencia**
- `wrangler pages project list` dice `myprfr | myprfr.pages.dev | Git Provider: Yes`.
- `wrangler pages deployment list`: despliegues de producción con `Source` = commit (`7e1c541`, `53f3f75`), hace unas 2 h. Coinciden con el push de `7e1c541` a las 22:41.
- `docs/PLAN-p1-despliegue.md` solo habla de `yarn deploy-front` (subida directa) y nunca de los builds de Git.

**Riesgos**
- **(a) Orden.** Si se hace commit y push de P1 antes del paso 3, Pages CI publica el front nuevo. Ese front llama a `/api/auth/login` a través de la Function, el Worker viejo responde 401 en su middleware `/api/*`, y el front muestra «Email o contraseña incorrectos.». Nadie puede iniciar sesión hasta desplegar el Worker.
- **(b) Directorio raíz.** Si el build de Git usa como raíz el repo (p. ej. `cd mypr-fr && yarn build` con salida `mypr-fr/dist`) y no `mypr-fr`, Pages no encuentra `functions/` ni `wrangler.jsonc`. Entonces `/api/*` no tiene Function y lo sirve la SPA (200 con HTML), así que todas las llamadas fallan al parsear JSON.
- **(c) Variables del panel.** En los builds de Git, `wrangler.jsonc` pasa a gobernar la configuración: las variables del panel quedan de solo lectura y pueden dejar de aplicarse. Si hubiera un `VITE_API_URL` de build en el panel, cambiaría a qué URL llama la web.

**Arreglo**
- Antes de nada, revisar en el panel *Pages > myprfr > Settings > Builds & deployments*: si los despliegues automáticos están activos, el *Root directory*, el comando de build, el directorio de salida y las variables.
- Después, elegir una de dos:
  - Desactivar los despliegues automáticos de producción y desplegar solo con `yarn deploy-front`.
  - Fijar el *Root directory* en `mypr-fr` y **no hacer push de P1 hasta que la migración y el Worker estén desplegados**.
- Documentarlo en `PLAN-p1-despliegue.md`.

### 2 · ALTA · Si se pierde una respuesta con `X-Token-Renovado`, la sesión ya no se renueva y el usuario sale al caducar su JWT

**Evidencia.** `src/sesiones.ts:38` decide si renovar con el `CaducaEn` de D1, no con el `exp` del token que llega.

**Cómo pasa**
1. `validarSesion` escribe el nuevo `CaducaEn` (30 días) antes de ejecutar el handler (`src/index.ts:96`).
2. Si el cliente no recibe la respuesta, la sesión queda desincronizada. Basta un timeout de 20 s en `apiFetch` (el servidor termina pero el cliente aborta), un corte de red, el `fetch` de logout, o mañana la cola del APK.
3. En las siguientes peticiones, `CaducaEn − ahora ≈ 30 d > 15 d`, así que nunca se vuelve a emitir token.
4. El JWT del cliente caduca en su `exp` (menos de 15 días). Ahí llega el 401, o antes el guard local (`isAuthenticated` mira `exp`) lo manda a `/login`, aunque D1 diga que la sesión vive.

Contradice el objetivo de H9: semanas sin volver a entrar y nunca 401 espurios con la cola offline.

**Arreglo.** Pasar a `validarSesion` el `exp` del token:
- Renovar si `expToken − ahora < SESION_RENOVAR_SEGUNDOS` y `nueva = min(ahora + SESION_SEGUNDOS, CreadaEn + TOPE) > expToken`.
- Escribir `CaducaEn = max(CaducaEn, nueva)` solo si sube.

Así se arregla solo con la siguiente petición. Añadir una prueba: token con `exp` a 5 días y fila con `CaducaEn` a 29 días ⇒ debe llevar `X-Token-Renovado`.

### 3 · ALTA · El límite de intentos depende de `CF-Connecting-IP` a través del service binding, sin verificar; si no llega, cualquiera bloquea a cualquiera

**Evidencia.** `src/index.ts:704` usa `claveLogin(c.req.header('CF-Connecting-IP') ?? 'desconocida', email)`. La documentación de Cloudflare sobre service bindings HTTP no dice si las cabeceras originales llegan al Worker; el propio plan lo marca como «verificar».

Si la cabecera no llegara por la Pages Function, la clave sería `desconocida|email`. Un atacante desde cualquier IP podría bloquear el login de la víctima indefinidamente con 10 intentos cada 15 min, sin necesitar su IP. Además todos los usuarios web compartirían la clave por email.

**Arreglo**
- Verificar en el smoke test: dos IPs distintas (p. ej. wifi y datos móviles) contra `https://myprfr.pages.dev/api/auth/login` con 10 fallos desde una y 1 intento desde la otra, que no debe dar 429. Mirarlo también con `wrangler tail`, añadiendo temporalmente un log de la clave sin el email.
- Si falla, en la Function reenviar una cabecera propia firmada o confiada (p. ej. `X-Mypr-Ip` tomada de `request.headers.get('CF-Connecting-IP')` en Pages, solo aceptada vía binding) o usar el binding de Rate Limiting.
- En ningún caso usar `'desconocida'` como clave compartida. Mejor no limitar (fail-open) y registrar un aviso.

### 4 · MEDIA · Diseño del límite de intentos: sin tope por IP global ni por email global; ventana fija; peticiones en paralelo lo saltan

**Evidencia.** `src/sesiones.ts:67-90`, con `LOGIN_MAX_INTENTOS = 10` y ventana de 900 s.
- Con muchas IPs (IPv6, proxies), el brute force sobre un email no tiene límite. Con una sola IP se pueden probar 10 contraseñas contra cada email (credential stuffing sin freno).
- La ventana es fija: se pueden hacer 20 intentos seguidos en el cambio de ventana.
- La comprobación y el incremento no son atómicos: N peticiones simultáneas pasan todas `loginBloqueado` antes de que se sume nada.
- H9 pedía «por IP y por email».

**Arreglo**
- Añadir una segunda clave solo por IP (p. ej. 30 fallos / 15 min, cualquier email).
- Añadir un tope alto solo por email (p. ej. 50 / hora) que avise en el log. No bloquear de forma permanente, para no permitir el bloqueo de la víctima.
- Opcional: incrementar antes de verificar la contraseña (`INSERT ... ON CONFLICT ... RETURNING Cuenta`) para cerrar la carrera.
- Con 14 usuarios no es urgente, pero el diseño debería quedar así.

### 5 · MEDIA · La cookie `mypr_sesion` sigue viva si el logout no llega al servidor, y autentica cualquier petición sin `Authorization`

**Evidencia**
- `mypr-fr/src/stores/auth.ts:65-80`: el logout es best-effort; si no hay red, la cookie HttpOnly queda y JS no puede borrarla.
- `src/index.ts:66-75`: sin cabecera, la cookie vale como credencial.
- La web no usa la cookie para nada: siempre manda `Authorization` desde `localStorage` (lo dice `PLAN-p1-despliegue.md`, «Notas»).

Escenario: en un equipo compartido alguien cierra sesión sin red. La siguiente persona ve el login, pero cualquier `fetch('/api/getUser')` del mismo origen (consola, extensión, o una pantalla que llame sin token) entra como el usuario anterior durante 30 días. Hoy la cookie es superficie de ataque sin beneficio.

**Arreglo** (una de dos)
- No emitir la cookie todavía (quitar el `if (X-Cliente === 'web')` de `iniciarSesion`, `src/index.ts:673-676`) hasta que el front deje `localStorage`.
- O bien, en el middleware, aceptar la cookie solo si no hay token en `localStorage`… que no es verificable. Lo práctico es posponerla.

Si se mantiene, al menos reintentar el logout del servidor cuando vuelva la red.

### 6 · MEDIA · La tabla de vuelta atrás del plan es incorrecta si Pages ya está desplegado

**Evidencia.** `docs/PLAN-p1-despliegue.md:34` (fila «Fallo en login/sesión tras el paso 3»). Con el front nuevo en Pages, volver al Worker anterior rompe todos los logins: `/api/auth/login` no existe en el Worker viejo y su middleware responde 401, que el front muestra como «Email o contraseña incorrectos».

**Arreglo.** Documentar el orden inverso: si P1 ya está entero, primero «Rollback» de Pages y después `wrangler rollback` del Worker. Añadir también qué hacer si Pages CI vuelve a desplegar desde Git (#1).

### 7 · MEDIA · `.env.production` no está versionado; un build sin él pero con `.env` mete `http://localhost:8787` en producción

**Evidencia**
- `.gitignore:20` ignora `.env.production`.
- `mypr-fr/.env` contiene `VITE_API_URL=http://localhost:8787`. Vite lo aplica también en modo producción si no hay `.env.production`.
- `config.ts:6` solo cae a `''` si la variable está **sin definir**.

En esta máquina está bien (verificado en `dist/`), pero depende de un archivo local.

**Arreglo** (una de dos)
- Versionar `mypr-fr/.env.production` (no tiene secretos) con una excepción `!mypr-fr/.env.production`, como se hizo con `wrangler.jsonc`.
- Añadir a `deploy-front` una comprobación que falle si `dist/assets/*.js` contiene `localhost:8787`.

### 8 · MEDIA · Carrera entre renovación y cambio de usuario en el front

**Evidencia.** `mypr-fr/src/services/api.ts:36-41` solo comprueba que *haya* token (`!getToken()`), no que sea el mismo con el que salió la petición.

Si A tiene una petición en vuelo que provoca renovación, cierra sesión y B entra antes de que llegue la respuesta, el token renovado de A sustituye al de B: el navegador pasa a actuar como A. Es poco probable (ventana de 20 s y renovación cada 15 días), pero la comprobación es trivial.

**Arreglo.** En `enviar`, guardar el token enviado y en `guardarTokenRenovado` aplicar el nuevo solo si `getToken() === tokenEnviado`. Añadir una prueba.

### 9 · BAJA · Sesiones huérfanas y sin limpieza
- `register()` (`auth.ts:121`) descarta el token del signup y `Register.vue` manda a `/login`. Cada alta deja una sesión viva de 30 días que nadie tiene en el front, más una cookie (F27 de H9 no hecho).
- `Sesiones` no se purga nunca.

**Arreglo**
- `register` debe llamar a `setSession(token)` e ir a `/entrenos`, o el signup no debe crear sesión.
- Purgar de vez en cuando: `DELETE FROM Sesiones WHERE CaducaEn < unixepoch() - 30*86400`, p. ej. dentro de `loginCorrecto` o en un cron.

### 10 · BAJA · Fallo después de `next()` ⇒ 500 con la escritura ya hecha

**Evidencia.** `src/index.ts:108-115`: si `generateJWT` o `setCookie` lanzan después del handler, Hono lo manda a `onError`. El cliente recibe 500 aunque la serie se haya guardado, y puede reintentarla (duplicado; importa para la cola de P4/P5).

**Arreglo.** Envolver la renovación en `try/catch` con `console.error` y no tocar la respuesta.

### 11 · BAJA · `logoutAll` no cierra las sesiones con tokens antiguos sin `sid`

**Evidencia.** `src/index.ts:765`. Durante 7 días tras el despliegue, el texto de `User.vue` («todos los dispositivos») no es del todo cierto. Está documentado en el plan.

**Arreglo.** Opcional: guardar `LogoutAllEn` por usuario y rechazar tokens sin `sid` con `iat` anterior. Con 7 días de transición basta con no hacer nada.

### 12 · BAJA · `cerrarSesionEnTodos` con 401

**Evidencia.** `User.vue:36-49` + `api.ts`: si la sesión ya estaba revocada, `apiFetch` dispara `onUnauthorized` (logout y `/login`) y además lanza. La vista pone «No se pudieron cerrar las sesiones» en una página que ya se ha dejado.

**Arreglo.** En el `catch`, ignorar `err.kind === 'auth'`.

### 13 · BAJA · Mensajes de error del login
El 500 de `loginHandler` (`src/index.ts:742`) se muestra tal cual (`"error Error: D1_ERROR..."`): enseña detalles internos al usuario. Es anterior a P1, pero ahora se ve en el login.

**Arreglo.** Mensaje fijo «No se pudo iniciar sesión. Inténtalo de nuevo.» y el detalle solo en `console.error`.

### 14 · BAJA · Endurecimiento del JWT y la cookie
- `src/jwt.ts:15`: `jwtVerify` sin `requiredClaims: ['exp']` ni `algorithms: ['HS256']`. Nunca se emitieron tokens sin `exp` (revisado el historial), pero es barato exigirlo.
- Cookie sin prefijo `__Secure-` (opcional).
- `https://localhost` con `credentials: true` en CORS: correcto para el APK, pero el WebView no usa cookies. Valorar si hace falta `credentials` para ese origen (riesgo bajo).

### 15 · BAJA · Herramientas y pruebas
- `yarn tsc` no existe en la raíz (falta `typescript` en `devDependencies`), así que el paso 1 del plan de despliegue no se puede ejecutar tal cual.
- Las pruebas nuevas usan `node:fs`/`node:module` sin `@types/node` (2 errores de tipos en `src/`).
- `d1Fake` depende de `node:sqlite` (Node ≥ 22.5).
- La migración `0013` choca de número con la «migración 0013» que `PLAN-apk.md` asigna a P4: renumerar P4 como `0014`.

### 16 · BAJA · Detalles del front
- `guardarTokenRenovado` sin manejador (`api.ts:41`) guarda el token pero no `exp`: el guard usaría el `exp` viejo. Hoy no pasa porque `main.ts` registra el manejador.
- El logout con `keepalive` y `credentials: 'include'` puede borrar la cookie de un login posterior si la respuesta llega tarde. Solo afecta a la cookie, que la web no usa.
- `Retry-After` no está en `exposeHeaders`: el APK no podrá leerlo (sí el texto).
- El `NavigationRoute` del service worker no excluye `/api/`. No afecta (las llamadas a la API no son navegaciones).

### Lo revisado y correcto (sin hallazgo)

**Middleware**
- La firma se verifica antes que D1.
- Con `sid` se comprueba que la fila existe, que `UserId` coincide, que no está revocada y que no ha caducado.
- Los tokens sin `sid` pasan hasta su `exp` (7 días).
- `Authorization` tiene prioridad sobre la cookie, y la cookie sobre `token` en el cuerpo.
- La lista de rutas abiertas compara el `pathname` exacto y falla en cerrado con codificaciones raras (`%6C`, barra final).
- Un error de D1 en la validación da 500 (el front no cierra la sesión), y el limitador falla en abierto.

**Renovación**
- La cuenta del tope de 180 días es correcta: `min(ahora + 30 d, CreadaEn + 180 d)`, sin escrituras repetidas en el tope.
- `UltimoUso` solo se escribe al renovar o con más de 24 h.
- `c.header` tras `finalized` recrea la respuesta (Hono 4.13), así que `Set-Cookie` y la cabecera funcionan. Ningún handler devuelve un `Response` de `fetch` con cabeceras inmutables.

**CSRF**
- Todas las rutas son POST: no hay ningún GET que cambie estado.
- La cookie es `SameSite=Strict` y `pages.dev` está en la PSL, así que solo es *same-site* con las previews del propio proyecto.
- Un login CSRF no sirve: un formulario no puede mandar JSON ni `X-Cliente`, y `zValidator` rechaza `text/plain`.

**Migración 0013 frente al esquema real**
- No existen `Sesiones`, `LoginIntentos` ni `d1_migrations` (se aplica a mano).
- Es aditiva con `IF NOT EXISTS`.
- Worker viejo + migración: seguro. Worker nuevo sin migración: los logins y altas dan 500 (y el alta deja el usuario creado); los tokens antiguos siguen valiendo. Por eso el orden del plan, migración primero, es obligatorio.

**CORS**: orígenes explícitos con `credentials`, `X-Cliente` permitida, `X-Token-Renovado` expuesta, preflight resuelto por `cors` antes del middleware (probado).

**Function y config de Pages**
- La Function reenvía el `Request` original: se conservan método, cabeceras, cuerpo en streaming y URL, y la respuesta (estado, `Set-Cookie`) vuelve intacta.
- No hay bucle: el binding va directo al Worker, que no tiene ruta en `pages.dev`.
- `wrangler.jsonc` de Pages es válido según la documentación de Cloudflare: `name`, `pages_build_output_dir` y `compatibility_date` son obligatorios; `services` usa el formato de Workers, no es heredable y no hay entornos definidos. Necesita wrangler ≥ 3.91 para JSONC (hay 4.152).
- El Worker `mypr` existe (`name` en el `wrangler.jsonc` raíz).
- `public/_routes.json` se copia a `dist/` y tiene prioridad sobre el que se genera solo.
- `deploy-front` desde `mypr-fr/` encuentra `functions/` y `wrangler.jsonc`; yarn mantiene `node_modules/.bin` de la raíz en el PATH.
- La excepción de `.gitignore` funciona (`git check-ignore` muestra que `!mypr-fr/wrangler.jsonc` gana).

**Front**: solo `api.ts` y `auth.ts` usan `API_URL`; no hay EventSource ni descargas fuera de `apiFetch`. El desarrollo local sigue igual (`.env` o el valor por defecto de `DEV`).

### Qué no está probado
- La Pages Function y el binding: ni en pruebas ni con `wrangler pages dev`.
- La renovación por la vía de la cookie (que reescribe `Set-Cookie`).
- La prioridad entre una cabecera inválida y una cookie válida.
- El caso de renovación perdida (#2).
- La ausencia de `CF-Connecting-IP` (#3).
- Las carreras del limitador y de la renovación entre usuarios (#4, #8).
- La vista `User.vue` (solo el store) y `register` tras signup.
- D1 real en lugar del falso sobre `node:sqlite` (`RETURNING`, `ON CONFLICT`).

## Checklist antes de desplegar

1. [ ] **Panel de Pages** (*Settings > Builds & deployments* y *Variables*): anotar si hay despliegues automáticos, el *Root directory*, el comando de build, la salida y las variables o bindings. Desactivar los despliegues automáticos de producción o fijar el root en `mypr-fr` (#1).
2. [ ] No hacer push de P1 a `main` hasta terminar los pasos 4-6 si los despliegues automáticos siguen activos.
3. [ ] Aplicar los arreglos #2 y #8 (y si se decide, posponer la cookie, #5), con sus pruebas.
4. [ ] `yarn test` en la raíz y en `mypr-fr`; `cd mypr-fr && yarn vue-tsc -b && yarn build`. Comprobar que `dist/assets/*.js` no contiene `localhost:8787` y que `dist/_routes.json` solo incluye `/api/*` (#7).
5. [ ] Punto de restauración: `yarn wrangler d1 time-travel info mypr-eu` (anotar el bookmark).
6. [ ] Migración `0013` y verificar las 3 filas en `sqlite_master`.
7. [ ] `yarn deploy` (Worker) y smoke en `workers.dev` (abajo, A).
8. [ ] `yarn deploy-front` desde la raíz y smoke en `pages.dev` (abajo, B).
9. [ ] Tras el primer despliegue con `wrangler.jsonc`, comprobar en el panel que el binding `API → mypr` aparece y que no se ha perdido nada.
10. [ ] Corregir la tabla de vuelta atrás (#6) antes de necesitarla.
11. [ ] No hacer commit de `.claude/` ni de `.impeccable/review/` (sin seguimiento y ajenos a P1).

## Smoke tests después del despliegue

**A · Worker (`https://mypr.eloirebollo97.workers.dev`), antes de Pages**
1. `POST /login` (alias viejo) con una cuenta de prueba: 200, el token tiene `sid` y `exp` a unos 30 días.
2. `POST /api/auth/login`: 200. Con `X-Cliente: web` lleva `Set-Cookie: mypr_sesion=...; HttpOnly; Secure; SameSite=Strict; Path=/api`.
3. `POST /api/getUser` con ese token: 200 y sin `X-Token-Renovado`.
4. Un token antiguo sin `sid` (de un dispositivo ya conectado): sigue dando 200.
5. `OPTIONS /api/getUser` con `Origin: https://localhost` y `Access-Control-Request-Headers: authorization,content-type,x-cliente`: 204 con ACAO `https://localhost` y ACAC `true`.
6. El PWA viejo (aún en `pages.dev` llamando a `workers.dev`) entra y lista entrenos.
7. Una fila en `Sesiones` por login: `SELECT COUNT(*) FROM Sesiones`.

**B · Pages (`https://myprfr.pages.dev`)**
1. `POST /api/auth/login` responde JSON, no el HTML de la SPA, y deja la cookie (DevTools > Application).
2. `GET /login`, `/register` y `/entrenos` siguen sirviendo la SPA (no los atrapa la Function).
3. En DevTools > Network, las llamadas van a `/api/...` del mismo origen, sin preflight y con `X-Cliente: web`.
4. Flujo completo: entrar, ver entrenos, añadir una serie, chat del coach (sondeo) y descargar el historial.
5. Límite de intentos con IP real (#3): 10 fallos desde la red A dan 429 con el texto en español; el mismo email desde la red B (datos móviles) **no** da 429. Después, `DELETE FROM LoginIntentos` si hace falta.
6. Cerrar sesión: la fila tiene `RevocadaEn` y el token viejo da 401.
7. «Cerrar sesión en todos los dispositivos» con dos navegadores: los dos quedan fuera (los tokens con `sid`).
8. Renovación: en D1, `UPDATE Sesiones SET CaducaEn = unixepoch() + 5*86400 WHERE SesionId = '<sid de prueba>'` **(es una escritura en producción: solo con la cuenta de prueba y con permiso)**. La siguiente petición lleva `X-Token-Renovado`, y `localStorage.token` y `exp` cambian.
9. `wrangler tail` (Worker) unos minutos: ningún «Error al validar la sesión» ni 500 nuevos.
10. Rollback probado en seco: localizar en el panel el despliegue anterior de Pages y la versión anterior del Worker (`yarn wrangler deployments list`).
