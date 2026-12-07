# J3 — Usuarios, registro, login con JWT y roles

**Nivel:** Junior

## Qué se construyó y por qué

Hasta J2 cualquiera podía crear o borrar ejercicios. En una app de gimnasio eso no puede ser: el
catálogo lo mantiene el staff, y en los próximos prompts cada alumno va a tener *su* planilla. Para eso
primero la API tiene que saber **quién** hace cada request y **qué puede hacer**.

- **Modelo `User`** con enum `Role` (`STUDENT`, `COACH`, `ADMIN`) y la migración `create_users`.
- **`bcrypt`** para hashear contraseñas y **`jsonwebtoken`** para emitir y verificar tokens.
- **`JWT_SECRET`** aleatorio de 64 caracteres en `.env` (no versionado) y un valor de ejemplo en `.env.example`.
- **`src/routes/auth.js`**: `POST /auth/register`, `POST /auth/login` y `GET /auth/me`.
- **`src/middlewares/auth.js`**: `auth` (autenticación) y `requireRole(...roles)` (autorización).
- **Ejercicios protegidos**: leer requiere estar logueado; crear, editar y borrar requiere `COACH` o `ADMIN`.
- **Seed**: 1 admin, 2 profesores y 6 alumnos, todos con `Gymflow123!` (credenciales en el README).
- **`requests.http`** con login y el token reutilizado en todas las rutas.
- **Fix de `db:migrate`**: ahora corre `prisma migrate dev && prisma generate` (ver más abajo; en J2
  dijimos que `migrate dev` regeneraba el cliente, y en Prisma 7 **ya no lo hace**).

## Conceptos desde cero

### Autenticación vs autorización
- **Autenticación** (*authn*): ¿quién sos? Se resuelve con el login y después con el token.
- **Autorización** (*authz*): ¿tenés permiso para esto? Se resuelve mirando el rol.

Son dos middlewares distintos porque son dos preguntas distintas, y por eso hay dos códigos HTTP:

| Código | Significa | Ejemplo |
|---|---|---|
| **401 Unauthorized** | "No sé quién sos" (el nombre es histórico; en realidad es *unauthenticated*). | Sin token, token vencido o adulterado, credenciales incorrectas. |
| **403 Forbidden** | "Sé quién sos, pero no podés hacer esto". | Un alumno intentando crear un ejercicio. |

### Hash vs cifrado
- **Cifrar** es reversible: con la clave volvés al texto original.
- **Hashear** es de una sola vía: de `Gymflow123!` sale `$2b$10$...`, pero del hash no se puede volver
  a la contraseña.

Las contraseñas se **hashean**, nunca se cifran ni se guardan en texto plano: si alguien roba la base,
no obtiene las contraseñas (que la gente reusa en otros sitios). Para el login no hace falta saber la
contraseña original: se hashea lo que escribió el usuario y se compara.

### Por qué bcrypt y no SHA-256
SHA-256 está diseñado para ser **rápido**: una GPU calcula miles de millones por segundo, así que
probar todas las contraseñas comunes contra un hash robado es trivial. bcrypt está diseñado para ser
**lento a propósito** y además:

- **Sal (*salt*)**: un valor aleatorio distinto por cada hash. Dos usuarios con la misma contraseña
  tienen hashes distintos, y las tablas precalculadas (*rainbow tables*) no sirven.
- **Costo (*cost factor* o *rounds*)**: el `10` de `bcrypt.hash(password, 10)`. Cada +1 **duplica** el
  tiempo. Con 10 tarda ~70–100 ms en esta máquina: imperceptible para un login, carísimo para un atacante.

La sal y el costo quedan guardados **dentro** del hash, por eso no hay columna `salt`:

```
$2b$10$N9qo8uLOickgx2ZMRZoMye IjZAgcfl7p92ldGxad68LJZdL17lhWy
 │   │  └── sal (22 chars)     └── hash (31 chars)
 │   └── costo: 2^10 iteraciones
 └── versión del algoritmo
```

### bcrypt vs bcryptjs
Tienen la misma API (`hash`, `compare`), la diferencia es cómo están hechos:

| | `bcrypt` | `bcryptjs` |
|---|---|---|
| Implementación | Módulo **nativo** en C++ (*addon* de Node). | JavaScript puro. |
| Velocidad | Más rápido. | ~30% más lento. |
| Event loop | Corre en el *thread pool* de libuv: no bloquea el event loop. | Corre en JS: bloquea el event loop mientras calcula. |
| Instalación | Necesita un binario para tu SO/arquitectura. Si no hay uno precompilado, lo compila con `node-gyp` (requiere Python y compilador de C++; en Windows, Visual Studio Build Tools). Es lo que históricamente "daba problemas". | Funciona en cualquier lado sin compilar nada. |

Usamos **`bcrypt` 6**, que trae los binarios precompilados adentro del paquete (`prebuilds/`) y los
carga con `node-gyp-build`: no compiló nada. De hecho npm avisó que no ejecutó el script de
instalación de bcrypt (`npm warn install-scripts bcrypt@6.0.0`) y aun así funciona, justamente porque
el binario ya viene incluido. Si alguna vez falla, cambiar a `bcryptjs` es tocar una línea de import.

### Sesiones vs tokens
Hay dos formas clásicas de "recordar" que alguien se logueó:

- **Sesión**: el servidor guarda "la sesión abc123 es de Patricio" (en memoria, Redis o la base) y le
  manda al navegador una cookie con `abc123`. Cada request trae la cookie y el servidor la busca.
- **Token (JWT)**: el servidor le entrega al cliente un documento **firmado** que dice "soy el usuario X
  con rol Y, válido hasta tal fecha". El servidor no guarda nada: en cada request verifica la firma.

JWT es **stateless**: no hay que consultar ningún almacenamiento para saber quién es el usuario.
La contracara: el servidor **no puede "olvidar"** un token. Si se filtra, sirve hasta que vence
(por eso no tenemos logout real; ver deuda técnica).

### Qué es un JWT
Un JSON Web Token son tres partes en **Base64URL** separadas por puntos:

```
header.payload.firma
```

- **Header**: qué algoritmo firma (`{"alg":"HS256","typ":"JWT"}`).
- **Payload**: los *claims*, los datos. Algunos estándar:
  - `sub` (*subject*): de quién es el token. Acá, el id del usuario.
  - `iat` (*issued at*): cuándo se emitió (segundos desde 1970).
  - `exp` (*expiration*): cuándo vence. `jwt.verify` lo chequea solo.
  - Y los propios: nosotros agregamos `role`.
- **Firma**: `HMAC-SHA256(base64url(header) + "." + base64url(payload), JWT_SECRET)`.

**HS256** = HMAC con SHA-256. Es **simétrico**: el mismo secreto firma y verifica. Sirve cuando un solo
servicio emite y valida los tokens (nuestro caso). La alternativa asimétrica (RS256/ES256) firma con
clave privada y verifica con clave pública; conviene cuando muchos servicios tienen que validar tokens
sin poder emitirlos.

### Base64URL no es cifrado
Base64 es una **codificación**: representa bytes con 64 caracteres imprimibles. Base64**URL** cambia
`+` y `/` por `-` y `_` y saca el relleno `=`, para que el token se pueda poner en una URL o un header.
Cualquiera lo decodifica **sin el secreto**. La firma no oculta nada: solo garantiza que **nadie lo
modificó**. Regla: **nunca pongas datos secretos en un JWT**.

### Decodificando un token real
Este token lo devolvió `POST /auth/login` con `coach1@gymflow.dev`:

```
eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiQ09BQ0giLCJpYXQiOjE3OTY2MTA0MDIsImV4cCI6MTc5NzIxNTIwMiwic3ViIjoiMDBhODgyZDMtOGI1ZS00MWIyLWEwNmYtNjZlNzU4ZDNkMzAwIn0.r4zvi3bwb4dl4EQS-cKc3E4HMOTS_0VzvfTCJ9pU4cA
```

Lo decodificamos con Node, **sin usar `JWT_SECRET` en ningún momento**:

```bash
node -e "
const [h, p, s] = process.argv[1].split('.');
console.log('header :', Buffer.from(h, 'base64url').toString());
console.log('payload:', Buffer.from(p, 'base64url').toString());
" "<token>"
```

Salida real:

```
header : {"alg":"HS256","typ":"JWT"}
payload: {"role":"COACH","iat":1796610402,"exp":1797215202,"sub":"00a882d3-8b5e-41b2-a06f-66e758d3d300"}
iat    : 2026-12-07T02:26:42.000Z | exp: 2026-12-14T02:26:42.000Z
firma  : r4zvi3bwb4dl4EQS-cKc3E4HMOTS_0VzvfTCJ9pU4cA
```

- `eyJ` al principio de las dos primeras partes es siempre `{"` en Base64: así se reconoce un JWT a simple vista.
- `exp - iat = 604800` segundos = exactamente **7 días**.
- Podés pegarlo en jwt.io y vas a ver lo mismo.

¿Y si alguien edita el payload a mano y pone `"role":"ADMIN"`? Puede leerlo y re-codificarlo, pero
no puede recalcular la firma sin el secreto. `jwt.verify` recalcula la firma con el secreto, no
coincide, y responde 401 (lo probamos con el request "token adulterado").

### Por qué `algorithms: ['HS256']` en `verify`
El header del token dice qué algoritmo usar, y **lo controla el cliente**. Ataques conocidos:
- **`alg: none`**: un token "sin firma". Librerías viejas lo aceptaban como válido.
- **Confusión de algoritmos**: en sistemas con RS256, mandar un token HS256 firmado usando la clave
  *pública* (que es pública) como secreto HMAC.

Fijando `algorithms` decimos "solo acepto HS256, diga lo que diga el header".

### Middleware y *factory* de middlewares
Un middleware de Express es una función `(req, res, next)`. Puede **responder y cortar** (como el 401)
o **llamar a `next()`** para pasarle el request al siguiente. En una ruta podés encadenar varios:
`router.post('/', staffOnly, handler)` corre `staffOnly` y, si llama a `next()`, el handler.

`requireRole('COACH', 'ADMIN')` no es un middleware: es una función que **devuelve** uno. Esa función
interna "recuerda" los roles recibidos gracias a un **closure**. Así una sola definición sirve para
cualquier combinación de roles.

### Enumeración de usuarios y timing attack
Si el login respondiera "email no registrado" vs "contraseña incorrecta", un atacante podría probar
emails y saber cuáles son clientes del gimnasio (**enumeración de usuarios**). Por eso los dos casos
responden lo mismo: `401 "Invalid credentials"`.

Pero **el tiempo de respuesta delata la diferencia**. Si el email no existe, cortamos antes de llamar a
`bcrypt.compare`, que es lo lento. Lo medimos con curl:

```
email inexistente: 0.006136s | password incorrecta: 0.094889s
email inexistente: 0.006263s | password incorrecta: 0.100297s
email inexistente: 0.007173s | password incorrecta: 0.110695s
```

~6 ms contra ~100 ms: el mismo mensaje no alcanza. Queda anotado como deuda técnica (la solución
típica es correr `bcrypt.compare` contra un hash falso cuando el usuario no existe). Y ojo que el
registro también filtra esta información (responde 409 si el email existe); eso se mitiga en general
con verificación por mail, fuera del alcance de este prompt.

### `migrate dev` ya no corre `generate` (Prisma 7)
Después de crear la migración, el primer `POST /auth/register` dio **500**: `prisma.user` era
`undefined`. El cliente generado seguía siendo el de J2, que solo conocía `Exercise`. En Prisma 7,
`migrate dev` dejó de regenerar el cliente automáticamente. Por eso cambiamos el script:

```json
"db:migrate": "prisma migrate dev && prisma generate"
```

## Recorrido archivo por archivo

| Archivo | Qué cambió |
|---|---|
| `prisma/schema.prisma` | Enum `Role` y modelo `User` (tabla `users`, `password_hash`, `created_at`). |
| `prisma/migrations/20261207022317_create_users/migration.sql` | `CREATE TYPE "Role" AS ENUM`, `CREATE TABLE users` y el índice único `users_email_key`. |
| `src/routes/auth.js` | **Nuevo.** Register, login y me, con validación manual y `try/catch` por ruta. `toPublicUser` saca el `passwordHash` de cualquier respuesta. |
| `src/middlewares/auth.js` | **Nuevo.** `auth` verifica el Bearer token y deja `req.user`; `requireRole` devuelve un middleware que chequea el rol. |
| `src/routes/exercises.js` | `router.use(auth)` al principio (todo el router pide login) y `staffOnly` en `POST`, `PATCH` y `DELETE`. |
| `src/app.js` | Monta el router en `/auth`. |
| `prisma/seed.js` | Además de los ejercicios, 9 usuarios con `upsert` por email (idempotente) y un único hash de la contraseña de desarrollo. |
| `package.json` | `bcrypt`, `jsonwebtoken` y el `db:migrate` que también genera. |
| `.env.example` | `JWT_SECRET` de ejemplo y el comando para generar uno real. |
| `.env` | (No versionado) `JWT_SECRET` de 64 caracteres hex = 32 bytes aleatorios de `crypto.randomBytes`. |
| `README.md` | Cómo levantar el proyecto y las credenciales de desarrollo. |
| `requests.http` | Bloque de auth; `@coachToken` y `@studentToken` se toman de las respuestas de login y se usan en todos los requests de ejercicios. |

## Fragmentos clave

### 1. El modelo (`prisma/schema.prisma`)

```prisma
enum Role {
  STUDENT
  COACH
  ADMIN
}

model User {
  id           String   @id @default(uuid()) @db.Uuid
  email        String   @unique
  passwordHash String   @map("password_hash")
  name         String
  role         Role     @default(STUDENT)
  createdAt    DateTime @default(now()) @map("created_at")

  @@map("users")
}
```

- `enum Role`: se convierte en un tipo `ENUM` real de Postgres. Si alguien intenta guardar `'SUPERADMIN'`,
  la **base** lo rechaza, no solo el código.
- `email String @unique`: crea un índice único. Como guardamos siempre en minúsculas, el índice evita
  duplicados como `Ana@x.com` / `ana@x.com`. (Postgres compara textos distinguiendo mayúsculas: sin la
  normalización, el `@unique` no alcanzaría.)
- `passwordHash`: el nombre ya avisa que **no** es la contraseña.
- `role Role @default(STUDENT)`: un usuario sin rol explícito es alumno, el rol con menos permisos.

### 2. El registro (`src/routes/auth.js`)

```js
const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

const user = await prisma.user.create({
  data: {
    name: name.trim(),
    email: email.trim().toLowerCase(),
    passwordHash,
    role: 'STUDENT',
  },
});

res.status(201).json(toPublicUser(user));
```

- `bcrypt.hash(password, 10)`: genera una sal aleatoria y hashea con costo 10. Es `async` porque el
  trabajo corre en el thread pool de libuv y no bloquea el event loop mientras tanto.
- `email.trim().toLowerCase()`: normalizamos **antes de guardar**. El login normaliza igual antes de buscar.
- `role: 'STUDENT'`: fijo. Nunca leemos `role` del body; si lo hiciéramos, cualquiera se registraría
  como `ADMIN` (escalada de privilegios). Lo probamos: mandar `"role":"ADMIN"` igual crea un `STUDENT`.
- `toPublicUser(user)`: `const { passwordHash, ...publicUser } = user` separa el hash del resto con
  desestructuración y *rest*; devolvemos solo `publicUser`.
- Si el email existe, `create` lanza `P2002` y el `catch` responde 409.

### 3. El login (`src/routes/auth.js`)

```js
const user = await prisma.user.findUnique({
  where: { email: email.trim().toLowerCase() },
});

if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
  return res.status(401).json({ error: 'Invalid credentials' });
}

const token = jwt.sign({ role: user.role }, process.env.JWT_SECRET, {
  subject: user.id,
  algorithm: 'HS256',
  expiresIn: '7d',
});
```

- `findUnique` por email: puede porque `email` es `@unique` (y usa ese índice).
- `!user || !(await bcrypt.compare(...))`: el `||` es de **cortocircuito**: si `!user` es `true`, no
  evalúa lo de la derecha. Por eso no explota con `user.passwordHash` cuando `user` es `null`... y por eso
  mismo existe la diferencia de tiempos.
- `bcrypt.compare` lee la sal y el costo del hash guardado, hashea la contraseña recibida con esos mismos
  parámetros y compara.
- `jwt.sign(payload, secreto, opciones)`: `payload` es `{ role }`; `subject` se convierte en el claim
  `sub`; `expiresIn: '7d'` agrega `exp`; `iat` lo agrega solo.

### 4. El middleware `auth` (`src/middlewares/auth.js`)

```js
const header = req.headers.authorization;

if (!header || !header.startsWith('Bearer ')) {
  return res.status(401).json({ error: 'Missing or invalid token' });
}

const token = header.slice('Bearer '.length);

try {
  const payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
  req.user = { id: payload.sub, role: payload.role };
  next();
} catch {
  return res.status(401).json({ error: 'Invalid or expired token' });
}
```

- `req.headers.authorization`: Node pasa los nombres de headers a minúscula.
- `startsWith('Bearer ')`: "Bearer" (portador) significa "quien tenga este token, tiene el acceso". Por
  eso un token filtrado es tan grave.
- `jwt.verify`: chequea la firma, que el algoritmo esté en la lista y que no esté vencido. Si algo falla,
  **lanza** una excepción (`JsonWebTokenError`, `TokenExpiredError`); no devuelve `null`. Por eso el `try`.
- `req.user = ...`: así le pasan datos los middlewares a los handlers: colgándolos del objeto `req`, que
  es el mismo durante todo el request.
- `catch {` sin variable: sintaxis moderna cuando no usamos el error.

### 5. `requireRole` y su uso (`src/middlewares/auth.js` y `src/routes/exercises.js`)

```js
export function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    next();
  };
}
```

```js
router.use(auth);
const staffOnly = requireRole('COACH', 'ADMIN');

router.get('/', async (req, res) => { /* cualquiera logueado */ });
router.post('/', staffOnly, async (req, res) => { /* solo staff */ });
```

- `...roles`: *rest parameters*; `requireRole('COACH', 'ADMIN')` deja `roles = ['COACH', 'ADMIN']`.
- `return (req, res, next) => {...}`: devuelve el middleware. Gracias al closure, ese middleware sigue
  viendo `roles` aunque `requireRole` ya haya terminado.
- `req.user.role`: depende de que `auth` haya corrido antes. Por eso el orden importa.
- `router.use(auth)`: aplica `auth` a **todas** las rutas del router. Ventaja: una ruta nueva nace
  protegida; con `auth` ruta por ruta, olvidarse uno la deja pública.
- `const staffOnly = requireRole(...)`: creamos el middleware una vez y lo reusamos en las tres rutas de escritura.

## Cómo probarlo

```bash
npm install
npm run db:up
npm run db:migrate
npm run db:seed
npm run dev
```

Con curl (Git Bash):

```bash
# Registro → 201 sin passwordHash
curl -X POST localhost:3000/auth/register -H 'Content-Type: application/json' \
  -d '{"name":"Ana","email":"Ana@Example.com","password":"claveSegura1"}'

# Login → { token, user }
curl -X POST localhost:3000/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"coach1@gymflow.dev","password":"Gymflow123!"}'

# Guardá el token y usalo
TOKEN=eyJ...
curl localhost:3000/auth/me -H "Authorization: Bearer $TOKEN"
```

Resultados reales de la verificación:

```
--- 1. register
{"id":"634056f8-...","email":"ana.garcia@example.com","name":"Ana García","role":"STUDENT","createdAt":"..."} [201]
--- 1b. register repetido
{"error":"Email already registered"} [409]
--- 1c. password corta
{"error":"password must be at least 8 characters long"} [400]
--- 2. login
{"token":"eyJhbGciOiJIUzI1NiIs...","user":{...,"role":"STUDENT"}} [200]
--- 2b. password mala
{"error":"Invalid credentials"} [401]
--- 2c. email inexistente
{"error":"Invalid credentials"} [401]
--- 3. /auth/me sin token
{"error":"Missing or invalid token"} [401]
--- 3b. /auth/me con token
{"id":"00a882d3-...","email":"coach1@gymflow.dev","name":"Laura Fernández","role":"COACH",...} [200]
--- 3c. token adulterado
{"error":"Invalid or expired token"} [401]
--- 4. GET /exercises sin token
{"error":"Missing or invalid token"} [401]
--- 5. alumno crea
{"error":"Forbidden"} [403]
--- 6. profe crea
{"id":"be7a12f9-...","name":"Hip thrust","muscleGroup":"legs","equipment":"Barra",...} [201]
--- 6b. alumno borra
{"error":"Forbidden"} [403]
--- 6c. profe borra
[204]
```

Nota: el registro 1 mandaba `"role":"ADMIN"` en el body y se creó igual como `STUDENT`. También el email
`Ana.Garcia@Example.com` quedó guardado en minúsculas.

Con VS Code: abrí `requests.http`, corré primero "Login como profesor" y "Login como alumno", y después
cualquier request de ejercicios.

## Preguntas de entrevista

**1. ¿Por qué no se guardan las contraseñas cifradas en vez de hasheadas?**
Porque el cifrado es reversible: si el atacante roba la base y también la clave (que suele estar en el
mismo servidor), obtiene todas las contraseñas. Un hash es de una sola vía; para verificar no hace falta
la original, alcanza con hashear lo que escribe el usuario y comparar. Además se usa un hash *lento y con
sal* (bcrypt, scrypt, Argon2), no uno rápido como SHA-256, para que adivinar por fuerza bruta sea caro.

**2. ¿Un JWT está cifrado? ¿Qué pasa si alguien modifica el payload?**
No, un JWT firmado (JWS) solo está **codificado** en Base64URL: cualquiera lo lee sin el secreto. Lo
que protege es la **firma**: si se modifica el header o el payload, la firma deja de coincidir y
`jwt.verify` lo rechaza. Por eso nunca se pone información sensible en el payload.

**3. ¿Cuál es la diferencia entre 401 y 403?**
401 es "no estás autenticado": falta el token, es inválido o venció, o las credenciales son incorrectas.
403 es "estás autenticado pero no tenés permiso": el token es válido, pero tu rol no alcanza para la
acción. Un 401 se arregla logueándose; un 403, no.

**4. ¿Cómo se hace logout con JWT?**
Con JWT puro no se puede invalidar un token del lado del servidor: es válido hasta su `exp`. El "logout"
del cliente es borrar el token, pero si alguien lo copió, sigue sirviendo. Soluciones: tokens de acceso
cortos (minutos) más *refresh tokens* guardados en la base que sí se pueden revocar; una lista de
tokens revocados (*denylist*) por su `jti`; o un `tokenVersion` en el usuario que se incrementa al hacer
logout y se compara en cada request. Todas reintroducen algo de estado.

**5. ¿Por qué el login responde igual si el email no existe o si la contraseña es incorrecta? ¿Alcanza con eso?**
Para no permitir **enumeración de usuarios**: saber qué emails están registrados ya es información útil
para un atacante (phishing, fuerza bruta dirigida). Pero no alcanza: si el email no existe la respuesta
sale en ~6 ms y si existe tarda ~100 ms por el `bcrypt.compare`. Esa diferencia de tiempos (*timing
attack*) también delata el dato. Se mitiga ejecutando `bcrypt.compare` contra un hash ficticio cuando el
usuario no existe, y con límite de intentos (*rate limiting*).
