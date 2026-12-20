# Resumen del nivel Junior (J1 a J7)

**Tag:** `v1-junior`

Este documento cierra el nivel junior: cómo quedó el proyecto, qué deudas carga (ordenadas de la más
grave a la menos grave) y qué demuestra saber alguien que escribió este código. Es el punto de partida
del nivel semi-senior, que va a refactorizar todo esto.

## Qué hace GymFlow hoy

1. Un **admin** crea profesores y les asigna alumnos.
2. Cada **alumno** se registra, carga su perfil (objetivo, nivel, días de entrenamiento) y, cuando
   entrena, registra el **RPE** real de cada ítem de la planilla (un número por bloque de ejercicio +
   peso, no uno por serie).
3. El **profesor** arma planillas a mano (J5) o, desde J7, el **sistema las genera**: copia la última
   planilla aprobada y ajusta cada bloque según su RPE en las últimas sesiones (sube peso si fue
   fácil, baja si fue difícil, suma una repetición si estuvo en rango, descarga si viene fundido).
   Si un ejercicio se hace con dos pesos el mismo día, cada bloque se ajusta por separado.
4. Todas las noches a las 23:00 (hora de Argentina) un cron genera la planilla del día siguiente de
   cada alumno que entrena.
5. El profesor **aprueba** (con o sin cambios) o **rechaza** cada planilla, y `GET /coaches/me/stats`
   le muestra la métrica clave: el % de planillas generadas que aprobó sin tocar.

## Cómo quedó la arquitectura

Una sola aplicación Express en un solo proceso de Node, con PostgreSQL en Docker y Prisma 7 como ORM.
No hay capas: cada ruta valida el body con `if`, chequea permisos, habla con Prisma y arma la respuesta,
todo dentro de su propio `try/catch`. Las únicas piezas fuera de las rutas son las que **tienen que**
compartirse:

- `middlewares/auth.js`: autenticación (JWT) y autorización por rol.
- `utils/progression.js`: las reglas de progresión, como funciones puras (sin base, sin hora).
- `utils/generateSheet.js`: la generación de una planilla, porque la usan la ruta y el cron.
- `jobs/nightlyGeneration.js`: el cron, que arranca desde `server.js` (no desde `app.js`, para que los
  tests no programen tareas).

### Diagrama de módulos

```
                      ┌─────────────────── src/server.js ───────────────────┐
                      │  app.listen(PORT)            if CRON_ENABLED !== false│
                      └─────────┬──────────────────────────────┬─────────────┘
                                │                              │
                         src/app.js                 src/jobs/nightlyGeneration.js
        logger ─▶ express.json() ─▶ routers ─▶ 404     node-cron "0 23 * * *" (ART)
                                │                    for (alumno de mañana) { ... }
   ┌──────┬──────┬──────────┬───┴───┬──────────┬────────┬──────┐       │
 health  auth  exercises  admin  students   sheets    logs     │       │
           │       │        │       │          │        │      │       │
           └───────┴────────┴───┬───┴──────────┴────────┘      │       │
                                │                              │       │
                    src/middlewares/auth.js                    │       │
                    auth (JWT) · requireRole(...)              │       │
                                                               ▼       ▼
                                               src/utils/generateSheet.js
                                                               │
                                                               ▼
                                               src/utils/progression.js  (puro)
                                                adjustItem · isDeloadNeeded

   Todas las rutas, generateSheet y el cron ──▶ src/db.js (un PrismaClient + PrismaPg)
                                                               │
                                                               ▼
                                     PostgreSQL 17 en Docker: gymflow (dev) · gymflow_test (tests)

   tests/  ── unit/progression.test.js            (sin base)
           └─ integration/*.test.js ── supertest ─▶ src/app.js ─▶ gymflow_test
```

### Modelo de datos

```
User ─1:1─ StudentProfile ─N:1─ User (coach)
  │
  └─1:N─ DailySheet (una por alumno y día; DRAFT → PENDING_REVIEW → APPROVED | REJECTED; source AI | COACH)
             └─1:N─ SheetItem (un bloque: ejercicio + series, reps, peso, RPE objetivo, orden) ─N:1─ Exercise
                        └─1:1─ ExerciseLog (el RPE real de ese bloque; sheet_item_id único)
```

### Recorrido de los prompts

| ID | Qué sumó |
|----|----------|
| J1 | Servidor Express, `/health`, logger, 404, `.env` con el loader nativo de Node |
| J2 | Postgres en Docker, Prisma 7, CRUD de ejercicios, seed idempotente |
| J3 | Usuarios con bcrypt, login con JWT, roles y `requireRole` |
| J4 | Perfil del alumno, asignación de profesor, paginación, regla de pertenencia |
| J5 | Planillas diarias con ítems y su ciclo de aprobación |
| J6 | Registro de RPE (revisado: uno por bloque y no por serie), CHECK constraints, resumen con N+1 a propósito |
| J7 | Reglas de progresión, generación por endpoint y por cron (emparejando bloque con bloque), estadísticas, tests |

## Todas las deudas técnicas, por gravedad

El detalle de cada una está en [`docs/deuda-tecnica.md`](../deuda-tecnica.md). Acá están agrupadas por
cuánto daño pueden hacer en producción.

Ya resueltas dentro del nivel: **TD-39** (series duplicadas: desde la revisión de J6 hay un único
registro de RPE por ítem, garantizado por un índice único) y la mitad de **TD-01** (hay tests; falta
el linter).

### Crítica — seguridad o pérdida/corrupción de datos

| ID | Resumen |
|----|---------|
| TD-28 | Aprobar con cambios hace `deleteMany` + `createMany` + `update` sin transacción: una caída en el medio deja la planilla vacía. |
| TD-29 | *Lost update* en las transiciones de estado: dos revisiones simultáneas se pisan. |
| TD-17 | Login sin límite de intentos: fuerza bruta libre y CPU de bcrypt para saturar el servidor. |
| TD-16 | JWT de 7 días sin revocación: no hay logout real ni forma de cortar un token robado. |
| TD-19 | El rol vive en el token: a quien le quitan permisos los sigue teniendo hasta que vence. |
| TD-23 | La regla de pertenencia está copiada ruta por ruta: olvidarla una vez abre un IDOR. |
| TD-43 | Cron dentro de la API: corre duplicado con varias instancias y se pierde si el proceso se reinicia, sin que nadie se entere. |

### Alta — correctitud del producto u operación en producción

| ID | Resumen |
|----|---------|
| TD-38 | Zona horaria: UTC en la API y Argentina en el cron; un alumno puede registrar series en la planilla de mañana. |
| TD-48 | Con pesos chicos, el ±5 % redondeado a 2,5 kg no cambia nada: el alumno nunca progresa en ese ejercicio. |
| TD-47 | La plantilla es la última planilla: repite el mismo día de rutina y no usa el perfil ni los días de entrenamiento. |
| TD-31 | `approvedWithoutChanges` es `false` aunque los ítems mandados sean idénticos: la métrica clave puede quedar mal. |
| TD-49 | Las estadísticas dependen del profesor actual del alumno y no tienen período. |
| TD-42 | Generación síncrona dentro del request. |
| TD-44 | `for` secuencial en el cron: con muchos alumnos, la corrida nocturna dura horas. |
| TD-02, TD-12 | Sin manejador de errores centralizado: errores no capturados y JSON malformado responden HTML. |
| TD-06, TD-14 | Sin *graceful shutdown*: se cortan requests en curso y quedan conexiones colgadas. |
| TD-05, TD-20 | La configuración no se valida al arrancar (`PORT`, `JWT_SECRET`). |
| TD-07 | `/health` no chequea la base: no hay *readiness*. |
| TD-18, TD-21 | Enumeración de usuarios por tiempos del login y por el 409 del registro. |

### Media — rendimiento y escala

| ID | Resumen |
|----|---------|
| TD-36, TD-45 | Patrón N+1 en el resumen de RPE y en la generación. |
| TD-37 | Agregaciones en Node en vez de en SQL. |
| TD-13, TD-32, TD-40 | Listados sin paginación ni límite de rango. |
| TD-24 | Paginación por offset. |
| TD-03 | Logs de texto libre, sin niveles ni request id. |

### Media — mantenibilidad

| ID | Resumen |
|----|---------|
| TD-09, TD-25, TD-34 | Validación manual con `if`, repetida y sin errores estructurados. |
| TD-10 | `try/catch` copiado en cada ruta. |
| TD-11 | Prisma acoplado a las rutas: la lógica no se puede testear sin HTTP ni base. |
| TD-30 | La máquina de estados de la planilla está repartida en cuatro rutas. |
| TD-22, TD-26, TD-35 | Constantes, validaciones y helpers copiados entre archivos. |
| TD-41 | Del entrenamiento solo queda el RPE de cada bloque: las reps y el peso reales no se guardan de forma estructurada. |
| TD-27 | Reglas del perfil que solo valida la ruta (sin CHECK en la base). |
| TD-33 | `weightKg` sale como string en el JSON. |
| TD-01, TD-46, TD-50 | Sin linter; tests contra una base compartida y con cobertura mínima. |

### Baja

| ID | Resumen |
|----|---------|
| TD-04 | Header `X-Powered-By` y sin headers de seguridad. |
| TD-08 | Finales de línea sin normalizar (`.gitattributes`). |
| TD-15 | El cliente de Prisma generado depende del *type stripping* de Node ≥ 22.18. |

## Qué sabe hacer alguien que escribió este código

- **Levantar una API REST con Express 5 y ESM**: routers, middlewares, orden de registro, 404,
  `express.json()`, separar `app` de `listen` para poder testear.
- **Modelar datos relacionales con Prisma**: relaciones 1:1, 1:N y con nombre, `onDelete` (Cascade,
  SetNull, Restrict), índices únicos compuestos, enums nativos, arrays de Postgres, `Decimal` para
  pesos, migraciones generadas y migraciones escritas a mano (CHECK).
- **Usar la base como última línea de defensa**: dejar que el índice único decida en vez de
  "consultar y después insertar" (P2002 → 409), y entender por qué hay carreras.
- **Autenticación y autorización**: hashear con bcrypt, firmar y verificar JWT fijando el algoritmo,
  distinguir 401 de 403, chequear pertenencia del recurso (IDOR) y no revelar qué ids existen.
- **Validar entrada a mano** con mensajes claros, incluidas fechas que no existen y zonas horarias.
- **Diseñar un flujo con estados** (DRAFT → PENDING_REVIEW → APPROVED/REJECTED) y responder 409 cuando
  una acción no corresponde al estado.
- **Escribir lógica de negocio como funciones puras** y testearla con casos de tabla.
- **Programar tareas periódicas** con `node-cron` y zona horaria explícita.
- **Testear una API**: unitarios con Vitest, integración con Supertest contra una base real separada,
  migraciones antes de correr y limpieza entre tests.
- **Reconocer y nombrar sus propias deudas**: N+1, `await` secuencial, falta de transacciones, *lost
  update*, trabajo síncrono dentro del request, cron dentro del proceso. Saber **que** existen y **por
  qué** duelen es lo que separa a un junior que va a crecer de uno que no.

Lo que todavía **no** muestra este código (y viene en los próximos niveles): capas y separación de
responsabilidades, validación con esquemas, manejo de errores centralizado, transacciones y control de
concurrencia, colas y *workers*, observabilidad, configuración validada y despliegue.
