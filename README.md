# GymFlow

API para gimnasios que genera la planilla diaria de entrenamiento de cada alumno según su perfil y el
RPE (esfuerzo percibido 1-10) que registra por ejercicio. El profesor revisa cada planilla y la
aprueba, la modifica o la rechaza.

## Un proyecto que evoluciona por niveles

GymFlow es un proyecto de aprendizaje de Node.js. Se construye en prompts identificados por nivel:

- **Junior** — Express + JavaScript (ESM), lógica directa en las rutas, validación manual.
  Terminado en el tag `v1-junior` (resumen en
  [`docs/explicaciones/nivel-junior-resumen.md`](docs/explicaciones/nivel-junior-resumen.md)).
- **Semi-senior** — refactor del código junior con criterio profesional.
- **Senior** — rendimiento, escala, operación en producción y decisiones documentadas.

Cada prompt deja una explicación en [`docs/explicaciones/`](docs/explicaciones/) y actualiza la
[deuda técnica](docs/deuda-tecnica.md). Las reglas de trabajo están en [`CLAUDE.md`](CLAUDE.md).

## Cómo ver la evolución

```bash
git log --oneline            # historial de commits, del más nuevo al más viejo
git log --oneline --reverse  # el mismo historial, desde el principio
git tag                      # hitos marcados (por ejemplo, el final de un nivel)
git show <tag>               # qué cambió en ese hito
git diff <tagA> <tagB>       # todo lo que cambió entre dos hitos
git checkout <tag>           # ver el proyecto tal como estaba en ese momento
```

## Requisitos

- Node.js (versión en [`.nvmrc`](.nvmrc); con nvm: `nvm use`). Mínimo 22.18.
- Docker con Docker Compose (para Postgres).

## Cómo levantar todo desde cero

```bash
npm install            # dependencias (y genera el cliente de Prisma)
cp .env.example .env   # y generá un JWT_SECRET propio (el comando está en el archivo)
npm run db:up          # Postgres 17 en Docker; espera a que acepte conexiones
npm run db:migrate     # aplica las migraciones a la base gymflow y genera el cliente de Prisma
npm run db:seed        # ejercicios, usuarios, perfiles, planillas y RPE registrado de prueba
npm run dev            # API en http://localhost:3000 (se reinicia sola al guardar)
```

Para comprobar que anda: `curl http://localhost:3000/health`.

Hay requests de ejemplo para todos los endpoints en [`requests.http`](requests.http) (extensión
REST Client de VS Code).

### Tests

```bash
npm test               # una corrida (unitarios + integración)
npm run test:watch     # se vuelven a correr al guardar
```

Necesitan el Postgres de Docker arriba (`npm run db:up`). Usan **otra base**, `gymflow_test`, dentro
del mismo Postgres: la configuración está en [`.env.test`](.env.test) (se commitea porque no tiene nada
secreto). Antes de correr, Vitest crea la base si no existe y le aplica las migraciones
(`prisma migrate deploy`). Entre test y test se vacían todas sus tablas, así que nunca apuntes
`.env.test` a la base de desarrollo (el helper se niega si la URL no dice `gymflow_test`).

### Generación nocturna

Con la API levantada, todos los días a las **23:00 (hora de Argentina)** se genera la planilla del día
siguiente para cada alumno que entrena ese día. Para apagarla: `CRON_ENABLED=false` en el `.env`.

## Datos de desarrollo

⚠️ Credenciales **solo para desarrollo local**, creadas por `npm run db:seed`. Nunca usarlas en
otro entorno.

Todos los usuarios tienen la contraseña **`Gymflow123!`**.

| Email | Rol | Notas |
|-------|-----|-------|
| `admin@gymflow.dev` | `ADMIN` | |
| `coach1@gymflow.dev` | `COACH` | Profesor de `student1`–`student3` |
| `coach2@gymflow.dev` | `COACH` | Profesor de `student4`–`student6` |
| `student1@gymflow.dev` | `STUDENT` | Fuerza, avanzado. RPE en rango |
| `student2@gymflow.dev` | `STUDENT` | Hipertrofia. **RPE 2 puntos por debajo**: al generar, sube el peso |
| `student3@gymflow.dev` | `STUDENT` | Pérdida de grasa, principiante. **RPE 1 punto por encima**: al generar, baja el peso |
| `student4@gymflow.dev` … `student6@gymflow.dev` | `STUDENT` | RPE en rango |

Cada alumno tiene perfil y planillas aprobadas de las últimas 4 semanas, con un RPE registrado por
ítem. La última planilla de cada alumno queda sin registrar, para poder probar
`POST /sheet-items/:id/logs`. En las rutinas de fuerza (sentadilla) y de hipertrofia (press de banca)
hay ejercicios que se repiten el mismo día con dos pesos: primero el bloque pesado y después el
liviano. La generación ajusta cada bloque por separado.

Para usar la API: `POST /auth/login` con email y contraseña devuelve un `token`; mandalo en cada
request con el header `Authorization: Bearer <token>`.

## Endpoints

"Pertenencia" = el propio alumno, su profesor asignado o un admin.

| Método y ruta | Quién | Qué hace |
|---------------|-------|----------|
| `GET /health` | Público | Estado del proceso |
| `POST /auth/register` | Público | Registra un alumno (`STUDENT`) |
| `POST /auth/login` | Público | Devuelve un JWT |
| `GET /auth/me` | Logueado | Usuario actual |
| `GET /exercises?muscleGroup=` | Logueado | Lista ejercicios |
| `GET /exercises/:id` | Logueado | Un ejercicio |
| `POST /exercises` | COACH, ADMIN | Crea un ejercicio |
| `PATCH /exercises/:id` | COACH, ADMIN | Modifica un ejercicio |
| `DELETE /exercises/:id` | COACH, ADMIN | Borra un ejercicio |
| `POST /admin/coaches` | ADMIN | Crea un profesor |
| `PUT /students/me/profile` | STUDENT | Crea o reemplaza su perfil |
| `GET /students/:id/profile` | Pertenencia | Perfil del alumno |
| `PATCH /students/:id/coach` | ADMIN | Asigna o quita el profesor |
| `GET /coaches/me/students?page=&limit=` | COACH | Sus alumnos, paginado |
| `GET /coaches/me/stats` | COACH | Planillas generadas por el sistema: aprobadas sin cambios, con cambios, rechazadas y % sin cambios |
| `POST /sheets` | COACH del alumno | Crea una planilla a mano (`DRAFT`) |
| `POST /sheets/:id/submit` | COACH del alumno | `DRAFT` → `PENDING_REVIEW` |
| `POST /sheets/:id/approve` | COACH del alumno | Aprueba (con `items` en el body, aprueba con cambios) |
| `POST /sheets/:id/reject` | COACH del alumno | Rechaza con motivo |
| `GET /sheets/:id` | Pertenencia | Una planilla con sus ítems |
| `GET /students/:id/sheets?from=&to=` | Pertenencia | Planillas del alumno en un rango |
| `POST /students/:id/sheets/generate` | COACH del alumno, ADMIN | Genera la planilla de `date` a partir de la última aprobada y el RPE (`AI`, `PENDING_REVIEW`) |
| `POST /sheet-items/:id/logs` | STUDENT dueño | Registra el RPE de un ítem (uno por ítem; repetirlo da 409) |
| `GET /students/:id/logs?exerciseId=&from=&to=` | Pertenencia | Historial de RPE, con lo planificado de cada ítem |
| `GET /students/:id/rpe-summary` | Pertenencia | RPE promedio por ejercicio |

## Scripts

| Script | Qué hace |
|--------|----------|
| `npm run dev` | API con recarga automática |
| `npm start` | API sin recarga |
| `npm test` / `npm run test:watch` | Tests con Vitest contra `gymflow_test` |
| `npm run db:up` | Levanta Postgres en Docker |
| `npm run db:migrate` | Aplica migraciones (y crea nuevas si cambió el schema) |
| `npm run db:seed` | Carga los datos de desarrollo (idempotente) |
| `npm run db:studio` | Prisma Studio para ver la base |
| `npm run fullStart` | Postgres + Prisma Studio + API juntos |
