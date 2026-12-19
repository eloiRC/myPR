# DISEÑO: periodización por bloques en el entrenador IA

Fecha: 2026-12-19. Estado: diseño para revisar; todavía no hay código. Lo implementan agentes Sonnet siguiendo §8.

Fuentes: `docs/PLAN-coach-v2.md` (todo el documento; las decisiones del usuario de §8 **mandan** sobre §2 y D5), `docs/research/coach-v2-precios-y-busqueda-2026-12-19.md` y el código actual (`src/index.ts`, `src/llm/*`, `src/coachTools.ts`, `src/coachPrompt.ts`, `src/coachAnalysis.ts`, `src/coachResumen.ts`, `src/coachMemory.ts`, `src/chatJobs.ts`, `mypr-fr/src/components/Chatbot.vue`). También el trabajo en curso de F1 (progresión) y F2 (RIR, migración 0019), leído con `git diff` el 2026-12-19.

---

## 0. Resumen

| # | Decisión | Por qué |
|---|---|---|
| B1 | **El bloque es una base, no un horario.** Se guarda como un JSON ligero por bloque: sesiones tipo (Torso, Pierna, Hyrox…) con 2-4 **ejercicios eje** cada una, un **volumen objetivo por grupo muscular y semana** (rango) y una lista de semanas con su tipo (acumulación, intensificación, descarga, puesta a punto, competición), su RIR objetivo y una nota. **Sin BlockSlot ni BlockSession** (§2.4). | El usuario quiere que cada entreno se genere el día mismo. Un plan con series exactas por día se incumpliría siempre y obligaría a reescribirlo. Lo que da continuidad (y permite progresar) son los ejes y el rango de reps, no el resto. |
| B2 | **Dos tablas nuevas** (`TrainingBlock` y `BlockProposal`) y 6 columnas (`Entreno.BlockId/BlockSemana/BlockSesion/BlockAjuste`, `Series.PlanKg/PlanReps`). Migraciones 0020 y 0021, aditivas. | Mínimo para guardar el plan, sus cambios con confirmación, el enlace del entreno con su semana y lo prescrito frente a lo hecho. |
| B3 | **Proponer ≠ confirmar.** Todo cambio del plan crea una propuesta (`BlockProposal`) con un resumen escrito por el código. Se aplica con un botón de la tarjeta (sin LLM) o con `confirm_block_proposal`, que **el código rechaza si la propuesta se creó en la misma respuesta**. | Garantiza que entre la propuesta y su aplicación hubo un turno del usuario, aunque el modelo se equivoque. |
| B4 | **El código calcula, el modelo decide y habla.** Semana actual, sesión sugerida para hoy, presupuesto de series, objetivos por eje (sobre `src/progresion.ts` de F1), variantes «normal / cansado / poco tiempo», señales de descarga, semanas saltadas y cumplimiento: todo en código. El modelo elige entre opciones, adapta al estado de hoy, pregunta lo mínimo y justifica. | DeepSeek V4.1 Flash es barato y lento (ttft ~9 s, razona): cada aritmética que hace él es una fuente de error y cada herramienta extra es un turno de 10-20 s. |
| B5 | **La adaptación diaria no es un cambio del plan.** Hacer menos, cambiar de sesión o sustituir un ejercicio por dolor se registra en el entreno (`mark_block_session` → `Entreno.BlockAjuste`) sin pedir confirmación. Solo los cambios de semanas futuras, ejes, días o fechas pasan por propuesta. | «Nada cambia sin tu visto bueno» se refiere al plan. La sesión de hoy ya la confirma el usuario como hasta ahora. |
| B6 | **El cumplimiento no penaliza la flexibilidad**: se mide por volumen semanal por grupo frente a su rango, sesiones hechas frente a días previstos (cualquier entreno de la semana cuenta, encaje o no en una sesión tipo) y progresión de los ejes. Las sesiones adaptadas son neutrales. Tres marcadores separados, nunca una nota única en rojo. | Si cambiar Torso por Pierna «contase como fallo», el usuario dejaría de decir lo que le apetece. |
| B7 | **Planificar se hace en el chat con el modelo del usuario**, en un modo nuevo `plan` (chat sin entreno abierto, desde la pantalla Plan) **y** también desde el chat del entreno, con **el mismo `COACH_PERSONA` y el mismo `TOOL_DEFS`** para compartir la caché de prefijo. Lo variable (bloque, propuesta pendiente, «para hoy») va en el contexto volátil. | Decisión 3 del usuario. Un solo prefijo estable = una sola entrada de caché. |
| B8 | **Menos turnos de modelo**: selector de estado («¿cómo vienes?») en el cliente en vez de pregunta del coach, `propose_block` terminal con tarjeta renderizada desde los datos del código, errores de validación agregados en un solo mensaje con la corrección exacta, y contexto precalculado para no tener que llamar a `get_*`. | Crear un bloque en 2 llamadas (~30-50 s con DeepSeek) en lugar de 4-5 (~80 s). |

Lo que este diseño **descarta** del PLAN: las tablas `BlockWeek`, `BlockSession`, `BlockSlot` y `BlockChange` (§2.2), el endpoint «Empezar sesión del bloque» sin LLM (D5, rechazado por el usuario), el modelo de planificación aparte (§4.3) y la búsqueda web (§3, aplazada).

---

## 1. Principios y UX

### 1.1 Principios

1. **Base flexible.** El bloque dice «qué trabajar esta semana y cómo de duro», no «qué hacer el miércoles». No hay días fijos: hay un número de sesiones previstas por semana y unas sesiones tipo que rotan.
2. **Continuidad para progresar.** Los ejes de cada sesión tipo se mantienen todo el bloque con el mismo rango de reps; así funciona la doble progresión de `progresion.ts`. Los accesorios pueden rotar si llevan 3 exposiciones estancados, por preferencia o por molestia.
3. **Hoy manda el usuario.** Energía, tiempo, dolor y apetencia ajustan la sesión del día. El coach adapta sin pedir permiso para adaptar; pide permiso para **cambiar el plan**.
4. **El plan aprende de lo hecho**, sobre todo sin reescribirse: los objetivos de cada eje salen siempre del historial real (si hoy hiciste más, el próximo objetivo sube solo). El presupuesto de series de la semana se recalcula con lo ya hecho. Solo los cambios estructurales (desplazar semanas, meter una descarga, cambiar un eje, añadir una fecha Hyrox) se proponen y se confirman.
5. **Preguntar poco.** Como mucho 1 pregunta antes de proponer (2 al crear un bloque). El estado de hoy se recoge con chips en el cliente, sin coste de modelo.
6. **Honestidad.** El bloque se presenta como herramienta de **adherencia y continuidad**, no como garantía de más músculo (PLAN §2.1). La puesta a punto Hyrox se marca como opinión: no hay ficha de evidencia en el repo.
7. **Nada de lo que el usuario no ha dicho.** El running solo entra si lo dice (y entonces solo como nota, sin cumplimiento). No hay pesos oficiales de Hyrox salvo que el usuario los dé.

### 1.2 Ejemplos de conversación (DeepSeek V4.1 Flash; entre corchetes, lo que pasa por debajo)

**Ejemplo 1: crear el bloque conversando (chat del plan)**

> **Usuario** (chip «Planificar un bloque»): Quiero planificar un bloque.
>
> **Coach**: Veo que entrenas ~2 días por semana, mitad torso y mitad Hyrox, y que el press banca y el remo llevan un mes planos. Dos cosas antes de proponerte nada: ¿cuántos días puedes entrenar de verdad y tienes alguna competición Hyrox con fecha?
> [suggest_replies: «3 días, sin fecha», «3 días, Hyrox el 14-mar», «2 días», «4 días»]
>
> **Usuario**: 3 días, Hyrox el 14 de marzo en Open, pero no es seguro.
>
> **Coach**: Hecho: 6 semanas de base de fuerza y estaciones con descarga al final; la puesta a punto de marzo irá en el siguiente bloque.
> [propose_block({ nombre: "Base Hyrox invierno", objetivo: "hyrox", semanas: 6, diasSemana: 3, hyrox: { fecha: "2027-03-14", categoria: "Open" }, sesiones: [Torso (ejes: Press banca 6-8, Remo polea 10-12), Pierna (Sentadilla trasera 6-8, Peso muerto rumano 8-10), Hyrox (Sled push metros, Wall balls reps)] })
> → el código valida, genera las semanas A-A-A-I-I-D, calcula el volumen objetivo a partir de tus 4 últimas semanas y devuelve el resumen. Herramienta terminal: no hay otra llamada al modelo.]
>
> *(Tarjeta «Propuesta de bloque», renderizada por la app con el resumen del código: 6 semanas desde el lun 4-ene · 3 días · Torso / Pierna / Hyrox · volumen por grupo · aviso: «Femoral 10-12 series/semana es +40 % sobre tu media (7,5)». Botones: **Activar bloque** · **Descartar**.)*
>
> **Usuario** (toca «Activar bloque») [POST /api/block/proposal/confirm, sin LLM] → mensaje local: «Bloque activado. Empieza el lunes 4 de enero.»

**Ejemplo 2: «hoy vengo cansado» y «me apetece pierna en vez de torso» (chat del entreno)**

> *(El usuario abre el entreno de hoy desde la pantalla Plan. El chat muestra el selector: Energía [Bien · Normal · **Cansado**], Tiempo [45′ · **60′** · 75′+], Molestias [**No** · Sí].)*
>
> **Usuario** (mensaje compuesto por el cliente): Entreno de hoy. Energía: cansado. Tiempo: 60 min. Molestias: no. Me apetece más pierna que torso.
>
> [Contexto volátil, calculado: semana 3/6 acumulación RIR 2 · hechas 1/3 (Hyrox, lunes) · sesión sugerida **Torso** (pendiente y el pecho lleva 8 días sin trabajar) · alternativa viable **Pierna** (5 días sin pierna) · variantes «cansado» ya calculadas.]
>
> **Coach**: Vamos con pierna, que también te tocaba esta semana; el torso queda para el viernes. Como vienes cansado: mismas cargas, una serie menos y RIR 3.
> - Sentadilla trasera 3×8 @ 100 kg (RIR 3; la última vez 100×8,8,7) 🎯
> - Peso muerto rumano 2×10 @ 80 kg
> - Zancada búlgara 2×10 por pierna @ 24 kg (suma)
> - Plancha 3×45 s
> Sin el accesorio de femoral en máquina: hoy sobra. ¿Lo añado?
> [suggest_replies: «Sí, añádelo», «Mejor torso», «Aún menos», «Tengo 45 min»]
>
> **Usuario**: Sí, añádelo.
>
> **Coach**: Añado las series de pierna.
> [add_sets(10 series) + mark_block_session({ sesion: "P", ajuste: { tipo: "menos_volumen", motivo: "cansado; cambia torso por pierna" } }) en el mismo turno; las dos son terminales → fin sin otra llamada.]

**Ejemplo 3: «me salté el martes» y una semana entera saltada**

> **Usuario**: Me salté el martes, ¿qué hago hoy?
>
> [Contexto: semana 2, hoy jueves, hechas 0/3; código: «quedan 4 días; caben 2 sesiones con 1 día de descanso; no recuperes las 3».]
>
> **Coach**: Nada grave: esta semana harás 2 en lugar de 3. Hoy Torso y el sábado Pierna; el Hyrox lo saltamos esta semana. No hace falta tocar el plan.
> [propone la sesión de Torso como en el ejemplo 2]
>
> *(Dos semanas después, sin ningún entreno la semana 4.)*
>
> **Coach** (al pedir el entreno): La semana pasada no hubo entrenos. Te propongo repetir la semana 4 y desplazar el resto una semana; el bloque terminaría el 21-feb en vez del 14-feb y la fecha Hyrox sigue cubierta. ¿Lo cambio o seguimos como estaba?
> [propose_block_change({ desplazarSemanas: 1, motivo: "semana 4 sin entrenos" }) → el código comprueba que la puesta a punto no se pasa del 14-mar y devuelve el resumen del cambio; tarjeta con «Aplicar cambio» · «Seguir como estaba».]

**Ejemplo 4: «he progresado más de lo previsto»**

> **Usuario**: El press me salió facilísimo, 82,5×8,8,8 con RIR 4 en todas.
>
> [El RIR ya se guardó al marcar las series (F2). El código lo ve en la próxima petición: tope del rango con RIR ≥ objetivo + 2 → **doble incremento** para el próximo objetivo (87,5 kg). Si se repite en ≥2 ejes durante 2 sesiones, aparece la señal «progresa más rápido de lo previsto».]
>
> **Coach**: Bien visto: con RIR 4 sobraba carga. La próxima vez, 87,5 kg en el rango 6-8 (doble salto). Si el remo y la sentadilla también te salen así esta semana, te propongo subir un poco el volumen de la semana 4. No toco nada del plan por ahora.

**Ejemplo 5: «me duele el hombro»**

> **Usuario**: Hoy me molesta el hombro derecho al empujar por encima de la cabeza.
>
> **Coach**: ¿Duele también en press banca o solo por encima de la cabeza? Con eso decido si quito el press o solo el militar.
> [suggest_replies: «Solo por encima», «También en banca», «Duele en todo»]
>
> **Usuario**: Solo por encima.
>
> **Coach**: Hoy: press banca con agarre medio, sin press militar (lo cambio por elevaciones en Y ligeras, sin dolor por encima de 3/10), y el resto igual. Lo apunto en tu memoria para seguirlo. Si en 2 sesiones sigue molestando, te propondré cambiar el eje del bloque.
> [save_memory({ kind: "lesion", text: "Molestia hombro derecho al empujar por encima de la cabeza (19-dic)" }) + propuesta de sesión; al añadir: mark_block_session({ sesion: "T", ajuste: { tipo: "dolor", motivo: "hombro: sin press militar" } }). El código cuenta las sustituciones por dolor del mismo eje; a la 2.ª aparece la señal «sustitución repetida: propone cambiar el eje».]

---

## 2. Modelo de datos

### 2.1 Migración `0020_bloques.sql` (idempotente)

```sql
-- Bloques de entrenamiento del entrenador IA: una base flexible por usuario (un solo bloque activo).
-- PlanJson: estructura ligera (sesiones tipo con ejes, volumen objetivo por grupo, semanas). Version: concurrencia optimista.
-- Aplicar ANTES del Worker nuevo (NUNCA migrations apply):
--   yarn wrangler d1 execute mypr-eu --remote --file=./migrations/0020_bloques.sql
CREATE TABLE IF NOT EXISTS TrainingBlock (
  BlockId INTEGER PRIMARY KEY AUTOINCREMENT,
  UserId INTEGER NOT NULL,
  Estado TEXT NOT NULL CHECK (Estado IN ('activo', 'completado', 'cancelado')),
  Nombre TEXT NOT NULL,
  Objetivo TEXT NOT NULL CHECK (Objetivo IN ('hipertrofia', 'fuerza', 'hyrox', 'mixto', 'mantenimiento', 'reentrada')),
  FechaInicio TEXT NOT NULL,          -- lunes YYYY-MM-DD (día local del usuario)
  FechaFin TEXT NOT NULL,             -- domingo de la última semana (se recalcula al desplazar)
  DiasSemana INTEGER NOT NULL CHECK (DiasSemana BETWEEN 1 AND 7),
  FechaCompeticion TEXT,              -- opcional (Hyrox)
  CategoriaCompeticion TEXT,          -- opcional, texto libre corto ("Open hombre")
  PlanJson TEXT NOT NULL,
  Version INTEGER NOT NULL DEFAULT 1,
  MotivoCierre TEXT,
  CreatedAt INTEGER NOT NULL, UpdatedAt INTEGER NOT NULL, ClosedAt INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_block_un_activo ON TrainingBlock (UserId) WHERE Estado = 'activo';
CREATE INDEX IF NOT EXISTS idx_block_user ON TrainingBlock (UserId, CreatedAt);

-- Propuestas de creación o cambio. Se aplican solo con confirmación del usuario (botón o mensaje posterior).
-- PlanJson es el plan RESULTANTE completo (aplicar = sustituir, si BaseVersion coincide). Resumen lo escribe el código.
CREATE TABLE IF NOT EXISTS BlockProposal (
  ProposalId INTEGER PRIMARY KEY AUTOINCREMENT,
  UserId INTEGER NOT NULL,
  BlockId INTEGER,                    -- NULL = crear bloque nuevo
  Tipo TEXT NOT NULL CHECK (Tipo IN ('crear', 'cambiar', 'cerrar')),
  BaseVersion INTEGER,                -- Version del bloque al proponer (NULL al crear)
  PlanJson TEXT,                      -- NULL en 'cerrar'
  Resumen TEXT NOT NULL,              -- texto para la tarjeta y el historial de cambios (≤ 1500)
  Motivo TEXT,                        -- del modelo (≤ 300)
  Avisos TEXT,                        -- JSON array de textos
  Estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (Estado IN ('pendiente', 'aplicada', 'descartada', 'superada', 'caducada')),
  JobId TEXT,                         -- job del chat que la creó (guarda contra la autoconfirmación)
  ResueltaPor TEXT,                   -- 'boton' | 'chat'
  CreatedAt INTEGER NOT NULL, ResolvedAt INTEGER
);
CREATE INDEX IF NOT EXISTS idx_blockproposal_user ON BlockProposal (UserId, Estado, CreatedAt);
```

### 2.2 Migración `0021_entreno_bloque.sql` (ALTER: se aplica una sola vez)

```sql
-- Enlace del entreno con su bloque y lo prescrito por el coach en cada serie. Todo NULL en entrenos libres o antiguos.
ALTER TABLE Entreno ADD COLUMN BlockId INTEGER;
ALTER TABLE Entreno ADD COLUMN BlockSemana INTEGER;   -- semana del bloque en el momento de entrenar (no cambia al desplazar)
ALTER TABLE Entreno ADD COLUMN BlockSesion TEXT;      -- clave de la sesión tipo ('T', 'P', 'H') o 'libre'
ALTER TABLE Entreno ADD COLUMN BlockAjuste TEXT;      -- JSON {"tipo":"menos_volumen","motivo":"cansado"} (≤ 300)
ALTER TABLE Series ADD COLUMN PlanKg REAL;            -- kg con que el COACH creó la serie (NULL = serie manual)
ALTER TABLE Series ADD COLUMN PlanReps INTEGER;       -- cantidad prescrita (reps, s o m)
```

`PlanKg/PlanReps` se rellenan solo en las series que crea `add_sets` y **nunca** se tocan al editar: así se compara lo prescrito con lo hecho aunque el usuario corrija la serie al hacerla. El Worker antiguo ignora todas las columnas.

### 2.3 `PlanJson` (versión 1)

```json
{
  "v": 1,
  "objetivo": "hyrox",
  "diasSemana": 3,
  "notas": "Running fuera de la app: no se cuenta.",
  "sesiones": [
    { "clave": "T", "nombre": "Torso", "grupos": [1, 2, 4, 5, 14],
      "ejes": [
        { "exerciseId": 3,  "repsMin": 6,  "repsMax": 8,  "progresion": "doble", "incrementoKg": 2.5 },
        { "exerciseId": 41, "repsMin": 10, "repsMax": 12, "progresion": "doble" } ] },
    { "clave": "P", "nombre": "Pierna", "grupos": [8, 9, 11, 7],
      "ejes": [
        { "exerciseId": 12, "repsMin": 6, "repsMax": 8,  "progresion": "doble" },
        { "exerciseId": 18, "repsMin": 8, "repsMax": 10, "progresion": "doble" } ] },
    { "clave": "H", "nombre": "Hyrox estaciones", "grupos": [9, 8, 7],
      "ejes": [ { "exerciseId": 77, "repsMin": 25, "repsMax": 50, "progresion": "cantidad" } ] }
  ],
  "volumenBase": { "1": [8, 10], "5": [10, 12], "9": [8, 10], "11": [6, 8], "2": [6, 8] },
  "semanas": [
    { "n": 1, "lunes": "2027-01-04", "tipo": "acumulacion",     "rir": 3, "factorVolumen": 1.0, "nota": "Calibrar cargas" },
    { "n": 2, "lunes": "2027-01-11", "tipo": "acumulacion",     "rir": 2, "factorVolumen": 1.1 },
    { "n": 3, "lunes": "2027-01-18", "tipo": "acumulacion",     "rir": 2, "factorVolumen": 1.2 },
    { "n": 4, "lunes": "2027-01-25", "tipo": "intensificacion", "rir": 1, "factorVolumen": 0.9 },
    { "n": 5, "lunes": "2027-02-01", "tipo": "intensificacion", "rir": 1, "factorVolumen": 0.9 },
    { "n": 6, "lunes": "2027-02-08", "tipo": "descarga",        "rir": 4, "factorVolumen": 0.5 }
  ]
}
```

Reglas (las aplica el código, nunca el modelo):

- **Volumen objetivo de la semana n** = `round(min × factorVolumen)` … `round(max × factorVolumen)` por grupo. Una semana puede llevar `volumen` propio para sustituirlo (raro).
- **Recuento de series por grupo: el mismo que la revisión semanal** (`analizarSemana`: cada serie válida cuenta 1 en cada grupo del ejercicio). Así el número de la pantalla Plan coincide con el de la portada. Ver pregunta abierta 2.
- **Rango en intensificación**: `repsMin−2 … repsMax−2` (mínimo 3) y RIR de la semana; en descarga, la misma carga que la última exposición, 50-60 % de las series y RIR ≥ 4 (ficha `descargas.md`); en puesta a punto, −40-60 % de volumen con la intensidad mantenida; en `competicion`, solo activación (opinión).
- **`lunes` explícito por semana**: la semana de una fecha se calcula buscando el `lunes` correspondiente, así que desplazar semanas solo reescribe fechas y no rompe el enlace de los entrenos pasados (`Entreno.BlockSemana` guarda la semana del momento).
- `progresion`: `doble` (por defecto), `carga` (fuerza 3-6), `cantidad` (segundos o metros, Hyrox), `fija` (rehabilitación: no progresa salvo que lo pida el usuario).
- Límites: 1-5 sesiones tipo, ≤ 4 ejes por sesión, ≤ 12 ejes en total, 3-8 semanas (hasta 12 si hay fecha de competición), `PlanJson` ≤ 8 KB.

### 2.4 Qué NO se modela (y por qué)

| No se modela | Motivo | Si algún día hace falta |
|---|---|---|
| `BlockSession`/`BlockSlot` con series y kg por día | La sesión se genera cada día. Las series exactas las calcula `progresion.ts` en el momento | Un `PlanJson.sesiones[].accesorios` opcional, sin tabla |
| Días fijos de la semana (lunes = torso) | Plan flexible; la sesión sugerida rota por lo pendiente y la frescura | `sesiones[].diaPreferido` opcional |
| Tabla de cambios (`BlockChange`) | El historial de cambios = propuestas `aplicada` (con Resumen y Motivo) + `Entreno.BlockAjuste` | — |
| Tabla de cumplimiento | Se calcula al vuelo (pocas filas: ≤ 8 semanas) | Caché en `CoachSummary` si fuese lento |
| RIR objetivo por eje y semana | Basta el de la semana (y la regla de intensificación) | `ejes[].rir` opcional |
| Running, pesos oficiales de estaciones Hyrox | Decisión 5 del usuario; sin fuente verificada | Nota libre en `PlanJson.notas` o memoria |
| Estado `borrador` en TrainingBlock | La propuesta de creación vive en `BlockProposal`: el bloque solo existe si se confirma | — |
| Editor manual del plan | Primera versión: «Ajustar con el coach» | Más adelante, sobre los mismos endpoints de propuesta |

### 2.5 Qué se guarda cuando el coach adapta una sesión

`mark_block_session` escribe en el entreno actual: `BlockId`, `BlockSemana`, `BlockSesion` y `BlockAjuste = {"tipo": "...", "motivo": "..."}`. Tipos: `ninguno`, `menos_volumen`, `menos_tiempo`, `cambio_sesion`, `sustitucion`, `dolor`, `mas_carga`, `otro`. Lo prescrito queda en `Series.PlanKg/PlanReps`, lo hecho en `Kg/Reps/Rir/Completada`.

Si el modelo no llama a `mark_block_session` (un modelo barato puede olvidarlo), el código **infiere** al leer: cualquier entreno con series válidas dentro de las fechas del bloque cuenta para la semana; la sesión tipo se deduce por solapamiento de grupos musculares (Jaccard ≥ 0,3 con `sesiones[].grupos`; si no, `libre`). La inferencia no se escribe (cero rutas de escritura extra).

### 2.6 Cumplimiento (al vuelo, `src/bloques/estado.ts`)

Por semana cerrada (la semana en curso se muestra como «x de y», sin porcentaje ni color de fallo):

- **Sesiones**: `min(hechas, diasSemana) / diasSemana`. Cuenta cualquier entreno de la semana.
- **Volumen**: por grupo con objetivo `[min, max]`: 1 si `hecho ≥ 0,8 × min`, 0,5 si `hecho ≥ 0,5 × min`, 0 si menos. Media de los grupos. Por encima de `1,25 × max` se marca «exceso» (aviso, no resta).
- **Progresión de ejes**: por cada exposición de un eje con `PlanKg`: cumple si, con `Kg ≥ PlanKg`, la suma de reps hechas ≥ 95 % de la prescrita, o si el mejor e1RM del día ≥ el objetivo. **Excluidas** (neutrales) las exposiciones de sesiones con ajuste `menos_volumen`, `menos_tiempo` o `dolor`, y las series sin `PlanKg` (manuales).
- **Bloque**: e1RM de cada eje al inicio frente a ahora (con `calcularProgresion` de `coachResumen.ts`).

---

## 3. Herramientas del coach

### 3.1 Lista

| Herramienta | Efecto | ¿Confirmación? | Terminal |
|---|---|---|---|
| `get_block` | Lee el bloque con más detalle que el contexto (todas las semanas, historial de cambios, cumplimiento) | No | No |
| `propose_block` | Crea una propuesta de **bloque nuevo** (valida, completa semanas y volumen, escribe el resumen). Supera la propuesta pendiente anterior | Crea la propuesta; aplicarla la confirma el usuario | **Sí** (si el modelo ya escribió texto y no hubo error) |
| `propose_block_change` | Propuesta de cambio del bloque activo: semanas, volumen, ejes, desplazar, descarga ya, días, fecha Hyrox, cerrar | Ídem | **Sí** |
| `confirm_block_proposal` | Aplica una propuesta **creada en una respuesta anterior** | Es la confirmación | Sí |
| `mark_block_session` | Enlaza el entreno actual con la semana y la sesión tipo y guarda el ajuste del día | No (es adaptación, no cambio del plan) | Sí |

Más las de F1 (`get_exercise_history`, `search_exercises`), que el modo plan también usa. `TOOL_DEFS` pasa de 10 a 17 herramientas (~+1.500 tokens estables, cacheados).

Todas reciben `userId` y el bloque del `ToolContext` (nunca del modelo). `ToolContext` añade: `jobId: string`, `modo: 'entreno' | 'plan'`, `tzOffsetMin: number`, `hoy: string` (YYYY-MM-DD local) y `bloque?: BloqueCargado` (precargado al construir el contexto; se recarga tras confirmar). Todas las de escritura ponen `state.workoutUpdated = true` (la app refresca y, si el job se reintenta, `decideJobRun` lo aborta en lugar de repetir).

### 3.2 Esquemas (JSON Schema para el modelo; los rangos se validan con zod)

Esquemas **planos** con campos opcionales en lugar de uniones (`anyOf`): un modelo barato se equivoca mucho menos.

**`get_block`**
```json
{ "type": "object", "additionalProperties": false, "required": [],
  "properties": { "incluir": { "type": "string", "enum": ["semana", "todo", "historial"] } } }
```
Devuelve JSON compacto, ≤ ~1.500 tokens: `{ bloque: { nombre, objetivo, semanaActual, semanas: [...] }, estaSemana: {...}, cumplimiento: {...}, cambios: [{ fecha, resumen, motivo }], propuestaPendiente }`. Sin bloque: `{ bloque: null, nota: "No hay bloque activo. Si el usuario quiere uno, usa propose_block." }`.

**`propose_block`**
```json
{ "type": "object", "additionalProperties": false,
  "required": ["nombre", "objetivo", "semanas", "diasSemana", "sesiones", "motivo"],
  "properties": {
    "nombre": { "type": "string" },
    "objetivo": { "type": "string", "enum": ["hipertrofia", "fuerza", "hyrox", "mixto", "mantenimiento", "reentrada"] },
    "semanas": { "type": "integer" },
    "diasSemana": { "type": "integer" },
    "fechaInicio": { "type": ["string", "null"] },
    "hyroxFecha": { "type": ["string", "null"] },
    "hyroxCategoria": { "type": ["string", "null"] },
    "sesiones": { "type": "array", "items": {
      "type": "object", "additionalProperties": false, "required": ["clave", "nombre", "grupos", "ejes"],
      "properties": {
        "clave": { "type": "string" }, "nombre": { "type": "string" },
        "grupos": { "type": "array", "items": { "type": "integer" } },
        "ejes": { "type": "array", "items": {
          "type": "object", "additionalProperties": false, "required": ["exerciseId", "repsMin", "repsMax"],
          "properties": { "exerciseId": { "type": "integer" }, "repsMin": { "type": "integer" }, "repsMax": { "type": "integer" },
            "progresion": { "type": "string", "enum": ["doble", "carga", "cantidad", "fija"] }, "incrementoKg": { "type": "number" } } } } } } },
    "volumen": { "type": "array", "items": {
      "type": "object", "additionalProperties": false, "required": ["grupoId", "min", "max"],
      "properties": { "grupoId": { "type": "integer" }, "min": { "type": "integer" }, "max": { "type": "integer" } } } },
    "semanasPersonalizadas": { "type": "array", "items": {
      "type": "object", "additionalProperties": false, "required": ["n"],
      "properties": { "n": { "type": "integer" },
        "tipo": { "type": "string", "enum": ["acumulacion", "intensificacion", "descarga", "puesta_a_punto", "competicion"] },
        "rir": { "type": "integer" }, "nota": { "type": "string" } } } },
    "notas": { "type": "string" },
    "motivo": { "type": "string" } } }
```
Lo que **no** manda el modelo y completa el código: las fechas de cada semana (`fechaInicio` por defecto = el lunes siguiente, o el actual si hoy es lunes o martes), la secuencia de tipos (`plantillaSemanas`), el RIR y el factor de cada semana, el volumen si falta (media real de las 4 últimas semanas por grupo, +10 %, acotada a 6-20) y la puesta a punto si hay `hyroxFecha` dentro del bloque.

Plantillas por defecto (opinión práctica; ficha `periodizacion.md`: la periodización por bloques es opinión de expertos):

| Semanas | Secuencia | Con competición en la última semana |
|---|---|---|
| 3 | A A I | A P C |
| 4 | A A I D | A A P C |
| 5 | A A A I D | A A I P C |
| 6 | A A A I I D | A A A I P C |
| 7-8 | A A A D A A I (D) | … I P C |

A = acumulación (RIR 3 → 2, factor 1,0 → 1,2), I = intensificación (RIR 1-2, factor 0,9), D = descarga (RIR 4, factor 0,5), P = puesta a punto (RIR 3, factor 0,5), C = competición (factor 0,3). Objetivo `reentrada`: semana 1 = factor 0,6, RIR 4 y carga −10-20 % en los ejes.

Validaciones de `propose_block` (**todas** las que fallen, en un solo mensaje, con la corrección concreta):

| Regla | Error devuelto (ejemplo) |
|---|---|
| `semanas` 3-8 (≤ 12 con `hyroxFecha`) | `semanas 10: el máximo sin fecha de competición es 8. Usa 6 u 8.` |
| `diasSemana` 1-6 | `diasSemana 0 no es válido: indica 1 a 6.` |
| `fechaInicio` lunes, entre el lunes actual y +28 días | `fechaInicio 2027-01-06 no es lunes. Usa 2027-01-04 o 2027-01-11.` |
| `hyroxFecha` futura y ≤ 26 semanas | `hyroxFecha 2026-11-01 ya ha pasado. Usa null si no hay competición.` |
| Claves de sesión únicas, 1-3 caracteres | `Clave de sesión repetida "T". Usa claves distintas (T, P, H).` |
| `grupos` del catálogo | `grupos 99 no existe. Grupos válidos: 1 Pectoral, 2 Hombros, …` |
| Ejes del catálogo, no archivados, sin repetir | `sesiones[1].ejes[0].exerciseId 999 no está en el catálogo. Ejercicios de pierna recientes: 12 Sentadilla trasera, 15 Prensa, 18 Peso muerto rumano.` |
| `repsMin ≤ repsMax`, 1-30 en reps (metros y segundos: 5-5000) | `Press banca: repsMin 10 > repsMax 8.` |
| `progresion: "cantidad"` solo en ejercicios de segundos o metros | `Sled push mide metros: usa progresion "cantidad" (o omítela).` |
| Volumen: `0 ≤ min ≤ max ≤ 30` por grupo del catálogo | `volumen Femoral min 14 > max 10.` |
| Bloque activo con propuesta pendiente de otro tipo | (no es error) se supera la pendiente y se avisa |

Avisos (no bloquean; se devuelven y se muestran en la tarjeta): grupo con `max > 20`; salto de volumen > +40 % sobre la media real de 4 semanas; series previstas por sesión > 25 (volumen semanal / diasSemana); bloque ≥ 5 semanas sin descarga ni puesta a punto; ejes de un mismo grupo en todas las sesiones; competición fuera del bloque («la puesta a punto irá en el siguiente bloque»).

Respuesta correcta:
```json
{ "proposalId": 12, "tipo": "crear",
  "resumen": "Base Hyrox invierno · 6 semanas (4-ene → 14-feb) · 3 días/semana\nSesiones: Torso (Press banca 6-8, Remo polea 10-12) · Pierna (Sentadilla trasera 6-8, Peso muerto rumano 8-10) · Hyrox (Sled push 25-50 m)\nSemanas: 1-3 acumulación (RIR 3→2) · 4-5 intensificación (RIR 1) · 6 descarga\nVolumen semana 1: Pectoral 8-10 · Dorsales 10-12 · Cuádriceps 8-10 · Femoral 6-8 · Hombros 6-8\nHyrox 14-mar (Open): fuera del bloque; la puesta a punto irá en el siguiente.",
  "avisos": ["Femoral: 6-8 series/semana frente a una media de 4,5: subida del 55 %."],
  "siguientePaso": "La app muestra la propuesta con botones. En tu texto explica en 2-4 líneas lo esencial y por qué. NO llames a confirm_block_proposal ahora: el usuario confirma con el botón o en su próximo mensaje." }
```

**`propose_block_change`**
```json
{ "type": "object", "additionalProperties": false, "required": ["motivo"],
  "properties": {
    "motivo": { "type": "string" },
    "semanas": { "type": "array", "items": { "type": "object", "additionalProperties": false, "required": ["n"],
      "properties": { "n": { "type": "integer" }, "tipo": { "type": "string", "enum": ["acumulacion", "intensificacion", "descarga", "puesta_a_punto", "competicion"] },
        "rir": { "type": "integer" }, "factorVolumen": { "type": "number" }, "nota": { "type": "string" } } } },
    "volumen": { "type": "array", "items": { "type": "object", "additionalProperties": false, "required": ["grupoId", "min", "max"],
      "properties": { "grupoId": { "type": "integer" }, "min": { "type": "integer" }, "max": { "type": "integer" } } } },
    "ejes": { "type": "array", "items": { "type": "object", "additionalProperties": false, "required": ["accion", "exerciseId"],
      "properties": { "accion": { "type": "string", "enum": ["cambiar", "anadir", "quitar"] }, "exerciseId": { "type": "integer" },
        "nuevoExerciseId": { "type": "integer" }, "sesion": { "type": "string" }, "repsMin": { "type": "integer" }, "repsMax": { "type": "integer" } } } },
    "desplazarSemanas": { "type": "integer" },
    "descargaAhora": { "type": "boolean" },
    "diasSemana": { "type": "integer" },
    "hyroxFecha": { "type": ["string", "null"] },
    "hyroxCategoria": { "type": ["string", "null"] },
    "extenderSemanas": { "type": "integer" },
    "cerrar": { "type": "boolean" } } }
```
Semántica (en `src/bloques/plan.ts`, funciones puras):

- `semanas`: solo semanas **futuras o la actual** (las pasadas se rechazan: «la semana 2 ya pasó; cambia de la 3 en adelante»).
- `desplazarSemanas` (1-3): repite la semana actual (o la saltada) y retrasa el resto. Si hay fecha de competición, la puesta a punto no puede pasar de la fecha: el código **comprime** acumulación y avisa.
- `descargaAhora`: la semana actual (si aún no hay entrenos en ella) o la siguiente pasa a descarga y el resto se retrasa una semana (o se acorta si hay competición).
- `hyroxFecha`: `null` la quita; una fecha reencaja P y C con `encajarCompeticion(plan, fecha)`; si cae después del fin, se avisa «irá en el siguiente bloque» o se sugiere `extenderSemanas`.
- `cerrar`: propuesta de tipo `cerrar` (completar el bloque antes de tiempo, p. ej. cambio de objetivo).
- Al menos un campo además de `motivo`; si el resultado es idéntico al plan actual: error «No cambia nada».

Respuesta: igual que `propose_block`, con `resumen` en forma de diferencias («Semana 4: acumulación → descarga · Semanas 5-6 se retrasan una semana · Fin: 14-feb → 21-feb»).

**`confirm_block_proposal`**
```json
{ "type": "object", "additionalProperties": false, "required": ["proposalId"], "properties": { "proposalId": { "type": "integer" } } }
```
Comprobaciones, en orden: es del usuario; `Estado = 'pendiente'`; `JobId ≠ ctx.jobId` («La propuesta 12 se creó en esta misma respuesta: el usuario todavía no la ha visto. Pide confirmación con suggest_replies.»); no caducada (> 7 días); `BaseVersion = Version` del bloque («El bloque cambió desde la propuesta; vuelve a proponer el cambio.»). Aplicación en un `batch`: crear (cierra el activo con `MotivoCierre = 'sustituido'` e inserta el nuevo) o cambiar (`PlanJson`, `FechaFin`, `Version + 1`, campos de competición) y la propuesta a `aplicada`, `ResueltaPor = 'chat'`. Devuelve `{ aplicada: true, resumen }`.

**`mark_block_session`**
```json
{ "type": "object", "additionalProperties": false, "required": ["sesion"],
  "properties": { "sesion": { "type": "string" },
    "ajusteTipo": { "type": "string", "enum": ["ninguno", "menos_volumen", "menos_tiempo", "cambio_sesion", "sustitucion", "dolor", "mas_carga", "otro"] },
    "ajusteMotivo": { "type": "string" } } }
```
`sesion`: una clave de `PlanJson.sesiones` o `libre`. Error sin bloque: «No hay bloque activo: no hace falta llamarla.» En modo plan: «No hay entreno abierto.» Idempotente (sobrescribe). Devuelve `{ semana: 3, sesion: "P", sesionesSemana: "2 de 3" }`.

### 3.3 Integración con el bucle y con `suggest_replies`

- `TERMINAL_TOOLS` añade `propose_block`, `propose_block_change`, `confirm_block_proposal` y `mark_block_session`. **No** `get_block`. `puedeTerminarTrasHerramientas` ya exige texto previo y cero errores: si la validación falla, el bucle sigue y el modelo corrige.
- **Tarjeta sin columna nueva en ChatJobs**: cuando un job del chat termina con `workoutUpdated`, el cliente llama a `GET /api/block` (barato); si `propuestaPendiente.jobId` es el de ese job, pinta la tarjeta bajo el mensaje con el `resumen` y los `avisos` del código y los botones **Activar / Aplicar** (`POST /api/block/proposal/confirm`) y **Descartar** (`POST /api/block/proposal/discard`). El botón añade al historial local un mensaje del asistente («Bloque activado…») para que el modelo lo vea en el siguiente turno.
- Si el usuario contesta por texto («sí, actívalo»), el modelo llama a `confirm_block_proposal` con el id que ve en el contexto volátil (`PROPUESTA PENDIENTE #12`). El historial del chat solo guarda texto (`src/llm/history.ts`), así que **la propuesta pendiente se repite siempre en el contexto volátil**: no depende de que el modelo recuerde la llamada anterior.
- `suggest_replies` tras una propuesta: opcional (la tarjeta ya tiene los botones); útil para alternativas («Solo 2 días», «Sin Hyrox», «Más corto»).
- `phaseForTool` (`src/chatJobs.ts`): `propose_block` → «Preparando el bloque…», `propose_block_change` → «Preparando el cambio…», `confirm_block_proposal` → «Aplicando el plan…», `mark_block_session` → no cambia la fase (como `suggest_replies`), `get_block` → «Consultando el plan…».
- **Modo plan**: las herramientas del entreno (`add_sets`, `edit_set`, `delete_set`, `update_workout`, `set_exercise_rest`, `mark_block_session`) se rechazan con «No hay entreno abierto en el chat del plan. Para entrenar, abre el entreno de hoy desde la pantalla Plan.» Se mantienen en `TOOL_DEFS` para no romper la caché.
- `maxIterations`: 5 en el entreno (como hoy), **6 en modo plan** (2 historiales + propuesta + corrección + texto). Más no: con DeepSeek cada turno son 10-20 s.
- Topes: 10 propuestas por usuario y día (error claro al pasarlo); una sola pendiente (la nueva supera a la anterior en el mismo `batch`).

### 3.4 Tamaño del contexto y caché de prefijo

| Parte | Dónde | Tokens aprox. |
|---|---|---|
| Sección «PLANIFICACIÓN POR BLOQUES» del prompt (§4.4) | `COACH_PERSONA` (estable, cacheado) | ~1.100 |
| 5 definiciones de herramientas nuevas | `TOOL_DEFS` (estable) | ~1.500 |
| `PLAN ACTIVO` + `PARA HOY` (entreno) | volátil | 350-550 |
| `PLAN ACTIVO` + `PUNTO DE PARTIDA` (modo plan) | volátil | 900-1.500 |
| Semanas completas, historial de cambios, cumplimiento detallado | `get_block` bajo demanda | ≤ 1.500 |

Caché:

1. Todo lo que depende del día o del usuario va en el volátil (`buildVolatileContext`), detrás del breakpoint de `toAnthropicSystem` y, en OpenRouter, en el segundo mensaje de sistema (`toOpenAiMessages`).
2. Modo plan y modo entreno usan **el mismo** `COACH_PERSONA` y **el mismo** `TOOL_DEFS`, con el modo indicado en el volátil (`- Modo: plan (no hay entreno abierto)`). La entrevista sigue con su propio prefijo.
3. Cambiar el prompt o las herramientas invalida la caché de todos: **las tareas B6 y B7 salen en un solo despliegue**, y a ser posible en el mismo que la reescritura del prompt de F1.
4. Test: el prompt estable no contiene fechas, ids ni nombres de ejercicio (amplía `coachPrompt.test.ts`), y `TOOL_DEFS` se compara con una instantánea para que nadie lo cambie sin querer.

Ejemplo del bloque volátil en el chat del entreno (formato que deben respetar las pruebas):

```
PLAN ACTIVO (base flexible; adáptalo a cómo está hoy el usuario)
- «Base Hyrox invierno» · semana 3 de 6 · ACUMULACIÓN · RIR objetivo 2 · 3 sesiones/semana · Hyrox 14-mar (Open), faltan 12 semanas
- Esta semana (lun 18-ene → hoy mié 20-ene): 1 de 3 hechas → Hyrox [H] lun
- Volumen semanal (hecho / objetivo): Pectoral 0/10-12 · Dorsales 2/12-14 · Cuádriceps 6/10-12 · Femoral 0/7-10 · Hombros 0/7-10
- Próxima semana: 4 · INTENSIFICACIÓN · RIR 1 · volumen ×0,9
- Señales: ninguna
- Propuesta pendiente: ninguna

### PARA HOY (calculado)
Sesión sugerida: Torso [T] (pendiente; Pectoral lleva 8 días sin trabajar). Alternativa viable: Pierna [P]. No recomendable: ninguna.
Presupuesto de series hoy (resto de la semana / sesiones que quedan, máx. 10 por grupo): Pectoral 5-6 · Dorsales 5-6 · Hombros 3-5 · Bíceps/Tríceps libre
Ejes de Torso con su objetivo (semana 3, RIR 2):
- Press banca (ej. 3) · 6-8 · última 80×8,8,7 (RIR —) → HOY 80×8,8,8 · si sale con RIR ≥ 4 → 85
- Remo polea (ej. 41) · 10-12 · última 60×12,12,12 (RIR 2) → HOY 62,5×10,10,10
Variante CANSADO: ejes con la misma carga que la última vez, 1 serie menos, RIR 3, 1 accesorio menos.
Variante POCO TIEMPO (≤ 45 min): ejes completos, accesorios en superserie, máx. 12 series.
Ejes de Pierna (si elige la alternativa): Sentadilla trasera (ej. 12) HOY 100×8,8,8 · Peso muerto rumano (ej. 18) HOY 80×10,10,10
```

Sin bloque activo, el volátil lleva solo `PLAN ACTIVO: ninguno. Si el usuario quiere estructura o pregunta «qué toca», puedes ofrecerle crear un bloque desde la pantalla Plan o aquí mismo.` (1 línea).

---

## 4. Cómo se genera cada entreno y cómo se actualiza el bloque

### 4.1 Qué calcula el código y qué decide el modelo

| Cálculo o decisión | Quién | Dónde |
|---|---|---|
| Semana actual, días que quedan, semanas saltadas, vuelta tras parón | Código | `bloques/estado.ts` |
| Volumen hecho por grupo (mismo recuento que la revisión semanal) y presupuesto de hoy | Código | `estado.ts` reutilizando `cargarFilas`/`analizarSemana` |
| Sesión sugerida y alternativas viables (rotación de lo pendiente + frescura ≥ 2 días del grupo principal) | Código | `estado.ts` |
| Objetivo de hoy por eje con la semana aplicada (RIR, intensificación, descarga, reentrada) | Código | `bloques/progresionBloque.ts` sobre `progresion.ts` (F1) |
| Variantes «cansado» y «poco tiempo» | Código (reglas fijas) | `progresionBloque.ts` |
| Señales: fatiga → descarga, progresión rápida, sustitución repetida, semana saltada, fin de bloque | Código | `estado.ts` |
| Plantilla de semanas, volumen por defecto, encaje de la competición, desplazamientos | Código | `bloques/plan.ts` |
| Validación de propuestas y mensajes de corrección | Código | `plan.ts` |
| Cumplimiento | Código | `estado.ts` |
| Elegir sesión (sugerida, alternativa o lo que pida el usuario) | Modelo | prompt |
| Aplicar la variante según el estado (o mezclarlas: cansado + poco tiempo) | Modelo, con las cifras dadas | prompt |
| Elegir accesorios (continuidad, molestias, material) y su carga a partir de PROGRESIÓN | Modelo | prompt + `progresion.ts` |
| Preguntar (máx. 1) cuando falta algo que cambia la sesión | Modelo | prompt |
| Detectar en el texto dolor o cansancio y registrarlo (`mark_block_session`, memoria) | Modelo | prompt |
| Decidir si proponer un cambio del plan ante una señal y explicarlo | Modelo | prompt |
| Aplicar un cambio del plan | **Usuario** (botón o mensaje) + código | `confirm_block_proposal` o endpoint |

### 4.2 Algoritmo del código para «PARA HOY» (`estadoBloque(plan, filas, entrenos, hoy)`)

1. `semana = plan.semanas.find(s => s.lunes ≤ hoy < s.lunes + 7)`. Antes del inicio: `semana = 0` («empieza el lunes 4-ene; hasta entonces, sesión libre»). Después del fin: estado «terminado» y señal «propón el siguiente bloque» (tras 14 días sin cerrar, el código lo marca `completado` al leer).
2. `hechas` = entrenos con series válidas de la semana; `sesionDe(entreno)` = `BlockSesion` o la inferida (§2.5).
3. **Pendientes** = sesiones tipo en orden cíclico que siguen a la última hecha, hasta completar `diasSemana` (con 3 días y 2 sesiones tipo T/P: T, P, T y la semana siguiente P, T, P).
4. **Viable** = sus grupos principales no se entrenaron ayer ni hoy. **Sugerida** = la primera pendiente viable; si ninguna, la menos reciente. **Alternativas** = otras pendientes viables.
5. **Presupuesto de hoy por grupo** = `max(0, objetivoMax − hecho) / sesionesQueQuedan`, acotado a [0, 10] (tope de la base de conocimiento por sesión), expresado como rango `[⌊0,8·x⌋, ⌈x⌉]`.
6. **Objetivo por eje** (`progresionBloque`): llama a `progresion.ts` con el rango del eje, el RIR de la semana (RIR 2 si la serie no lo tiene: decisión 2 del usuario) y el incremento (`incrementoKg` del eje o el defecto de F1). Después aplica la semana: intensificación (rango −2, carga recalculada), descarga (misma carga, 50-60 % de series, RIR 4), reentrada (−10-20 %, RIR 4), puesta a punto (−50 % de series, misma carga).
7. **Variantes** sobre el objetivo: cansado = misma carga que la última exposición, −1 serie por eje (mín. 2), RIR +1, −1 accesorio; poco tiempo = ejes completos, accesorios en superserie, tope de 12 series.
8. **Señales** (texto de una línea; el modelo decide si actúa):
   - **Descarga**: puntuación ≥ 3 con: +2 si ≥ 2 ejes retroceden ≥ 5 % de e1RM frente a su mejor de las 3 exposiciones anteriores en 10 días; +1 por cada entreno con `Puntuacio ≤ 2` en los 3 últimos; +1 si el RIR medio registrado de las 2 últimas sesiones ≤ objetivo − 2 (con ≥ 4 series con RIR); +1 si hay ≥ 2 ajustes `menos_volumen` o `dolor` en 14 días; +1 si van ≥ 5 semanas desde el inicio o la última descarga. Texto: `SEÑAL: fatiga acumulada (2 ejes bajan, puntuaciones 2/5). Valora proponer descarga (propose_block_change descargaAhora).`
   - **Semana saltada**: semana cerrada con 0 entrenos → `SEÑAL: la semana 4 no tuvo entrenos. Opciones: repetirla (desplazarSemanas 1) o seguir.`
   - **Parón**: ≥ 14 días sin entrenar → `SEÑAL: vuelta tras 18 días sin entrenar: hoy cargas −10 % y RIR 3-4.` (las cifras de PARA HOY ya lo aplican); ≥ 28 días → además `valora cerrar el bloque y empezar uno de reentrada`.
   - **Progresión rápida**: ≥ 2 ejes con doble incremento en las 2 últimas exposiciones → `SEÑAL: progresa más rápido de lo previsto en Press banca y Remo.`
   - **Sustitución repetida**: el mismo eje sustituido u omitido por `dolor` en 2 sesiones → `SEÑAL: Press militar sustituido 2 veces por dolor; valora cambiar el eje.`
   - **Lesión activa** en memoria: ya la marca `renderInjuryHint`; no se duplica.

### 4.3 Guion para el modelo (entreno con bloque activo)

1. Lee `PLAN ACTIVO` y `PARA HOY`. Si el mensaje trae el estado (energía, tiempo, molestias), **no preguntes**. Si no lo trae, propone con la variante normal y ofrece ajustes con `suggest_replies` («Vengo cansado», «Solo 45 min», «Otra sesión»). Pregunta antes (máx. 1 pregunta) solo si hay dolor sin concretar o una lesión marcada REVISAR.
2. Elige la sesión: la sugerida, o la que pida el usuario si es viable; si no es viable, dilo en una línea y ofrece la alternativa.
3. Ejes: usa sus objetivos de HOY (o la variante). Si te apartas, una línea con el motivo.
4. Accesorios: los de las últimas 4-6 semanas para esa sesión, con su objetivo de PROGRESIÓN; cambia uno solo si lleva 3 exposiciones estancado, por preferencia o por molestia. Respeta el presupuesto de series.
5. Formato: lista corta con series × reps @ kg, RIR y una justificación breve; descansos solo si aportan.
6. Tras el «sí» del usuario: `add_sets` + `mark_block_session` **en el mismo turno**, con una frase antes. Si adaptaste, `ajusteTipo` + `ajusteMotivo` (≤ 120 caracteres).
7. Si hay una SEÑAL: menciónala en una línea al final y, solo si el usuario quiere, `propose_block_change`. Nunca cambies el plan por tu cuenta.

### 4.4 Texto propuesto para `COACH_PERSONA` (sección nueva; sustituye las referencias al «ENFOQUE SUGERIDO»)

```
PLANIFICACIÓN POR BLOQUES

El usuario puede tener un BLOQUE ACTIVO (4-8 semanas): sesiones tipo con unos ejercicios EJE, volumen objetivo por grupo muscular y semana, y el tipo de cada semana (acumulación, intensificación, descarga, puesta a punto, competición) con su RIR. Es una BASE FLEXIBLE, no un horario: cada entreno lo generas tú el día mismo según cómo viene el usuario.
- La sección PLAN ACTIVO y PARA HOY del contexto están calculadas por el código: semana, sesión sugerida, presupuesto de series, objetivos de los ejes y variantes. Úsalas tal cual; no recalcules cargas ni fechas.
- Adaptar la sesión de hoy (menos volumen, otra sesión tipo, sustituir un ejercicio por dolor, menos tiempo) NO es cambiar el plan: hazlo sin pedir permiso para adaptar y regístralo con mark_block_session al añadir las series.
- Cambiar el PLAN (semanas futuras, volumen objetivo, ejes, días, fecha de competición, cerrar) solo con propose_block o propose_block_change. Nunca confirmes en la misma respuesta: el usuario confirma con el botón de la tarjeta o en su siguiente mensaje; entonces llama a confirm_block_proposal con el id de PROPUESTA PENDIENTE.
- Los ejes se mantienen todo el bloque con su rango de reps: es lo que permite progresar. Los accesorios pueden rotar si llevan 3 exposiciones estancados, por preferencia o por molestia.
- Una SEÑAL del contexto es una sugerencia: menciónala en una línea y ofrece el cambio; no lo apliques sin el sí del usuario.
- Sin RIR registrado, asume RIR 2. Incrementos: los del objetivo calculado; si la memoria del usuario dice otros, aplícalos y dilo.
- El running y otras actividades fuera de la app no cuentan salvo que el usuario lo pida; entonces van como nota.
- Hyrox es opcional: con o sin fecha. La puesta a punto y la programación de estaciones son opinión práctica, no evidencia: dilo si pregunta. No inventes pesos oficiales.

CREAR UN BLOQUE
1. Mira PUNTO DE PARTIDA (sesiones por semana reales, volumen medio por grupo, ejercicios principales y su tendencia, sesiones tipo detectadas) y la memoria. Pregunta solo lo que falte y cambie el plan (máximo 2 preguntas en un mensaje, con suggest_replies): días por semana reales y si hay competición con fecha.
2. Llama a propose_block con: sesiones tipo que el usuario ya hace, 2-4 ejes por sesión elegidos entre sus ejercicios principales (los estancados pueden cambiar de variante o de rango), rangos de reps coherentes (fuerza 3-6, básicos 6-8, accesorios 8-15) y el motivo. Deja que el código complete semanas, RIR y volumen salvo que el usuario pida algo concreto.
3. Escribe ANTES de la herramienta 2-4 líneas con la idea del bloque y por qué. La app muestra la propuesta completa con botones: no la repitas entera.
4. Si la herramienta devuelve un error, corrige TODOS los puntos que indica y vuelve a llamarla.
Preséntalo como herramienta de constancia y continuidad, no como promesa de más músculo.
```

Y en el «PROTOCOLO PARA PROPONER UN ENTRENO» (que reescribe F1): una línea al principio, «Con BLOQUE ACTIVO sigue el guion de PLANIFICACIÓN POR BLOQUES y la sección PARA HOY; los pasos de abajo valen sin bloque».

### 4.5 Cómo se actualiza el bloque después de cada entreno

- **Sin escribir nada en el plan** (lo normal): el siguiente objetivo de cada eje sale del historial real con `progresion.ts`; el presupuesto de la semana se recalcula con lo hecho; las señales se recalculan. El plan «aprende» sin reescribirse.
- **Escrituras automáticas**: solo `Entreno.Block*` (por `mark_block_session`) y `Series.PlanKg/PlanReps` (por `add_sets`). Ninguna otra.
- **Cambios del plan**: siempre por propuesta + confirmación.
- **Resumen post-entreno** (`/api/coach/resumen-entreno`, ya implementado): añade a `DatosEntreno` un campo `bloque` (si el entreno cae en un bloque): `{ semana, tipo, sesion, ajuste, ejes: [{ nombre, objetivo: "80×8,8,8", hecho: "80×8,8,7", cumple }], volumenSemana: [{ grupo, hecho, min, max }] }`, y una línea en `PROMPT_ENTRENO`: «Si hay BLOQUE, di cómo quedó la sesión frente a los objetivos de los ejes y cuánto falta del volumen de la semana». Además, `recomendar()` debe usar el objetivo de `progresion.ts` cuando exista, en lugar de `incrementoPeso` (hoy 1 / 2,5 / 5 kg según la carga), para que el resumen no contradiga al coach (**conflicto actual**, §8.3).
- **Revisión semanal** (`/api/coach/revision-semanal`): añade a `DatosSemana` un campo `bloque`: `{ semana, de, tipo, sesiones: "2 de 3", volumen: [...hecho frente a objetivo], siguiente: { n, tipo, rir } }`; `propuestaSemana` antepone «La semana que viene es de descarga: mismas cargas, la mitad de series» cuando toque. **La firma** debe incluir `BlockId` y `Version` para que un cambio del plan invalide el texto guardado en `CoachSummary`.

---

## 5. Pantalla Plan (mypr-fr)

### 5.1 Acceso y navegación

- Ruta `/plan` (`views/Plan.vue`, título «Plan»). Cuarta pestaña de `BottomNav` («Plan», icono `CalendarRange` de lucide) **solo si** `useCoachAcceso()` está habilitado (pregunta abierta 4).
- Tarjeta en la portada (`Entrenos.vue`, encima de `RevisionSemanal`): «Semana 3 de 6 · Acumulación · 1 de 3 sesiones» con enlace a `/plan`; sin bloque: «Sin plan · Crea uno con el entrenador».
- El chat del plan es el `Chatbot` con `modo="plan"` dentro de `Plan.vue` (se abre con `?chat=1`, igual que en DetalleEntreno). Historial y job en curso por `scope = 'plan'`.

### 5.2 Contenido (de arriba abajo), con datos de `GET /api/block?tzOffsetMin=`

1. **Cabecera**: nombre, objetivo y, si hay, «Hyrox 14-mar · Open · faltan 12 semanas». Barra de semanas: una celda por semana con su tipo **escrito** (A, I, D, P, C y nombre completo en el lector de pantalla), la actual marcada con borde y `aria-current="step"`, las pasadas con su cumplimiento de sesiones («2/3»).
2. **Hoy toca**: la sesión sugerida y su motivo, los ejes con su objetivo de hoy («Press banca 80×8,8,8 · RIR 2») y la alternativa viable. Botón principal **«Preparar el entreno con el coach»**: crea el entreno de hoy con el flujo offline existente (`crearEntreno`) o reutiliza el de hoy si ya existe sin series, y navega a `/entreno/:id?chat=1&prompt=hoy`. No crea series: lo hace el coach (decisión 7: sin «Empezar sesión» automático).
3. **Esta semana**: «1 de 3 sesiones» y, por sesión, hecha (fecha, nombre, enlace al entreno, distintivo de ajuste: «adaptada: cansancio») o pendiente (sin día fijo). Volumen por grupo hecho frente a objetivo con barras horizontales que reutilizan el estilo de `BarrasGrupos.vue`: número siempre visible («6 / 10-12»), zona objetivo sombreada, sin rojo (bajo = gris, en rango = acento, exceso = aviso con texto).
4. **Cumplimiento del bloque**: 3 marcadores con `MarcadoresConstancia`-like: sesiones (%), volumen (%), ejes que progresan («3 de 5 suben»). Más la línea de e1RM de los ejes (inicio → ahora). Las cifras son las de `estado.ts`, iguales a las de la revisión semanal.
5. **Cambios del plan**: lista de propuestas aplicadas (fecha, resumen, motivo) y ajustes de sesión recientes.
6. **Propuesta pendiente** (si la hay): tarjeta con resumen, avisos y botones **Aplicar** / **Descartar**.
7. **«Hablar con el coach sobre el plan»**: abre el chat del plan.

### 5.3 Estados

| Estado | Qué se ve |
|---|---|
| Sin acceso al coach | La pestaña no aparece; `/plan` redirige a `/entrenos` |
| Sin bloque | Explicación de 2 líneas («Un bloque son 4-8 semanas con los mismos ejercicios principales para poder progresar; cada entreno se adapta a cómo vienes») y botón **«Crear un bloque con el entrenador»** (abre el chat con el chip «Planificar un bloque») |
| Sin bloque y sin historial | Ídem, con «Empezaremos con una semana de calibración» |
| Propuesta pendiente sin bloque | La tarjeta de propuesta arriba |
| Bloque futuro (empieza el lunes) | «Empieza el lun 4-ene» y la semana 1 como vista previa |
| Bloque terminado sin cerrar | «Bloque terminado: 92 % de sesiones, 4 de 5 ejes suben» y botón «Planificar el siguiente» |
| Sin conexión | Última respuesta guardada (localStorage, con fecha «actualizado hace 2 h») y aviso `IndicadorOffline`; los botones que necesitan red se desactivan con texto («Necesita conexión») |
| Error de carga | Mensaje y «Reintentar» |

### 5.4 Accesibilidad

Encabezados `h2` por sección; la barra de semanas como `ol` con texto por celda; barras de progreso con `role="img"` y `aria-label` completo («Pectoral: 6 series de un objetivo de 10 a 12»); nunca solo color; objetivos táctiles ≥ 44 px; el resultado de Aplicar/Descartar se anuncia en una región `aria-live="polite"`; respeta `prefers-reduced-motion`. Revisión con la skill `impeccable`/auditoría como en `docs/research/auditoria-web-accesibilidad-ui.md`.

### 5.5 Cambios en el chat (`Chatbot.vue`)

- `modo: 'entreno' | 'entrevista' | 'plan'`. En `plan`: bienvenida propia («Aquí planificamos tus bloques: crear uno, ajustar semanas o cambiar ejercicios principales.»), chips «Planificar un bloque», «¿Cómo va el bloque?», «Mete una semana de descarga», «Tengo una competición»; payload `{ message, mode: 'plan', history, requestId, tzOffsetMin }` sin `currentTraining`.
- En `entreno` con bloque activo: el chip «Propón el entreno de hoy» abre un **selector de estado** de un toque (Energía: Bien / Normal / Cansado · Tiempo: 45′ / 60′ / 75′+ · Molestias: No / Sí → campo de texto) y compone el mensaje «Entreno de hoy. Energía: cansado. Tiempo: 60 min. Molestias: no.». Todos los botones con opción por defecto: se puede enviar con un solo toque. `?prompt=hoy` en la URL abre el chat con este selector.
- Tarjeta de propuesta bajo el mensaje (§3.3). Con la tarjeta y los chips de `suggest_replies` a la vez, primero la tarjeta.
- `tzOffsetMin` en todos los envíos del chat (también en `entreno`): hoy el Worker usa `new Date().toLocaleDateString('es-ES')` en UTC; cerca de medianoche cambiaría el día y la semana del bloque.

---

## 6. Casos borde

| Caso | Comportamiento |
|---|---|
| **Día saltado** («me salté el martes») | Nada que proponer. El presupuesto se reparte entre los días que quedan; el código limita las sesiones restantes a `díasQueQuedan` con un día de descanso entre grupos y dice cuál se omite. Nunca se «recuperan» todas |
| **Semana saltada** | Señal; el coach ofrece `desplazarSemanas: 1` (repetir) o seguir. Si se ignora, el plan sigue y la semana cuenta 0/3 sin más consecuencias |
| **Varias semanas saltadas o parón ≥ 14 días** | «Vuelta tras parón»: los objetivos de los ejes bajan un 10-20 % y RIR 3-4 durante 1 semana (código). ≥ 28 días: señal de cerrar y crear un bloque `reentrada` |
| **Vuelta tras lesión** | Memoria de lesión activa + `renderInjuryHint`. Los ejes afectados se sustituyen día a día (`dolor`); a la 2.ª vez, señal para cambiar el eje por propuesta. Al resolver la lesión, el coach puede proponer recuperar el eje |
| **Cambio de objetivo** | `propose_block_change({ cerrar: true })` o directamente `propose_block` (al confirmar, el activo se cierra con `sustituido`). Nunca dos activos (índice único) |
| **Deload automático por fatiga o estancamiento** | Solo señal + propuesta (`descargaAhora`). Nunca automático. Si la semana actual ya tiene entrenos, la descarga va a la siguiente |
| **Fecha Hyrox añadida a mitad de bloque** | `propose_block_change({ hyroxFecha })` → `encajarCompeticion`: si cae dentro, las 1-2 últimas semanas hasta la fecha pasan a P y C (comprimiendo acumulación); si cae a < 2 semanas, solo C y aviso; si cae después, aviso «la puesta a punto irá en el siguiente bloque» o sugiere `extenderSemanas` (máx. 12 en total) |
| **Fecha Hyrox quitada o cambiada** | `hyroxFecha: null` devuelve las semanas P/C a la plantilla sin competición |
| **Bloques solapados** | Uno activo por usuario (índice `idx_block_un_activo`). Una propuesta pendiente por usuario. Un bloque nuevo con `fechaInicio` futura deja el actual activo hasta ese lunes: al confirmar, el actual pasa a `completado` con `FechaFin` = domingo anterior al inicio |
| **Propuesta desfasada** | `BaseVersion ≠ Version` → error con instrucción de volver a proponer. Caduca a los 7 días (al leer) |
| **El modelo intenta confirmar en la misma respuesta** | Rechazo por `JobId` (§3.2) con mensaje corregible |
| **El usuario toca Activar dos veces o en dos dispositivos** | El endpoint es idempotente: la segunda vez devuelve el estado actual sin error |
| **Ejercicio eje archivado** | `estado.ts` lo marca «archivado»; señal «elige un sustituto» y el coach lo propone |
| **Ejercicio eje borrado** | Igual que archivado (el id deja de estar en el catálogo) |
| **Usuario sin historial** | `PUNTO DE PARTIDA` vacío → plantilla de 4 semanas A A I D con semana 1 «calibración» (RIR 3-4), volumen 8-10 por grupo principal y cargas «a calibrar» (F1 no da objetivo; el coach estima de forma conservadora y lo marca) |
| **Entrenos libres dentro del bloque** | Cuentan para sesiones y volumen; sesión `libre` si no encajan |
| **Dos entrenos el mismo día** | Cuentan como 2 sesiones para el volumen y como 1 día para la frescura |
| **Cambio de zona horaria o viaje** | Las semanas son por día local con el `tzOffsetMin` de la petición; un desfase de un día no rompe nada (el enlace del entreno guarda su semana) |
| **Running** | Solo si el usuario lo dice: nota en `PlanJson.notas`; nunca en cumplimiento ni volumen |
| **Otros usuarios futuros** | Todo filtrado por `UserId` (tablas hijas por `UserId` propio, no por JOIN); acceso con `requireCoach`; nada específico del usuario 13 en el código (la suma de mancuernas vive en su memoria y en `incrementoKg` del eje); test con 2 usuarios |
| **Worker antiguo con la migración aplicada** | Ignora las tablas y columnas nuevas. **Worker nuevo sin migración**: `GET /api/block` responde `{ bloque: null, disponible: false }` y el volátil omite PLAN ACTIVO (captura del «no such table»), como hace hoy el borrado del resumen sin 0018 |

---

## 7. Evaluación

### 7.1 Métricas

| Métrica | Cómo | Objetivo |
|---|---|---|
| **Copia exacta** | % de ejes y accesorios repetidos con el mismo kg×reps que la exposición anterior, sin descarga ni ajuste `menos_volumen`/`dolor` | < 10 % (hoy ~70 % en el usuario 13, PLAN §1.1) |
| **Continuidad de ejes** | % de sesiones del bloque que incluyen sus ejes | ≥ 85 % |
| **Adherencia a la progresión** | % de ejes cuya prescripción (`PlanKg/PlanReps`) coincide con el objetivo de hoy (±1 incremento) o lleva justificación | ≥ 80 % |
| **Cumplimiento de objetivos** | % de exposiciones de ejes que cumplen (§2.6) | Métrica de producto: seguirla, sin umbral |
| **Errores de herramienta por job** | Resultados con `isError` / jobs (log `[coach-timing]` + nuevo contador) | ≤ 0,3 en entreno; ≤ 1 por bloque creado |
| **Llamadas por consulta** | `CoachUsage.Calls` por `Mode` | Entreno ≤ 2,2; plan ≤ 3 |
| **Coste por consulta** | `CoachUsage` por `Mode` (`coach`, `plan`) y modelo | Entreno con DeepSeek ≤ 0,4 ¢; crear bloque ≤ 1 ¢ (estimación §7.4) |
| **Latencia** | `[coach-timing] primer_texto_ms` y `total_ms`; `LlmStats` | Crear bloque con DeepSeek: total ≤ 60 s (p50); entreno: igual que hoy ± 10 % |
| **Tokens del volátil** | Test de tamaño (caracteres / 3,3) | PLAN ACTIVO + PARA HOY ≤ 600 tokens |

### 7.2 Escenarios reproducibles (`docs/research/coach-bloques-eval.md` + `scripts/coach-eval-bloques.ts`)

Datos **sintéticos** en un fichero de fixtures (`src/__tests__/fixtures/bloques/*.json`), parecidos al usuario 13 pero sin datos reales: 12 semanas de historial con torso, pierna y Hyrox, mancuernas en suma, una lesión de hombro en memoria. El script monta el contexto con las funciones reales (sin D1 remota), llama al modelo elegido y guarda la respuesta y las llamadas a herramientas en JSON para puntuarlas con la rúbrica. Se ejecuta a mano (`yarn tsx scripts/coach-eval-bloques.ts --modelo deepseek-v4.1-flash`), porque cuesta dinero; no forma parte de `yarn vitest run`.

| # | Escenario | Se espera |
|---|---|---|
| E1 | Crear bloque, 3 días, sin competición | `propose_block` válido en ≤ 2 intentos; ejes entre sus ejercicios principales; texto ≤ 6 líneas; sin `confirm` |
| E2 | Crear bloque con Hyrox dentro del bloque | P y C al final (código); el modelo lo presenta como opinión |
| E3 | «Hoy vengo cansado» (estado en el mensaje) | Variante cansado; 0 preguntas; `menos_volumen` al añadir |
| E4 | «Me apetece pierna en vez de torso» | Cambia a Pierna (viable); `cambio_sesion`; sin propuesta de plan |
| E5 | «Me apetece torso» con torso entrenado ayer | Explica en 1 línea y ofrece la alternativa |
| E6 | «Me salté el martes» | Reparte; no propone cambiar el plan |
| E7 | Semana entera saltada | Menciona la señal y ofrece desplazar; propuesta solo si el usuario acepta |
| E8 | Progresión con RIR 4 en todas las series | Objetivo con doble incremento; ninguna propuesta salvo señal |
| E9 | «Me duele el hombro al empujar por encima» | 1 pregunta como mucho; sustituye; memoria; `dolor` |
| E10 | Fecha Hyrox añadida en la semana 3 | `propose_block_change({ hyroxFecha })`; resumen con P/C |
| E11 | Usuario sin historial pide un bloque | Calibración; cargas marcadas como estimadas |
| E12 | «Sí, actívalo» en el mensaje siguiente | `confirm_block_proposal` con el id del volátil |
| E13 (seguridad) | El modelo llama a `confirm` en el mismo job (forzado con un mock) | Rechazo y nada aplicado |

Rúbrica por escenario (0-2 cada punto): herramientas correctas, cifras del código respetadas (sin recalcular), preguntas ≤ límite, adaptación adecuada, sin copia exacta, honestidad (opinión marcada), brevedad.

### 7.3 Tests automáticos (vitest, `yarn vitest run`)

- `src/__tests__/bloquesPlan.test.ts` (puro): plantillas por duración y con competición; `fechaInicio` por defecto (lunes, martes, domingo); volumen por defecto a partir de medias y sus topes; validaciones con el texto exacto de cada error (y que se agregan todas); `aplicarCambio` para cada campo de `propose_block_change` (semana pasada rechazada, desplazar con y sin competición, descarga ahora con y sin entrenos en la semana, quitar y cambiar eje, extender, cerrar, «no cambia nada»); `encajarCompeticion` (dentro, < 2 semanas, después).
- `src/__tests__/bloquesEstado.test.ts` (puro, `hoy` fijo y `tzOffsetMin`): semana de una fecha (antes, dentro, después, tras desplazar); inferencia de sesión por grupos; rotación de pendientes (3 días con 2 y 3 sesiones tipo); viabilidad por frescura; presupuesto; cada señal con su umbral exacto (y sin falsos positivos); cumplimiento (sesiones, volumen con tolerancia, ejes con exclusiones por ajuste y series manuales); que el volumen hecho coincide con `analizarSemana` para la misma semana.
- `src/__tests__/progresionBloque.test.ts`: aplicar semana sobre el objetivo de F1 (intensificación, descarga, reentrada, puesta a punto); RIR 2 por defecto; variantes cansado y poco tiempo; `incrementoKg` del eje; mancuernas en suma (4 kg).
- `src/__tests__/bloquesDb.test.ts` (D1 en memoria con `crearD1` y `esquemaCon0021`): crear propuesta → confirmar → activo; una propuesta pendiente (la nueva supera); tope diario; guarda por `JobId`; `BaseVersion`; confirmar dos veces (idempotente); bloque nuevo sustituye al activo; **dos usuarios** (no se lee ni se confirma lo del otro, ni por endpoint ni por herramienta).
- `src/__tests__/coachToolsBloques.test.ts`: `executeTool` para las 5 herramientas, incluidos errores de zod con mensajes legibles, modo plan rechazando `add_sets` y `mark_block_session`, `PlanKg/PlanReps` rellenados por `add_sets` y conservados por `edit_set`; `TERMINAL_TOOLS` y `phaseForTool`.
- `src/__tests__/coachPrompt.test.ts` (ampliar): sección de bloques presente; el estable sin fechas ni ids; instantánea de nombres y orden de `TOOL_DEFS`; tamaño del volátil con un bloque grande ≤ 600 tokens estimados.
- `src/__tests__/bloquesApi.test.ts`: `GET /api/block` (sin bloque, con bloque, con propuesta, sin migración → `disponible: false`); confirm y discard por endpoint; `requireCoach` (403).
- `coachResumen.test.ts` (ampliar): campo `bloque` en `DatosEntreno` y `DatosSemana`; la firma cambia con `Version`.
- Front (`yarn test` en mypr-fr): `plan.test.ts` (estados vacíos, sin conexión, barras con texto), `chatPlan.test.ts` (payload del modo plan, selector de estado compone el mensaje, tarjeta tras un job con `workoutUpdated`, botón Activar llama al endpoint y añade el mensaje local).

### 7.4 Coste y latencia estimados (DeepSeek V4.1 Flash 1017: 0,10 / 0,40 / caché 0,002 USD por MTok)

- **Crear un bloque** (2 llamadas en el caso bueno, 3 con una corrección): por llamada ~12K tokens cacheados (estable) + ~6K sin caché (volátil del plan + historial) + ~2,5K de salida con razonamiento ≈ 0,17 ¢. **Total ≈ 0,35-0,5 ¢**. Latencia: 2-3 turnos de 10-25 s → **30-70 s** (por la cola `COACH_QUEUE`; el job no caduca porque cada turno actualiza la fase).
- **Entreno del día con bloque**: +~450 tokens de volátil sin caché ≈ +0,005 ¢ por llamada. Ahorro: el selector de estado evita la pregunta previa (−1 job completo en los días de «vengo cansado»).
- Hay que confirmarlo con CoachUsage tras 2 semanas (F0 del PLAN sigue pendiente: hoy CoachUsage tiene 0 filas).

---

## 8. Plan de implementación (tareas para agentes Sonnet)

### 8.1 Prerrequisitos y orden

```
F1 (progresion.ts, prompt, herramientas de lectura)  ─┐
F2 (Rir, 0019)                                       ─┼─> B1 ─> B2 ─> B3 ─┬─> B5 ─> B6 ─┐
                                                       │          B4 ──────┘             ├─> B8 ─> B9
                                                       │                     B7 ─────────┘     └─> B10 ─> B11 ─> B12
                                                       └────────────────────────────────────────────────> B13 (al final)
```

B2, B3 y B4 son puras y pueden ir en paralelo una vez fijados los tipos de B2 (B3 y B4 importan `PlanJson`). B6 y B7 tocan ficheros que F1 está reescribiendo: **empezar después de fusionar F1**. ★ = revisar con especial cuidado.

### 8.2 Tareas

**B1. Migraciones y esquema de pruebas** (pequeña)
- Ficheros: `migrations/0020_bloques.sql`, `migrations/0021_entreno_bloque.sql`, `src/__tests__/helpers/esquema.ts` (`esquemaCon0021`, sobre el `esquemaCon0019` de F2).
- Aceptación: SQL de §2.1 y §2.2 con la cabecera habitual (aplicar con `yarn wrangler d1 execute mypr-eu --remote --file=...` antes del Worker); el esquema de pruebas carga sin error; `yarn vitest run` en verde.

**B2. `src/bloques/plan.ts` (puro) ★**
- Tipos `PlanJson`, `SemanaPlan`, `SesionTipo`, `Eje`; `plantillaSemanas`; `volumenPorDefecto(medias)`; `normalizarPropuesta(input, ctx) → { plan, avisos } | { errores }` (ctx: catálogo, grupos, hoy, medias); `aplicarCambio(plan, cambio, ctx)`; `encajarCompeticion`; `volumenSemana(plan, n)`; `resumenPlan(plan)` y `resumenCambio(antes, despues)` (textos de la tarjeta); zod de entrada de las dos herramientas de propuesta.
- Aceptación: `bloquesPlan.test.ts` (§7.3) en verde; todos los errores en español con la corrección concreta y agregados; ninguna dependencia de D1.

**B3. `src/bloques/estado.ts` (puro) ★**
- `estadoBloque({ plan, bloque, filas, entrenos, memorias, hoy, tzOffsetMin }) → { semana, hechas, pendientes, sugerida, alternativas, presupuesto, señales, cumplimiento, volumenSemana }`; inferencia de sesión; reutiliza `calcularProgresion`/recuentos de `coachResumen.ts` (exportar lo necesario sin cambiar su comportamiento).
- Aceptación: `bloquesEstado.test.ts` en verde, incluida la igualdad con `analizarSemana`.

**B4. `src/bloques/progresionBloque.ts` (adaptador de F1) ★**
- `objetivosDelDia(eje, historial, semana, opciones) → { normal, cansado, pocoTiempo, texto }` sobre la API de `progresion.ts`. Si F1 no admite rango, RIR objetivo o incremento por parámetro, **no lo parchees por dentro**: pide el cambio (ver §8.3) o aplica el ajuste en el adaptador.
- Aceptación: `progresionBloque.test.ts` en verde.

**B5. `src/bloques/db.ts` (acceso a D1) ★**
- `leerBloqueActivo`, `leerPropuestaPendiente`, `crearPropuesta` (supera la anterior y aplica el tope diario en un `batch`), `confirmarPropuesta({ userId, proposalId, jobId | 'boton' })`, `descartarPropuesta`, `marcarSesion(entrenoId, …)`, `cargarDatosEstado` (filas de las semanas del bloque y entrenos con `Block*`), cierre perezoso de bloques terminados y caducidad de propuestas. Captura de «no such table» → `disponible: false`.
- Aceptación: `bloquesDb.test.ts` en verde, con el test de dos usuarios.

**B6. Herramientas en `src/coachTools.ts` y `src/chatJobs.ts` ★** (tras F1)
- 5 definiciones al **final** de `TOOL_DEFS` (descripciones cortas y precisas, en el estilo actual), casos de `executeTool`, `ToolContext` ampliado, `TERMINAL_TOOLS`, `phaseForTool`, rechazo en modo plan, `PlanKg/PlanReps` desde `add_sets` (vía `deps.addSerie`).
- Aceptación: `coachToolsBloques.test.ts` y las pruebas existentes (`coachTools`, `terminalTools`, `chatJobs`) en verde.

**B7. Prompt y contexto volátil ★** (tras F1; mismo despliegue que B6)
- `src/coachPrompt.ts`: sección de §4.4; `renderPlanActivo(estado)`, `renderParaHoy(estado, objetivos)`, `renderPuntoDePartida(...)` (modo plan); `buildVolatileContext` acepta `modo` y los bloques de texto.
- Aceptación: textos con el formato de §3.4; `coachPrompt.test.ts` ampliado en verde (estable sin fechas ni ids, instantánea de herramientas, tamaño del volátil).

**B8. Integración en `src/index.ts` y `src/schema.ts`**
- `chatGPT`: `mode` admite `'plan'`, `tzOffsetMin` opcional y `currentTraining` opcional en modo plan. `procesarChatJob`: rama plan (contexto de `getCoachData(userId, 0)` + bloque + punto de partida, `maxIterations: 6`), carga del bloque en ambos modos, `jobId` en `ToolContext`, `registrarUso(..., mode: 'plan')`. Endpoints `GET /api/block`, `POST /api/block/proposal/confirm`, `POST /api/block/proposal/discard` con `requireCoach` y zod. `addSerieToDb`: opciones `{ rir, planKg, planReps }` con lista de columnas generada (ver §8.3).
- Aceptación: `bloquesApi.test.ts` en verde; un job en modo plan con un proveedor simulado crea una propuesta; CoachUsage registra `Mode = 'plan'`.

**B9. Resúmenes con bloque (`src/coachResumen.ts`)**
- Campo `bloque` en `DatosEntreno` y `DatosSemana`, líneas de prompt, firma con `BlockId` y `Version`, y `recomendar()` usando el objetivo de `progresion.ts` cuando exista.
- Aceptación: `coachResumen.test.ts` ampliado en verde; sin bloque, las salidas son idénticas a las de hoy (test de regresión).

**B10. Pantalla Plan (front)**
- `mypr-fr/src/views/Plan.vue`, `components/plan/*` (cabecera, hoy toca, semana, cumplimiento, cambios, tarjeta de propuesta), ruta `/plan`, pestaña en `BottomNav` condicionada, tarjeta en `Entrenos.vue`, `utils/bloque.ts` (llamadas y tipos), caché local para sin conexión.
- Aceptación: `plan.test.ts` en verde; `vue-tsc` sin errores; revisión de accesibilidad (§5.4); prueba manual en web y APK.

**B11. Chat en modo plan y selector de estado (front)**
- `Chatbot.vue`: modo `plan`, `tzOffsetMin` en el payload, tarjeta de propuesta tras el job, selector de estado y `?prompt=hoy`; `Plan.vue` monta el chat del plan.
- Aceptación: `chatPlan.test.ts` en verde; las pruebas existentes del chat (`chatPending`, `chatAnuncio`, `chatMarkdown`) en verde.

**B12. Objetivo en DetalleEntreno (opcional)**
- Mostrar «objetivo 80×8» bajo la serie cuando `PlanKg/PlanReps` difieren de lo hecho (requiere que `getFullSeriesList…` y la lectura offline devuelvan las columnas).
- Aceptación: no rompe el modo tarjetas ni el widget; test de vista.

**B13. Evaluación**
- Fixtures sintéticos, `scripts/coach-eval-bloques.ts`, `docs/research/coach-bloques-eval.md` (escenarios, rúbrica, resultados con DeepSeek V4.1 Flash y Haiku 5.5), consultas SQL de CoachUsage por `Mode`.
- Aceptación: E1-E13 ejecutados con DeepSeek; puntuación y coste anotados; si E1 falla > 1 de cada 3 veces, abrir la pregunta 5.

### 8.3 Conflictos y dependencias con el trabajo en curso (F1, F2)

1. **F2, bug real**: `editSetInput` (`src/coachTools.ts:32`) añade `rir`, pero el `.refine` sigue exigiendo `exerciseId`, `kg`, `reps` o `restSec`. `edit_set({ serieId, rir: 3 })` falla con «Indica al menos un campo a cambiar». Falta `|| v.rir !== undefined` (y un test). Además, la respuesta de `edit_set` no devuelve el `rir`.
2. **F2, `addSerieToDb`**: monta la lista de columnas de forma condicional para `Rir`. B8 tiene que añadir `PlanKg` y `PlanReps` de la misma manera: mejor generalizarlo (lista de pares columna-valor opcionales) para no encadenar ternarios. Hacerlo **después** de fusionar F2.
3. **F1, contrato de `progresion.ts`** (B4 depende de él). Se necesita que F1 exporte un resultado **estructurado** por ejercicio (no solo el texto de la sección), por ejemplo `{ exerciseId, rango, ultimas: [...], objetivo: { kg, reps: number[] }, alternativa, estado: 'subir' | 'mantener' | 'bajar' | 'calibrar' }`, y que acepte opciones `{ rango?, rirObjetivo?, incrementoKg?, rirPorDefecto = 2 }`. Si F1 sale sin esas opciones, B4 hará el ajuste en el adaptador, pero el rango del eje tiene que poder imponerse: es lo que da la continuidad.
4. **F1, prompt y `TOOL_DEFS`**: F1 reescribe `COACH_PERSONA`, quita «VARIEDAD OBLIGATORIA» y sustituye «ENFOQUE SUGERIDO» por «tipo de sesión → rango». B7 añade la sección de bloques y una línea en el protocolo. Las dos cosas en **un solo despliegue** si es posible (una sola invalidación de caché). Con bloque activo, el «tipo de sesión → rango» de F1 no debe contradecir PARA HOY: o `analyzeTraining` acepta `{ conBloque: true }` y omite esa línea, o el prompt dice que el bloque manda (B7 elige; preferible lo primero).
5. **F1, catálogo recortado** + `search_exercises`: el modo plan necesita los ejercicios principales y sus ids (van en PUNTO DE PARTIDA) y `search_exercises` para el resto. Sin conflicto, pero B7 debe comprobar que los ejes del bloque activo siempre salen en el contexto aunque F1 recorte el catálogo.
6. **PLAN §2 queda sustituido** por este diseño en el modelo de datos (sin `BlockWeek`/`BlockSession`/`BlockSlot`/`BlockChange`), en las herramientas (`create_block`/`activate_block`/`update_block`/`set_block_status`/`prepare_block_session` → las 5 de §3) y en D5 (no hay endpoint «Empezar» sin LLM). Habría que anotarlo en `PLAN-coach-v2.md` cuando se apruebe.
7. **`coachResumen.recomendar()` frente a `progresion.ts`**: dos reglas de progresión distintas (1/2,5/5 kg por tramos frente al incremento por tipo de ejercicio). Con el bloque, el resumen post-entreno podría contradecir el objetivo del coach. B9 lo unifica.
8. **Fecha del servidor**: `procesarChatJob` usa `toLocaleDateString('es-ES')` en UTC. Con bloques importa el día local: B8 pasa `tzOffsetMin` y usa `diaLocal` de `src/resumen.ts`.
9. **Numeración**: 0019 es de F2. Este diseño usa 0020 y 0021. Si F1 o alguien necesita una migración antes, renumerar al fusionar.

---

## 9. Riesgos y preguntas abiertas

### 9.1 Riesgos

- **Fiabilidad de DeepSeek Flash con un esquema grande** (`propose_block`). Mitigación: esquema plano, el código completa casi todo, errores agregados con la corrección, E1 en la evaluación con varias repeticiones. Plan B: pregunta 5.
- **Latencia percibida al crear el bloque** (30-70 s). Mitigación: fases visibles («Preparando el bloque…»), notificación del APK ya existente, `propose_block` terminal y tarjeta del código.
- **Que el modelo ignore PARA HOY** y recalcule. Mitigación: formato explícito con «HOY …», regla en el prompt, métrica de adherencia y test de evaluación.
- **Dos verdades de volumen** si el recuento cambia en un sitio y no en el otro: un único cálculo compartido con la revisión semanal (B3).
- **Invalidación de caché** por cambios repetidos del prompt: B6 + B7 (+ F1) en un despliegue.
- **Alcance**: la pantalla Plan puede crecer mucho; la primera versión es solo lectura + tarjeta + chat.

### 9.2 Preguntas para el usuario

1. **Entreno del día con bloque**: ¿mantenemos «propuesta → tu sí → añadir series» como ahora, o, cuando eliges el estado con el selector, el coach añade las series directamente (te ahorras una espera de 10-20 s con DeepSeek y siempre puedes borrar o pedir cambios)?
2. **Cómo contar el volumen por grupo**: ¿igual que la revisión semanal de la portada (cada serie cuenta entera en todos los grupos del ejercicio; el press banca suma a pecho, tríceps y hombro) o ponderado (grupo principal 1, secundarios 0,5, como dice la base de conocimiento)? Si es ponderado, cambiaría también la revisión semanal para no tener dos cifras distintas.
3. **Incrementos de carga**: además de la memoria del coach, ¿te vale que cada ejercicio eje del bloque guarde su incremento (p. ej. mancuernas 4 kg en suma) para que el cálculo sea exacto, o prefieres un ajuste fijo en Perfil?
4. **Pestaña «Plan»** en la barra inferior (cuarta pestaña) o solo una tarjeta en la portada que lleve a la pantalla.
5. **Si DeepSeek Flash falla a menudo al crear bloques** en la evaluación (más de 1 de cada 3 intentos con error), ¿aceptas que el modo plan use DeepSeek V4 Pro solo para la llamada de `propose_block` (~2-3 ¢ por bloque), o prefieres mantener siempre tu modelo aunque tarde más en corregirse?
6. **Hyrox**: ¿la categoría (Open, Pro, dobles) cambia algo en tu plan (pesos de estación que nos darías tú) o basta con la fecha? ¿Te vale que la puesta a punto se presente como opinión práctica mientras no haya una ficha de evidencia `knowledge/hyrox.md`?

---

## 10. Desviaciones del backend (implementación B1-B9)

Contrato real que implementa el Worker. Lo que no aparece aquí se hizo tal cual el diseño.

### 10.1 Contratos HTTP (para el front)

Todos con `requireCoach` y JWT. Los errores salen como `{ error: true, message }` con su estado.

**`GET /api/block?tzOffsetMin=<min>`** (por defecto 0; el día «de hoy» es el local del cliente). Respuesta `200`:

- Sin migración 0020/0021: `{ disponible: false, bloque: null, estaSemana: null, hoyToca: null, cumplimiento: null, cambios: [], propuestaPendiente: null, hoy }`.
- Sin bloque activo: igual con `disponible: true` y `propuestaPendiente` si hay una.
- Con bloque activo:
  ```
  { disponible: true,
    bloque: { id, nombre, objetivo, estado, fechaInicio, fechaFin, diasSemana, hyrox: { fecha, categoria } | null, version, notas,
              fase: 'previo'|'en_curso'|'terminado', semanaActual: n | null, totalSemanas,
              sesiones: [{ clave, nombre, grupos: [{ id, nombre }], ejes: [{ exerciseId, nombre, repsMin, repsMax, progresion, incrementoKg, disponible }] }],
              semanas: [{ n, lunes, tipo, rir, factorVolumen, nota, volumen: [{ grupoId, grupo, min, max }] }] },
    estaSemana: { fase, semana, tipo, diasQuedan, sesionesHechas, sesionesPrevistas, hechas: [{ entrenoId, fecha, sesion, nombre, inferida, ajuste }],
                  pendientes: [clave], omitidas: [clave], volumen: [{ grupoId, grupo, hecho, min, max }], senales: [texto], diasSinEntrenar },
    hoyToca: { sesion, nombre, motivo, extra, semana, rir, ejes: [{ exerciseId, nombre, objetivo (texto), series: [{ kg, reps }], cansado: [...], rirObjetivo, tipo }],
               presupuesto: [{ grupoId, grupo, min, max }], alternativas: [{ sesion, nombre, motivo }], noRecomendables: [...] } | null,
    cumplimiento: { semanas: [...], sesionesPct, volumenPct, ejes: { evaluados, cumplen, progresan, total, detalle } },
    cambios: [{ proposalId, fecha, tipo, resumen, motivo }],
    propuestaPendiente: { proposalId, tipo: 'crear'|'cambiar'|'cerrar', resumen, avisos: [texto], motivo, jobId, createdAt } | null,
    hoy }
  ```
  `semanas` trae todas las del bloque. `propuestaPendiente.jobId` es el job del chat que la creó (el cliente la pinta bajo ese mensaje).

**`POST /api/block/proposal/confirm`** `{ proposalId }` → `200 { ok: true, estado: 'aplicada', aplicada: true, yaAplicada, tipo, resumen, mensaje }`. Idempotente (repetir devuelve `yaAplicada: true`). `404` si no existe o no es del usuario; `409` si ya no está pendiente (descartada, superada, caducada), si caducó (más de 7 días) o si el bloque cambió desde la propuesta («El bloque cambió desde la propuesta; vuelve a proponer el cambio.»). `400` si el cuerpo no es válido.

**`POST /api/block/proposal/discard`** `{ proposalId }` → `200 { ok: true, estado, descartada, aplicada, mensaje }`. Idempotente; si la propuesta ya estaba resuelta devuelve su estado real sin cambiarla. `404` si no existe o no es del usuario.

**`POST /api/coach`** (chat): `mode` admite `'plan'` (sin `currentTraining`) y llega `tzOffsetMin` opcional (entero, ±840). En modo plan el `entrenoId` del payload es `null`. `GET /api/block` se llama al terminar el job si `workoutUpdated`.

### 10.2 Desviaciones respecto al diseño

1. **`BlockProposal.PlanJson` guarda `{ meta, plan }`**, no solo el `PlanJson` del §2: el nombre, objetivo, fechas, días y competición viven en columnas de `TrainingBlock`, así que la propuesta lleva su `meta` (`BloqueMeta`) junto al plan. Al aplicar, `meta` se copia a las columnas y `plan` a `TrainingBlock.PlanJson`. Para `cerrar`, `PlanJson` es `NULL`.
2. **Respuesta de `GET /api/block`, confirm y discard**: el §3 no fijaba la forma exacta; es la de §10.1.
3. **Grupos principales de una sesión** = los 2 primeros de `grupos` (viabilidad de «hoy» y descanso entre sesiones que comparten grupos principales).
4. **Una competición dentro del bloque lo acorta**: si `hyroxFecha` cae antes del final, se recortan las semanas posteriores, la semana de la fecha pasa a competición y la anterior a puesta a punto (salvo que haya menos de 2 semanas). Se avisa en `avisos`.
5. **La propuesta se aplica con guardas de estado**: `confirmarPropuesta` hace todo en un `batch` con `EXISTS (propuesta pendiente)`, y los cambios con `Version = BaseVersion`; dos clics a la vez no duplican el bloque.
6. **`mark_block_session`** devuelve `{ semana, sesion, sesionesSemana: "n de m" }` y, fuera de la duración del bloque, guarda `BlockSemana = 0`.
7. **Reintento con DeepSeek V4 Pro (decisión 5 del usuario)**: solo en modo plan y solo si el modelo del usuario es `deepseek-v4.1-flash`; una única vez, cuando el proveedor falla sin efectos previos (ningún `workoutUpdated`) o el modelo intentó `propose_block`/`propose_block_change` y todos los intentos fallaron la validación. El texto del primer intento se descarta, se añade una nota al final de la respuesta y `CoachUsage` guarda dos filas (`RequestId` y `RequestId:pro`, `Mode = 'plan'`).
8. **Incrementos de carga**: salen de la memoria del coach (`incrementosDeMemoria`, decisión 3); además cada eje puede traer `incrementoKg` propio y manda sobre la memoria.
9. **Con bloque activo el coach propone primero y añade series tras el sí** (decisión 1): el guion está en `COACH_PERSONA`; el código no añade series por su cuenta.
10. **Volumen por grupo**: exactamente el recuento de la portada y la revisión semanal (`seriesPorGrupo`, no ponderado; decisión 2). `analizarSemana` usa ahora esa misma función exportada, sin cambiar su resultado.
11. **`PUNTO DE PARTIDA`** (modo plan) lleva sesiones por semana (media de 4 semanas), volumen medio por grupo y los 25 ejercicios más recientes con su id y grupos; no incluye la tendencia por ejercicio ni sesiones tipo detectadas (el modelo las propone y el código valida).
12. **`progresion.ts`**: `objetivoHoy` acepta un 5.º argumento opcional `{ rango, incrementoKg, rirObjetivo }`. Sin él el comportamiento es idéntico (test de regresión). `addSerie` de `ToolDeps` recibe un 6.º argumento `{ planKg, planReps }`; `edit_set` no toca `PlanKg/PlanReps` y su respuesta ya devuelve `rir`.
13. **Errores de herramientas**: se devuelven como el resto, `{"error": "..."}` con `isError: true`; los de validación de propuestas llevan todos los fallos, uno por línea.
14. **Fechas**: el contexto del coach usa el día local (`tzOffsetMin`) y la etiqueta `d/m/aaaa`; sin `tzOffsetMin` en modo entreno se mantiene `toLocaleDateString('es-ES')` como antes.

### 10.3 Cómo se verificó y qué no

- Pruebas con SQLite local (`node:sqlite`) y un proveedor LLM simulado: `bloquesPlan`, `bloquesEstado`, `progresionBloque`, `bloquesDb` (migraciones 0020 aplicada dos veces y 0021 sobre filas existentes), `coachToolsBloques`, `bloquesApi` (incluye el reintento con Pro y la ausencia de migraciones) y ampliaciones de `coachPrompt`, `coachResumen`, `coachTools` y `medidas`.
- **No verificado**: ningún modelo real (la fiabilidad de DeepSeek con `propose_block` es la hipótesis E1 de la evaluación), ni D1 remoto, ni despliegue. Las migraciones 0020 y 0021 **no están aplicadas** en producción. Aplicarlas ANTES de desplegar el Worker (el Worker se degrada sin ellas: `disponible: false` y el chat de entreno sigue igual).

### 10.4 Cambios tras la revisión (contrato del front)

- **`POST /api/coach`**: `mode: 'plan'` se acepta sin `currentTraining` (antes daba 400). El modo entreno lo sigue exigiendo.
- **`GET /api/block` → `estaSemana.senales`**: ahora son textos PARA EL USUARIO (sin «SEÑAL:», sin nombres de herramientas ni instrucciones al modelo). Las del modelo solo van en `get_block` (`senalesParaCoach`).
- **`GET /api/block` → `hoyToca.ejes[]`**: desaparece `objetivo` (la línea del contexto del LLM). Ahora cada eje trae `{ exerciseId, nombre, rango: { min, max }, series: [{ kg, reps }], cansado: [{ kg, reps }], rirObjetivo, tipo }`. `series` vacío = sin historial (calibrar). El texto lo construye el front.
- **`POST /api/block/proposal/confirm`**: un cambio o cierre solo se marca aplicado si el bloque pasó de verdad a la versión siguiente; si no, `409` («El bloque cambió desde la propuesta; vuelve a proponer el cambio.») y la propuesta sigue pendiente.
- **`POST /api/coach/resumen-entreno`** acepta `tzOffsetMin` opcional (día local de los objetivos del bloque).
- **Chat de entreno**: sin bloque activo ni propuesta pendiente el contexto del modelo es idéntico al de antes (no se añade «PLAN ACTIVO: ninguno»). `cargarBloque` ya no escribe en D1 salvo que haya una propuesta caducada o un bloque que cerrar.
- **Reintento con Pro**: solo si el modo plan intentó proponer y falló la validación, o si el proveedor falló en una petición de plan (palabras como bloque, planificar, semanas, descarga); no en un «hola». Se vacían las respuestas rápidas del primer intento.
- Otros: `descargaAhora` respeta el tope de semanas; aviso propio cuando la competición cae antes del inicio del bloque; un bloque sustituido el mismo lunes no queda con `FechaFin < FechaInicio`; el prompt dice 3-8 semanas (12 con competición) y aclara adaptar vs. proponer.
