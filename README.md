# GymFlow

API para gimnasios que genera la planilla diaria de entrenamiento de cada alumno según su perfil y el
RPE (esfuerzo percibido 1-10) que registra por ejercicio. El profesor revisa cada planilla y la
aprueba, la modifica o la rechaza.

## Un proyecto que evoluciona por niveles

GymFlow es un proyecto de aprendizaje de Node.js. Se construye en prompts identificados por nivel:

- **Junior** — Express + JavaScript (ESM), lógica directa en las rutas, validación manual.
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

Node.js (versión en [`.nvmrc`](.nvmrc); con nvm: `nvm use`).

## Cómo levantarlo

```bash
npm install
cp .env.example .env   # y generá un JWT_SECRET propio (el comando está en el archivo)
npm run db:up          # Postgres en Docker
npm run db:migrate     # aplica las migraciones y genera el cliente de Prisma
npm run db:seed        # ejercicios, usuarios, perfiles, planillas y RPE registrado de prueba
npm run dev
```

Hay requests de ejemplo en [`requests.http`](requests.http) (extensión REST Client de VS Code).

## Datos de desarrollo

⚠️ Credenciales **solo para desarrollo local**, creadas por `npm run db:seed`. Nunca usarlas en
otro entorno.

Todos los usuarios tienen la contraseña **`Gymflow123!`**.

| Email | Rol |
|-------|-----|
| `admin@gymflow.dev` | `ADMIN` |
| `coach1@gymflow.dev` | `COACH` |
| `coach2@gymflow.dev` | `COACH` |
| `student1@gymflow.dev` … `student6@gymflow.dev` | `STUDENT` |

Cada alumno tiene un perfil cargado: `student1`–`student3` están asignados a `coach1` y
`student4`–`student6` a `coach2`.

Las planillas aprobadas de las últimas 4 semanas tienen un RPE registrado por ítem, distinto según el
alumno: a `student2` todo le resulta fácil (RPE real 2 puntos por debajo del objetivo), a `student3`
le cuesta (1 punto por encima) y el resto queda cerca del objetivo. La última planilla de cada alumno
queda sin registrar, para poder probar `POST /sheet-items/:id/logs`. En las rutinas de fuerza y de
hipertrofia hay ejercicios que se repiten el mismo día con dos pesos (primero el bloque pesado).

Para usar la API: `POST /auth/login` con email y contraseña devuelve un `token`; mandalo en cada
request con el header `Authorization: Bearer <token>`.
