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
| TD-07 | `/health` solo dice "el proceso vive"; no chequea dependencias (J1). | Cuando haya base de datos, el servicio puede reportar "ok" sin poder atender requests. Falta distinguir *liveness* de *readiness*. | Pendiente |
| TD-08 | No hay `.gitattributes`; git en Windows convierte finales de línea LF↔CRLF (J1). | Con colaboradores en distintos sistemas operativos aparecen diffs fantasma y scripts de shell rotos por los `\r`. | Pendiente |
