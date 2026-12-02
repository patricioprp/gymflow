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
