# J6 — Registro de series con RPE

**Nivel:** Junior

## Qué se construyó y por qué

Hasta J5 la planilla decía lo que el alumno **tenía que** hacer. En J6 el alumno registra lo que
**hizo**: cada serie con sus repeticiones, el peso y el **RPE** real (qué tan pesado lo sintió, de 1
a 10). Comparar el RPE real con el RPE objetivo es la materia prima de J7, donde las planillas se van a
ajustar solas: si a alguien todo le resulta fácil, hay que subirle la carga.

- **Modelo `ExerciseLog`** (tabla `exercise_logs`) colgado de `SheetItem` con borrado en cascada.
  Migración `create_exercise_logs`, generada por Prisma.
- **Migración `add_rpe_check_constraints`**, escrita a mano: `CHECK (rpe BETWEEN 1 AND 10)` en
  `exercise_logs` y `CHECK (target_rpe BETWEEN 1 AND 10)` en `sheet_items`.
- **`src/routes/logs.js`**:
  - `POST /sheet-items/:id/logs` (STUDENT dueño): registra una serie. Solo si la planilla está
    `APPROVED` y su fecha no es futura (409 si no). Valida a mano `reps > 0`, `weightKg >= 0` y `rpe`
    entero de 1 a 10.
  - `GET /students/:id/logs?exerciseId=&from=&to=`: historial con filtros opcionales (alumno dueño,
    su profesor o admin).
  - `GET /students/:id/rpe-summary`: por ejercicio, cantidad de sesiones, series y RPE promedio.
    Escrito **a propósito** con el patrón N+1 (ver más abajo).
- **Seed**: 1765 series para las 96 planillas aprobadas del historial, con un RPE distinto por alumno.
- **`requests.http`** con la sección "Series con RPE".

### Qué perfil de RPE tiene cada alumno en el seed

| Alumno | RPE real vs. objetivo | Promedio real / objetivo |
|--------|-----------------------|--------------------------|
| `student2` (Lucas) | **2 puntos por debajo**: todo le resulta fácil | 5.95 / 7.95 |
| `student3` (Valentina) | **1 punto por encima**: le cuesta (y le falta una rep en la última serie) | 7.80 / 6.80 |
| El resto | Cerca del objetivo (±1 entre sesiones, promedio igual) | ≈ igual |

Dentro de cada ejercicio el RPE sube serie a serie por la fatiga (en 3 series: −1, 0, +1 respecto del
promedio), como pasa en un gimnasio de verdad.

## Conceptos desde cero

### RPE
*Rating of Perceived Exertion*: el alumno puntúa de 1 a 10 cuánto le costó la serie. Un 10 es "no
podía hacer ni una repetición más"; un 8, "me quedaban dos". El profesor pone un **RPE objetivo** en la
planilla (`targetRpe`) y el alumno registra el **RPE real** (`rpe`). Si el real queda siempre por
debajo, la carga es poca; si queda por encima, es mucha.

### Planificado vs. realizado
`SheetItem` es el plan ("4 × 8 con 70 kg a RPE 8"); `ExerciseLog` es lo que pasó, **una fila por
serie**. Se guardan separados porque pueden diferir (hizo 7 reps en la última, bajó el peso) y esa
diferencia es justamente la información valiosa. Si pisáramos el plan con lo realizado, perderíamos
contra qué comparar.

### CHECK constraint
Una regla que Postgres evalúa en cada `INSERT` y `UPDATE`: si la expresión da falso, rechaza la fila.

```sql
ALTER TABLE "exercise_logs" ADD CONSTRAINT "exercise_logs_rpe_check" CHECK ("rpe" BETWEEN 1 AND 10);
```

Prisma no tiene sintaxis para declarar CHECKs en `schema.prisma`, así que no los genera. La forma de
agregarlos es crear una migración vacía con `prisma migrate dev --create-only`, escribir el SQL a mano y
aplicarla con `prisma migrate dev`. Prisma no los "ve" en el schema, pero tampoco los borra: viven en
el historial de migraciones, y en cualquier base nueva se crean al aplicarlas.

### ¿Por qué validar en la API **y** en la base?
Hacen trabajos distintos:

- **La API** valida para **el cliente**: devuelve un 400 con un mensaje claro ("rpe must be an integer
  between 1 and 10") antes de tocar la base. Además valida cosas que un CHECK no puede expresar bien o
  que dependen de otros datos: que la planilla sea tuya, que esté aprobada, que la fecha no sea futura,
  que `rpe` sea un número y no el string `"8"`.
- **La base** valida para **los datos**: es la última barrera y no se puede saltear. El seed, un script
  de migración de datos, una ruta futura que alguien escriba sin validar, o un `UPDATE` hecho a mano en
  `psql` no pasan por la ruta. El CHECK sí los frena a todos.

Si solo validamos en la API, cualquier camino que no pase por ella puede meter un RPE 11 y romper los
promedios de J7 sin que nadie se entere. Si solo validamos en la base, el cliente recibe un 500 con un
error críptico de Postgres. Las dos capas se complementan: **la API da buena experiencia, la base da
garantía**.

### El problema N+1
Pasa cuando, para armar una lista, hacés **1** consulta para traer los elementos y después **N**
consultas más, una por cada elemento. Con 3 elementos no se nota; con 200 son 201 viajes a la base, y
cada viaje cuesta latencia de red aunque la consulta sea rapidísima.

```
1 query:  ¿qué ejercicios registró el alumno?       → 17 ejercicios
N queries: para cada ejercicio, traeme sus series    → 17 queries (en realidad 34, ver abajo)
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
Para calcular un promedio, el código trae **todas** las filas (cientos de RPE) a Node para quedarse con
un número. `AVG(rpe)` en SQL hace la cuenta donde están los datos y devuelve solo el resultado: menos
datos por la red, menos memoria en Node y nada de lógica de agregación repetida (TD-37).

### Filtros sobre relaciones en Prisma
```js
where: { sheetItem: { exerciseId, sheet: { studentId: id } } }
```
Se lee "logs cuyo ítem es de este ejercicio y cuya planilla es de este alumno". Prisma lo traduce a
`LEFT JOIN` + `WHERE` (lo vas a ver en el log de queries). Un detalle útil: si un valor del `where` es
`undefined`, Prisma lo **ignora**. Por eso el historial arma un solo `where` y los filtros opcionales
(`exerciseId`, `from`, `to`) se aplican solo si vinieron.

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
17   SELECT sheet_items.id, sheet_id FROM sheet_items WHERE id IN ($1, ..., $21)
──
36
```

La sorpresa: no es 1 + 17, es 1 + **2 × 17**. El `select` anidado
(`sheetItem: { select: { sheetId: true } }`) hace que Prisma traiga los logs en una consulta y después
los ítems relacionados en **otra** (`WHERE id IN (...)`). O sea, cada vuelta del `for` son dos viajes.
El N+1 es en realidad un "2N+1", y nada en el código JavaScript lo deja ver: solo se descubre mirando
el log de queries. Por eso conviene tenerlo prendido en desarrollo.

Así se ve en el log (recortado):

```
prisma:query SELECT "exercises"."id", "exercises"."name" FROM "exercises" WHERE EXISTS(SELECT ... FROM "sheet_items" AS "t0" LEFT JOIN "daily_sheets" AS "j1" ... ) ORDER BY "exercises"."name" ASC OFFSET $2
prisma:query SELECT "exercise_logs"."id", "exercise_logs"."rpe", "exercise_logs"."sheet_item_id" FROM "exercise_logs" LEFT JOIN "sheet_items" AS "j0" ... WHERE ("j0"."exercise_id" = $1 AND ("j1"."student_id" = $2 ...)) OFFSET $3
prisma:query SELECT "sheet_items"."id", "sheet_items"."sheet_id" FROM "sheet_items" WHERE "sheet_items"."id" IN ($1,$2,...,$21) OFFSET $22
prisma:query SELECT "exercise_logs"."id", "exercise_logs"."rpe", ... (siguiente ejercicio)
...
GET /students/d5285fbf-.../rpe-summary 200 171.9ms
```

Para comparar, esta **única** consulta devuelve exactamente lo mismo (la corrimos en `psql`; no está en
el código, es lo que se va a hacer al resolver la deuda):

```sql
SELECT e.name,
       COUNT(DISTINCT si.sheet_id) AS sessions,
       COUNT(*)                    AS sets,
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

- **`prisma/schema.prisma`**: modelo `ExerciseLog` con su índice por `sheetItemId`, y el lado
  `logs ExerciseLog[]` en `SheetItem`. Comentarios que avisan que el rango del RPE también lo controla
  un CHECK que no está en este archivo.
- **`prisma/migrations/..._create_exercise_logs/migration.sql`**: generada por Prisma. Crea la tabla,
  el índice y la FK con `ON DELETE CASCADE`.
- **`prisma/migrations/..._add_rpe_check_constraints/migration.sql`**: escrita a mano. Los dos `ALTER
  TABLE ... ADD CONSTRAINT ... CHECK`. Usa los nombres reales de la base (`exercise_logs`, `rpe`,
  `sheet_items`, `target_rpe`), no los de Prisma (`ExerciseLog`, `targetRpe`): el SQL habla con
  Postgres, no con Prisma.
- **`src/routes/logs.js`**: las tres rutas. Tiene su propia copia de `UUID_REGEX` y `parseDate`, y una
  función `canSeeStudent` con la regla de pertenencia (TD-35, TD-23).
- **`src/app.js`**: monta el router nuevo sin prefijo, como `students` y `sheets`.
- **`prisma/seed.js`**: el `create` de cada planilla ahora pide `include: { items }` para tener los ids
  de los ítems; `buildLogs` genera las series, y un único `createMany` las inserta al final. No hace
  falta borrar logs viejos: el `deleteMany` de planillas se los lleva en cascada.
- **`requests.http`**: registrar, RPE 11, 403, historial y resumen.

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

### 2. Validación manual del body

```js
if (!Number.isInteger(reps) || reps < 1 || reps > 100) {
  return res.status(400).json({ error: 'reps must be an integer greater than 0 (max 100)' });
}
if (
  weightKg !== undefined &&
  weightKg !== null &&
  (typeof weightKg !== 'number' || !Number.isFinite(weightKg) || weightKg < 0 || weightKg > 9999.99)
) {
  return res.status(400).json({ error: '...' });
}
if (!Number.isInteger(rpe) || rpe < 1 || rpe > 10) {
  return res.status(400).json({ error: 'rpe must be an integer between 1 and 10' });
}
```

- `Number.isInteger(reps)`: descarta de una `"5"` (string), `5.5`, `NaN`, `null` y `undefined`. Un
  `typeof === 'number'` dejaría pasar `5.5` y `NaN`.
- `reps < 1`: "mayor a 0" para enteros es lo mismo que "al menos 1". El tope de 100 evita basura.
- `weightKg !== undefined && weightKg !== null && (...)`: el peso es **opcional**. Solo si vino algo lo
  revisamos; si no vino, es un ejercicio con el peso del cuerpo.
- `Number.isFinite`: rechaza `Infinity` (JSON no lo puede mandar, pero no cuesta nada).
- `weightKg < 0`: 0 es válido ("mayor o igual a 0"), negativo no. `9999.99` es lo máximo que entra en
  `DECIMAL(6,2)`; sin ese tope Postgres tiraría un error y respondería 500.
- `rpe`: `Number.isInteger` hace que `7.5` dé 400, aunque esté entre 1 y 10. Esta validación es la que
  responde el **400** cuando mandás RPE 11; el CHECK es el respaldo.

### 3. Pertenencia, estado y fecha antes de insertar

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
```

- Una sola consulta trae el ítem y, de su planilla, solo los tres campos que necesitamos decidir.
- `item.sheet.studentId !== req.user.id`: el dueño sale de **la base** y el usuario del **token**.
  Nunca del body: si el alumno pudiera mandar `studentId`, mentiría. Esto es lo que evita un IDOR
  (registrar series en planillas ajenas adivinando ids).
- El orden importa: 404 → 403 → 409. Primero "existe", después "es tuyo", después "está en un estado
  que lo permite". Si chequeáramos el estado antes que el dueño, un alumno podría enterarse del estado de
  planillas ajenas por el mensaje de error.
- `409` y no `400`: el body está bien, pero el recurso no está en un estado que lo permita (mismo
  criterio que en J5).
- `new Date().toISOString().slice(0, 10)` da "2026-12-14" en **UTC**, y `new Date("2026-12-14")` lo
  vuelve a convertir en las 00:00 UTC de ese día, que es como Prisma nos devuelve las columnas `DATE`.
  Así comparamos manzanas con manzanas. Ojo: entre las 21 y las 24 de Argentina ya es "mañana" en UTC
  (TD-38).

### 4. El resumen N+1 (a propósito)

```js
const exercises = await prisma.exercise.findMany({
  where: { sheetItems: { some: { sheet: { studentId: id }, logs: { some: {} } } } },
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

  summary.push({ ..., sessions, sets: logs.length,
    averageRpe: Math.round((totalRpe / logs.length) * 10) / 10 });
}
```

- La primera consulta es la "1": ejercicios que tienen **algún** ítem (`some`) de una planilla del
  alumno que, a su vez, tenga **algún** log (`logs: { some: {} }` = "que exista al menos uno"). Sin ese
  filtro aparecerían ejercicios planificados pero nunca registrados, con promedio `NaN` (0 / 0).
- `for (const exercise of exercises)` + `await`: las "N". Una consulta por ejercicio, en fila india.
- `select: { rpe, sheetItem: { select: { sheetId } } }`: pedimos solo lo necesario, pero el `select`
  anidado le cuesta a Prisma una **segunda** consulta por vuelta (por eso son 36 y no 19).
- `reduce` suma los RPE en Node: es el `AVG` que debería hacer Postgres (TD-37).
- `new Set(...).size`: un `Set` no admite repetidos, así que su tamaño es la cantidad de planillas
  distintas = sesiones. Es el `COUNT(DISTINCT sheet_id)` del SQL.
- `Math.round(x * 10) / 10`: redondea a un decimal sin pasar por string (`toFixed` devuelve string).

### 5. El RPE realista en el seed

```js
const RPE_OFFSET_BY_EMAIL = { 'student2@gymflow.dev': -2, 'student3@gymflow.dev': 1 };
const SESSION_JITTER = [0, 1, 0, -1, 0];

const offset = RPE_OFFSET_BY_EMAIL[email] ?? 0;
const jitter = offset === 0 ? SESSION_JITTER[session % SESSION_JITTER.length] : 0;
...
const fatigue = Math.round(((setNumber - (item.sets + 1) / 2) / item.sets) * 2);
const rpe = clampRpe(item.targetRpe + offset + jitter + fatigue);
```

- `offset`: cuánto se corre el RPE de cada alumno. `?? 0` = los que no están en la tabla quedan en el
  objetivo.
- `jitter`: a los alumnos "normales" les da sesiones un poco más fáciles o más difíciles. El patrón suma
  0, así que el promedio queda igual al objetivo. Es fijo (no `Math.random`) para que cada corrida del
  seed dé los mismos datos: si J7 falla, se puede reproducir.
- `fatigue`: `(item.sets + 1) / 2` es la serie del medio. Para 3 series da −1, 0, +1; para 5, −1, 0, 0,
  0, +1. También suma 0, así que no mueve el promedio.
- `clampRpe`: un alumno fácil con objetivo 6 y fatiga −1 daría 3; uno difícil con objetivo 8 y fatiga
  +1 daría 10. El clamp asegura que nunca salga de 1–10 (si saliera, el CHECK haría fallar el seed).

## Cómo probarlo

```bash
npm run db:migrate   # aplica create_exercise_logs y add_rpe_check_constraints
npm run db:seed      # ... "Seed OK: 1765 series registradas (exercise_logs) en esas planillas."
npm run dev
```

Después usá la sección **"Series con RPE"** de `requests.http`, o con curl. Esto es lo que dio la
verificación (las planillas de hoy y de mañana las creó y aprobó `coach1` antes):

```
== 1) student1 registra 2 series (201)
{"id":"3c295c2b-...","sheetItemId":"ed96c287-...","setNumber":1,"reps":5,"weightKg":"125","rpe":7,"notes":null,"loggedAt":"2026-12-14T21:36:57.678Z"}  -> 201
{"id":"7622db25-...","sheetItemId":"ed96c287-...","setNumber":2,"reps":5,"weightKg":"125","rpe":8,...}  -> 201

== 2) RPE 11 (400)
{"error":"rpe must be an integer between 1 and 10"}  -> 400
== reps 0 / peso negativo / rpe 7.5 (400)
{"error":"reps must be an integer greater than 0 (max 100)"}  -> 400
{"error":"weightKg must be a number greater than or equal to 0 (max 9999.99), or null"}  -> 400
{"error":"rpe must be an integer between 1 and 10"}  -> 400

== 3) student2 intenta registrar en la planilla de student1 (403)
{"error":"You can only log sets in your own sheets"}  -> 403
== coach1 intenta registrar (403 por rol)
{"error":"Forbidden"}  -> 403

== Planilla de MAÑANA: en DRAFT (409) y ya aprobada pero futura (409)
{"error":"Sets can only be logged in APPROVED sheets (current status: DRAFT)"}  -> 409
{"error":"Cannot log sets for a future sheet"}  -> 409

== Historial: student2 pide el de student1 (403) / fecha inválida (400)
{"error":"Forbidden"}  -> 403
{"error":"from and to must be dates in YYYY-MM-DD format"}  -> 400
```

**El CHECK en acción**, insertando directo con SQL (la API no interviene):

```
$ docker exec gymflow-postgres psql -U gymflow -d gymflow -c \
    "INSERT INTO exercise_logs (id, sheet_item_id, set_number, reps, rpe) VALUES (gen_random_uuid(), '<item>', 1, 5, 11);"
ERROR:  new row for relation "exercise_logs" violates check constraint "exercise_logs_rpe_check"
DETAIL:  Failing row contains (9a087f55-..., 9141e192-..., 1, 5, null, 11, null, 2026-12-14 21:37:16.654).

$ docker exec gymflow-postgres psql -U gymflow -d gymflow -c \
    "UPDATE sheet_items SET target_rpe = 0 WHERE id = '<item>';"
ERROR:  new row for relation "sheet_items" violates check constraint "sheet_items_target_rpe_check"
```

**El resumen** de `student2` (Lucas, objetivo ~8) pedido por `coach1`:

```
┌─────────┬──────────────────────────────────┬──────────┬──────┬────────────┐
│ (index) │ exerciseName                     │ sessions │ sets │ averageRpe │
├─────────┼──────────────────────────────────┼──────────┼──────┼────────────┤
│ 0       │ 'Aperturas en polea'             │ 7        │ 21   │ 6          │
│ 1       │ 'Camilla de isquiotibiales'      │ 6        │ 18   │ 6          │
│ ...     │ ...                              │ ...      │ ...  │ ...        │
│ 6       │ 'Face pull'                      │ 7        │ 21   │ 5          │
│ ...     │ ...                              │ ...      │ ...  │ ...        │
│ 16      │ 'Sillón de cuádriceps'           │ 6        │ 18   │ 6          │
└─────────┴──────────────────────────────────┴──────────┴──────┴────────────┘
```

Todo 2 puntos por debajo del objetivo (8, y 7 en el Face pull): justo lo que J7 tiene que detectar.

> **Ojo con curl en Git Bash (Windows):** si mandás un body con tildes como argumento (`-d '{"notes":
> "La última"}'`), Git Bash lo pasa en otra codificación y llega `La �ltima`. No es un bug de la API:
> mandando el mismo body desde un archivo UTF-8 (`--data-binary @body.json`) o desde `requests.http`
> se guarda bien (lo verificamos mirando los bytes en Postgres).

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

**4. ¿Por qué el `ExerciseLog` tiene `onDelete: Cascade` hacia `SheetItem`?**
Porque una serie registrada no tiene sentido sin el ítem al que pertenece (no sabríamos qué ejercicio
ni qué día). Si se borra la planilla, el cascade borra ítems y logs en la base, sin que el código tenga
que acordarse. La contra: borrar un ítem borra en silencio el historial de esfuerzo del alumno; en
sistemas donde la historia importa a veces se prefiere `Restrict` o *soft delete*.

**5. ¿Por qué Prisma necesita una migración escrita a mano para el CHECK y qué riesgo tiene?**
Porque el lenguaje de `schema.prisma` no tiene forma de declarar CHECK constraints, así que el
generador de migraciones no sabe que existen. Se crea con `migrate dev --create-only` y se completa el
SQL. El riesgo: el schema ya no es la fuente de verdad completa (quien lea `schema.prisma` no ve la
regla, por eso dejamos comentarios), y si alguien regenera las migraciones desde cero (`migrate reset`
+ borrar la carpeta) la regla se pierde.
