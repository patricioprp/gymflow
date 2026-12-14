# J5 — Planillas diarias y su aprobación

**Nivel:** Junior

## Qué se construyó y por qué

La planilla diaria es el corazón de GymFlow: qué ejercicios hace un alumno un día, con cuántas series,
repeticiones, peso y RPE objetivo. El profesor la revisa y la **aprueba**, la **modifica** o la
**rechaza**, y la métrica clave del producto sale justamente de ahí: qué porcentaje se aprueba **sin
modificaciones**. En J5 la arma el profesor a mano; más adelante la va a generar el sistema (por eso ya
existe `source = AI`).

- **Modelos** `DailySheet` (tabla `daily_sheets`) y `SheetItem` (`sheet_items`), dos enums nuevos
  (`SheetStatus`, `SheetSource`) y la migración `create_daily_sheets`.
- **`src/routes/sheets.js`**:
  - `POST /sheets` (COACH): crea una planilla en `DRAFT` para un alumno suyo, con sus ítems.
    409 si ya hay una para ese alumno ese día.
  - `POST /sheets/:id/submit` (COACH dueño): `DRAFT` → `PENDING_REVIEW`.
  - `POST /sheets/:id/approve` (COACH dueño): `PENDING_REVIEW` → `APPROVED`. Con `items` en el body
    reemplaza los ítems y marca `approvedWithoutChanges = false`; sin body, `true`.
  - `POST /sheets/:id/reject` (COACH dueño): `PENDING_REVIEW` → `REJECTED`, con motivo obligatorio.
  - `GET /sheets/:id` y `GET /students/:id/sheets?from=&to=`: el alumno dueño, su profesor o un admin.
- **Seed**: 96 planillas aprobadas (las últimas 4 semanas de los 6 alumnos, solo en sus días de
  entrenamiento), generadas por código con rutinas por objetivo y pesos que suben semana a semana.
- **`DELETE /exercises/:id`** ahora responde 409 si el ejercicio está usado en planillas (antes de J5
  no había nada que lo referenciara; sin este cambio daría 500).
- **`requests.http`** con el ciclo completo y los errores.

"Profesor dueño" significa **el profesor asignado hoy al alumno** de la planilla: no guardamos quién
la creó. Si un admin le cambia el profesor a un alumno, el nuevo profesor pasa a poder operar sus
planillas, y el anterior deja de poder.

## Conceptos desde cero

### Máquina de estados
Una planilla no puede pasar de cualquier estado a cualquier otro. Las transiciones válidas son:

```
DRAFT ──submit──▶ PENDING_REVIEW ──approve──▶ APPROVED
                                 └──reject───▶ REJECTED
```

Eso es una **máquina de estados**: un conjunto finito de estados y de flechas permitidas entre ellos.
Todo lo que no es una flecha (aprobar un `DRAFT`, enviar a revisión algo ya aprobado) se rechaza con
**409 Conflict**: el pedido está bien escrito, pero choca con el estado actual del recurso. En J5 cada
flecha es un `if (sheet.status !== '...')` dentro de su ruta; eso funciona, pero las reglas quedan
repartidas en cuatro lugares (TD-30).

### Unique compuesto y P2002
`@@unique([studentId, date])` crea un índice único sobre **el par** de columnas: el mismo alumno puede
tener muchas planillas y muchos alumnos pueden tener planilla el mismo día, pero no se repite la
combinación. Cuando un `INSERT` la viola, Postgres lo rechaza y Prisma lanza un error con código
**P2002**, que la ruta traduce a 409.

¿Por qué no hacer primero un `findUnique` y, si existe, devolver 409? Porque entre esa consulta y el
`create` puede colarse otro request igual (dos clics seguidos en "Guardar"): los dos ven "no existe" y
los dos insertan. El índice único es atómico; el chequeo previo no. Bonus: ese índice empieza por
`student_id`, así que también acelera "planillas del alumno entre tal y tal fecha".

### Create anidado
```js
prisma.dailySheet.create({ data: { ..., items: { create: [ ...ítems ] } } })
```
Prisma inserta la planilla y después sus ítems (necesita el id de la planilla para la FK de cada ítem),
y **lo hace dentro de una transacción**: si falla un ítem, no queda la planilla sola. Es la forma
cómoda de crear un "padre con hijos".

### `@db.Date` y zonas horarias
Una planilla es "del lunes 14", no "del 14 a las 15:32". La columna es `DATE` (sin hora). En JS no
hay un tipo "solo fecha", así que Prisma la devuelve como `Date` a las 00:00 **UTC**
(`"2026-12-14T00:00:00.000Z"`). Por eso parseamos `"2026-12-14"` como `2026-12-14T00:00:00.000Z`: si
usáramos la hora local de Argentina (UTC-3), `new Date(2026, 11, 14)` es `2026-12-14T03:00Z`… y con
otras combinaciones de zona se corre un día. Regla práctica: **fechas sin hora, siempre en UTC**.

### `Decimal` y por qué `weightKg` sale como string
Los `float` de JS (y de casi todos los lenguajes) son binarios: `0.1 + 0.2 === 0.30000000000000004`.
Para un peso queremos guardar exactamente lo que se escribió, así que la columna es `DECIMAL(6,2)`
(hasta 9999.99, con dos decimales exactos). Prisma devuelve esos valores como objetos `Decimal`, y al
pasar a JSON se convierten en **string** (`"weightKg": "97.5"`) para no perder precisión. Es correcto,
pero el cliente tiene que saberlo (TD-33).

### `onDelete`: Cascade, SetNull y Restrict
- `SheetItem → DailySheet`: **Cascade**. Un ítem no existe sin su planilla.
- `DailySheet → User` (alumno): **Cascade**. Si se borra el alumno, sus planillas se van con él.
- `DailySheet → User` (revisor): **SetNull**. Si se borra el profesor, la historia del alumno queda.
- `SheetItem → Exercise`: **Restrict** (el default). No se puede borrar un ejercicio que aparece en
  alguna planilla: Postgres lo frena y Prisma lanza **P2003**, que `DELETE /exercises/:id` ahora
  traduce a 409.

### Transacciones y atomicidad
Una **transacción** agrupa varias operaciones para que sean **atómicas**: o se aplican todas o
ninguna. Si algo falla en el medio (un error, un corte de luz, un `kill -9`), la base deshace lo que ya
había hecho. Sin transacción, cada `await prisma...` es un commit independiente: lo que se escribió,
queda escrito aunque lo siguiente nunca llegue a ejecutarse.

### Lost update (actualización perdida)
La ruta de aprobar hace **leer → chequear → escribir**: lee la planilla, chequea que esté en
`PENDING_REVIEW` y después la actualiza. Si dos requests llegan casi juntos, los dos leen
`PENDING_REVIEW` antes de que cualquiera escriba, los dos pasan el `if` y los dos escriben: el
segundo pisa al primero y su cambio se pierde sin que nadie se entere. Ver TD-29.

## ¿Qué pasa si el proceso se cae entre el `deleteMany` y el `createMany`?

Así es la aprobación con cambios (a propósito, sin transacción):

```js
await prisma.sheetItem.deleteMany({ where: { sheetId: id } });   // (1) commit
await prisma.sheetItem.createMany({ data: ... });                 // (2) commit
await prisma.dailySheet.update({ where: { id }, data: { status: 'APPROVED', ... } }); // (3) commit
```

**Ejemplo concreto.** La planilla de Sofía del lunes 14 está en `PENDING_REVIEW` con tres ítems:
sentadilla 5×5 145 kg, banca 5×5 97.5 kg y dominadas 4×6. Laura (su profesora) la aprueba bajando la
sentadilla a 5×3 142.5 kg y cambiando dominadas por face pull. El servidor ejecuta (1): los tres
ítems se borran y Postgres lo confirma. Justo en ese momento el proceso muere (un deploy que reinicia el
contenedor, falta de memoria, el server que se cae). (2) y (3) nunca corren.

Estado que queda en la base:

| daily_sheets | sheet_items |
|---|---|
| `status = PENDING_REVIEW`, `approved_without_changes = null` | **ninguna fila** para esa planilla |

Consecuencias:
- Laura ve un error (o un timeout) en la app. Cuando vuelve, la planilla sigue "pendiente" pero
  **vacía**: perdió tanto la versión original como sus cambios.
- Si Sofía abre la app, ve una planilla de hoy **sin ejercicios**.
- Si Laura la aprueba ahora "como está" (sin body), queda `APPROVED` con `approvedWithoutChanges =
  true` y cero ítems: un dato falso que encima infla la métrica clave del producto.

Si la caída es entre (2) y (3), el daño es menor pero igual raro: los ítems nuevos ya están, la
planilla sigue en `PENDING_REVIEW` y sin revisor. Con `prisma.$transaction(...)` cualquiera de esos
cortes haría *rollback* y la planilla quedaría exactamente como antes de aprobar (TD-28).

## Recorrido archivo por archivo

- **`prisma/schema.prisma`**: enums `SheetStatus` y `SheetSource`; modelos `DailySheet` y `SheetItem`;
  lados inversos en `User` (`studentSheets`, `reviewedSheets`, con nombre porque hay dos relaciones al
  mismo modelo) y en `Exercise` (`sheetItems`).
- **`prisma/migrations/…_create_daily_sheets/migration.sql`**: el SQL generado (tipos enum, dos tablas,
  índice único compuesto, índice en `sheet_id`, cuatro FKs con su `ON DELETE`).
- **`src/routes/sheets.js`**: las seis rutas y cinco helpers chicos dentro del mismo archivo:
  `parseDate`, `validateItems`, `findMissingExerciseId`, `toItemRows` y `findSheetWithCoach`.
- **`src/app.js`**: monta el router sin prefijo (tiene rutas de `/sheets` y de `/students/:id/sheets`).
- **`src/routes/exercises.js`**: `DELETE` traduce P2003 a 409.
- **`prisma/seed.js`**: guarda los ejercicios por nombre y, al final, genera las planillas históricas.
- **`requests.http`** y **`README.md`**: ejemplos y la línea del seed.

## Fragmentos clave

### 1. El modelo (`prisma/schema.prisma`)

```prisma
model DailySheet {
  id                     String      @id @default(uuid()) @db.Uuid
  studentId              String      @map("student_id") @db.Uuid
  student                User        @relation("StudentSheets", fields: [studentId], references: [id], onDelete: Cascade)
  date                   DateTime    @db.Date
  status                 SheetStatus @default(DRAFT)
  source                 SheetSource
  approvedWithoutChanges Boolean?    @map("approved_without_changes")
  reviewedById           String?     @map("reviewed_by_id") @db.Uuid
  reviewedBy             User?       @relation("ReviewedSheets", fields: [reviewedById], references: [id], onDelete: SetNull)
  ...
  items SheetItem[]

  @@unique([studentId, date])
  @@map("daily_sheets")
}
```

- `studentId` es la columna real; `student` es el lado "virtual" que permite hacer `include`.
- `"StudentSheets"` / `"ReviewedSheets"`: dos relaciones a `User`, así que cada una lleva nombre para
  que Prisma sepa cuál es cuál (lo mismo que hicimos en J4 con el perfil y el profesor).
- `@db.Date`: solo fecha, sin hora.
- `@default(DRAFT)`: toda planilla nace en borrador aunque la ruta no lo diga (igual lo decimos).
- `Boolean?`: tres valores posibles a propósito. `null` = todavía no se aprobó; `true`/`false` solo
  tienen sentido después de aprobar.
- `items SheetItem[]`: el lado "muchos" de la relación 1 a N; no es columna.
- `@@unique([studentId, date])`: una planilla por alumno y por día, garantizado por la base.

### 2. Crear con create anidado y P2002 (`POST /sheets`)

```js
const profile = await prisma.studentProfile.findUnique({ where: { userId: studentId } });
if (profile?.coachId !== req.user.id) {
  return res.status(403).json({ error: 'You can only create sheets for your own students' });
}
...
const sheet = await prisma.dailySheet.create({
  data: {
    studentId,
    date: sheetDate,
    status: 'DRAFT',
    source: 'COACH',
    items: { create: toItemRows(items) },
  },
  include: SHEET_INCLUDE,
});
res.status(201).json(sheet);
} catch (error) {
  if (error.code === 'P2002') {
    return res.status(409).json({ error: 'A sheet already exists for this student on this date' });
  }
```

- Línea 1-4: el alumno tiene que ser del profesor del token. `profile?.coachId` da `undefined` si el
  perfil no existe, así que "no existe" y "no es tuyo" responden igual (403), como en J4.
- `items: { create: ... }`: el create anidado; los ítems se insertan en la misma transacción.
- `toItemRows` numera `order` según la posición en el array: el cliente no puede mandar dos ítems con
  el mismo orden.
- `include: SHEET_INCLUDE`: la respuesta ya trae los ítems ordenados y el nombre de cada ejercicio.
- `catch`… `P2002`: es el índice único hablando. No preguntamos antes porque esa pregunta tiene una
  condición de carrera; el `INSERT` contra el índice no.

### 3. Una transición de estado (`POST /sheets/:id/submit`)

```js
const sheet = await findSheetWithCoach(id);
if (!sheet) {
  return res.status(404).json({ error: 'Sheet not found' });
}
if (sheet.student.studentProfile?.coachId !== req.user.id) {
  return res.status(403).json({ error: 'Forbidden' });
}
if (sheet.status !== 'DRAFT') {
  return res.status(409).json({
    error: `Only DRAFT sheets can be submitted for review (current status: ${sheet.status})`,
  });
}
const updated = await prisma.dailySheet.update({ where: { id }, data: { status: 'PENDING_REVIEW' }, ... });
```

- `findSheetWithCoach` trae la planilla con `student.studentProfile.coachId`: en una sola query
  sabemos si existe y quién es el profesor de ese alumno.
- 404 → 403 → 409, en ese orden: primero "¿existe?", después "¿es tuya?", recién después "¿se puede
  en este estado?". Si chequeáramos el estado antes del permiso, un profesor ajeno podría averiguar el
  estado de planillas que no son suyas mirando el mensaje de error.
- El mensaje del 409 dice el estado actual: al cliente le sirve para entender qué pasó.
- Las otras tres transiciones son esta misma forma con otro `if`. Esa repetición es TD-30.

### 4. Aprobar con o sin cambios (`POST /sheets/:id/approve`)

```js
const { items } = req.body ?? {};
const hasChanges = items !== undefined;
...
if (hasChanges) {
  await prisma.sheetItem.deleteMany({ where: { sheetId: id } });
  await prisma.sheetItem.createMany({
    data: toItemRows(items).map((row) => ({ ...row, sheetId: id })),
  });
}
const updated = await prisma.dailySheet.update({
  where: { id },
  data: {
    status: 'APPROVED',
    approvedWithoutChanges: !hasChanges,
    reviewedById: req.user.id,
    reviewedAt: new Date(),
  },
  include: SHEET_INCLUDE,
});
```

- `req.body ?? {}`: sin body, `req.body` es `undefined` y el destructuring explotaría.
- `items !== undefined`: no mandar `items` = "apruebo como está". Mandar `items: []` o algo mal formado
  no es lo mismo: entra en la validación y da 400.
- `deleteMany` + `createMany`: reemplazar todos los ítems es más simple que calcular qué cambió.
  `createMany` (a diferencia del create anidado) no admite relaciones, por eso pasamos `sheetId` a mano.
- Tres `await` sueltos = tres commits independientes. Ese es el problema de la sección de arriba.
- `approvedWithoutChanges: !hasChanges`: el dato de la métrica. Ojo: "mandó ítems" no garantiza "cambió
  algo" (podría mandar los mismos); para J5 alcanza.
- `reviewedById` sale del token, nunca del body.

### 5. La regla de pertenencia en el rango (`GET /students/:id/sheets`)

```js
if (role === 'STUDENT' && id !== currentUserId) {
  return res.status(403).json({ error: 'Forbidden' });
}
if (role === 'COACH') {
  const profile = await prisma.studentProfile.findUnique({ where: { userId: id } });
  if (profile?.coachId !== currentUserId) {
    return res.status(403).json({ error: 'Forbidden' });
  }
}
const sheets = await prisma.dailySheet.findMany({
  where: { studentId: id, date: { gte: from, lte: to } },
  include: SHEET_INCLUDE,
  orderBy: { date: 'asc' },
});
```

- Alumno: alcanza con comparar ids, sin ir a la base.
- Profesor: hay que leer el perfil para saber si el alumno es suyo.
- Admin: no entra en ningún `if`, ve todo.
- Es la **misma regla** que `GET /students/:id/profile` y `GET /sheets/:id`, escrita una vez más a mano.
  Si alguna ruta futura se la olvida, hay un IDOR (TD-23).
- `gte`/`lte` incluyen los dos extremos.

## Cómo probarlo

```bash
npm run db:up
npm run db:migrate   # aplica create_daily_sheets
npm run db:seed      # deja 96 planillas aprobadas de las últimas 4 semanas
npm run dev
```

Con VS Code: en `requests.http` corré los cuatro "Login como ..." y después la sección **Planillas**
de arriba hacia abajo. Para repetirla desde cero, `npm run db:seed` borra y regenera las planillas de
los alumnos del seed.

Resultados reales de la verificación con curl (ids recortados):

```
### 1. Crear planilla (coach1 -> student1, 2026-12-14)
{"id":"0943ad9c-...","date":"2026-12-14T00:00:00.000Z","status":"DRAFT","source":"COACH",
 "approvedWithoutChanges":null,"items":[{"order":1,"sets":5,"reps":5,"weightKg":"145","targetRpe":8,
 "exercise":{"name":"Sentadilla con barra"}}, {... "Press de banca plano"}, {... "weightKg":null, "Dominadas"}]}
201

### 2. ERROR: crear la misma planilla otra vez
{"error":"A sheet already exists for this student on this date"}            -> HTTP 409
### 3. ERROR: aprobar una planilla en DRAFT
{"error":"Only sheets pending review can be approved (current status: DRAFT)"} -> HTTP 409
### 4. Enviar a revisión
{ id: '0943ad9c-...', status: 'PENDING_REVIEW' }                            -> HTTP 200
### 5. ERROR: rechazar sin motivo
{"error":"reason is required and must be a non-empty string"}               -> HTTP 400
### 6. Aprobar con cambios (baja la sentadilla, saca dominadas, agrega face pull)
{"status":"APPROVED","approvedWithoutChanges":false,"reviewedById":"00a882d3-...",
 "reviewedAt":"2026-12-13T23:13:10.389Z","items":[...3 ítems nuevos...]}  -> HTTP 200
### 7. ERROR: aprobarla de nuevo (ya está APPROVED)
{"error":"Only sheets pending review can be approved (current status: APPROVED)"} -> HTTP 409
### 8. GET /sheets/:id como el alumno dueño (student1)
APPROVED false [ '1. Sentadilla con barra 5x3 142.5kg RPE8',
                 '2. Press de banca plano 5x5 97.5kg RPE8',
                 '3. Face pull 3x12 24kg RPE7' ]                           -> HTTP 200
### 9. ERROR: student2 viendo la planilla de student1
{"error":"Forbidden"}                                                       -> HTTP 403
### 10. ERROR: student2 listando las planillas de student1
{"error":"Forbidden"}                                                       -> HTTP 403
### 11. student1 lista sus planillas de diciembre (resumen)
2026-12-01 APPROVED sinCambios=false 5 ítems
2026-12-03 APPROVED sinCambios=true 5 ítems
...
2026-12-11 APPROVED sinCambios=true 5 ítems
2026-12-14 APPROVED sinCambios=false 3 ítems                                -> HTTP 200
### 12. ERROR: rango inválido (fecha inexistente 2026-02-31)
{"error":"from and to are required and must be dates in YYYY-MM-DD format"} -> HTTP 400
### 13. Ciclo de rechazo
{ status: 'REJECTED', rejectionReason: 'Viene de competir el sábado: hacé una semana de descarga.',
  approvedWithoutChanges: null }                                            -> HTTP 200
### 14. ERROR: coach2 intenta enviar una planilla de un alumno de coach1
{"error":"Forbidden"}                                                       -> HTTP 403
### 15. ERROR: borrar un ejercicio usado en planillas
{"error":"Exercise is used in training sheets"}                             -> HTTP 409
extra: aprobar sin body → [200, 'APPROVED', approvedWithoutChanges: true]
extra: targetRpe 11 → 400 "items[0].targetRpe must be an integer between 1 and 10"
extra: exerciseId inexistente → 400 "Exercise 00000000-... does not exist"
```

> Nota: si mandás acentos con `curl` desde Git Bash en Windows, pueden llegar mal codificados (la
> consola no manda UTF-8). No es la API: con `requests.http` o con `fetch` desde Node llegan bien.

Progresión del seed (sentadilla de Sofía, avanzada/fuerza): 132.5 → 137.5 → 140 → 142.5 kg en cuatro
semanas, dos veces por semana.

## Preguntas de entrevista

**1. ¿Por qué usar un índice único para "una planilla por día" en lugar de consultar antes de insertar?**
Porque "consultar y después insertar" no es atómico: dos requests simultáneos pueden ver los dos que no
existe y los dos insertar. El índice único lo hace cumplir la base, que serializa los inserts sobre
esa clave; el segundo falla con una violación de unicidad (P2002 en Prisma) que traducimos a 409.

**2. ¿Qué es una transacción y qué garantiza?**
Un grupo de operaciones que se ejecutan como una unidad. Garantiza ACID: **atomicidad** (todo o
nada), **consistencia** (las restricciones se cumplen al final), **aislamiento** (otras transacciones
no ven estados intermedios, según el nivel) y **durabilidad** (una vez confirmada, sobrevive a una
caída). En Prisma se usa `prisma.$transaction([...])` o `prisma.$transaction(async (tx) => {...})`.

**3. ¿Qué es un *lost update* y cómo se evita?**
Dos procesos leen el mismo dato, cada uno decide en base a lo que leyó y los dos escriben: la segunda
escritura pisa a la primera. Se evita haciendo que la escritura sea condicional al estado leído
(`UPDATE ... WHERE id = $1 AND status = 'PENDING_REVIEW'` y chequear cuántas filas cambió),
con *optimistic locking* (una columna `version` que se incrementa y se compara), o con un bloqueo
pesimista (`SELECT ... FOR UPDATE` dentro de una transacción).

**4. ¿Por qué guardar pesos como `DECIMAL` y no como `FLOAT`?**
Los `FLOAT` son binarios y no representan exactamente muchos decimales (0.1, por ejemplo), lo que
produce errores de redondeo al sumar o comparar. `DECIMAL(p, s)` guarda el número exacto con `s`
decimales. Es lo mismo que se usa para dinero. El costo es que en JS llega como objeto o string, no
como `number`.

**5. ¿Qué código HTTP devolvés cuando una transición de estado no es válida y por qué?**
409 Conflict: el request es válido en forma (no es 400), el usuario tiene permiso (no es 403) y el
recurso existe (no es 404), pero la operación choca con el estado actual del recurso. Algunos equipos
usan 422 (*Unprocessable Content*); lo importante es ser consistente y que el mensaje diga el estado
actual para que el cliente sepa qué hacer.
