# GymFlow — reglas del proyecto

## Producto

API para gimnasios. Genera la planilla diaria de entrenamiento de cada alumno según su perfil y el
**RPE** (esfuerzo percibido 1-10) que registra por ejercicio. El profesor (`COACH`) revisa la planilla
y la **aprueba**, la **modifica** o la **rechaza**.

- **Métrica clave:** % de planillas aprobadas sin modificaciones.
- **Roles:** `STUDENT`, `COACH`, `ADMIN`.

## Para quién es este repo

Es un proyecto de aprendizaje. El usuario (Patricio) lee el código para aprender Node de nivel junior
a senior. Cada prompt indica un **NIVEL** (Junior, Semi-senior o Senior) y un **ID** (J1, S3, X2, etc.).

## Reglas de trabajo

- Hacé solo lo que pide el prompt actual. No adelantes temas de prompts futuros aunque "quede mejor".
- Respetá el estilo del nivel:
  - **Junior:** JavaScript con ESM, Express, lógica en las rutas/controladores, validación manual,
    try/catch por ruta. Código prolijo y que funcione, sin capas ni patrones avanzados. Nunca malas
    prácticas graves de seguridad (contraseñas siempre hasheadas, nada de secretos en el código).
  - **Semi-senior:** mejora y refactoriza lo del junior con criterio profesional.
  - **Senior:** rendimiento, escala, operación en producción y decisiones documentadas.
- Trabajá en pasos chicos. Hacé un commit por cada funcionalidad o cambio lógico, con commits
  convencionales en inglés (`feat:`, `fix:`, `refactor:`, `test:`, `docs:`, `chore:`).
- Todo lo que haga falta lo hacés vos: datos de prueba, archivos CSV, seeds, configuración, levantar
  Docker, migraciones. El usuario no tiene que crear nada a mano. Si algo requiere una cuenta o
  credencial del usuario, dejá todo preparado y explicale qué falta.
- Código y nombres en inglés. Comentarios del código y explicaciones al usuario en español rioplatense
  (con "vos").
- Los comentarios del código explican el **por qué**, no repiten lo que el código dice.

## Al terminar cada prompt (obligatorio)

1. Corré los scripts de calidad que existan (lint, typecheck, test) y que pasen.
2. Verificá a mano que la funcionalidad anda (por ejemplo con `curl`) y mostrá el resultado.
3. Escribí `docs/explicaciones/<ID>-<nombre>.md` con:
   - qué se construyó y por qué;
   - los conceptos de Node/backend que aparecen, explicados desde cero;
   - un recorrido archivo por archivo;
   - los 3 a 5 fragmentos de código más importantes, copiados y explicados línea por línea;
   - cómo probarlo;
   - 5 preguntas de entrevista con su respuesta.
4. Actualizá `docs/deuda-tecnica.md`: agregá lo que quedó mejorable y marcá como resuelto lo que se
   resolvió.
5. Hacé el commit final (`docs: explanation <ID>`) y frená. Terminá con un resumen corto de qué leer
   primero.
