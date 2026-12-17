# P1 · Despliegue y vuelta atrás (mismo dominio + sesiones)

Complementa `docs/PLAN-apk.md` (P1). No se ha ejecutado nada de esto: son los pasos a seguir, en este orden. Todos los comandos desde la raíz del repo, con **yarn** (nunca npm).

## Qué cambia

- **Worker** (`src/`): tablas `Sesiones` y `LoginIntentos` (migración `0013`), JWT con `sid` de 30 días deslizantes (tope 180), `/api/auth/{login,signup,logout,logoutAll}` (los `/login` y `/signup` antiguos siguen igual), límite de 10 intentos fallidos por IP+email cada 15 min (429), cookie `mypr_sesion` con `X-Cliente: web`, CORS con `https://localhost` (APK) y cabecera expuesta `X-Token-Renovado`.
- **Pages** (`mypr-fr/`): Function `functions/api/[[path]].ts` que reenvía `/api/*` al Worker `mypr` por service binding `API`; `wrangler.jsonc` de Pages; `public/_routes.json` con solo `/api/*`; el front usa `VITE_API_URL` vacío en producción (mismo origen).
- `deploy-front` ahora despliega **desde `mypr-fr/`** (`wrangler pages deploy` busca `functions/` y `wrangler.jsonc` en el directorio actual; con el comando anterior, ejecutado desde la raíz, no habría encontrado la Function).

## Orden de despliegue

La migración va **antes** del Worker (el Worker nuevo lee `Sesiones` y `LoginIntentos` en cada login), y el Worker **antes** que Pages (la Function reenvía a `/api/auth/*`, que solo existe en el Worker nuevo).

0. **Punto de restauración** (solo lectura): `yarn wrangler d1 time-travel info mypr-eu` y apuntar el bookmark.
1. **Comprobaciones locales**: `yarn test` en la raíz y en `mypr-fr/`; `yarn tsc --noEmit -p .`; `cd mypr-fr && yarn vue-tsc -b`.
2. **Migración `0013`** (aditiva; `CREATE ... IF NOT EXISTS`, idempotente):
   `yarn wrangler d1 execute mypr-eu --remote --file=./migrations/0013_sesiones.sql`
   Verificar: `yarn wrangler d1 execute mypr-eu --remote --command "SELECT name FROM sqlite_master WHERE name IN ('Sesiones','LoginIntentos','idx_sesiones_user')"` → 3 filas.
3. **Worker**: `yarn deploy` (`wrangler deploy --minify`). Compatible hacia atrás: los JWT de 7 días sin `sid` siguen valiendo, `/login` y `/signup` no cambian y el CORS actual se mantiene. El front viejo (en `myprfr.pages.dev` llamando a `workers.dev`) sigue funcionando. Comprobar:
   - `POST https://mypr.eloirebollo97.workers.dev/api/auth/login` con credenciales de prueba → 200 y token con `sid`.
   - Una petición cualquiera con ese token → 200.
4. **Frontend + Function**: `yarn deploy-front`. Antes, asegurar que `mypr-fr/.env.production` tiene `VITE_API_URL=` (vacío; el archivo está en `.gitignore`). Comprobar en `https://myprfr.pages.dev`:
   - `POST /api/auth/login` responde (no es el HTML de la SPA) y deja la cookie `mypr_sesion` (HttpOnly, Path=/api).
   - Entrar, ver entrenos, registrar una serie, cerrar sesión. «Cerrar sesión en todos los dispositivos» en Perfil.
   - En el primer despliegue con `wrangler.jsonc`, **revisar en el panel de Cloudflare (Pages > myprfr > Settings > Bindings / Variables)** que no se pierde ninguna variable o binding configurado a mano: con un archivo de configuración, el archivo pasa a gobernar esos ajustes. Hoy no se conoce ninguno (la web solo usa la URL de la API, que va en la compilación).
5. **Limpieza posterior (no ahora)**: cuando el PWA viejo ya no esté en uso (días), se puede quitar `https://myprfr.pages.dev` del CORS del Worker. Los alias `/login` y `/signup` conviene mantenerlos.

## Vuelta atrás

| Qué falla | Qué hacer |
|---|---|
| La web no llega a la API tras el paso 4 | Pages > myprfr > Deployments: «Rollback» al despliegue anterior (vuelve a llamar a `workers.dev`, que sigue funcionando con CORS). No requiere tocar el Worker. |
| Fallo en login/sesión tras el paso 3 | `yarn wrangler deployments list` y `yarn wrangler rollback` (versión anterior del Worker). Las tablas nuevas pueden quedarse: nada del Worker antiguo las lee. Los tokens con `sid` emitidos entre medias dejan de validarse como sesión pero el Worker antiguo los acepta como JWT firmados hasta su `exp` (30 días): es el único efecto residual (no son revocables mientras esté el Worker antiguo). |
| Migración mal aplicada | Es idempotente: se puede reejecutar. Para deshacerla (sin datos que perder aún): `DROP TABLE Sesiones; DROP TABLE LoginIntentos;` solo si el Worker antiguo está desplegado. No hace falta Time Travel porque no toca tablas existentes. |
| 429 inesperados en login | `yarn wrangler d1 execute mypr-eu --remote --command "DELETE FROM LoginIntentos"`. |
| Sesión de un token robado | Perfil > «Cerrar sesión en todos los dispositivos», o `UPDATE Sesiones SET RevocadaEn = unixepoch() WHERE UserId = ?`. |

## Notas y límites conocidos

- **Tokens antiguos sin `sid`** (7 días) no se pueden revocar: ni `logout` ni `logoutAll` los afectan. Desaparecen solos en ≤ 7 días tras el despliegue.
- **No existe endpoint de cambio de contraseña** en el Worker, así que «revocar al cambiar la contraseña» queda pendiente: cuando se cree, debe llamar a `revocarSesionesDe(db, userId, sidActual)` (ya implementado en `src/sesiones.ts`).
- **Límite de intentos**: clave = IP (`CF-Connecting-IP`) + email en minúsculas; con el proxy de Pages esa cabecera llega por el service binding **(verificar en producción: si llegara vacía, todos compartirían la clave `desconocida|email`, lo que seguiría siendo correcto por email pero bloquearía a cualquiera que falle 10 veces en esa cuenta)**.
- **Web: cookie y localStorage conviven.** El front sigue enviando `Authorization` desde `localStorage` (así no se rompen las sesiones abiertas); la cookie es la base para retirar el token de JS más adelante.
- `mypr-fr/_headers` y `_redirects` **no se copian a `dist/`** (están fuera de `public/`), así que hoy no se aplican. Si algún día se activan, el `connect-src` de la CSP debe permitir el origen que corresponda (con el proxy, `'self'`).
- El desarrollo local no cambia: `yarn dev` en `mypr-fr` (puerto 5175) llama a `http://localhost:8787`. Para probar la Function en local: `yarn wrangler dev` (raíz) y, en `mypr-fr`, `yarn build` y `../node_modules/.bin/wrangler pages dev dist --service API=mypr`.
