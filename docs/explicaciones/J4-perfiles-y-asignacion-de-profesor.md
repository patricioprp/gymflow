# J4 — Perfiles de alumno y asignación de profesor

**Nivel:** Junior

## Qué se construyó y por qué

Para armar la planilla diaria de un alumno (próximos prompts) primero hay que saber **para qué entrena**,
**qué experiencia tiene** y **qué días viene**. Y como cada planilla la revisa *su* profesor, cada
alumno tiene que tener un profesor asignado. J4 agrega eso, con una regla nueva: ya no alcanza con
mirar el rol, hay que mirar **de quién es** el dato.

- **Modelo `StudentProfile`** (tabla `student_profiles`) con tres enums nuevos (`Goal`,
  `ExperienceLevel`, `Weekday`) y la migración `create_student_profiles`.
- **`src/routes/students.js`**:
  - `PUT /students/me/profile` (STUDENT): crea o actualiza su perfil, con validación manual.
  - `GET /students/:id/profile`: lo ve el propio alumno, su profesor o un admin; el resto, 403.
  - `PATCH /students/:id/coach` (ADMIN): asigna (o quita, con `null`) el profesor; 400 si no es COACH.
  - `GET /coaches/me/students` (COACH): sus alumnos con nombre, email y perfil, paginado con `?page` y
    `?limit` (máximo 50).
- **`src/routes/admin.js`**: `POST /admin/coaches` (ADMIN) crea un usuario COACH.
- **Seed**: seis perfiles distintos; `student1`–`3` con `coach1` y `student4`–`6` con `coach2`.
- **`requests.http`** con todos los casos (incluidos los 403) y nota en el README.

## Conceptos desde cero

### Relación 1 a 1 y 1 a N
- **1 a 1**: un usuario tiene **como mucho un** perfil. Lo logramos haciendo que la clave primaria del
  perfil sea el mismo `user_id`: como una PK no se puede repetir, la base impide un segundo perfil.
- **1 a N**: un profesor tiene **muchos** alumnos. La columna `coach_id` vive del lado "muchos"
  (el perfil): cada perfil apunta a un profesor, y "los alumnos de X" es `WHERE coach_id = X`.

### Foreign key (clave foránea)
`coach_id` es una FK a `users.id`: Postgres no deja guardar un `coach_id` que no exista en `users`.
Ojo: la FK solo garantiza que **exista un usuario**, no que sea profesor. Por eso la ruta chequea el rol.

### Dos relaciones al mismo modelo
`StudentProfile` se relaciona dos veces con `User` (el alumno dueño y su profesor). Prisma no puede
adivinar cuál es cuál, así que cada relación lleva un nombre (`"StudentProfile"` y `"CoachStudents"`)
que aparece en los dos lados. Del lado de `User`, `studentProfile` y `coachedStudents` no son columnas:
son "lados virtuales" que sirven para navegar en las queries (`include`).

### `onDelete`: qué pasa con los hijos cuando se borra el padre
| Opción | Qué hace | Dónde la usamos |
|---|---|---|
| `Cascade` | Borra también las filas que apuntan al padre. | `user_id`: sin usuario, el perfil no tiene sentido. |
| `SetNull` | Pone la FK en `NULL`. | `coach_id`: si se va el profesor, el alumno queda sin asignar, no pierde su perfil. |
| `Restrict` | Impide borrar el padre mientras tenga hijos. | (no lo usamos) |

### Arrays de enum en Postgres
`trainingDays Weekday[]` se guarda en **una sola columna** de tipo `"Weekday"[]`. Postgres soporta
arrays nativos y, como el elemento es un enum, rechaza cualquier valor que no sea un día válido.
Alternativa clásica: una tabla `training_days(user_id, day)`; acá no hace falta porque siempre leemos
y escribimos los días juntos. Detalle: la columna quedó sin `NOT NULL` en el SQL (Prisma lo genera así
para las listas), aunque desde Prisma siempre es un array.

### `upsert` y por qué PUT y no POST
`upsert` es "si existe, actualizá; si no, creá", en una sola operación. Encaja con **PUT**, que en
HTTP significa "dejá el recurso exactamente así": mandar el mismo PUT dos veces deja el mismo resultado
(es **idempotente**). Un POST repetido, en cambio, normalmente crearía dos cosas. Como PUT reemplaza
todo, si `notes` no viene, queda en `null`.

### Regla de pertenencia e IDOR
`requireRole` responde "¿tu rol puede hacer esto?". Pero un alumno **puede** ver perfiles... solo el
suyo. Eso es **autorización a nivel de objeto**: hay que comparar el usuario del token con el dueño del
dato. Olvidarse de esto es la vulnerabilidad n.º 1 del OWASP API Top 10 (*Broken Object Level
Authorization*, también llamada **IDOR**: *Insecure Direct Object Reference*): cambiás el id de la URL
y ves datos de otro.

Otra defensa del mismo tipo: en `PUT /students/me/profile` el id sale **del token**, nunca de la URL
ni del body. No hay forma de pedir "actualizá el perfil de otro".

### 403 vs 404 cuando no tenés permiso
Si un profesor pide un id que no existe, respondemos **403** y no 404. Si respondiéramos distinto,
podría probar ids y saber cuáles existen (enumeración, como en J3). El admin y el propio alumno sí
reciben 404, porque a ellos no les estamos ocultando nada.

### Paginación por offset
`?page=2&limit=20` → `OFFSET 20 LIMIT 20`: la base salta las primeras 20 filas y devuelve las 20
siguientes. Es lo más simple, pero tiene dos problemas (quedan como deuda):
1. Para saltear 100.000 filas, Postgres igual tiene que recorrerlas: páginas altas son lentas.
2. Si entre página y página se agrega un alumno, todo se corre y un registro aparece dos veces (o
   ninguna). La alternativa es la paginación por **cursor** ("dame los siguientes después de X").

Otras dos claves: un **tope** de `limit` (si no, alguien pide `limit=1000000` y trae la tabla entera) y
un **orden estable** (`name` y, para desempatar, `userId`): sin `ORDER BY`, Postgres no garantiza el
orden y las páginas podrían mezclarse.

### Query params siempre son strings
`req.query.page` llega como `"2"`, no como `2`. Hay que convertir con `Number(...)` y validar:
`Number("abc")` es `NaN` y `Number.isInteger(NaN)` es `false`, así que el 400 sale solo.

### 409 Conflict
Asignar profesor a un alumno **sin perfil** es un pedido bien formado que choca con el estado actual
(no hay perfil donde guardar el `coachId`). Eso es un 409, no un 400 (el body está bien) ni un 404
(el alumno existe).

## Recorrido archivo por archivo

| Archivo | Qué cambió |
|---|---|
| `prisma/schema.prisma` | Enums `Goal`, `ExperienceLevel`, `Weekday`; modelo `StudentProfile` con dos relaciones a `User`, `onDelete` y un índice en `coachId`. En `User`, los lados virtuales `studentProfile` y `coachedStudents`. |
| `prisma/migrations/20261213032639_create_student_profiles/migration.sql` | `CREATE TYPE` de los tres enums, `CREATE TABLE student_profiles`, el índice `student_profiles_coach_id_idx` y las dos FKs (`ON DELETE CASCADE` y `ON DELETE SET NULL`). |
| `src/routes/students.js` | **Nuevo.** Las cuatro rutas de perfiles y profesores, cada una con su `auth`, validación manual y `try/catch`. |
| `src/routes/admin.js` | **Nuevo.** `router.use(auth, requireRole('ADMIN'))` y `POST /admin/coaches`. |
| `src/app.js` | Monta `studentsRouter` en la raíz y `adminRouter` en `/admin`. |
| `prisma/seed.js` | Guarda los usuarios en `usersByEmail` y hace `upsert` de seis perfiles con su profesor. |
| `requests.http` | Logins de admin y de `student4`, ids tomados de la respuesta del login y todos los casos nuevos. |
| `README.md` | Qué alumnos tiene cada profesor en el seed. |

## Fragmentos clave

### 1. El modelo (`prisma/schema.prisma`)

```prisma
model StudentProfile {
  userId              String          @id @map("user_id") @db.Uuid
  user                User            @relation("StudentProfile", fields: [userId], references: [id], onDelete: Cascade)
  coachId             String?         @map("coach_id") @db.Uuid
  coach               User?           @relation("CoachStudents", fields: [coachId], references: [id], onDelete: SetNull)
  goal                Goal
  experienceLevel     ExperienceLevel @map("experience_level")
  trainingDaysPerWeek Int             @map("training_days_per_week")
  trainingDays        Weekday[]       @map("training_days")
  notes               String?
  createdAt           DateTime        @default(now()) @map("created_at")
  updatedAt           DateTime        @updatedAt @map("updated_at")

  @@index([coachId])
  @@map("student_profiles")
}
```

- `userId ... @id`: la PK es el id del usuario → como mucho un perfil por usuario (1 a 1).
- `user ... @relation("StudentProfile", fields: [userId], references: [id], onDelete: Cascade)`: "la
  columna `userId` de esta tabla apunta a `id` de `User`". El nombre distingue esta relación de la otra.
- `coachId String?`: el `?` la hace opcional (`NULL`): un alumno puede no tener profesor todavía.
- `coach ... onDelete: SetNull`: si se borra el profesor, `coach_id` pasa a `NULL`.
- `trainingDays Weekday[]`: array de enum en una columna.
- `updatedAt @updatedAt`: Prisma lo completa solo en cada `update`.
- `@@index([coachId])`: Postgres crea índice para PKs y `@unique`, **no** para FKs.

### 2. La regla de pertenencia (`GET /students/:id/profile`)

```js
if (role === 'STUDENT' && id !== currentUserId) {
  return res.status(403).json({ error: 'Forbidden' });
}

const profile = await prisma.studentProfile.findUnique({
  where: { userId: id },
  include: {
    user: { select: PUBLIC_USER_FIELDS },
    coach: { select: PUBLIC_USER_FIELDS },
  },
});

if (role === 'COACH' && profile?.coachId !== currentUserId) {
  return res.status(403).json({ error: 'Forbidden' });
}

if (!profile) {
  return res.status(404).json({ error: 'Profile not found' });
}
```

- Primer `if`: un alumno que pide otro id se corta **antes** de ir a la base: no hace falta.
- `findUnique` con `include`: trae el perfil y, con un JOIN, los datos públicos del alumno y del
  profesor. `select` elige campo por campo, así `passwordHash` nunca sale.
- Segundo `if`: para un profesor sí hay que mirar el perfil. `profile?.coachId` usa *optional
  chaining*: si `profile` es `null`, da `undefined`, que es distinto del id del profesor → 403. Así
  "no existe" y "no es tuyo" se ven iguales para él.
- Llega al `404` solo el admin o el propio alumno sin perfil todavía.
- Un admin pasa todos los `if` sin restricción: la regla es "si no sos el alumno ni su profesor, tenés
  que ser admin", escrita al revés.

### 3. Validación y upsert (`PUT /students/me/profile`)

```js
if (!Number.isInteger(trainingDaysPerWeek) || trainingDaysPerWeek < 1 || trainingDaysPerWeek > 7) {
  return res.status(400).json({ error: 'trainingDaysPerWeek must be an integer between 1 and 7' });
}
if (!Array.isArray(trainingDays) || !trainingDays.every((day) => WEEKDAYS.includes(day))) { ... }
if (new Set(trainingDays).size !== trainingDays.length) { ... }
if (trainingDays.length !== trainingDaysPerWeek) { ... }

const data = {
  goal,
  experienceLevel,
  trainingDaysPerWeek,
  trainingDays: WEEKDAYS.filter((day) => trainingDays.includes(day)),
  notes: notes?.trim() || null,
};

const profile = await prisma.studentProfile.upsert({
  where: { userId: req.user.id },
  update: data,
  create: { ...data, userId: req.user.id },
});
```

- `Number.isInteger` rechaza `"3"`, `2.5` y `NaN` de un saque.
- `every(...)`: todos los elementos tienen que ser días válidos.
- `new Set(...)`: un Set no admite repetidos; si achica, había duplicados (`["MON","MON"]`).
- Largo igual a `trainingDaysPerWeek`: los dos campos tienen que contar lo mismo.
- `WEEKDAYS.filter(...)`: recorre la semana en orden y se queda con los elegidos → `["FRI","MON"]` se
  guarda como `["MON","FRI"]`.
- `notes?.trim() || null`: si no vino o es solo espacios, `null`.
- `upsert`: `where` busca por el id **del token**; si existe aplica `update`, si no, `create`.
  `coachId` no está en `data`: el alumno no puede elegir ni cambiar su profesor.

### 4. Asignar profesor (`PATCH /students/:id/coach`)

```js
const student = await prisma.user.findUnique({
  where: { id },
  include: { studentProfile: true },
});

if (!student || student.role !== 'STUDENT') {
  return res.status(404).json({ error: 'Student not found' });
}
if (!student.studentProfile) {
  return res.status(409).json({ error: 'Student must create a profile before being assigned a coach' });
}

if (coachId !== null) {
  const coach = await prisma.user.findUnique({ where: { id: coachId } });
  if (!coach || coach.role !== 'COACH') {
    return res.status(400).json({ error: 'coachId must belong to a user with role COACH' });
  }
}

const profile = await prisma.studentProfile.update({
  where: { userId: id },
  data: { coachId },
  ...
});
```

- `include: { studentProfile: true }`: con un solo viaje traemos el usuario y su perfil (lado virtual).
- Si el id no es de un alumno → 404: desde el punto de vista de "alumnos", no existe.
- Sin perfil → 409 (ver conceptos).
- Si `coachId` no es `null`, buscamos ese usuario y exigimos rol `COACH`. Es el 400 que pide el prompt:
  la FK aceptaría el id de otro alumno, la regla de negocio no.
- `coachId: null` es la forma de desasignar.

### 5. Paginación (`GET /coaches/me/students`)

```js
const limit = Math.min(requestedLimit, MAX_PAGE_SIZE);
const where = { coachId: req.user.id };

const [profiles, total] = await prisma.$transaction([
  prisma.studentProfile.findMany({
    where,
    include: { user: { select: PUBLIC_USER_FIELDS } },
    orderBy: [{ user: { name: 'asc' } }, { userId: 'asc' }],
    skip: (page - 1) * limit,
    take: limit,
  }),
  prisma.studentProfile.count({ where }),
]);

res.status(200).json({ data, page, limit, total, totalPages: Math.ceil(total / limit) });
```

- `Math.min(..., 50)`: el tope. Si pedís 500, se usan 50 y la respuesta lo dice (`limit: 50`).
- `where` usa el id **del token**: un profesor solo ve sus alumnos, sin forma de pedir los de otro.
- `$transaction([...])`: corre la página y el conteo en la misma transacción, para que `total` sea
  coherente con los datos devueltos.
- `orderBy` por el nombre del **usuario** (una relación) y desempate por `userId`.
- `skip`/`take` son `OFFSET`/`LIMIT`. Página 2 con `limit=2` → saltear 2, tomar 2.
- `totalPages` le sirve al frontend para dibujar el paginador.

## Cómo probarlo

```bash
npm run db:up
npm run db:migrate   # aplica create_student_profiles
npm run db:seed      # perfiles y asignaciones
npm run dev
```

Con curl (Git Bash):

```bash
login() { curl -s localhost:3000/auth/login -H 'Content-Type: application/json' \
  -d "{\"email\":\"$1\",\"password\":\"Gymflow123!\"}"; }

S1=$(login student1@gymflow.dev | node -pe 'JSON.parse(require("fs").readFileSync(0)).token')
S1ID=$(login student1@gymflow.dev | node -pe 'JSON.parse(require("fs").readFileSync(0)).user.id')

curl localhost:3000/students/$S1ID/profile -H "Authorization: Bearer $S1"
```

Resultados reales de la verificación (ids recortados):

```
=== 1) student1 ve SU perfil
{"userId":"8d49ecf5-...","coachId":"00a882d3-...","goal":"STRENGTH","experienceLevel":"ADVANCED",
 "trainingDaysPerWeek":4,"trainingDays":["MON","TUE","THU","FRI"],"notes":"Compite en powerlifting. ...",
 "user":{"name":"Sofía Pérez",...},"coach":{"name":"Laura Fernández",...}}
[HTTP 200]
=== 2) student1 ve el de student4
{"error":"Forbidden"}
[HTTP 403]
=== 3) coach1 ve a student4 (de coach2)
{"error":"Forbidden"}
[HTTP 403]
=== 4) admin ve a student4
{"userId":"2eefcd30-...","goal":"GENERAL_FITNESS","experienceLevel":"BEGINNER","trainingDaysPerWeek":2,
 "trainingDays":["TUE","THU"],...,"coach":{"name":"Martín Gómez",...}}
[HTTP 200]
=== extra: coach1 ve a student1 (suyo)
[HTTP 200]
=== extra: coach1 /coaches/me/students?page=2&limit=2
{"data":[{"name":"Valentina López","email":"student3@gymflow.dev","profile":{...}}],
 "page":2,"limit":2,"total":3,"totalPages":2}
=== extra: limit=500 se recorta
{"names":["Lucas Rodríguez","Sofía Pérez","Valentina López"],"limit":50,"total":3}
=== extra: page=abc
{"error":"page must be a positive integer"} [HTTP 400]
```

Y los de asignación y alta de profesores:

```
--- asignar coach a otro alumno       {"error":"coachId must belong to a user with role COACH"} [400]
--- alumno sin perfil                 {"error":"Student must create a profile before being assigned a coach"} [409]
--- asignar ok                        {...,"coach":{"name":"Laura Fernández",...}} [200]
--- coach intenta asignar             {"error":"Forbidden"} [403]
--- crear coach                       {"id":"...","email":"coach.temp@gymflow.dev","role":"COACH",...} [201]
--- repetido                          {"error":"Email already registered"} [409]
--- POST /admin/coaches como coach    {"error":"Forbidden"} [403]
--- PUT con días que no coinciden     {"error":"trainingDays must have exactly trainingDaysPerWeek days"} [400]
```

Con VS Code: en `requests.http` corré los cuatro "Login como ..." y después la sección **Perfiles** y
**Profesores**. `npm run db:seed` deja las asignaciones como estaban si las cambiaste.

## Preguntas de entrevista

**1. ¿Qué es IDOR (o BOLA) y cómo lo evitaste en esta API?**
Es cuando la API valida *quién sos* pero no *si el objeto que pedís es tuyo*: cambiando el id de la URL
accedés a datos ajenos. Lo evitamos con la regla de pertenencia (comparar el id del token con el dueño
del perfil o con su `coachId`) y, en las rutas `/me`, tomando el id del token en lugar de la URL o el
body, de modo que ni siquiera se puede *pedir* el dato de otro.

**2. ¿Por qué el profesor recibe 403 y no 404 cuando pide un perfil que no existe?**
Porque si "no existe" (404) y "no es tuyo" (403) respondieran distinto, un profesor podría probar ids
y averiguar qué alumnos existen. Para quien no tiene permiso, las dos situaciones tienen que verse
iguales. El admin, que puede ver todo, sí recibe 404.

**3. ¿Qué problemas tiene la paginación por offset y qué alternativa hay?**
`OFFSET n` obliga a la base a recorrer y descartar `n` filas, así que las páginas altas se vuelven
lentas; y si entre dos pedidos se inserta o borra una fila, los resultados se corren (duplicados o
faltantes). La alternativa es paginar por cursor (*keyset*): "dame los siguientes después de
`(name, id)` = X", que usa el índice y no depende de la posición.

**4. ¿Cuándo usarías `onDelete: Cascade` y cuándo `SetNull`?**
`Cascade` cuando el hijo no tiene sentido sin el padre (el perfil sin su usuario). `SetNull` cuando el
hijo sigue siendo válido y la relación es opcional (un alumno sin profesor). Para datos que no se
pueden perder, como historial o pagos, suele ser mejor `Restrict` o un borrado lógico.

**5. ¿Por qué `PUT /students/me/profile` y no `POST`?**
Porque la operación es "dejá mi perfil exactamente así", que es la semántica de PUT: reemplaza el
recurso completo y es idempotente (repetirla no cambia el resultado). Además la URL identifica al
recurso (`/me/profile`, hay uno solo por alumno). POST se usa para crear recursos nuevos en una
colección y, repetido, normalmente crea duplicados.
