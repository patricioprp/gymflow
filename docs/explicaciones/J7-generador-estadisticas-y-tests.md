# J7 — Generador automático v1, estadísticas y tests

**Nivel:** Junior (cierre del nivel)

> **Actualizado después de la revisión de J6.** J6 pasó de guardar un RPE por serie a guardar **un RPE
> por ítem** de la planilla, y un ítem es un **bloque** (ejercicio + peso): si el mismo ejercicio se
> hace con dos pesos el mismo día, son dos ítems. Por eso la generación ahora **empareja bloque con
> bloque** (ver [Bloques: comparar cada uno con su par](#bloques-comparar-cada-uno-con-su-par)).

## Qué se construyó y por qué

Hasta J6 el profesor armaba cada planilla a mano y el alumno registraba su RPE. En J7 el sistema usa
ese RPE para **armar solo la planilla siguiente**, y el profesor pasa de escribir planillas a
revisarlas. La métrica clave del producto (% de planillas aprobadas sin modificaciones) por fin se
puede medir, porque existen planillas que no escribió el profesor.

- **`src/utils/progression.js`** — reglas de progresión como funciones puras:
  - `adjustItem(item, recentLogs)`: mira el RPE promedio de las **últimas 2 sesiones** de ese bloque
    contra el `targetRpe` del ítem.

    | Situación | Qué cambia |
    |-----------|------------|
    | Promedio **2 o más puntos por debajo** del objetivo (fácil) | Peso **+5 %**, redondeado a 2,5 kg |
    | Promedio **1 o más punto por encima** (difícil) | Peso **−5 %**, redondeado a 2,5 kg |
    | En rango (entre −2 y +1, sin incluir los extremos) | Mismo peso, **+1 repetición** (máximo 12) |
    | **3 sesiones seguidas con RPE ≥ 9** (descarga, tiene prioridad) | Peso **−10 %** y `targetRpe` **6** |
    | Sin RPE registrado para ese bloque | El ítem se repite igual |

  - `isDeloadNeeded(logs)`: ¿las últimas 3 sesiones de ese bloque tuvieron RPE 9 o más?
- **`src/utils/generateSheet.js`** — `generateSheet(studentId, date)`: toma la última planilla
  aprobada antes de `date` como plantilla, busca el RPE reciente de cada bloque (el 1.º bloque de
  sentadilla contra los 1.º bloques de días anteriores, el 2.º contra los 2.º), aplica `adjustItem` y
  crea la planilla nueva con `source: AI` y `status: PENDING_REVIEW`.
- **`POST /students/:id/sheets/generate`** (COACH del alumno o ADMIN), body `{ date }`. Síncrono,
  dentro del request. 409 si ya hay planilla ese día (o si no hay ninguna aprobada para usar de base).
- **`src/jobs/nightlyGeneration.js`** — cron con `node-cron`: todos los días a las 23:00 de Buenos
  Aires genera la planilla de mañana para cada alumno que entrena ese día, con un `for` secuencial.
  `CRON_ENABLED=false` lo apaga.
- **`GET /coaches/me/stats`** — sobre las planillas `AI` de sus alumnos: total, aprobadas sin cambios,
  con cambios, rechazadas, pendientes y el % sin cambios.
- **Tests** con Vitest y Supertest contra una base separada `gymflow_test`: 27 tests (16 unitarios de
  las reglas y 11 de integración).
- **README** reescrito (levantar todo desde cero, usuarios, endpoints), **`requests.http`** con la
  sección nueva, y el [resumen del nivel junior](nivel-junior-resumen.md).

### Antes y después con los alumnos del seed

La plantilla es la última planilla aprobada de cada alumno y la generada es la del lunes 21/12. Entre
paréntesis, el RPE de ese mismo bloque en las dos últimas sesiones que lo registraron:

```
=== student2 (le resulta fácil) | plantilla 2026-12-19 -> generada 2026-12-21 (AI, PENDING_REVIEW)
1. Jalón al pecho                  4x10 60kg @8        -> 4x10 62.5kg @8      (RPE últimas 2: 6, 6)
2. Remo con barra                  4x8 65kg @8         -> 4x8 67.5kg @8       (RPE últimas 2: 6, 6)
3. Remo con mancuerna a una mano   3x10 27.5kg @8      -> 3x10 30kg @8        (RPE últimas 2: 6, 6)
4. Face pull                       3x15 19kg @7        -> 3x15 20kg @7        (RPE últimas 2: 5, 5)
5. Curl de bíceps con barra        3x10 32.5kg @8      -> 3x10 35kg @8        (RPE últimas 2: 6, 6)
6. Curl martillo                   3x12 15kg @8        -> 3x12 15kg @8        (RPE últimas 2: 6, 6)

=== student3 (le cuesta) | plantilla 2026-12-18 -> generada 2026-12-21 (AI, PENDING_REVIEW)
1. Peso muerto rumano              3x12 42.5kg @7      -> 3x12 40kg @7        (RPE últimas 2: 8, 8)
2. Flexiones de brazos             3x10 —kg @7         -> 3x10 —kg @7         (RPE últimas 2: 8, 8)
3. Remo con mancuerna a una mano   3x12 13.5kg @7      -> 3x12 12.5kg @7      (RPE últimas 2: 8, 8)
4. Elevaciones laterales           3x15 4.5kg @6       -> 3x15 4.5kg @6       (RPE últimas 2: 7, 7)
5. Swing con kettlebell            3x15 8.5kg @7       -> 3x15 7.5kg @7       (RPE últimas 2: 8, 8)

=== student1 (en rango) | plantilla 2026-12-18 -> generada 2026-12-21 (AI, PENDING_REVIEW)
1. Peso muerto rumano              4x5 127.5kg @8      -> 4x6 127.5kg @8      (RPE últimas 2: 7, 9)
2. Press militar                   5x5 67.5kg @8       -> 5x6 67.5kg @8       (RPE últimas 2: 7, 9)
3. Dominadas                       4x6 —kg @8          -> 4x7 —kg @8          (RPE últimas 2: 7, 9)
4. Curl de bíceps con barra        3x8 47.5kg @7       -> 3x9 47.5kg @7       (RPE últimas 2: 6, 8)
5. Extensión de tríceps en polea   3x10 40kg @7        -> 3x11 40kg @7        (RPE últimas 2: 6, 8)
```

Ninguna de esas plantillas tiene un ejercicio en dos bloques, así que para verlo se generó la planilla
de student2 del 10/12: el 9/12 fue su día de press de banca (dos bloques) y el 10 no entrena.

```
=== student2 | plantilla 2026-12-09 -> generada 2026-12-10 (AI, PENDING_REVIEW)
1. Press de banca plano            4x8 72.5kg @8       -> 4x8 75kg @8         (RPE últimas 2: 6, 6)
2. Press de banca plano            2x12 55kg @8        -> 2x12 57.5kg @8      (RPE últimas 2: 6, 6)
3. Press inclinado con mancuernas  4x10 25kg @8        -> 4x10 27.5kg @8      (RPE últimas 2: 6, 6)
...
```

Cada bloque de press de banca se ajustó sobre **su** peso (72,5 → 75 y 55 → 57,5) y el orden se
mantuvo: primero el pesado. El caso en que los dos bloques van para lados distintos (uno fácil y otro
difícil) no aparece en el seed; lo cubre un test de integración.

En student1, el promedio de 7 y 9 da 8, justo el objetivo: queda en rango y suma una repetición.

Tres cosas para mirar en la primera tabla:

- **Curl martillo** no sube: 15 × 1,05 = 15,75, y el escalón de 2,5 kg más cercano es 15. Con pesos
  chicos el +5 % redondeado no alcanza para moverse (TD-48).
- **Elevaciones laterales** no baja: 4,5 × 0,95 = 4,275 → el escalón más cercano es **5**, o sea
  *subir*. El código lo detecta y deja el peso como estaba.
- **Flexiones** (peso corporal, `weightKg: null`) no cambia aunque le cueste: no hay kilos para tocar.

## Conceptos desde cero

### Función pura
Una función es **pura** si su resultado depende solo de sus argumentos y no tiene efectos secundarios:
no lee la base, no mira la hora, no modifica lo que recibe. `adjustItem` es pura: le pasás un ítem y
unos RPE y siempre devuelve lo mismo. Ventajas concretas:

- Se testea con objetos armados a mano, sin base ni servidor: los 16 tests unitarios corren en unas decenas de milisegundos.
- Se puede reusar desde cualquier lado (la ruta, el cron, un script).
- Para cambiar una regla, todo está en un archivo de 90 líneas.

La parte "impura" (consultar la base, insertar) quedó en `generateSheet.js`. Separar el cálculo de la
entrada/salida es la idea que el nivel semi-senior va a llevar al resto del código.

### Bloques: comparar cada uno con su par
Desde la revisión de J6, cada ítem de la planilla tiene **un** RPE registrado, el de ese bloque
completo. Una **sesión** es un día de entrenamiento. Si en un día la sentadilla aparece dos veces (5 × 5
pesado y 3 × 8 liviano), son dos bloques con dos RPE, y mezclarlos daría un número que no describe
ninguno de los dos.

Por eso `generateSheet` numera los bloques de cada ejercicio dentro del día (0 = el primero, 1 = el
segundo) y compara cada ítem de la plantilla con **el mismo número de bloque** en días anteriores:

```
historial de sentadilla           plantilla
2026-12-14  blocks: [8, 7]        1. Sentadilla 5×5 → mira 8, 8, 8  (bloque 0)
2026-12-10  blocks: [8, 7]        2. Sentadilla 3×8 → mira 7, 7, 7  (bloque 1)
2026-12-07  blocks: [8, 7]
```

Los días en que ese bloque no existió o no se registró se saltean. Si un ejercicio que siempre se hizo
en un bloque ahora tiene dos, el segundo no tiene historial y se repite igual.

### Redondeo a un escalón
`Math.round(x / 2.5) * 2.5` lleva cualquier número al múltiplo de 2,5 más cercano: dividís para contar
"cuántos escalones", redondeás a un número entero de escalones y volvés a multiplicar. 73,5 / 2,5 =
29,4 → 29 → 72,5.

### Trabajo síncrono dentro del request
"Síncrono" acá no quiere decir que bloquee el event loop (todo usa `await`), sino que **el cliente
espera** a que termine todo el trabajo para recibir la respuesta. Hoy son milisegundos, pero si la
generación tardara segundos (por ejemplo, llamando a un modelo de IA) el request quedaría colgado,
ocupando una conexión y expuesto a *timeouts* del proxy. La alternativa es responder `202 Accepted`,
encolar el trabajo y que otro proceso lo haga (TD-42).

### Cron
Un **cron** es una tarea que corre sola según un calendario. La expresión `0 23 * * *` se lee por
posiciones: minuto `0`, hora `23`, cualquier día del mes, cualquier mes, cualquier día de la semana.
`node-cron` mantiene un timer dentro del proceso de Node y ejecuta la función cuando toca.

El problema de tenerlo **dentro del proceso de la API** (TD-43):

- Con 2 instancias de la API hay 2 crons: la generación corre dos veces.
- Si el proceso se está reiniciando a las 23:00, esa noche no corre, y nadie se entera.
- Comparte el event loop con los requests: un trabajo pesado los hace más lentos.

### Zonas horarias
A las 23:00 en Buenos Aires son las 02:00 del **día siguiente** en UTC. Si el cron corriera "a las 23
UTC" serían las 20 en Argentina, y "mañana" calculado en UTC a las 22 de Argentina ya sería pasado
mañana. Por eso el cron fija `timezone: 'America/Argentina/Buenos_Aires'` y calcula "hoy" con
`Intl.DateTimeFormat`, que formatea una fecha en la zona que le pidas.

### Pirámide de tests: unitarios e integración
- **Unitario**: prueba una pieza aislada (una función). Rápido, sin base. Ideal para reglas de negocio.
- **Integración**: prueba varias piezas juntas. Acá, un request HTTP real a la app Express, que pasa
  por middlewares, rutas, Prisma y Postgres. Más lento, pero detecta errores de "pegamento" (un
  `include` mal escrito, un permiso olvidado).

Se escriben muchos unitarios y menos de integración: por eso es una pirámide.

### Vitest y Supertest
**Vitest** es el *test runner*: encuentra los archivos `*.test.js`, ejecuta los `it(...)` y compara con
`expect(...)`. **Supertest** le hace requests HTTP a una app Express **sin abrir un puerto**: recibe el
objeto `app` (por eso desde J1 `app.js` no llama a `listen`) y lo levanta en memoria para cada request.

### Base de test separada
Los tests de integración necesitan una base real, pero **no** la de desarrollo: la vacían entre test y
test. Usamos `gymflow_test` en el mismo Postgres de Docker:

1. `.env.test` tiene su `DATABASE_URL`. `vitest.config.js` la carga antes de importar nada (porque
   `src/db.js` lee la URL apenas se importa).
2. `globalSetup` corre **una vez** antes de todo: `prisma migrate deploy` crea la base si no existe y
   aplica las migraciones pendientes. `deploy` (no `dev`) porque solo aplica, nunca crea migraciones
   ni pregunta nada: es el mismo comando que se usa en producción y en CI.
3. Cada test empieza con `resetDb()`: `TRUNCATE ... CASCADE` vacía todas las tablas. Así ningún test
   depende de lo que dejó otro.

Como todos los archivos comparten la misma base, corren de a uno (`fileParallelism: false`). Esa es la
deuda TD-46.

## Recorrido archivo por archivo

| Archivo | Qué hay |
|---------|---------|
| `src/utils/progression.js` | **Nuevo.** `adjustItem` e `isDeloadNeeded`, más dos helpers privados: `sessionRpes` (ordena los RPE de más nuevo a más viejo) y `changeWeight` (porcentaje + redondeo que nunca va para el lado contrario). |
| `src/utils/generateSheet.js` | **Nuevo.** `generateSheet(studentId, date)`: plantilla, historial por ejercicio (`findExerciseHistory`, una consulta por ejercicio), RPE del bloque que corresponde (`recentLogsForBlock`), ajuste y create anidado. Devuelve `null` si no hay plantilla y deja escapar el P2002 para que decida quien llama. |
| `src/routes/sheets.js` | Ruta `POST /students/:id/sheets/generate`: valida id y fecha, chequea pertenencia (403 al profesor ajeno, 404 al admin si el alumno no existe), llama a `generateSheet` y traduce `null` y P2002 a 409. |
| `src/jobs/nightlyGeneration.js` | **Nuevo.** `runNightlyGeneration(now)` (exportada para poder correrla a mano o en un test) y `startNightlyGeneration()` que la programa con `node-cron`. |
| `src/server.js` | Arranca el cron salvo que `CRON_ENABLED` sea `false`. |
| `src/routes/students.js` | Ruta `GET /coaches/me/stats`: cinco `count` en una `$transaction` y el porcentaje sobre las revisadas. |
| `.env.example` | `CRON_ENABLED=true`. |
| `.env.test` | **Nuevo** (se commitea). URL de `gymflow_test`, secreto JWT de test y el cron apagado. |
| `vitest.config.js` | **Nuevo.** Carga `.env.test`, registra el `globalSetup` y apaga el paralelismo entre archivos. |
| `tests/globalSetup.js` | **Nuevo.** `prisma migrate deploy` contra la base de test. |
| `tests/helpers/db.js` | **Nuevo.** `resetDb()` con `TRUNCATE` y una guarda que explota si la URL no es la de test. |
| `tests/helpers/factories.js` | **Nuevo.** `createUser`, `createStudent` (con perfil) y `loginAs` (login real por HTTP). |
| `tests/unit/progression.test.js` | **Nuevo.** Los cuatro casos de la tabla, sin datos, redondeo, tope de 12, peso corporal y `isDeloadNeeded` (incluido con logs desordenados). |
| `tests/integration/auth.test.js` | **Nuevo.** Login correcto, contraseña incorrecta y email inexistente. |
| `tests/integration/permissions.test.js` | **Nuevo.** Alumno que mira el perfil de otro (403), alumno que intenta generar (403) y sin token (401). |
| `tests/integration/generate.test.js` | **Nuevo.** Genera y verifica que el peso subió (RPE bajo) y bajó (RPE alto); dos bloques del mismo ejercicio que se ajustan cada uno por su lado; 409, 403 de otro profesor y admin. |
| `package.json` | `node-cron`, `vitest`, `supertest` y los scripts `test` y `test:watch`. |
| `README.md`, `requests.http` | Documentación y requests de ejemplo. |

## Los fragmentos más importantes

### 1. `adjustItem`: el orden de las reglas importa

```js
export function adjustItem(item, recentLogs) {
  const next = { ...item };

  if (recentLogs.length === 0) {
    return next;
  }

  const hasWeight = item.weightKg !== null && item.weightKg !== undefined;

  if (isDeloadNeeded(recentLogs)) {
    next.weightKg = hasWeight ? changeWeight(item.weightKg, -10) : item.weightKg;
    next.targetRpe = DELOAD_TARGET_RPE;
    return next;
  }

  const lastSessions = sessionRpes(recentLogs).slice(0, SESSIONS_TO_COMPARE);
  const averageRpe = lastSessions.reduce((sum, rpe) => sum + rpe, 0) / lastSessions.length;
  const difference = averageRpe - item.targetRpe;

  if (difference <= -2 && hasWeight) {
    next.weightKg = changeWeight(item.weightKg, 5);
  } else if (difference >= 1 && hasWeight) {
    next.weightKg = changeWeight(item.weightKg, -5);
  } else if (difference > -2 && difference < 1) {
    next.reps = item.reps < MAX_REPS ? item.reps + 1 : item.reps;
  }

  return next;
}
```

- `const next = { ...item }`: copia superficial. Trabajamos sobre la copia para no modificar el objeto
  que nos pasaron (eso la mantiene pura; hay un test que lo verifica).
- `recentLogs.length === 0`: sin datos, la regla del prompt es "se repite igual". Va primero porque con
  un array vacío el promedio sería `0 / 0 = NaN`.
- `hasWeight`: `null` significa peso corporal. Sin este chequeo, `changeWeight(null, 5)` daría `0`
  (porque `null * 1.05` es `0` en JS) y a las dominadas les pondríamos "0 kg".
- La **descarga va antes** que el resto: si viene de 3 sesiones a RPE 9+, el promedio de las últimas 2
  también daría "difícil" (−5 %), pero lo que corresponde es la descarga (−10 % y RPE 6). El `return`
  temprano evita que las otras reglas la pisen.
- `slice(0, 2)`: `sessionRpes` ya devuelve de la más nueva a la más vieja, así que nos quedamos
  con las 2 últimas sesiones aunque nos pasen 3 (las pasamos para la descarga).
- `difference`: negativo = le costó menos de lo planeado. Los tres `if` cubren los tres rangos; los
  extremos (`-2` y `1`) están incluidos en "fácil" y "difícil", como dice el prompt ("2 o más",
  "1 o más").
- Si es fácil o difícil pero **sin peso**, ninguna rama aplica y el ítem queda igual.

### 2. `changeWeight`: redondear sin cambiar de dirección

```js
function changeWeight(weightKg, percent) {
  const rounded = Math.round((weightKg * (1 + percent / 100)) / WEIGHT_STEP_KG) * WEIGHT_STEP_KG;
  return percent > 0 ? Math.max(rounded, weightKg) : Math.min(rounded, weightKg);
}
```

- `1 + percent / 100`: +5 → 1,05; −10 → 0,9.
- `/ 2.5`, `Math.round`, `* 2.5`: lleva el resultado al múltiplo de 2,5 kg más cercano.
- La segunda línea es la que salva el caso de 4,5 kg: bajar un 5 % da 4,275, el escalón más cercano es
  5, y sin el `Math.min` una planilla para alguien a quien le cuesta le **subiría** el peso. Con la
  guarda, una baja nunca termina más pesada y una suba nunca termina más liviana. (Que en esos casos
  no se mueva es la deuda TD-48.)

### 3. Emparejar bloque con bloque en `generateSheet`

```js
async function findExerciseHistory(studentId, exerciseId, beforeDate) {
  const items = await prisma.sheetItem.findMany({
    where: { exerciseId, sheet: { studentId, date: { lt: beforeDate } } },
    orderBy: [{ sheet: { date: 'desc' } }, { order: 'asc' }],
    select: { sheetId: true, sheet: { select: { date: true } }, log: { select: { rpe: true } } },
  });

  const sessions = new Map();
  for (const item of items) {
    if (!sessions.has(item.sheetId)) {
      sessions.set(item.sheetId, { date: item.sheet.date, blocks: [] });
    }
    sessions.get(item.sheetId).blocks.push(item.log ? item.log.rpe : null);
  }
  return [...sessions.values()];
}

function recentLogsForBlock(history, blockIndex) {
  return history
    .filter((session) => typeof session.blocks[blockIndex] === 'number')
    .slice(0, SESSIONS_PER_BLOCK)
    .map((session) => ({ rpe: session.blocks[blockIndex], date: session.date }));
}

// dentro de generateSheet:
for (const item of template.items) {
  const blockIndex = blocksSeen.get(item.exerciseId) ?? 0;
  blocksSeen.set(item.exerciseId, blockIndex + 1);

  if (!historyByExercise.has(item.exerciseId)) {
    historyByExercise.set(item.exerciseId, await findExerciseHistory(studentId, item.exerciseId, date));
  }
  const recentLogs = recentLogsForBlock(historyByExercise.get(item.exerciseId), blockIndex);
  // ...adjustItem(...)
}
```

- `orderBy: [{ sheet: { date: 'desc' } }, { order: 'asc' }]`: primero los días más recientes y,
  dentro de cada día, los bloques en el orden en que se levantaron. De ese orden depende saber cuál
  es el bloque 0 y cuál el 1.
- `log: { select: { rpe: true } }`: desde J6 la relación es 1 a 1, así que `log` es un objeto o
  `null` (antes era un array `logs`). `null` = el alumno no cargó el RPE de ese bloque.
- No hay `take`: no se puede pedir "las últimas 3 sesiones" contando filas, porque un día puede
  tener uno o dos bloques del ejercicio. Trae todo el historial del ejercicio (TD-45).
- `new Map()` y no un objeto: un `Map` recorre sus claves en el orden en que se insertaron, y
  como las filas ya vienen por fecha descendente, las sesiones quedan de la más nueva a la más vieja.
- `blocks.push(...)`: el primer ítem del ejercicio en ese día queda en la posición 0, el segundo en
  la 1. Es el "número de bloque".
- `typeof session.blocks[blockIndex] === 'number'`: descarta tanto el `undefined` (ese día no hubo
  segundo bloque) como el `null` (hubo, pero no se registró). Ninguno de los dos dice nada del RPE.
- `.slice(0, SESSIONS_PER_BLOCK)`: 3 sesiones alcanzan para las dos reglas (el promedio mira 2, la
  descarga 3).
- `blocksSeen`: al recorrer la plantilla se cuenta cuántas veces apareció cada ejercicio; el
  segundo ítem de sentadilla recibe `blockIndex = 1`.
- `historyByExercise`: guarda el historial ya consultado. Los dos bloques de sentadilla comparten
  una sola consulta, así que son N consultas por **ejercicio**, no por ítem.
- El test "ajusta por separado dos bloques del mismo ejercicio" demuestra por qué importa: con el
  bloque pesado a RPE 6 y el liviano a RPE 9 (objetivo 8), mezclados darían 7,5, en rango, y los dos
  sumarían una repetición. Separados, el pesado sube a 105 kg y el liviano baja a 75 kg.

### 4. El cron: "mañana" en Argentina y un error por alumno

```js
function tomorrowInArgentina(now) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE }).format(now);
  return new Date(new Date(`${today}T00:00:00.000Z`).getTime() + DAY_MS);
}

export async function runNightlyGeneration(now = new Date()) {
  const date = tomorrowInArgentina(now);
  const weekday = WEEKDAY_BY_INDEX[date.getUTCDay()];
  // ...
  const profiles = await prisma.studentProfile.findMany({
    where: { trainingDays: { has: weekday } },
    select: { userId: true },
  });

  for (const { userId } of profiles) {
    try {
      const sheet = await generateSheet(userId, date);
      // ...created / skipped...
    } catch (error) {
      if (error.code === 'P2002') {
        result.skipped++;
      } else {
        result.failed++;
        console.error(/* ... */);
      }
    }
  }
}
```

- `Intl.DateTimeFormat('en-CA', { timeZone })`: el locale canadiense formatea como `2026-12-15`, justo
  el formato que necesitamos, y `timeZone` hace que sea la fecha **en Argentina**, no en UTC.
- `T00:00:00.000Z` + un día: el resultado es "mañana a las 00:00 UTC", el mismo formato con el que se
  guarda la columna `DATE` en todo el proyecto.
- `getUTCDay()` (y no `getDay()`): la fecha está a las 00:00 UTC; con `getDay()` en una máquina en
  Argentina daría el día anterior.
- `trainingDays: { has: weekday }`: filtro de Prisma para arrays de Postgres (se traduce a `@>`).
- `now` como parámetro con valor por defecto: en producción no se pasa nada; para probarla a mano se
  le pasa una fecha fija.
- El `try/catch` va **dentro** del `for`: si un alumno falla, los demás igual reciben su planilla.
  P2002 no es un error real (alguien ya la armó), así que cuenta como salteada.

### 5. La base de test: cargar el entorno antes que nada y vaciar con red de seguridad

```js
// vitest.config.js
process.loadEnvFile('.env.test');

export default defineConfig({
  test: {
    globalSetup: './tests/globalSetup.js',
    fileParallelism: false,
    include: ['tests/**/*.test.js'],
  },
});
```

```js
// tests/helpers/db.js
if (!process.env.DATABASE_URL?.includes('gymflow_test')) {
  throw new Error('Tests must run against the gymflow_test database (check .env.test)');
}

export async function resetDb() {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE exercise_logs, sheet_items, daily_sheets, student_profiles, users, exercises CASCADE',
  );
}
```

- `process.loadEnvFile('.env.test')` en la config: Vitest lanza procesos *worker* para correr los
  tests y esos procesos heredan `process.env`. Como `src/db.js` crea el `PrismaClient` apenas se
  importa, la URL tiene que estar bien desde antes.
- `globalSetup`: una función que corre una vez por `npm test`, antes de todos los archivos.
- `fileParallelism: false`: los archivos corren uno detrás de otro. Si corrieran en paralelo, el
  `resetDb` de uno borraría los datos que otro está usando.
- La guarda del `if`: si alguien borra `.env.test` o lo apunta a la base de desarrollo, preferimos que
  los tests exploten a que vacíen tus datos.
- `TRUNCATE ... CASCADE`: vacía las tablas de una (mucho más rápido que `DELETE`) y `CASCADE` se
  encarga del orden de las foreign keys.
- `$executeRawUnsafe` con un string fijo: "unsafe" porque no parametriza, lo cual solo es un riesgo si
  metés datos de un usuario en el SQL. Acá no hay ninguno.

## Cómo probarlo

### Tests

```bash
npm run db:up
npm test
```

```
 Test Files  4 passed (4)
      Tests  27 passed (27)
```

La primera vez vas a ver `PostgreSQL database gymflow_test created` y las 7 migraciones aplicándose;
las siguientes, `No pending migrations to apply`.

### Generación a mano

Con `npm run db:seed` y `npm run dev`:

```bash
TOKEN=$(curl -s localhost:3000/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"coach1@gymflow.dev","password":"Gymflow123!"}' | node -pe "JSON.parse(require('fs').readFileSync(0)).token")
STUDENT=$(curl -s localhost:3000/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"student2@gymflow.dev","password":"Gymflow123!"}' | node -pe "JSON.parse(require('fs').readFileSync(0)).user.id")

curl -s -X POST localhost:3000/students/$STUDENT/sheets/generate \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{"date":"2026-12-21"}'
```

Respuestas que se verificaron:

| Caso | Resultado |
|------|-----------|
| Profesor del alumno | `201`, `source: "AI"`, `status: "PENDING_REVIEW"`, pesos ajustados (tabla de arriba) |
| Repetir la misma fecha | `409 A sheet already exists for this student on this date` |
| Un alumno | `403 Forbidden` |
| `coach2` (no es su alumno) | `403 You can only generate sheets for your own students` |
| `date: "2026-02-31"` | `400 date must be a valid date in YYYY-MM-DD format` |

### Cron sin esperar a las 23

```bash
node --env-file=.env --input-type=module -e "
import { runNightlyGeneration } from './src/jobs/nightlyGeneration.js';
import prisma from './src/db.js';
console.log(await runNightlyGeneration(new Date('2026-12-22T01:59:00Z')));
await prisma.\$disconnect();"
```

01:59 UTC del 22 son las 22:59 del 21 en Argentina, así que genera para el 22 (martes). Ese día
entrenan student1, student2, student4 y student5:

```
[cron] Nightly generation for 2026-12-22 (TUE): 4 created, 0 skipped, 0 failed
```

Si corrés lo mismo dos veces, la segunda da `0 created, 4 skipped`: el índice único frena los
duplicados y el cron los cuenta como salteados.

Al arrancar `npm run dev` se ve `[cron] Nightly sheet generation scheduled: "0 23 * * *"
(America/Argentina/Buenos_Aires)`; con `CRON_ENABLED=false` esa línea no aparece.

### Estadísticas

```bash
curl -s localhost:3000/coaches/me/stats -H "Authorization: Bearer $TOKEN"
```

Con dos planillas generadas, antes y después de aprobar una sin cambios y rechazar la otra:

```json
{"total":2,"approvedWithoutChanges":0,"approvedWithChanges":0,"rejected":0,"pendingReview":2,"approvedWithoutChangesPct":null}
{"total":2,"approvedWithoutChanges":1,"approvedWithChanges":0,"rejected":1,"pendingReview":0,"approvedWithoutChangesPct":50}
```

El porcentaje es sobre las **revisadas**: mientras están pendientes es `null`, no `0`, porque todavía
no hay nada que medir.

También están todos los casos en la sección "Generación automática y estadísticas" de
`requests.http`.

## Preguntas de entrevista

**1. ¿Por qué conviene que las reglas de progresión sean funciones puras?**
Porque se pueden testear sin base ni servidor, con datos armados a mano, y el resultado es siempre el
mismo para la misma entrada: los tests son rápidos y no fallan "a veces". Además la regla queda en un
solo lugar y se puede reusar desde la ruta, el cron o un script. La parte con efectos (leer la base,
insertar) queda afuera, en una función que solo orquesta.

**2. ¿Qué problemas tiene correr un cron con `node-cron` dentro del proceso de la API?**
Si escalás a varias instancias, el cron corre en cada una (trabajo duplicado, y sin el índice único
habría datos duplicados). Si el proceso está caído o reiniciándose a la hora programada, esa corrida se
pierde y nadie se entera, porque no queda registro ni hay reintentos. Y el trabajo comparte el event
loop con los requests. Las soluciones típicas son un scheduler externo (cron del sistema, Kubernetes
CronJob, el scheduler del proveedor cloud) que dispara un *worker* aparte, o una cola con un *lock*
distribuido para que una sola instancia lo ejecute.

**3. ¿Por qué los tests de integración usan una base distinta de la de desarrollo, y qué problema
sigue teniendo esta solución?**
Porque los tests vacían las tablas entre caso y caso para arrancar siempre del mismo estado; contra la
base de desarrollo borrarían tus datos, y tus datos harían fallar los tests. El problema que queda es
que `gymflow_test` es **una sola base compartida**: los archivos tienen que correr de a uno, y si dos
procesos corren los tests a la vez (CI y una persona, o dos terminales) se pisan. Se resuelve con una
base o *schema* por *worker*, transacciones que se deshacen al final de cada test o contenedores
efímeros.

**4. ¿Por qué el endpoint de generación no pregunta primero si ya existe una planilla ese día?**
Porque entre la consulta y el `INSERT` podría colarse otra generación (por ejemplo, el cron de las 23
y el profesor tocando el botón al mismo tiempo): las dos verían "no existe" y las dos insertarían. Con
el índice único `(student_id, date)` es Postgres el que garantiza que haya una sola, de forma atómica;
la ruta solo traduce el error P2002 a un 409.

**5. ¿Qué significa que la generación sea "síncrona dentro del request" y cuándo dejaría de ser
aceptable?**
Que el cliente espera a que se lea la plantilla, se consulte el historial de cada ejercicio, se calcule
y se inserte, y recién ahí recibe la respuesta. No bloquea el event loop (todo es `await`), pero
retiene la conexión HTTP y una conexión a la base durante todo ese tiempo. Deja de ser aceptable cuando
el trabajo tarda: muchos ítems, mucho historial o, sobre todo, una llamada a un modelo de IA que tarda
segundos. Ahí se responde `202 Accepted` con un id, el trabajo va a una cola, y el cliente consulta el
estado o recibe una notificación cuando termina.
