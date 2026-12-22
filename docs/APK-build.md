# Compilar e instalar el APK de MyPR

APK con red (P2): la web empaquetada en Capacitor 9 + WebView, hablando con el Worker por HTTPS. Sin capa offline ni temporizador nativo todavía.

## Requisitos (ya instalados en este PC)

| Cosa | Versión / ruta |
|---|---|
| Node | **24** (Capacitor 9 lo exige). Con `fnm`: `fnm exec --using 24 <comando>` |
| JDK | **21** (Temurin) en `C:\Users\eloir\jdk21`. El JBR 17 de Android Studio no sirve: Capacitor 9 compila a Java 21 |
| Android SDK | `%LOCALAPPDATA%\Android\Sdk` (Gradle instala solo la plataforma 37 y las build-tools que pida) |
| Gradle / AGP | wrapper 9.8.2 / AGP 9.4.1 (los fija la plantilla de Capacitor) |
| Clave de firma | `C:\Users\eloir\Documents\respaldos-mypr\mypr.jks` (contraseña en `mypr-keystore.txt`, mismo directorio) |

La firma se lee de `~/.gradle/gradle.properties` (`MYPR_KEYSTORE_FILE`, `MYPR_KEYSTORE_PASSWORD`, `MYPR_KEY_ALIAS`) o de variables de entorno con el mismo nombre. Nunca va en el repositorio. Sin ellas, `assembleDebug` falla a propósito.

## Compilar (Git Bash)

```bash
export PATH="/c/Users/eloir/AppData/Roaming/fnm/node-versions/v24.24.0/installation:$PATH"
export JAVA_HOME=/c/Users/eloir/jdk21
export ANDROID_HOME=/c/Users/eloir/AppData/Local/Android/Sdk

cd /c/Users/eloir/Documents/projectes/myPR/mypr-fr
yarn cap:sync                 # = yarn build:apk && cap sync android (web con --mode apk, URL del API de .env.apk)
cd android
./gradlew assembleRelease     # El que se instala: app/build/outputs/apk/release/app-release.apk (assembleDebug solo para chrome://inspect)
```

PowerShell equivalente: `$env:JAVA_HOME='C:\Users\eloir\jdk21'; $env:ANDROID_HOME="$env:LOCALAPPDATA\Android\Sdk"; fnm exec --using 24 yarn cap:sync; .\android\gradlew.bat -p android assembleRelease`.

Antes de instalar encima de una versión anterior, sube `appVersionCode` (y `appVersionName`) en `mypr-fr/android/variables.gradle`: es el único sitio.

Iconos y splash: `yarn apk:assets` los regenera desde la marca (`scripts/logo/glifo.mjs`; `node scripts/logo/aplicar-web.mjs` para los iconos web) (usa `sharp` de la raíz; sin red).

## Instalar en el Pixel 7

1. Móvil: Ajustes > Acerca del teléfono > pulsar 7 veces «Número de compilación»; después Opciones de desarrollador > Depuración por USB.
2. Conectar por USB y aceptar la huella RSA. Comprobar: `adb devices` (debe salir `device`).
3. `adb install -r mypr-fr/android/app/build/outputs/apk/release/app-release.apk`
   - `-r` reinstala conservando datos, solo si la firma es la misma (por eso la clave fija).
   - Si dice `INSTALL_FAILED_UPDATE_INCOMPATIBLE`, hay una versión firmada con otra clave: `adb uninstall com.eloirebollo.mypr` (borra los datos locales).

`adb` está en `%LOCALAPPDATA%\Android\Sdk\platform-tools`.

## Depurar la WebView

Con la app abierta y el móvil por USB, en Chrome del PC: `chrome://inspect/#devices` > MyPR > *inspect*. El APK es `debuggable` a propósito. Logs nativos: `adb logcat -s Capacitor Capacitor/Console`.

## Copia de seguridad de la clave (importante)

`mypr.jks` y `mypr-keystore.txt` están **fuera del repositorio**. Guarda una copia de los dos en el gestor de contraseñas o en una nube personal. Si se pierden, el APK nuevo no se podrá instalar encima del antiguo: habría que desinstalar y se perderían los datos locales (IndexedDB y cola pendiente cuando existan). Huella SHA-256 del certificado: `keytool -list -v -keystore mypr.jks -alias mypr`.

## Notas

- El APK llama a `https://mypr.eloirebollo97.workers.dev` (`mypr-fr/.env.apk`) con `X-Cliente: apk` y token por cabecera; la web sigue en mismo origen (`/api/*`).
- `allowBackup=false`, sin tráfico en claro, sin service worker y con CSP por `<meta>` solo en este build.
- `.node-version` = 24 en la raíz y en `mypr-fr/`: `yarn install` con yarn 1 falla con Node < 24 por `@capacitor/cli`. Si el proyecto de Pages `myprfr` compila desde Git, que use Node 24 (la variable `NODE_VERSION` del panel o este fichero).
