# Deuda técnica

Registro de lo que quedó mejorable en cada prompt y en qué prompt se resuelve.
Cuando algo se resuelve, se marca con ✅ y el ID del prompt.

| ID | Descripción | Por qué es un problema | Prompt donde se resuelve |
|----|-------------|------------------------|--------------------------|
| TD-01 | No hay scripts de `lint` ni `test` (J1). | Sin tests ni linter, cada cambio se verifica a mano y los errores se detectan tarde. | Pendiente |
| TD-02 | No hay manejador de errores centralizado; solo el 404 (J1). | Un error no capturado devuelve la página HTML por defecto de Express, en vez del JSON consistente que espera el cliente de la API. | Pendiente |
| TD-03 | El logger usa `console.log` con texto libre (J1). | No es estructurado (JSON), no tiene niveles ni request id: es difícil filtrar, buscar y correlacionar logs en producción. | Pendiente |
| TD-04 | La respuesta incluye el header `X-Powered-By: Express` (J1). | Le revela a un atacante qué tecnología usa el servidor; conviene no publicitarlo y sumar headers de seguridad. | Pendiente |
| TD-05 | `PORT` inválido (por ejemplo `PORT=abc`) cae en silencio al 3000; no se valida la configuración al arrancar (J1). | Una configuración mal cargada pasa desapercibida y falla tarde, o de forma confusa, en vez de cortar el arranque con un mensaje claro. | Pendiente |
| TD-06 | No hay *graceful shutdown* (manejo de `SIGTERM`/`SIGINT`) (J1). | Al redeployar o escalar se cortan requests en curso. En desarrollo, al matar `npm`, el proceso hijo de `node --watch` quedó vivo con el puerto tomado. | Pendiente |
| TD-07 | `/health` solo dice "el proceso vive"; no chequea dependencias (J1). | Desde J2 ya hay base de datos: el servicio puede reportar "ok" sin poder atender requests. Falta distinguir *liveness* de *readiness*. | Pendiente |
| TD-08 | No hay `.gitattributes`; git en Windows convierte finales de línea LF↔CRLF (J1). | Con colaboradores en distintos sistemas operativos aparecen diffs fantasma y scripts de shell rotos por los `\r`. | Pendiente |
| TD-09 | Validación manual repetida con `if` en cada ruta de ejercicios (J2). La lista de grupos musculares y los chequeos de `name`/`equipment` están duplicados entre `POST` y `PATCH`. | Cada regla nueva hay que copiarla en varios lugares y es fácil que diverjan. Los mensajes de error no tienen un formato uniforme (no dicen qué campo falló de forma estructurada). | Pendiente |
| TD-10 | `try/catch` repetido en cada ruta, con el mismo `console.error` + 500 y el mismo mapeo P2002→409 / P2025→404 copiado (J2). | Código duplicado: si cambia el formato de error hay que tocar todas las rutas. Lo resuelve un manejador de errores centralizado (relacionado con TD-02). | Pendiente |
| TD-11 | Prisma acoplado a las rutas: los handlers llaman a `prisma.exercise.*` directamente (J2). | Mezcla HTTP con acceso a datos: no se puede testear la lógica sin base de datos, ni reusarla fuera de Express, ni cambiar la persistencia sin tocar las rutas. | Pendiente |
| TD-12 | Un body con JSON malformado lo rechaza `express.json()` con un 400 en HTML (el handler por defecto de Express), no en nuestro formato JSON (J2). | Inconsistencia para el cliente de la API; mismo origen que TD-02. | Pendiente |
| TD-13 | `GET /exercises` no tiene paginación y `muscle_group` no tiene índice (J2). | Con un catálogo grande, devuelve todo de una y hace *seq scan*: respuestas lentas y pesadas. | Pendiente |
| TD-14 | El servidor no cierra el pool de Prisma (`$disconnect`) al apagarse (J2). | Al cortar el proceso quedan conexiones colgadas del lado de Postgres hasta que expiran; se resuelve junto con el *graceful shutdown* de TD-06. | Pendiente |
| TD-15 | El cliente de Prisma generado es TypeScript y depende del *type stripping* de Node (≥ 22.18) para correr sin compilar (J2). | Si se baja la versión de Node, o el cliente generado usa sintaxis TS no "borrable", la app no arranca. Hay que tenerlo presente al elegir la imagen de Node para producción. | Pendiente |
