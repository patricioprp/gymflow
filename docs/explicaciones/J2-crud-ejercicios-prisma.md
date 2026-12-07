# J2 — CRUD de ejercicios con PostgreSQL y Prisma

**Nivel:** Junior

## Qué se construyó y por qué

- **PostgreSQL 17 en Docker** (`docker-compose.yml`): base `gymflow`, usuario y contraseña `gymflow`, puerto 5432, volumen con nombre y healthcheck con `pg_isready`.
- **Prisma 7.10.1** (la última estable; la etiqueta `latest` de npm apunta hoy a un *release candidate* de Prisma 8, así que la instalamos con la versión exacta). Incluye:
  - el ORM;
  - el **driver adapter** de Postgres (`@prisma/adapter-pg`), obligatorio desde Prisma 7;
  - el cliente generado dentro de `src/generated/prisma`.
- **Modelo `Exercise`** y la migración `create_exercises`, ya aplicada.
- **`src/db.js`**: una única instancia de `PrismaClient`, que loguea las queries en desarrollo.
- **`src/routes/exercises.js`**: CRUD completo (`GET`, `GET /:id`, `POST`, `PATCH`, `DELETE`) en estilo junior. Prisma se usa directo en las rutas, la validación es manual con `if` y cada ruta tiene su `try/catch`.
- **Seed idempotente** (`prisma/seed.js`): 25 ejercicios reales con `upsert`.
- **`requests.http`**: ejemplos de todos los endpoints para la extensión REST Client, incluidos los casos de error.
- Scripts `db:up`, `db:migrate`, `db:seed` y `db:studio`.

¿Por qué ejercicios primero? Son el catálogo sobre el que después se arman las planillas: una planilla es "qué ejercicios, cuántas series, a qué RPE". Sin catálogo no hay planilla.

## Conceptos desde cero

### Docker y Docker Compose
Docker corre programas en **contenedores**: procesos aislados que traen todo lo que necesitan (acá, Postgres 17). Así no instalás Postgres en Windows, y todos los que clonen el repo tienen exactamente la misma versión. **Compose** describe los contenedores en un YAML y los levanta con un comando.

- **Volumen** (`gymflow-pgdata`): los archivos de un contenedor se pierden cuando se borra el contenedor. El volumen es almacenamiento que vive aparte, así que los datos sobreviven a `docker compose down`. Solo se borran con `down -v`.
- **Healthcheck**: que el contenedor esté "Up" no significa que Postgres ya acepte conexiones, porque tarda unos segundos en inicializarse. `pg_isready` pregunta justamente eso. `docker compose up --wait` (nuestro `db:up`) espera a que el healthcheck dé `healthy`, así que cuando el comando termina, la base ya está lista para migrar.

### ORM y Prisma
Un **ORM** (Object-Relational Mapper) te deja hablar con la base usando objetos de JS en vez de escribir SQL a mano: `prisma.exercise.findMany({ where: { muscleGroup: 'legs' } })` se traduce a un `SELECT ... WHERE`. Prisma tiene tres piezas:

1. **El schema** (`schema.prisma`): describe los modelos. Es la fuente de verdad.
2. **Migrate**: compara el schema con la base y genera **migraciones**, archivos SQL versionados que llevan la base de un estado al siguiente.
3. **El cliente**: código generado a partir del schema, con un método por operación (`findMany`, `create`, ...) y con tipos.

### Qué cambió en Prisma 7 (y por qué el proyecto se ve así)
Si leés tutoriales viejos vas a ver otra cosa. En Prisma 7:
- **La URL de la base ya no va en `schema.prisma`**, sino en `prisma.config.js` (`datasource.url`).
- **El CLI no carga `.env` solo.** Hay que cargarlo en `prisma.config.js`. Nosotros usamos `process.loadEnvFile()`, que es nativo de Node, en vez de `dotenv`.
- **El generador nuevo es `prisma-client`** (antes `prisma-client-js`) y **`output` es obligatorio**: el cliente se genera dentro de tu proyecto, no en `node_modules`.
- **Driver adapters obligatorios**: el cliente ya no trae su propio motor en Rust para conectarse. Usa un driver de JS (`pg`) a través de un adapter (`PrismaPg`).
- **El cliente generado es TypeScript** (`.ts`). Nuestro proyecto es JavaScript, pero Node ≥ 22.18 hace *type stripping*: le borra los tipos al vuelo y lo ejecuta, sin compilar. Por eso subimos `engines.node` a `>=22.18` e importamos `./generated/prisma/client.ts` con la extensión `.ts`.

### Qué es cada archivo que genera/usa Prisma

| Archivo | Qué es | ¿Se commitea? |
|---|---|---|
| `prisma.config.js` | Configuración del CLI: dónde está el schema, dónde van las migraciones, el comando de seed y la URL de la base. | Sí |
| `prisma/schema.prisma` | Los modelos, el generador (qué cliente generar y dónde) y el datasource (qué motor de base). | Sí |
| `prisma/migrations/<fecha>_create_exercises/migration.sql` | El SQL de la migración. Es la historia de la base: en otro entorno se aplica con `prisma migrate deploy`. **No se edita una vez aplicada.** | Sí |
| `prisma/migrations/migration_lock.toml` | Anota el motor (`postgresql`), para evitar aplicar migraciones de Postgres en otro motor por error. | Sí |
| `src/generated/prisma/client.ts` | Punto de entrada: exporta `PrismaClient`. | No (se regenera) |
| `src/generated/prisma/models/Exercise.ts` | Los tipos del modelo y de sus argumentos (`ExerciseWhereInput`, etc.). | No |
| `src/generated/prisma/internal/*` | Implementación interna: la clase del cliente y el namespace `Prisma`. | No |
| `src/generated/prisma/enums.ts`, `models.ts`, `commonInputTypes.ts`, `browser.ts` | Enums (todavía ninguno), reexportación de modelos, tipos de filtros compartidos y una versión del cliente apta para el navegador (solo tipos y enums, sin acceso a la base). | No |

`src/generated/` está en `.gitignore`. Se regenera con `prisma generate`, que corre solo después de `npm install` gracias al script `postinstall`, y también con `npm run db:migrate` (en Prisma 7 `migrate dev` ya no lo hace solo; corregido en J3).

### Migraciones
`npm run db:migrate` (`prisma migrate dev`) hace cuatro cosas:
1. compara el schema con la última migración;
2. escribe un `migration.sql` nuevo con la diferencia;
3. lo aplica en la base;
4. lo registra en la tabla `_prisma_migrations`, para no aplicarlo dos veces.

Es solo para desarrollo. En producción se usa `prisma migrate deploy`, que solo aplica las migraciones pendientes y nunca genera nuevas.

### `@map` y `@@map`
En Postgres la convención es `snake_case` (`muscle_group`) y en JS es `camelCase` (`muscleGroup`). Con `@map` (para columnas) y `@@map` (para tablas) cada lado usa su convención: en el código escribís `muscleGroup` y en la base queda `muscle_group`.

### Pool de conexiones y por qué una sola instancia
Abrir una conexión TCP a Postgres es caro: requiere handshake y autenticación. Por eso se mantiene un **pool**, un grupo de conexiones abiertas que se reusan. Cada `new PrismaClient()` crea **su propio pool**. Si creaste uno por request, en poco tiempo superás el máximo de conexiones de Postgres (100 por defecto) y la base empieza a rechazar clientes. Por eso `src/db.js` exporta **una** instancia. Los módulos ESM se evalúan una sola vez, así que todos los `import prisma from './db.js'` reciben el mismo objeto.

### Códigos HTTP del CRUD
- **200 OK**: lectura o actualización exitosa, con cuerpo.
- **201 Created**: se creó un recurso. Se devuelve el recurso creado, con su `id`.
- **204 No Content**: éxito sin cuerpo. Es típico de `DELETE`.
- **400 Bad Request**: el cliente mandó datos inválidos.
- **404 Not Found**: el recurso no existe.
- **409 Conflict**: el pedido es válido, pero choca con el estado actual (un nombre que ya existe).

### Errores de Prisma: P2002 y P2025
Cuando falla una operación, Prisma lanza un `PrismaClientKnownRequestError` con un `code`:
- **P2002**: se violó una restricción única. Lo traducimos a **409**.
- **P2025**: no se encontró el registro que `update` o `delete` necesitaban. Lo traducimos a **404**.

### Por qué no "consultar antes si existe" (race condition)
El enfoque ingenuo para el 409 es `findUnique({ where: { name } })` → si existe, 409 → si no, `create`. Ese enfoque tiene un problema: entre el `SELECT` y el `INSERT` pasa tiempo, y si llegan dos requests iguales a la vez, **los dos ven que no existe y los dos insertan**. Es una *race condition* (condición de carrera). La única fuente de verdad confiable es el **índice único de Postgres**, que garantiza la unicidad de forma atómica. Por eso insertamos directo y, si Postgres lo rechaza, traducimos el P2002 a 409. Además nos ahorramos una query por request.

### Seed idempotente con `upsert`
Una operación es **idempotente** si hacerla una o N veces deja el mismo resultado. `upsert` busca por un campo único (`name`): si existe, actualiza; si no, crea. Por eso podés correr `npm run db:seed` todas las veces que quieras sin duplicar. Si usáramos `create`, la segunda corrida explotaría con P2002.

### Query params vs route params
- `GET /exercises/:id` → `req.params.id`: identifica **un** recurso.
- `GET /exercises?muscleGroup=legs` → `req.query.muscleGroup`: **filtra** una colección y es opcional.

## El SQL que genera Prisma para el GET con filtro

`GET /exercises?muscleGroup=legs` ejecuta:

```js
prisma.exercise.findMany({ where: { muscleGroup: 'legs' }, orderBy: { name: 'asc' } })
```

y Prisma lo loguea (por el `log: ['query', ...]` de `src/db.js`) así:

```sql
SELECT "public"."exercises"."id", "public"."exercises"."name",
       "public"."exercises"."muscle_group", "public"."exercises"."equipment",
       "public"."exercises"."created_at"
FROM "public"."exercises"
WHERE "public"."exercises"."muscle_group" = $1
ORDER BY "public"."exercises"."name" ASC
OFFSET $2
```

Línea por línea:
- **`SELECT` con todas las columnas explícitas**: Prisma nunca usa `SELECT *`. Pide exactamente los campos del modelo, así el resultado siempre coincide con los tipos generados aunque la tabla tenga columnas extra.
- **`"public"."exercises"."muscle_group"`**: nombres totalmente calificados (esquema.tabla.columna) y entre comillas dobles. `public` es el esquema por defecto de Postgres. Las comillas respetan mayúsculas y evitan choques con palabras reservadas. Fijate que dice `muscle_group`: es el `@map` en acción.
- **`WHERE ... = $1`**: el valor `'legs'` **no se pega en el texto del SQL**, sino que viaja aparte como parámetro (`$1`). Esto es una **query parametrizada**, y es lo que hace imposible la **inyección SQL**: aunque alguien mande `legs' OR 1=1 --`, Postgres lo trata como un string literal, nunca como código. (Igual, en nuestra ruta ese valor ni llega a la base, porque la validación lo rechaza con un 400.)
- **`ORDER BY ... name ASC`**: viene de `orderBy`. Sin `ORDER BY`, SQL **no garantiza ningún orden**: dos ejecuciones podrían devolver las filas distinto.
- **`OFFSET $2`**: Prisma lo agrega siempre (con valor 0) porque arma la query con soporte de paginación. No cambia el resultado.

Comparalo con el **GET sin filtro**: `muscleGroup` es `undefined`, Prisma ignora esa condición y el `WHERE` queda como `WHERE 1=1` (siempre verdadero, o sea, sin filtrar):

```sql
SELECT ... FROM "public"."exercises" WHERE 1=1 ORDER BY "public"."exercises"."name" ASC OFFSET $1
```

Detalle de rendimiento: `muscle_group` no tiene índice, así que Postgres recorre la tabla entera (*seq scan*). Con 25 filas no importa nada. Lo anotamos como deuda para cuando el catálogo crezca.

## Recorrido archivo por archivo

- **`docker-compose.yml`**: el servicio `postgres` con imagen `postgres:17`, credenciales por variables de entorno del contenedor, puerto 5432 mapeado al host, volumen `gymflow-pgdata` y healthcheck `pg_isready`.
- **`.env` / `.env.example`**: se agregan `DATABASE_URL` y `NODE_ENV=development`. Este último activa el log de queries.
- **`prisma.config.js`**: carga `.env`, apunta al schema y a la carpeta de migraciones, define el comando de seed y lee `DATABASE_URL` con `env()`, que falla con un mensaje claro si no está definida.
- **`prisma/schema.prisma`**: generador `prisma-client` en ESM con salida a `src/generated/prisma`, datasource `postgresql` y el modelo `Exercise`.
- **`prisma/migrations/...`**: la migración `create_exercises`, que crea la tabla y el índice único `exercises_name_key`.
- **`src/db.js`**: crea el adapter `PrismaPg` con la URL y exporta un único `PrismaClient`.
- **`src/routes/exercises.js`**: las cinco rutas del CRUD.
- **`src/app.js`**: suma `express.json()` (para leer `req.body`) y monta el router en `/exercises`.
- **`prisma/seed.js`**: lista de 25 ejercicios, `upsert` por cada uno, cuenta el total y desconecta.
- **`requests.http`**: requests listos para hacer click, con la respuesta del `POST` encadenada al `GET`/`PATCH`/`DELETE`.
- **`package.json`**: dependencias de Prisma con versión exacta, los scripts `db:*`, `postinstall` y `engines.node >=22.18`.

## Fragmentos clave

### 1. La instancia única de Prisma (`src/db.js`)

```js
const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });

const prisma = new PrismaClient({
  adapter,
  log: process.env.NODE_ENV === 'development' ? ['query', 'warn', 'error'] : ['warn', 'error'],
});

export default prisma;
```

- **Línea 1:** crea el adapter. `PrismaPg` envuelve al driver `pg` y abre un pool de conexiones hacia la URL. La URL sale de `process.env`, que llena `--env-file=.env`.
- **Líneas 3-6:** crea **el** cliente y le pasa el adapter, que es obligatorio en Prisma 7. `log` decide qué se imprime: en desarrollo, cada query SQL; en producción, solo warnings y errores, porque loguear cada query ahí sería ruido y costo.
- **Línea 8:** se exporta la instancia, no la clase. Quien importe este módulo no puede (ni tiene que) crear otra.

### 2. 409 sin consultar antes (`POST /exercises`)

```js
    const exercise = await prisma.exercise.create({
      data: { name: name.trim(), muscleGroup, equipment: equipment?.trim() || null },
    });

    res.status(201).json(exercise);
  } catch (error) {
    if (error.code === 'P2002') {
      return res.status(409).json({ error: 'An exercise with that name already exists' });
    }
    console.error(error);
    res.status(500).json({ error: 'Internal server error' });
  }
```

- **`create`** intenta el `INSERT` directo, sin `findUnique` previo, para evitar la race condition.
- **`name.trim()`** evita que `"Burpees "` y `"Burpees"` sean dos ejercicios distintos.
- **`equipment?.trim() || null`**: si `equipment` es `undefined` o `null`, el `?.` corta y da `undefined`. Si es `""` o `"   "`, el trim da `""`. En todos esos casos el `|| null` lo convierte en `null`, así "sin equipamiento" se guarda siempre igual.
- **`201`** + el objeto creado: el cliente necesita el `id` que generó la base.
- **`error.code === 'P2002'`**: Postgres rechazó el `INSERT` por el índice único. Lo convertimos en un 409 con un mensaje claro.
- **Cualquier otro error** es un problema nuestro, no del cliente: lo logueamos completo para depurar, pero al cliente le devolvemos un 500 genérico. Nunca le mandes el stack trace al cliente, porque le revelás detalles internos.

### 3. PATCH: actualización parcial

```js
    const data = {};
    if (name !== undefined) data.name = name.trim();
    if (muscleGroup !== undefined) data.muscleGroup = muscleGroup;
    if (equipment !== undefined) data.equipment = equipment?.trim() || null;

    const exercise = await prisma.exercise.update({ where: { id }, data });
```

- `PATCH` significa "cambiá **solo** lo que te mando". `PUT`, en cambio, significa "reemplazá el recurso entero".
- Armamos `data` con los campos que vinieron. Ojo con la diferencia: **`undefined`** quiere decir "no lo mandó, no lo toques", y **`null`** quiere decir "borralo". Por eso `{ "equipment": null }` le saca el equipamiento a un ejercicio.
- `update` lanza **P2025** si el id no existe (no devuelve `null` como `findUnique`), y en el catch lo convertimos en un 404. También puede lanzar **P2002** si el nuevo nombre ya lo usa otro ejercicio.

### 4. El filtro opcional (`GET /exercises`)

```js
    const { muscleGroup } = req.query;

    if (muscleGroup !== undefined && !MUSCLE_GROUPS.includes(muscleGroup)) {
      return res.status(400).json({ error: `muscleGroup must be one of: ${MUSCLE_GROUPS.join(', ')}` });
    }

    const exercises = await prisma.exercise.findMany({
      where: { muscleGroup },
      orderBy: { name: 'asc' },
    });
```

- `req.query` tiene los parámetros de la URL, ya decodificados por Express.
- Si mandan el filtro, tiene que ser uno de los 7 grupos válidos. Si no, 400. Devolver `[]` para `?muscleGroup=glutes` escondería un error del cliente: parecería que no hay ejercicios, cuando en realidad el filtro estaba mal escrito.
- `where: { muscleGroup: undefined }` → Prisma **ignora** esa clave, así que la misma línea sirve con y sin filtro. Es una particularidad de Prisma que conviene conocer: `undefined` = "no filtrar", `null` = "filtrar los que son NULL".
- El `return` antes de `res.status(400)` es clave: sin él, la función seguiría ejecutándose e intentaría responder dos veces. Eso da el error `ERR_HTTP_HEADERS_SENT`.

### 5. Seed idempotente (`prisma/seed.js`)

```js
for (const exercise of exercises) {
  await prisma.exercise.upsert({
    where: { name: exercise.name },
    update: { muscleGroup: exercise.muscleGroup, equipment: exercise.equipment },
    create: exercise,
  });
}
await prisma.$disconnect();
```

- **`where`** tiene que usar un campo `@unique` (o el `@id`). Por eso `name` es único.
- **`update`**: si ya existe, sincroniza grupo y equipamiento con lo que dice el seed. Si corregís un dato en el archivo y volvés a correrlo, se actualiza.
- **`create`**: si no existe, lo crea.
- **`await` en el nivel superior**: funciona porque es un módulo ESM (top-level await).
- **`$disconnect()`** cierra el pool. Sin esto, las conexiones abiertas mantienen vivo el event loop y el proceso no termina.

## Cómo probarlo

```bash
npm install              # instala y corre `prisma generate` (postinstall)
npm run db:up            # levanta Postgres y espera a que esté healthy
npm run db:migrate       # aplica migraciones (ya están aplicadas: no hace nada)
npm run db:seed          # 25 ejercicios; correlo dos veces: siguen siendo 25
npm run dev              # API en http://localhost:3000, con el SQL en la consola
npm run db:studio        # UI web para ver/editar la tabla
```

O abrí `requests.http` en VS Code (con la extensión REST Client) y hacé click en *Send Request*.

Resultados reales de esta sesión con curl:

```
POST /exercises {"name":"Prueba curl","muscleGroup":"legs","equipment":"Barra"}  -> 201 {"id":"5750…","name":"Prueba curl",…}
POST /exercises (mismo nombre)                        -> 409 {"error":"An exercise with that name already exists"}
POST /exercises {"name":""}                           -> 400 {"error":"name is required and must be a non-empty string"}
POST /exercises {"muscleGroup":"glutes"}              -> 400 {"error":"muscleGroup must be one of: legs, chest, …"}
POST /exercises {"equipment":42}                      -> 400 {"error":"equipment must be a string or null"}
GET  /exercises                                       -> 200 [ …25 ejercicios… ]
GET  /exercises?muscleGroup=core                      -> 200 [Plancha abdominal, Rueda abdominal]
GET  /exercises?muscleGroup=foo                       -> 400
GET  /exercises/<id>                                  -> 200
GET  /exercises/00000000-0000-0000-0000-000000000000  -> 404 {"error":"Exercise not found"}
GET  /exercises/abc                                   -> 404
PATCH /exercises/<id> {"equipment":null,"muscleGroup":"core"} -> 200 (equipment: null)
PATCH /exercises/<id> {}                              -> 400
PATCH /exercises/<id> {"name":"Burpees"}              -> 409
PATCH /exercises/<id-inexistente>                     -> 404
DELETE /exercises/<id>                                -> 204 (sin cuerpo)
DELETE /exercises/<id> (otra vez)                     -> 404
```

Seed corrido dos veces: las dos dicen `Seed OK: 25 ejercicios procesados, 25 en la base.`, y en Postgres `count(*) = 25`, `count(distinct name) = 25`.

## Preguntas de entrevista

**1. ¿Por qué se exporta una sola instancia de PrismaClient en vez de crear una donde se necesite?**
Porque cada instancia tiene su propio pool de conexiones. Muchas instancias multiplican las conexiones abiertas hasta superar el límite de Postgres (`max_connections`), y entonces la base rechaza clientes. Además desperdician memoria. Una sola instancia compartida reusa el pool. En ESM alcanza con exportarla desde un módulo, porque los módulos se evalúan una sola vez.

**2. Querés devolver 409 si el nombre está repetido. ¿Por qué no hacer un `findUnique` antes del `create`?**
Por la race condition: dos requests simultáneos pueden pasar los dos el chequeo y después insertar los dos. El índice único de la base es lo único que garantiza la unicidad de forma atómica. Lo correcto es insertar y traducir el error de unicidad (P2002 en Prisma, código `23505` en Postgres) a un 409. De paso, te ahorrás una query.

**3. ¿Qué diferencia hay entre `prisma migrate dev` y `prisma migrate deploy`?**
`dev` es para tu máquina: detecta cambios en el schema, **genera** una migración nueva, la aplica, regenera el cliente y puede ofrecer resetear la base si detecta *drift* (diferencias). `deploy` es para CI/producción: **solo aplica** las migraciones pendientes que ya están en el repo, nunca crea nuevas ni resetea nada. Por eso las migraciones se commitean.

**4. ¿Qué es una query parametrizada y cómo previene la inyección SQL?**
Es una query cuyo texto lleva marcadores (`$1`, `$2`) y cuyos valores viajan por separado al motor. La base compila la query primero y después usa los valores **siempre como datos**, nunca como parte del SQL. Así un input como `' OR 1=1 --` es solo un string raro. Prisma parametriza todo automáticamente. El riesgo vuelve si armás SQL concatenando strings con `$queryRawUnsafe`.

**5. ¿Qué significa que un seed sea idempotente y cómo lo lograste?**
Que correrlo una o N veces deja la base en el mismo estado. Usé `upsert` por un campo único (`name`): si el registro existe lo actualiza, si no lo crea. Así no se duplica nada y el seed se puede correr sin miedo en cada setup o en CI. Con `create` la segunda corrida fallaría (P2002), y con `createMany` sin `skipDuplicates` también.
