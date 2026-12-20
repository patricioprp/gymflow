# J6 — Registro del esfuerzo (RPE) por bloque

**Nivel:** Junior

> **Revisión posterior.** La primera versión de J6 guardaba **un RPE por serie** (una fila por serie,
> con `set_number`, reps y peso). Se cambió a **un RPE por ítem de la planilla**. El motivo y lo que
> implica está en [Por qué un RPE por bloque y no por serie](#por-qué-un-rpe-por-bloque-y-no-por-serie).
> El nombre del archivo quedó igual para no romper enlaces.

## Qué se construyó y por qué

Hasta J5 la planilla decía lo que el alumno **tenía que** hacer. En J6 el alumno registra cuánto le
**costó** hacerlo: el **RPE** real (qué tan pesado lo sintió, de 1 a 10) de cada ítem de la planilla.
Comparar el RPE real con el RPE objetivo es la materia prima de J7, donde las planillas se van a
ajustar solas: si a alguien todo le resulta fácil, hay que subirle la carga.

- **Modelo `ExerciseLog`** (tabla `exercise_logs`): un registro por ítem (`sheet_item_id` único), con
  `rpe`, `notes` y `logged_at`. Colgado de `SheetItem` con borrado en cascada.
- **Un ítem es un bloque: ejercicio + peso.** Si el mismo ejercicio se hace dos veces el mismo día con
  pesos distintos (5 × 5 pesado y después 3 × 8 más liviano), son **dos ítems** del mismo ejercicio, y
  el campo `order` indica cuál se levanta primero. Cada bloque tiene su propio RPE.
- **Migraciones**:
  - `create_exercise_logs` (generada por Prisma) y `add_rpe_check_constraints` (escrita a mano:
    `CHECK (rpe BETWEEN 1 AND 10)` y `CHECK (target_rpe BETWEEN 1 AND 10)`).
  - `one_log_per_sheet_item`: pasa de un registro por serie a uno por ítem. Prisma generó los
    `DROP COLUMN` y el índice único; los pasos que **convierten los datos** existentes están escritos a
    mano.
- **`src/routes/logs.js`**:
  - `POST /sheet-items/:id/logs` (STUDENT dueño), body `{ rpe, notes? }`: registra el RPE del bloque.
    Solo si la planilla está `APPROVED` y su fecha no es futura (409 si no). **409** también si ese
    ítem ya tenía su RPE.
  - `GET /students/:id/logs?exerciseId=&from=&to=`: historial con filtros opcionales (alumno dueño,
    su profesor o admin). Cada registro trae lo planificado del ítem (orden, series, reps, peso).
  - `GET /students/:id/rpe-summary`: por ejercicio, cantidad de sesiones, de registros y RPE promedio.
    Escrito **a propósito** con el patrón N+1 (ver más abajo).
- **Seed**: 506 registros de RPE para las planillas aprobadas del historial, con un RPE distinto por
  alumno. Sentadilla (fuerza) y press de banca (hipertrofia) se repiten el mismo día con un segundo
  bloque más liviano. La última planilla de cada alumno queda **sin registrar**, para poder probar el
  `POST`.
- **`requests.http`** con la sección "RPE por ítem".

### Qué perfil de RPE tiene cada alumno en el seed

| Alumno | RPE real vs. objetivo | Promedio real / objetivo |
|--------|-----------------------|--------------------------|
| `student2` (Lucas) | **2 puntos por debajo**: todo le resulta fácil | 5.95 / 7.95 |
| `student3` (Valentina) | **1 punto por encima**: le cuesta (y anota que no llegó a todas las reps) | 7.80 / 6.80 |
| El resto | Cerca del objetivo (±1 entre sesiones, promedio igual) | ≈ igual |

## Por qué un RPE por bloque y no por serie

La primera versión pedía un RPE **por cada serie**. Una planilla de 6 ejercicios con 4 series son 24
puntuaciones por entrenamiento, y eso trae dos problemas:

- **Fricción.** El alumno se cansa de cargar y deja de hacerlo, o pone el mismo número en todas. En los
  dos casos el dato termina siendo peor que uno solo bien pensado.
- **Precisión que nadie usa.** Que la última serie cueste más que la primera es esperable, por el
  desgaste. Las reglas de J7 trabajan con el promedio de cada sesión, así que el detalle serie por serie
  no cambia ninguna decisión.

¿Y por qué no "un RPE de la serie más pesada"? Porque casi siempre es la última, por la fatiga. Ese
número sale sistemáticamente más alto que el esfuerzo del ejercicio en conjunto, y con reglas como
"1 punto por encima del objetivo → bajar el peso" le bajaría la carga a alumnos que entrenan bien.

El único caso en que el detalle **sí** importa es cuando el mismo ejercicio se hace el mismo día con
**dos pesos distintos**: el RPE del bloque pesado y el del liviano dicen cosas distintas. Ese caso se
resuelve sin volver a la fila por serie: **cada peso es un ítem**, con su propio RPE, y `order` dice en
qué orden se levantan.

```
order 1  Sentadilla con barra  5 × 5  142,5 kg  objetivo 8  → RPE 8
order 2  Sentadilla con barra  3 × 8  115   kg  objetivo 7  → RPE 7
```

Lo que se pierde: las reps y el peso **reales** de cada serie. Si el alumno hizo menos de lo
planificado, hoy solo queda escrito en `notes` (TD-41).

## Conceptos desde cero

### RPE
*Rating of Perceived Exertion*: el alumno puntúa de 1 a 10 cuánto le costó. Un 10 es "no podía hacer
ni una repetición más"; un 8, "me quedaban dos". El profesor pone un **RPE objetivo** en cada ítem
(`targetRpe`) y el alumno registra el **RPE real** del bloque completo (`rpe`). Si el real queda
siempre por debajo, la carga es poca; si queda por encima, es mucha.

### Planificado vs. realizado
`SheetItem` es el plan ("4 × 8 con 70 kg a RPE 8"); `ExerciseLog` es lo que el alumno sintió al
hacerlo. Se guardan separados porque son cosas distintas y queremos comparar una contra la otra. Si
pisáramos el plan con lo realizado, perderíamos contra qué comparar.

### Relación 1 a 1 con un índice único
Con `sheetItemId String @unique`, Prisma entiende que cada ítem tiene **como mucho un** registro: en
`SheetItem` el lado de la relación pasa de `logs ExerciseLog[]` a `log ExerciseLog?`. En la base
queda un índice único:

```sql
CREATE UNIQUE INDEX "exercise_logs_sheet_item_id_key" ON "exercise_logs"("sheet_item_id");
```

Esto resuelve el "doble click": si la app manda dos veces el mismo registro, aunque sea al mismo
tiempo, Postgres acepta el primero y rechaza el segundo. La ruta **no** pregunta antes si ya existe,
porque entre la pregunta y el `INSERT` podría colarse el otro request. Deja que el índice decida y
traduce el error P2002 a un 409, el mismo criterio que con las planillas en J5.

El índice único también sirve para buscar por `sheet_item_id`, así que se borró el `@@index` normal
que había antes: tener los dos sería mantener dos índices iguales en cada escritura.

### Migraciones que cambian datos
Prisma compara el schema nuevo con el anterior y genera el SQL de **estructura**: borrar columnas,
crear el índice único. No sabe qué hacer con los **datos** que ya existen. En una base con una fila
por serie, el `CREATE UNIQUE INDEX` fallaría porque hay muchas filas con el mismo `sheet_item_id`.

Por eso la migración tiene dos pasos escritos a mano **antes** del SQL de Prisma: primero cada fila
toma el RPE promedio de su ítem, y después se borran las sobrantes. Se probó contra la base de
desarrollo con los datos de la versión anterior: 1765 filas de 506 ítems quedaron en 506 filas, una
por ítem.

> Prisma avisa antes de aplicarla ("You are about to drop the column `reps`... which still contains
> 1765 non-null values"). Ese aviso es para leerlo: es la señal de que hace falta un paso de datos.

### CHECK constraint
Una regla que Postgres evalúa en cada `INSERT` y `UPDATE`: si la expresión da falso, rechaza la fila.

```sql
ALTER TABLE "exercise_logs" ADD CONSTRAINT "exercise_logs_rpe_check" CHECK ("rpe" BETWEEN 1 AND 10);
```

Prisma no tiene sintaxis para declarar CHECKs en `schema.prisma`, así que no los genera. La forma de
agregarlos es crear una migración vacía con `prisma migrate dev --create-only`, escribir el SQL a mano y
aplicarla con `prisma migrate dev`. Prisma no los "ve" en el schema, pero tampoco los borra: viven en
el historial de migraciones, y en cualquier base nueva se crean al aplicarlas. (Por eso sobrevivió a la
migración `one_log_per_sheet_item`, que tocó la misma tabla.)

### ¿Por qué validar en la API **y** en la base?
Hacen trabajos distintos:

- **La API** valida para **el cliente**: devuelve un 400 con un mensaje claro ("rpe must be an integer
  between 1 and 10") antes de tocar la base. Además valida cosas que un CHECK no puede expresar bien o
  que dependen de otros datos: que la planilla sea tuya, que esté aprobada, que la fecha no sea futura,
  que `rpe` sea un número y no el string `"8"`.
- **La base** valida para **los datos**: es la última barrera y no se puede saltear. El seed, un script
  de migración de datos, una ruta futura que alguien escriba sin validar, o un `UPDATE` hecho a mano en
  `psql` no pasan por la ruta. El CHECK y el índice único sí los frenan a todos.

Si solo validamos en la API, cualquier camino que no pase por ella puede meter un RPE 11 y romper los
promedios de J7 sin que nadie se entere. Si solo validamos en la base, el cliente recibe un 500 con un
error críptico de Postgres. Las dos capas se complementan: **la API da buena experiencia, la base da
garantía**.

### El problema N+1
Pasa cuando, para armar una lista, hacés **1** consulta para traer los elementos y después **N**
consultas más, una por cada elemento. Con 3 elementos no se nota; con 200 son 201 viajes a la base, y
cada viaje cuesta latencia de red aunque la consulta sea rapidísima.

```
1 query:  ¿qué ejercicios registró el alumno?          → 17 ejercicios
N queries: para cada ejercicio, traeme sus registros    → 17 queries (en realidad 34, ver abajo)
```

Lo correcto sería **una** consulta con `GROUP BY` que le pide a Postgres que agrupe y promedie. Lo
dejamos mal a propósito para medirlo, y se corrige más adelante (TD-36).

### `for` con `await` secuencial
`await` dentro de un `for` hace que cada vuelta espere a la anterior: la query 2 recién sale cuando
volvió la 1. Si las consultas son independientes, se podrían lanzar todas juntas con
`Promise.all(exercises.map(...))` y el tiempo total sería el de la más lenta, no la suma. (Ojo: eso
**no** arregla el N+1, solo lo hace menos lento, y además dispara N consultas en paralelo contra el
pool de conexiones. La solución de verdad es no hacer N consultas.)

### Agregar en la base vs. agregar en Node
Para calcular un promedio, el código trae **todas** las filas a Node para quedarse con un número.
`AVG(rpe)` en SQL hace la cuenta donde están los datos y devuelve solo el resultado: menos datos por la
red, menos memoria en Node y nada de lógica de agregación repetida (TD-37).

### Filtros sobre relaciones en Prisma
```js
where: { sheetItem: { exerciseId, sheet: { studentId: id } } }
```
Se lee "registros cuyo ítem es de este ejercicio y cuya planilla es de este alumno". Prisma lo traduce
a `LEFT JOIN` + `WHERE` (lo vas a ver en el log de queries). Un detalle útil: si un valor del `where` es
`undefined`, Prisma lo **ignora**. Por eso el historial arma un solo `where` y los filtros opcionales
(`exerciseId`, `from`, `to`) se aplican solo si vinieron.

Para una relación 1 a 1, "que tenga registro" se escribe `log: { isNot: null }` (en una relación 1 a N
era `logs: { some: {} }`).

## Cuántas consultas hace el resumen

Con `NODE_ENV=development`, `src/db.js` activa el log `query` de Prisma, que imprime cada SQL que
manda. Medimos un request a `GET /students/<student2>/rpe-summary` (Lucas registró 17 ejercicios
distintos):

| Quién pide | Consultas |
|------------|-----------|
| `coach1` (su profesor) | **36** |
| `student2` (el dueño) | **35** |

Cómo se descomponen las 36:

```
 1   SELECT ... FROM student_profiles WHERE user_id = $1        ← canSeeStudent (solo para COACH)
 1   SELECT exercises.id, name FROM exercises WHERE EXISTS(...)  ← la "1" del N+1
17   SELECT exercise_logs.id, rpe, sheet_item_id FROM exercise_logs LEFT JOIN sheet_items ...
17   SELECT sheet_items.id, sheet_id FROM sheet_items WHERE id IN (...)
──
36
```

La sorpresa: no es 1 + 17, es 1 + **2 × 17**. El `select` anidado
(`sheetItem: { select: { sheetId: true } }`) hace que Prisma traiga los registros en una consulta y
después los ítems relacionados en **otra** (`WHERE id IN (...)`). O sea, cada vuelta del `for` son dos
viajes. El N+1 es en realidad un "2N+1", y nada en el código JavaScript lo deja ver: solo se descubre
mirando el log de queries. Por eso conviene tenerlo prendido en desarrollo.

Pasar de una fila por serie a una por ítem **no cambió la cantidad de consultas**: el N+1 depende de
cuántos ejercicios hay, no de cuántas filas tiene cada uno. Sí cambió cuántas filas trae cada consulta
(de 1765 en total a 506).

Para comparar, esta **única** consulta devuelve exactamente lo mismo (no está en el código, es lo que
se va a hacer al resolver la deuda):

```sql
SELECT e.name,
       COUNT(DISTINCT si.sheet_id) AS sessions,
       COUNT(*)                    AS logs,
       ROUND(AVG(l.rpe), 1)        AS average_rpe
FROM exercise_logs l
JOIN sheet_items  si ON si.id = l.sheet_item_id
JOIN daily_sheets s  ON s.id  = si.sheet_id
JOIN exercises    e  ON e.id  = si.exercise_id
WHERE s.student_id = $1
GROUP BY e.id, e.name
ORDER BY e.name;
```

## Recorrido archivo por archivo

- **`prisma/schema.prisma`**: comentario en `SheetItem` sobre los bloques (un ítem = ejercicio + peso),
  la relación `log ExerciseLog?` y el modelo `ExerciseLog` con `sheetItemId @unique`, `rpe`, `notes` y
  `loggedAt`. Comentarios que avisan que el rango del RPE también lo controla un CHECK que no está en
  este archivo.
- **`prisma/migrations/..._create_exercise_logs/migration.sql`**: la versión original de la tabla
  (generada por Prisma). Las migraciones viejas **no se editan**: ya se aplicaron en otras bases.
- **`prisma/migrations/..._add_rpe_check_constraints/migration.sql`**: escrita a mano. Los dos `ALTER
  TABLE ... ADD CONSTRAINT ... CHECK`. Usa los nombres reales de la base (`exercise_logs`, `rpe`,
  `sheet_items`, `target_rpe`), no los de Prisma: el SQL habla con Postgres, no con Prisma.
- **`prisma/migrations/..._one_log_per_sheet_item/migration.sql`**: los dos pasos de datos escritos a
  mano y después el SQL de estructura que generó `prisma migrate diff`.
- **`src/routes/logs.js`**: las tres rutas. Tiene su propia copia de `UUID_REGEX` y `parseDate`, y una
  función `canSeeStudent` con la regla de pertenencia (TD-35, TD-23).
- **`src/routes/sheets.js`**: solo un comentario en `toItemRows` que aclara que el mismo `exerciseId`
  puede venir dos veces a propósito.
- **`src/app.js`**: monta el router nuevo sin prefijo, como `students` y `sheets`.
- **`prisma/seed.js`**: las rutinas aceptan un quinto valor (factor de peso) para el segundo bloque;
  `buildLogs` arma un registro por ítem; los registros de cada planilla se agregan recién al crear la
  siguiente, así la última queda sin registrar. Un único `createMany` los inserta al final.
- **`requests.http`**: registrar, 409 por duplicado, RPE 11, 403, historial y resumen.

## Los fragmentos más importantes

### 1. La migración con CHECK

```sql
ALTER TABLE "exercise_logs"
  ADD CONSTRAINT "exercise_logs_rpe_check" CHECK ("rpe" BETWEEN 1 AND 10);

ALTER TABLE "sheet_items"
  ADD CONSTRAINT "sheet_items_target_rpe_check" CHECK ("target_rpe" BETWEEN 1 AND 10);
```

- `ALTER TABLE "exercise_logs"`: modifica una tabla existente (la creó la migración anterior).
- `ADD CONSTRAINT "exercise_logs_rpe_check"`: le pone **nombre** a la regla. Ese nombre aparece en el
  mensaje de error cuando falla, y es el que usarías para borrarla (`DROP CONSTRAINT`). Sigue la
  convención de Postgres `<tabla>_<columna>_check`.
- `CHECK ("rpe" BETWEEN 1 AND 10)`: `BETWEEN` incluye los dos extremos (1 y 10 valen).
- La segunda sentencia hace lo mismo sobre `sheet_items`, que **ya tiene datos**. Antes de agregar la
  regla, Postgres revisa todas las filas existentes; si alguna no cumpliera, el `ALTER` falla y la
  migración no se aplica. Preferimos eso a una regla que "no mira para atrás".

### 2. La migración que junta las series en un registro por ítem

```sql
UPDATE "exercise_logs" AS l
SET "rpe" = s.avg_rpe
FROM (
  SELECT "sheet_item_id", ROUND(AVG("rpe"))::INTEGER AS avg_rpe
  FROM "exercise_logs"
  GROUP BY "sheet_item_id"
) AS s
WHERE l."sheet_item_id" = s."sheet_item_id";

DELETE FROM "exercise_logs" AS l
USING "exercise_logs" AS newer
WHERE l."sheet_item_id" = newer."sheet_item_id"
  AND (l."logged_at", l."id") < (newer."logged_at", newer."id");

-- (después, el SQL que generó Prisma)
DROP INDEX "exercise_logs_sheet_item_id_idx";
ALTER TABLE "exercise_logs" DROP COLUMN "reps", DROP COLUMN "set_number", DROP COLUMN "weight_kg";
CREATE UNIQUE INDEX "exercise_logs_sheet_item_id_key" ON "exercise_logs"("sheet_item_id");
```

- La subconsulta calcula, por ítem, el promedio de RPE de todas sus series. `ROUND(...)::INTEGER`
  porque la columna es entera: 7,6 queda en 8.
- `UPDATE ... FROM`: sintaxis de Postgres para actualizar con datos de otra consulta. Todas las series
  de un ítem quedan con el mismo RPE (el promedio).
- `DELETE ... USING`: borra cada fila para la que existe **otra más nueva del mismo ítem**. Al final
  sobrevive solo la más reciente, la de la última serie, que es la que suele tener la nota "no llegué".
- `(l."logged_at", l."id") < (newer."logged_at", newer."id")`: comparación de **tuplas**. Compara por
  hora y, si empatan, por id. Sin el desempate, dos filas con la misma hora no se borrarían entre sí y
  el índice único fallaría.
- El orden importa: primero los datos, después la estructura. Si el `CREATE UNIQUE INDEX` fuera
  primero, fallaría con los duplicados todavía adentro.
- Las tres sentencias de Prisma: se borra el índice común (lo reemplaza el único), se borran las
  columnas que ya no se usan y se crea el índice único.

### 3. Pertenencia, estado y fecha antes de insertar, y el duplicado al final

```js
const item = await prisma.sheetItem.findUnique({
  where: { id },
  include: { sheet: { select: { studentId: true, status: true, date: true } } },
});

if (!item) return res.status(404).json(...);
if (item.sheet.studentId !== req.user.id) return res.status(403).json(...);
if (item.sheet.status !== 'APPROVED') return res.status(409).json(...);

const today = new Date(new Date().toISOString().slice(0, 10));
if (item.sheet.date > today) return res.status(409).json(...);

const log = await prisma.exerciseLog.create({ data: { sheetItemId: id, rpe, notes: ... } });
// ...
} catch (error) {
  if (error.code === 'P2002') {
    return res.status(409).json({ error: 'Effort for this sheet item was already logged' });
  }
```

- Una sola consulta trae el ítem y, de su planilla, solo los tres campos que necesitamos decidir.
- `item.sheet.studentId !== req.user.id`: el dueño sale de **la base** y el usuario del **token**.
  Nunca del body: si el alumno pudiera mandar `studentId`, mentiría. Esto es lo que evita un IDOR
  (registrar esfuerzo en planillas ajenas adivinando ids).
- El orden importa: 404 → 403 → 409. Primero "existe", después "es tuyo", después "está en un estado
  que lo permite". Si chequeáramos el estado antes que el dueño, un alumno podría enterarse del estado de
  planillas ajenas por el mensaje de error.
- `409` y no `400`: el body está bien, pero el recurso no está en un estado que lo permita (mismo
  criterio que en J5).
- `new Date().toISOString().slice(0, 10)` da "2026-12-20" en **UTC**, y `new Date("2026-12-20")` lo
  vuelve a convertir en las 00:00 UTC de ese día, que es como Prisma nos devuelve las columnas `DATE`.
  Ojo: entre las 21 y las 24 de Argentina ya es "mañana" en UTC (TD-38).
- `P2002` en el `catch`: es el error de Prisma para "violaste un índice único". Acá significa que el
  ítem ya tenía registro. Lo verificamos con dos requests simultáneos: uno dio 201 y el otro 409.

### 4. El resumen N+1 (a propósito)

```js
const exercises = await prisma.exercise.findMany({
  where: { sheetItems: { some: { sheet: { studentId: id }, log: { isNot: null } } } },
  select: { id: true, name: true },
  orderBy: { name: 'asc' },
});

const summary = [];

for (const exercise of exercises) {
  const logs = await prisma.exerciseLog.findMany({
    where: { sheetItem: { exerciseId: exercise.id, sheet: { studentId: id } } },
    select: { rpe: true, sheetItem: { select: { sheetId: true } } },
  });

  const totalRpe = logs.reduce((sum, log) => sum + log.rpe, 0);
  const sessions = new Set(logs.map((log) => log.sheetItem.sheetId)).size;

  summary.push({ ..., sessions, logs: logs.length,
    averageRpe: Math.round((totalRpe / logs.length) * 10) / 10 });
}
```

- La primera consulta es la "1": ejercicios que tienen **algún** ítem (`some`) de una planilla del
  alumno que tenga registro (`log: { isNot: null }`). Sin ese filtro aparecerían ejercicios
  planificados pero nunca registrados, con promedio `NaN` (0 / 0).
- `for (const exercise of exercises)` + `await`: las "N". Una consulta por ejercicio, en fila india.
- `select: { rpe, sheetItem: { select: { sheetId } } }`: pedimos solo lo necesario, pero el `select`
  anidado le cuesta a Prisma una **segunda** consulta por vuelta (por eso son 36 y no 19).
- `reduce` suma los RPE en Node: es el `AVG` que debería hacer Postgres (TD-37).
- `new Set(...).size`: un `Set` no admite repetidos, así que su tamaño es la cantidad de planillas
  distintas = sesiones. Un ejercicio con dos bloques por día tiene **el doble de registros que de
  sesiones** (el press de banca de Lucas: 7 sesiones, 14 registros).
- `Math.round(x * 10) / 10`: redondea a un decimal sin pasar por string (`toFixed` devuelve string).

### 5. El RPE realista en el seed

```js
const RPE_OFFSET_BY_EMAIL = { 'student2@gymflow.dev': -2, 'student3@gymflow.dev': 1 };
const SESSION_JITTER = [0, 1, 0, -1, 0];

function buildLogs(sheet, email, session) {
  const offset = RPE_OFFSET_BY_EMAIL[email] ?? 0;
  const jitter = offset === 0 ? SESSION_JITTER[session % SESSION_JITTER.length] : 0;
  let loggedAt = new Date(sheet.date.getTime() + 19 * HOUR_MS);

  return sheet.items.map((item) => {
    loggedAt = new Date(loggedAt.getTime() + item.sets * 3 * MINUTE_MS);
    return {
      sheetItemId: item.id,
      rpe: clampRpe(item.targetRpe + offset + jitter),
      notes: offset > 0 ? 'No llegué a todas las repeticiones de la última serie.' : null,
      loggedAt,
    };
  });
}

// en el for de planillas:
exerciseLogs.push(...previousLogs);
previousLogs = buildLogs(sheet, email, session);
```

- `offset`: cuánto se corre el RPE de cada alumno. `?? 0` = los que no están en la tabla quedan en el
  objetivo.
- `jitter`: a los alumnos "normales" les da sesiones un poco más fáciles o más difíciles. El patrón suma
  0, así que el promedio queda igual al objetivo. Es fijo (no `Math.random`) para que cada corrida del
  seed dé los mismos datos: si J7 falla, se puede reproducir.
- `sheet.items.map(...)`: un registro por ítem. Como el segundo bloque de sentadilla es otro ítem, tiene
  su propio registro con su propio objetivo (7 en vez de 8).
- `loggedAt` avanza `item.sets * 3` minutos: el alumno carga el RPE al terminar cada bloque, y un bloque
  de 5 series tarda más que uno de 3.
- `clampRpe`: un alumno fácil con objetivo 2 daría 0. El clamp asegura que nunca salga de 1–10 (si
  saliera, el CHECK haría fallar el seed).
- `previousLogs`: los registros de una planilla se agregan cuando se crea la **siguiente**. Al terminar
  el alumno, los de su última planilla quedan en `previousLogs` y nunca se insertan: esa planilla queda
  sin registrar.

## Cómo probarlo

```bash
npm run db:migrate   # aplica las tres migraciones de exercise_logs
npm run db:seed      # ... "Seed OK: 506 registros de RPE (exercise_logs); la última planilla de cada alumno queda sin registrar."
npm run dev
```

Después usá la sección **"RPE por ítem"** de `requests.http`, o curl. Esto es lo que dio la
verificación, sobre la última planilla de `student1` (18/12, sin registrar):

```
== registrar RPE del bloque 1 (201)
{"id":"f99dd082-...","sheetItemId":"ddb7a41b-...","rpe":8,"notes":"Bien, la ultima serie costo","loggedAt":"2026-12-20T03:52:36.557Z"} -> 201
== registrar otra vez el mismo bloque (409)
{"error":"Effort for this sheet item was already logged"} -> 409
== bloque 2 (201)
{"id":"4db99920-...","sheetItemId":"2c9be592-...","rpe":7,"notes":null,"loggedAt":"..."} -> 201
== rpe 11 / 7.5 / sin rpe (400)
{"error":"rpe must be an integer between 1 and 10"} -> 400   (las tres)
== student4 en planilla de student1 (403)
{"error":"You can only log effort in your own sheets"} -> 403
== profesor intenta registrar (403)
{"error":"Forbidden"} -> 403
== doble click: dos requests simultáneos al mismo ítem
request 1 -> 201
request 2 -> 409
```

**Dos bloques del mismo ejercicio** en el historial de `student1`
(`GET /students/:id/logs?exerciseId=<sentadilla>&from=2026-12-10`):

```
2026-12-10 #1 5x5 140kg obj 8 -> rpe 8
2026-12-10 #2 3x8 112.5kg obj 7 -> rpe 7
2026-12-14 #1 5x5 142.5kg obj 8 -> rpe 8
2026-12-14 #2 3x8 115kg obj 7 -> rpe 7
2026-12-17 #1 5x5 142.5kg obj 8 -> rpe 8
2026-12-17 #2 3x8 115kg obj 7 -> rpe 7
```

Y el profesor puede armar una planilla así a mano: `POST /sheets` con dos ítems del mismo
`exerciseId` (145 kg y 115 kg) devolvió `201` con `order` 1 y 2.

**La base como última barrera**, insertando directo con SQL (la API no interviene):

```
$ docker exec gymflow-postgres psql -U gymflow -d gymflow -c \
    "INSERT INTO exercise_logs (id, sheet_item_id, rpe) VALUES (gen_random_uuid(), '<item>', 11);"
ERROR:  new row for relation "exercise_logs" violates check constraint "exercise_logs_rpe_check"

$ docker exec gymflow-postgres psql -U gymflow -d gymflow -c \
    "INSERT INTO exercise_logs (id, sheet_item_id, rpe) VALUES (gen_random_uuid(), '<item ya registrado>', 8);"
ERROR:  duplicate key value violates unique constraint "exercise_logs_sheet_item_id_key"
```

**El resumen** de `student2` (Lucas, objetivo ~8) pedido por `coach1`:

```
┌─────────┬──────────────────────────────────┬──────────┬──────┬────────────┐
│ (index) │ exerciseName                     │ sessions │ logs │ averageRpe │
├─────────┼──────────────────────────────────┼──────────┼──────┼────────────┤
│ 0       │ 'Aperturas en polea'             │ 7        │ 7    │ 6          │
│ ...     │ ...                              │ ...      │ ...  │ ...        │
│ 6       │ 'Face pull'                      │ 6        │ 6    │ 5          │
│ ...     │ ...                              │ ...      │ ...  │ ...        │
│ 11      │ 'Press de banca plano'           │ 7        │ 14   │ 6          │
│ ...     │ ...                              │ ...      │ ...  │ ...        │
│ 16      │ 'Sillón de cuádriceps'           │ 6        │ 6    │ 6          │
└─────────┴──────────────────────────────────┴──────────┴──────┴────────────┘
```

Todo 2 puntos por debajo del objetivo (8, y 7 en el Face pull): justo lo que J7 tiene que detectar.
El press de banca tiene 14 registros en 7 sesiones porque se hace en dos bloques.

> **Ojo con curl en Git Bash (Windows):** si mandás un body con tildes como argumento (`-d '{"notes":
> "La última"}'`), Git Bash lo pasa en otra codificación y llega `La �ltima`. No es un bug de la API:
> mandando el mismo body desde un archivo UTF-8 (`--data-binary @body.json`) o desde `requests.http`
> se guarda bien.

## Preguntas de entrevista

**1. ¿Por qué validar el RPE en la API si la base ya tiene un CHECK?**
Porque cumplen funciones distintas. La API devuelve un 400 claro y valida reglas que dependen de
contexto (dueño, estado, fecha, tipo de dato). El CHECK garantiza la integridad para *cualquier*
escritura, incluidas las que no pasan por la API (scripts, seeds, `psql`, otra app). Sin la API, el
cliente recibe un 500 críptico; sin el CHECK, un camino alternativo puede ensuciar los datos.

**2. ¿Qué es el problema N+1 y cómo lo detectás?**
Hacer una consulta para traer una lista y después una más por cada elemento. Se detecta con el log de
queries del ORM (o `pg_stat_statements` en producción): ves la misma consulta repetida con distintos
parámetros. Acá el resumen hace 36 consultas para 17 ejercicios. Se resuelve con una sola consulta con
`JOIN` + `GROUP BY`, o en otros casos con un `IN (...)` que traiga todo de una vez.

**3. Si cambiás el `for` con `await` por `Promise.all`, ¿se arregla el N+1?**
No. Sigue habiendo N consultas; solo dejan de esperarse entre sí, así que la respuesta llega antes. Pero
ahora disparan N consultas a la vez contra un pool de conexiones limitado: con muchos usuarios
simultáneos podés agotar el pool. Mejora la latencia de un request a costa de la capacidad total. La
solución es una consulta agregada.

**4. ¿Cómo evitás que un doble click registre dos veces lo mismo?**
Con un índice único en la base (`sheet_item_id` en `exercise_logs`) y dejando que él decida: la ruta
inserta directamente y traduce el error de duplicado (P2002 en Prisma) a un 409. Preguntar antes con un
`findUnique` no alcanza, porque dos requests simultáneos pueden ver los dos "no existe" y los dos
insertar. El índice único hace la verificación y la inserción de forma atómica. Para que el cliente
pueda reintentar sin miedo, en APIs públicas se suma una *idempotency key*.

**5. Cambiaste el modelo de una tabla que ya tenía datos. ¿Qué cuidados hay que tener en la migración?**
Que el generador de migraciones solo entiende de estructura: borra columnas y crea índices, pero no
sabe convertir los datos existentes. Si agregás un índice único sobre una columna con duplicados, la
migración falla. Hay que escribir a mano los pasos de datos (acá: promediar el RPE por ítem y quedarse
con una fila) **antes** del cambio de estructura, probarla contra una base con datos reales, y leer los
avisos de pérdida de datos que muestra la herramienta. Las migraciones ya aplicadas no se editan: se
agrega una nueva.
