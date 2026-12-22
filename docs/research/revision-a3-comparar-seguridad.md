# Revisión A3: seguridad de Comparar en el Worker

Fecha: 2026-12-22. Alcance: `src/comparar/*`, `migrations/0024_comparar.sql`, el campo `comparar` de `src/resumen.ts`, `src/__tests__/comparar.test.ts` y el contrato con el cliente B3. Sin commit. No se ha tocado código, producción ni la base local del proyecto.

## Veredicto: GO CON CAMBIOS

El control de acceso aguanta: ninguna tercera cuenta obtiene datos ni distingue una relación ajena de una inexistente, y `por_confirmar` no da nada. El problema está en lo que ve una persona **ya conectada**: puede averiguar la hora exacta de entrenos de la otra, justo lo que la app promete no compartir.

- **Antes de desplegar el Worker**: 1 y 2.
- **Antes de publicar la web con Comparar**: 3 y 4.
- Hallazgos 5 a 14: menores; conviene incluir 5, 6 y 7 en la misma tanda.

| # | Severidad | Hallazgo |
|---|---|---|
| 1 | **Mayor** | `tzOffsetMin` libre revela la hora exacta de entrenos y la semana en curso |
| 2 | **Mayor** | Restando dos rangos sale la duración exacta de una sesión |
| 3 | **Mayor** (función) | «Femoral y glúteo» siempre vale 0 en el cliente: ids distintos |
| 4 | **Mayor** (función) | El cliente traduce mal casi todos los errores del Worker |
| 5 | Menor | El límite de intentos no es atómico: una ráfaga lo salta |
| 6 | Menor | La reciprocidad de marcas se esquiva activando y desactivando |
| 7 | Menor | `datos` no tiene límite y relee todo el historial de las dos cuentas |
| 8 | Menor | El apodo admite nombres invisibles, letras imitadas y acentos apilados |
| 9 | Menor | Una pareja caducada da «Ya os estáis comparando» |
| 10 | Menor | Dos `confirmar` a la vez: la segunda dice que has llegado al límite |
| 11 | Menor | `mejora` y `periodo.desde` cuentan algo de antes del período común |
| 12 | Menor | `jwt_secret` ausente se acepta en silencio; comentario erróneo en la migración |
| 13 | Menor | Borrar un usuario a mano deja su relación viva |
| 14 | Menor | Huecos en los tests |

No hay hallazgos críticos.

---

## Hallazgos

### 1. MAYOR. `tzOffsetMin` permite averiguar la hora de los entrenos
- **Dónde**: `src/comparar/calcular.ts:137` (`const off = req.tzOffsetMin`) y `src/comparar/schema.ts`, que admite cualquier minuto entre -840 y 840.
- **Causa**: quien consulta mueve a voluntad la medianoche con la que se corta la semana de la otra persona. Repitiendo la misma consulta con otro desfase, la diferencia ya no es de una semana, sino de un minuto. Rompe la decisión 7 del diseño y el «qué días entrenasteis» que la pantalla promete no enseñar.

| Prueba reproducida | Resultado |
|---|---|
| Sesión el lunes a las 07:43 UTC, búsqueda binaria del desfase | Hora exacta, **07:43:00**, con unas 10 consultas |
| Dos sesiones a mitad de semana (mié 22:10 y jue 06:00 UTC), mirando cuándo cambia `porSemana` | **Las dos horas exactas** |
| Domingo a las 18:35 UTC, sesión creada a las 18:30, desfase 325 | La semana **en curso** sale ya: 1 sesión, 3 series y sus zonas |

El primer caso sirve para sesiones entre el domingo a las 10:00 y el lunes a las 14:00 UTC. El segundo exige semanas justas de dos días. Con el tercero se puede vigilar casi en directo cada domingo desde las 10:00 UTC.

- **Arreglo**: el servidor decide el desfase en Comparar e ignora el del cliente. Se sigue aceptando el campo para no romper el contrato.

```ts
/** Fijo: si lo eligiera quien consulta, podría deducir la hora de los entrenos de la otra persona. */
const OFFSET_COMPARAR_MIN = 60;
const off = OFFSET_COMPARAR_MIN; // en vez de req.tzOffsetMin
```

En verano, lo entrenado entre las 00:00 y la 01:00 contará en el día anterior. Si no se acepta, calcular el desfase de `Europe/Madrid` en el servidor. No basta con redondear a horas ni con guardar el último valor recibido.

- **Comprobado** en una copia: los tres ataques dejan de funcionar y solo falla la prueba «el desfase horario del que consulta decide los límites de semana», que hay que invertir: **el desfase no debe cambiar la respuesta**.
- Actualizar también §4.5 del diseño.

### 2. MAYOR. Duración exacta de una sesión por resta
- **Dónde**: `src/comparar/calcular.ts:120-122`.
- **Causa**: el mínimo de 3 sesiones medidas se aplica a cada respuesta, no a la diferencia entre dos. Además se devuelven `totalSeg` al segundo y `medidas`.
- **Reproducido**: del 16 al 29 nov, 9000 s con 3 medidas; hasta el 6 dic, 13321 s con 4. La resta da **4321 s, la duración exacta** de la única sesión de esa semana. Pedida sola, esa semana responde correctamente `null`. §4.1 dice que la duración de una sesión concreta no se comparte nunca.
- **Arreglo**: redondear en el servidor. La pantalla ya enseña minutos y horas.

```ts
{ mediaSeg: Math.round(d.totalSeg / d.medidas / 300) * 300, totalSeg: Math.round(d.totalSeg / 1800) * 1800, medidas: d.medidas }
```

- **Comprobado**: la resta pasa a 3600 s. Queda una aproximación, no el dato exacto. Si se quiere eliminar del todo, no dar duración en rangos hechos a mano.

### 3. MAYOR (función). La zona femoral no llega al cliente
- **Dónde**: `src/comparar/zonas.ts` envía `femoral_gluteo`; `mypr-fr/src/utils/comparar.ts:227` busca `femoral`.
- **Reproducido** pasando una respuesta real por `normalizarComparacion` y `valoresZonas`: el Worker envía 18 y 18; el radar y la tabla enseñan **0 y 0**. También altera la vista de reparto en %.
- **Por qué no se vio**: el simulador y las pruebas del cliente usan el mismo id equivocado.
- **Arreglo**: ver los cambios del cliente, punto C.

### 4. MAYOR (función). Errores mal traducidos en el cliente
- **Dónde**: `mypr-fr/src/composables/useComparar.ts:59-69` y `mypr-fr/src/services/api.ts:113-120`, que descarta `motivo`.

| Respuesta real del Worker | Qué enseña hoy el cliente | ¿Bien? |
|---|---|---|
| 409 `propio` | «Has llegado al límite de códigos o de personas…» | **No** |
| 409 `pareja` | «Ya os estáis comparando.» (por el texto) | Sí, frágil |
| 409 `limite_abiertos` | «Has llegado al límite… Anula alguno» | Pasable |
| 409 `limite_diario` | Igual: pide anular, y no sirve hasta mañana | **No** |
| 409 `limite_relaciones` | Igual: habla de códigos | Impreciso |
| 409 `estado` (`confirmar` repetido) | «Has llegado al límite…» | **No** |
| 404 `invalido` | «Ese código no vale o ha caducado…» | Sí |
| 404 sin motivo en `terminar`, `confirmar` o `ajustes` | «Ese código no vale o ha caducado…» | **No** |
| 429 | «Demasiados intentos. Espera un rato…» | Sí, sin decir cuánto |
| 503 | «Comparar estará disponible en breve.» | Sí |

**`terminar` no es idempotente**: la segunda llamada da 404. Si la otra persona ya cortó, o si se pierde la respuesta y se reintenta, el cliente enseña el error del código y no refresca la lista: la conexión sigue en pantalla. El diseño se contradice (§5.7 pide idempotencia; §7 pide 404 a la tercera cuenta). Recomiendo mantener el 404 y corregir el cliente y §5.7.

### 5. Menor. Ráfaga por encima del límite de intentos
- **Dónde**: `src/comparar/db.ts:118-122`. Primero comprueba y después cuenta.
- **Reproducido** sobre D1 local real: 60 intentos simultáneos dan 60 respuestas 404 y ningún 429. En el D1 de pruebas, 100 de 100.
- **Impacto real bajo**: ver «Códigos» más abajo.
- **Arreglo**: reservar el intento antes de mirar el código, con un único UPSERT condicional como el de `cmpc:`: `… DO UPDATE SET Cuenta = Cuenta + 1 WHERE Cuenta < 10`. Con `meta.changes = 0`, 429. Tras un acierto o un código propio, restar 1.

### 6. Menor. Ver las marcas sin enseñar las propias
- **Dónde**: `ajustarMarcas`, `src/comparar/db.ts:241`.
- **Reproducido**: con las marcas apagadas, activar, pedir `datos` y volver a apagar. Quien lo hace ve los kilos de la otra persona; la otra solo encuentra «no está activada».
- **Arreglo**: apagar siempre al momento, pero no permitir volver a activar hasta 24 h después. Requiere una columna, por ejemplo `MarcasCambioInvita/Acepta`: es buen momento, porque 0024 no está aplicada. Si no se hace, dejarlo escrito como riesgo aceptado.

### 7. Menor. Coste de `datos`
- **Dónde**: `src/comparar/calcular.ts:145-149` y `SQL_MARCA_PREVIA`. La ruta no tiene límite de uso.
- **Medido** en D1 local, con 1040 entrenos y 24 960 series por cuenta: 11 consultas y entre **276 000 y 303 000 filas leídas por petición**, también con 4 semanas.
- Con el plan gratuito de D1 (5 millones de filas al día), unas 17 peticiones agotarían la cuota de toda la app. No he comprobado qué plan tiene la cuenta. Un historial normal es mucho menor.
- **Arreglo**: sustituir la lectura de todas las fechas por `ORDER BY E.Data LIMIT 1`, pedir la marca previa solo si hay ejercicios comunes y limitar `datos` (por ejemplo, 60 cada 15 minutos por cuenta, con clave `cmpd:<UserId>`).

### 8. Menor. Apodos engañosos
- **Dónde**: `src/comparar/schema.ts:12-14`.
- **Aceptados hoy**: `U+115F U+1160` y `U+FFA0 U+FFA0` (nombre invisible), `a` con 18 marcas apiladas, `U+2800` y «Mаrta» con una `а` cirílica. Los controles de dirección y el ancho cero sí se rechazan.
- **Arreglo**: rechazar `[\u115F\u1160\u3164\uFFA0\u2800\u034F\uFE00-\uFE0F]` y más de dos `\p{M}` seguidas. Las letras imitadas no se resuelven del todo; se puede exigir un solo alfabeto.
- El cliente cuenta caracteres y el servidor unidades UTF-16: 11 letras como «𝕏» pasan en el móvil y dan 400. Usar `[...s].length` en los dos.
- **Riesgo que permanece**: el apodo lo elige cada uno y puede cambiarse después. Quien intercepte un código puede llamarse «Marta». La pantalla de confirmar debería pedir que se compruebe por fuera de la app.
- No hay riesgo de HTML: los componentes de Comparar no usan `v-html`.

### 9. Menor. Pareja caducada que bloquea
- **Dónde**: `aceptarCodigo`, `src/comparar/db.ts:190`. No purga antes del `UPDATE`.
- **Reproducido**: una fila `por_confirmar` caduca después de crear un segundo código; aceptarlo da 409 `pareja`. Se arregla al abrir `estado`.
- **Arreglo**: llamar a `purgar(db, userId, ahora)` antes del `UPDATE`.

### 10. Menor. Motivo erróneo al confirmar dos veces a la vez
- **Dónde**: `src/comparar/db.ts:234-236`. La segunda petición recibe 409 `limite_relaciones`, aunque la relación acaba de activarse.
- **Arreglo**: si al releer está `activa`, devolver `{ id, estado: 'activa' }`.

### 11. Menor. Información anterior al período común
- `mejora` compara con la mejor marca **de todo el historial previo**. `kg - mejora` da la marca anterior de la otra persona, aunque sea de antes de conectarse.
- `periodo.desde` y `disponibleDesde` dicen en qué semana empezó a registrar la otra persona, si empezó después. Se acerca a la «fecha de alta» que §4.1 excluye.
- `periodo: null` con `disponibleDesde: null` puede indicar que la otra cuenta no tiene entrenos, o solo que el rango pedido queda fuera.
- Todo está en el diseño y me parece **aceptable** si se avisa. `ListaCompartido.vue` debería añadir «tu mejora en ejercicios comunes» y «desde qué semana registráis los dos».

### 12. Menor. Secreto ausente y comentario
- `src/comparar/codigo.ts` usa `secreto ?? ''`: sin secreto, la clave sería conocida. Es difícil llegar ahí, porque el JWT fallaría antes. **Arreglo**: lanzar un error.
- `0024_comparar.sql` dice «SHA-256 del codigo»; es HMAC-SHA256 con clave.

### 13. Menor. Usuario eliminado
- Hoy no existe borrado de cuenta ni hay claves foráneas. Si se borra la fila de `Users` a mano, la relación sigue activa y `datos` responde 200 con su apodo y sus cifras.
- `UserId` es `AUTOINCREMENT` en el esquema de pruebas copiado de producción: un id no se reutiliza, así que nadie hereda la relación.
- **Arreglo**: cuando se haga el borrado, eliminar `ComparaPerfil` y las relaciones de ambos lados. No hace falta ahora.

### 14. Menor. Calidad de los tests
He introducido 19 fallos deliberados en una copia: 9 hacen fallar la suite y **10 no se detectan**.

| Fallo no detectado | Qué añadir |
|---|---|
| Semana en curso incluida si hoy es domingo | Caso con el reloj en domingo |
| Tope de relaciones de quien acepta, al confirmar | Llenar la cuenta que acepta |
| Escribir el código en el log | Espiar `console.*` durante el flujo |
| Tope de 30 ejercicios | Caso con más de 30 comunes |
| Zona «Otros» solo de la otra persona | Caso con un grupo sin zona |
| Generador sin descartar bytes sesgados | Simular `getRandomValues` con 240-255 |
| Caducidad quitada en `estado`, al buscar o en el `UPDATE` de aceptar, y apodo sin ocultar en `invitada` (4) | Son defensas dobles: poco importante |

Faltan también: dos desfases con la misma respuesta (1), resta de rangos (2), comparar el **texto y las cabeceras** del 404 y una prueba de contrato que pase la respuesta real por el normalizador del cliente (3).

---

## Cambios exactos en el cliente

**A. `mypr-fr/src/services/api.ts`**: conservar `motivo` y la espera.

```ts
readonly motivo: string | null;
readonly reintentarEnSeg: number | null;
constructor(kind: ApiErrorKind, message: string, status: number | null = null, esDeApi = false, motivo: string | null = null, reintentarEnSeg: number | null = null) {
  // …lo actual…
  this.motivo = motivo;
  this.reintentarEnSeg = reintentarEnSeg;
}
```

En `apiFetch`, declarar `let motivo: string | null = null; let espera: number | null = null;` y, tras leer `errData`:

```ts
motivo = typeof errData?.motivo === 'string' ? errData.motivo : null;
espera = typeof errData?.reintentarEnSeg === 'number' ? errData.reintentarEnSeg : null;
// …
throw new ApiError(res.status === 401 ? 'auth' : 'http', errorMsg, res.status, esDeApi, motivo, espera);
```

La espera se lee del cuerpo: la cabecera `Retry-After` no está en `exposeHeaders` y el navegador no la deja ver.

**B. `mypr-fr/src/composables/useComparar.ts`**: en `errorDeAccion`, sustituir las líneas 62-65. Añadir `'desaparecida'` a `ErrorAccion['tipo']`.

```ts
if (e.status === 409) {
  switch (e.motivo) {
    case 'propio': return { tipo: 'codigo', mensaje: 'Ese código es tuyo: envíaselo a la otra persona.' };
    case 'pareja': return { tipo: 'ya', mensaje: 'Ya os estáis comparando.' };
    case 'limite_abiertos': return { tipo: 'limite', mensaje: 'Ya tienes 3 códigos abiertos. Anula alguno para crear otro.' };
    case 'limite_diario': return { tipo: 'limite', mensaje: 'Has creado 10 códigos hoy. Prueba mañana.' };
    case 'limite_relaciones': return { tipo: 'limite', mensaje: 'Uno de los dos ha llegado al máximo de 10 personas.' };
    default: return { tipo: 'otro', mensaje: 'Esto ya ha cambiado. Actualiza e inténtalo de nuevo.' };
  }
}
if (e.status === 429) {
  const min = e.reintentarEnSeg ? Math.ceil(e.reintentarEnSeg / 60) : null;
  return { tipo: 'limite', mensaje: min ? `Demasiados intentos. Vuelve a probar en ${min} min.` : 'Demasiados intentos. Espera un rato y vuelve a probar.' };
}
if (e.status === 404 && e.motivo !== 'invalido') return { tipo: 'desaparecida', mensaje: 'Esta comparación ya no está disponible.' };
if (e.status === 400 || e.status === 404) return { tipo: 'codigo', mensaje: MENSAJE_CODIGO };
```

En el mismo fichero, `terminar` trata el 404 de la API como éxito:

```ts
terminar: async (id) => {
  try { await api.terminarRelacion(id); }
  catch (e) { if (!(e instanceof ApiError && e.status === 404 && e.esDeApi)) throw e; } // ya no existía
  if (seleccion.value === id) { seleccion.value = null; datos.value = null; }
  await cargarEstado();
},
```

`confirmar` y `cambiarMarcas` deben llamar a `cargarEstado()` también si reciben 404 o 409, y después volver a lanzar el error.

**C. Zona femoral**: cambiar `femoral` por `femoral_gluteo` en `mypr-fr/src/utils/comparar.ts:227`, `mypr-fr/src/services/compararSimulado.ts:99` y `mypr-fr/src/__tests__/compararUtils.test.ts:98`.

**D. Texto de recorte**: el Worker añade `periodo.recorte` (`'inicio' | 'maximo' | null`), que el normalizador descarta. Conservarlo y enseñar «cuando los dos ya registrabais entrenos» solo con `'inicio'`.

**E. Simulador y pruebas**: `compararSimulado.ts:75` devuelve 400 para el código propio; debe ser 409 con `motivo: 'propio'`. Su `terminar` debe dar 404 la segunda vez. En `compararComposable.test.ts:99-101`, usar los motivos reales.

**Lo que ya encaja**: el resto de nombres y tipos de §5.7. `caducaEn` llega en segundos y el cliente lo convierte. `motivo: null` en un empate y `kg: 0` sin peso se toleran.

---

## Comprobado y correcto

| Punto | Resultado |
|---|---|
| **IDOR** | 32 combinaciones de ruta e id (ajeno, invitado, caducado, inexistente, en mayúsculas, con inyección, con `NUL`): **una única respuesta**, igual en cuerpo y cabeceras. Ids numéricos, negativos, decimales, `null` u objetos: el mismo 400. Tiempo no medido; por código hacen la misma consulta por clave primaria |
| **`por_confirmar`** | 404 en `datos` para las dos partes. Quien acepta recibe 403 al confirmar |
| **Carreras** | Aceptar dos a la vez: gana una (también en D1 local). Confirmar contra terminar, 20 repeticiones: nunca queda una relación viva |
| **Códigos** | 30^10, unos 49 bits, sin sesgo. El registro es libre y sin límite, así que el tope por cuenta **sí se esquiva**. Aun así, con 1000 códigos vivos y un millón de intentos, la probabilidad es de 1 entre 600 000, y acertar solo da un apodo y una solicitud por confirmar |
| **`codigo` y `aceptar`** | Inexistente, caducado, usado y mal escrito responden igual. Enseñar el apodo a quien tiene el código es aceptable: sin él no se sabría a quién se acepta |
| **HMAC** | Clave con prefijo propio, separada de la del JWT. Se busca por el hash, así que el tiempo no ayuda a adivinar. Si `jwt_secret` rota, los códigos abiertos dejan de valer y las relaciones activas siguen |
| **Claves de `LoginIntentos`** | Las de login llevan siempre `\|`; `cmp:` y `cmpc:`, nunca. No chocan ni permiten bloquear a otra persona. La limpieza del login no borra las diarias |
| **Atomicidad en D1** | Comprobada en D1 local (`workerd`), no en producción: 3 códigos abiertos y 10 diarios se respetan con peticiones simultáneas. 0024 se aplica dos veces sin error |
| **Fugas directas** | Sin `UserId`, correo, `EntrenoId` ni nombres de ejercicios no comunes. Se enseña siempre el nombre de quien consulta |
| **Inyección SQL** | Todas las consultas usan parámetros. Lo único interpolado son constantes |
| **Validación** | Todos los manejadores usan `c.req.valid('json')`. JSON roto: 400 genérico, aunque sin `no-store` (sin importancia: no lleva datos) |
| **Sin 0024** | 503 en las 9 rutas, sin detalles. Sin `LoginIntentos`: 500 genérico |
| **Logs** | Solo ruta y mensaje del error; ni códigos ni cuerpos |

**Riesgos aceptados**: probar nombres de ejercicio para saber si la otra persona los hace (§4.1), que además `total` permite hacer en bloque; y ver las cifras de una semana con una sola sesión, porque el diseño comparte por semanas. El apodo de la otra persona queda en la copia local del resumen de portada hasta que se refresca, un matiz frente a §4.10.

## Pruebas ejecutadas

- `yarn vitest run` en la raíz: **706 pruebas, 36 ficheros, todas pasan** (49 de Comparar).
- 14 pruebas de ataque contra el Worker en memoria, 1 contra D1 local y 1 del caso del domingo. Además, 19 fallos deliberados sobre una copia fuera del proyecto, ya borrada.
- Los arreglos 1 y 2 están probados en esa copia. **Los demás son propuestas sin ejecutar**, incluidos los cambios del cliente.
- No se han ejecutado las pruebas de `mypr-fr` ni se ha comprobado nada en producción.
