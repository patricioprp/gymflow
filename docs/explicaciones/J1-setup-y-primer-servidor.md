# J1 — Setup del proyecto y primer servidor

**Nivel:** Junior

## Qué se construyó y por qué

- Un proyecto Node con ESM (`"type": "module"`) y Node ≥ 22 declarado en `engines`.
- Un servidor Express mínimo con:
  - `GET /health`, que responde `{ status: "ok", uptime }`;
  - un middleware que loguea cada request (método, URL, status y duración);
  - un 404 en JSON para cualquier ruta que no exista.
- La configuración por variables de entorno (`.env`), cargada con el flag nativo `--env-file` (sin la librería `dotenv`).
- Dos scripts didácticos, que no forman parte de la API:
  - `scripts/event-loop-demo.js`: en qué orden ejecuta Node cada tipo de callback.
  - `scripts/blocking-demo.js`: por qué un cálculo síncrono largo congela todo el servidor.

¿Por qué arrancar por acá? `/health` es lo primero que pide cualquier infraestructura (balanceadores, Docker, Kubernetes, monitores de uptime) para saber si el proceso está vivo. El logger y el 404 son la base para depurar todo lo que viene. Las dos demos explican el **modelo de ejecución de Node**, que es lo que separa a alguien que "usa Express" de alguien que entiende por qué su servidor se cuelga.

## Conceptos desde cero

### Node.js
Es un runtime que ejecuta JavaScript fuera del navegador. Usa el motor V8 (el de Chrome) para ejecutar JS y **libuv**, una librería en C que maneja el I/O (archivos, red, timers) de forma asíncrona.

### ESM vs CommonJS
Node tiene dos sistemas de módulos:
- **CommonJS** (`require`, `module.exports`): el histórico.
- **ESM** (`import`, `export`): el estándar de JavaScript.

Con `"type": "module"` en `package.json`, los `.js` del proyecto son ESM. Consecuencias:
- En los imports relativos hay que poner la extensión: `'./app.js'`, no `'./app'`.
- No existen `__dirname` ni `__filename`. En su lugar están `import.meta.dirname` e `import.meta.filename` (Node ≥ 20.11).
- Se puede usar `await` en el nivel superior del módulo (top-level await).

### npm, package.json y package-lock.json
- **`package.json`** describe el proyecto: nombre, scripts y dependencias con **rangos** de versión. Por ejemplo, `^5.3.0` significa "cualquier 5.x.x desde 5.3.0".
- **`package-lock.json`** fija la versión **exacta** de cada paquete del árbol completo, para que todos instalen lo mismo. Se commitea siempre.
- **`dependencies`** son lo necesario para correr en producción. **`devDependencies`** son solo para desarrollar (tests, linters).
- **`engines.node`** documenta qué versión de Node necesita el proyecto. Por defecto npm solo avisa si no se cumple. Si querés que falle la instalación, se activa con `engine-strict=true` en `.npmrc`.
- **`"private": true`** evita publicar el paquete en npm por accidente.

### Express
Es un framework mínimo sobre el módulo `http` de Node. Su idea central son los **middlewares**: funciones `(req, res, next)` que se ejecutan **en el orden en que las registraste**. Cada una puede:
1. responder (`res.json(...)`), y ahí termina la cadena;
2. llamar a `next()` para pasarle el control a la siguiente;
3. llamar a `next(err)` para saltar al manejador de errores.

Un **Router** es un "mini app" donde agrupás rutas para después montarlas en la app con `app.use(router)`.

**Express 5** (el que se instaló) cambió algunas cosas respecto de Express 4, que es lo que vas a ver en la mayoría de los tutoriales:
- `app.get('*', ...)` ya no es válido como comodín. Por eso el 404 está hecho con un `app.use` sin path.
- Si un handler `async` lanza un error, Express 5 lo captura solo. En Express 4 había que hacer `try/catch` y `next(err)` a mano.

### Variables de entorno y `--env-file`
Una variable de entorno es un valor que el sistema operativo le pasa al proceso, y en Node se lee con `process.env.NOMBRE`. Sirven para que el **mismo código** corra con distinta configuración (puerto, URL de la base, secretos) en tu máquina, en CI y en producción, sin tocar el código.
- `.env` tiene los valores reales y **no se commitea**, porque puede tener secretos. Está en `.gitignore`.
- `.env.example` lista las variables necesarias con valores de ejemplo y **sí se commitea**. Es la documentación de "qué hay que configurar".
- `node --env-file=.env` carga ese archivo en `process.env`. Es nativo desde Node 20.6, así que no hace falta instalar `dotenv`.
- Ojo: **todo en `process.env` es string**. Por eso `Number(process.env.PORT)`.

### `node --watch`
Reinicia el proceso cuando cambia algún archivo importado. Es el reemplazo nativo de `nodemon`, y por eso el script `dev` lo usa y `start` no.

### El event loop
Node ejecuta tu JavaScript en **un solo hilo**. Para no quedarse esperando el I/O (leer un archivo, una query, un request HTTP), lo delega:
- la red, al sistema operativo;
- archivos, DNS y criptografía, a un pool de hilos de libuv.

Mientras tanto, el hilo de JS sigue con otras cosas. Cuando el I/O termina, su callback se encola, y el **event loop** es el ciclo que va sacando callbacks de las colas y ejecutándolos.

Cada vuelta del loop pasa por **fases** en este orden:

```
   ┌─> timers          → callbacks de setTimeout / setInterval vencidos
   │   pending         → algunos callbacks de I/O del sistema postergados
   │   poll            → espera y ejecuta callbacks de I/O (fs, red)
   │   check           → callbacks de setImmediate
   └── close           → eventos 'close' (sockets cerrados, etc.)
```

Además hay dos colas de **alta prioridad** que no son fases. Se vacían **después de cada callback**, antes de seguir con lo próximo:
1. la cola de **`process.nextTick`**;
2. la cola de **microtasks**: `.then` de promesas, `await` y `queueMicrotask`.

Regla clásica: dentro de un callback, primero se vacía toda la cola de `nextTick` y después la de microtasks.

### Bloquear el event loop
Como hay un solo hilo de JS, **mientras tu código síncrono corre, nada más corre**: ni otros requests, ni timers, ni callbacks de I/O. Un `for` de 3 segundos, un `JSON.parse` de un archivo enorme, un `bcrypt.hashSync`, una regex catastrófica… todos congelan el servidor entero.

### Middleware de log con el evento `finish`
`res` es un *stream*, que emite el evento `'finish'` cuando terminó de mandar la respuesta. Recién en ese momento conocés el status final y la duración total. Si logueás antes de `next()`, el status todavía es 200 por defecto y la duración es casi cero.

### `process.hrtime.bigint()`
Es un reloj de alta resolución en nanosecondos, **monotónico**: nunca va para atrás. `Date.now()` sí puede saltar, por ejemplo si el sistema ajusta la hora por NTP. Para medir duraciones conviene un reloj monotónico.

## Recorrido archivo por archivo

| Archivo | Qué hace |
|---|---|
| `package.json` | Nombre, ESM, `engines`, scripts `dev` y `start`, dependencia `express`. |
| `package-lock.json` | Versiones exactas instaladas. No se edita a mano. |
| `.env` / `.env.example` | `PORT=3000`. El primero está ignorado por git; el segundo es la plantilla commiteada. |
| `src/app.js` | Crea la app de Express, registra el logger, monta las rutas y al final el 404. **Exporta la app sin `listen()`.** |
| `src/server.js` | Importa la app, lee `PORT` y hace `listen()`. Es el único archivo que abre un puerto. |
| `src/routes/health.js` | Router con `GET /health`. |
| `scripts/event-loop-demo.js` | Imprime el orden de ejecución de cada tipo de callback. |
| `scripts/blocking-demo.js` | Servidor `node:http` con `/fast` y `/slow` (busy loop de 3 s). |

**¿Por qué separar `app.js` de `server.js`?** Para poder **importar la app sin levantar un puerto**. Cuando lleguen los tests, una herramienta como `supertest` recibe la app y le hace requests en memoria, sin pelearse por el puerto 3000 ni dejar servidores colgados. También permite reusar la app en otro contexto (por ejemplo, serverless).

## Fragmentos clave, línea por línea

### 1. El logger (`src/app.js`)

```js
app.use((req, res, next) => {
  const start = process.hrtime.bigint();
  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
    console.log(`${req.method} ${req.originalUrl} ${res.statusCode} ${durationMs.toFixed(1)}ms`);
  });
  next();
});
```

- `app.use((req, res, next) => ...)`: un middleware sin path, que corre para **todos** los requests. Va primero para ver también los 404.
- `const start = process.hrtime.bigint()`: guarda el instante de inicio en nanosegundos, como `BigInt`.
- `res.on('finish', ...)`: registra un listener para cuando la respuesta termine de enviarse. **No se ejecuta ahora**; se ejecuta después, cuando algún handler responda.
- `process.hrtime.bigint() - start`: resta de BigInts, que da los nanosegundos transcurridos. `Number(...) / 1e6` los pasa a milisegundos. Hay que convertir a `Number` porque no se puede dividir un BigInt por un número con decimales.
- `req.originalUrl`: la URL completa con query string. Se usa en vez de `req.url` porque, dentro de un router montado en un sub-path, `req.url` queda recortada.
- `next()`: pasa el control al siguiente middleware. **Si te olvidás de llamarlo, el request queda colgado para siempre.**

### 2. El 404 comodín (`src/app.js`)

```js
app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});
```

- Funciona porque Express recorre los middlewares **en orden**. Si ninguna ruta anterior respondió, el request "cae" hasta acá.
- No tiene path, así que matchea cualquier URL y **cualquier método**. Por eso `POST /health` también da 404: el router solo definió `GET`.
- No recibe `next` porque es el final de la cadena.
- `res.status(404).json(...)`: `status` devuelve el mismo `res`, y por eso se puede encadenar. `json()` serializa el objeto, pone el header `Content-Type: application/json` y envía la respuesta.

### 3. App sin listen (`src/app.js` + `src/server.js`)

```js
// app.js
export default app;

// server.js
import app from './app.js';
const PORT = Number(process.env.PORT) || 3000;
app.listen(PORT, () => { console.log(`GymFlow API listening on http://localhost:${PORT}`); });
```

- `export default app`: exporta la instancia configurada, sin efectos secundarios de red.
- `import app from './app.js'`: en ESM la extensión `.js` es obligatoria.
- `Number(process.env.PORT) || 3000`: `process.env.PORT` es un string (o `undefined`). `Number(undefined)` da `NaN`, que es falsy, así que cae en 3000. (Que un `PORT=abc` también caiga en silencio a 3000 quedó anotado como deuda.)
- `app.listen(PORT, cb)`: crea un `http.Server` y lo pone a escuchar. El callback corre cuando el puerto ya está abierto.

### 4. Lo síncrono primero, y el caso ESM (`scripts/event-loop-demo.js`)

```js
setTimeout(() => console.log('5/6. setTimeout 0 (timers phase)'), 0);
setImmediate(() => console.log('5/6. setImmediate (check phase)'));
Promise.resolve().then(() => console.log('3. Promise.then (microtask)'));
process.nextTick(() => console.log('4. process.nextTick'));
```

Salida real (idéntica en 5 corridas):

```
1. sync: start
2. sync: end
3. Promise.then (microtask)
4. process.nextTick
5/6. setTimeout 0 (timers phase)
5/6. setImmediate (check phase)
7. readFile callback (poll phase)
8. process.nextTick inside I/O
9. Promise.then inside I/O
10. setImmediate inside I/O (always before the timeout)
11. setTimeout 0 inside I/O
```

Explicación:
- **1 y 2:** el código síncrono siempre corre entero primero. Las otras líneas solo **programan** callbacks y no ejecutan nada todavía.
- **3 antes que 4 (la sorpresa):** casi todo tutorial dice "`nextTick` antes que las promesas", y eso es cierto en CommonJS o dentro de un callback. Pero este archivo es **ESM**, y en ESM el cuerpo del módulo se evalúa *dentro* de un microtask, porque la carga de módulos está basada en promesas. Cuando termina el código síncrono todavía estamos vaciando la cola de microtasks, así que nuestra promesa se ejecuta ahí mismo. Recién después Node mira la cola de `nextTick`. Lo verificamos con el mismo código en las dos modalidades:
  ```
  --- CommonJS       --- ESM
  nextTick           promise
  promise            nextTick
  ```
- **5/6:** el orden entre `setTimeout(0)` y `setImmediate` **en el módulo principal no está garantizado**. `setTimeout(fn, 0)` en realidad es de 1 ms. Si cuando el loop entra en la fase *timers* ya pasó ese 1 ms, corre el timeout primero; si no, pasa de largo y corre primero el immediate en la fase *check*. Depende de qué tan rápido arrancó el proceso. En esta máquina salió siempre el timeout primero, pero no hay que contar con eso. Por eso la etiqueta dice "5/6".
- **7:** el callback de `readFile` corre en la fase **poll**, cuando libuv avisa que terminó la lectura.
- **8 y 9:** dentro de un callback común vale la regla clásica: primero `nextTick`, después promesas.
- **10 antes que 11, siempre:** dentro de un callback de I/O estamos en la fase **poll**. La fase que sigue en el ciclo es **check**, donde corre `setImmediate`. Para llegar otra vez a **timers** hay que completar la vuelta. Por eso, programados desde un callback de I/O, `setImmediate` le gana **siempre** a `setTimeout(0)`, sin importar el tiempo transcurrido: es una cuestión del orden de las fases, no de velocidad.

### 5. El bloqueo (`scripts/blocking-demo.js`)

```js
let iterations = 0;
for (const end = start + SLOW_MS; Date.now() < end; ) {
  iterations++;
}
```

- Un "busy loop": pregunta la hora una y otra vez durante 3 s. Usa el reloj en vez de un número fijo de vueltas para que tarde lo mismo en cualquier máquina. Hizo unos 45 millones de iteraciones.
- Durante esos 3 segundos el único hilo de JS está ocupado y el event loop **no puede avanzar a ninguna fase**.

Resultado real:

```
== /fast solo (sin carga):
   -> total 0.001751s

== /slow y /fast en paralelo (/fast sale 0.2s después):
   [slow] total 3.001050s
   [fast] total 2.727776s

== server log
... /slow handled in 3000ms
... /fast handled in 0ms
```

Mirá la contradicción aparente: el servidor dice que atendió `/fast` en **0 ms**, pero curl esperó **2.7 s**. La conexión de `/fast` llegó al sistema operativo, que la aceptó y la dejó en la cola, pero el callback que la procesa recién pudo correr cuando `/slow` liberó el hilo. **Medir solo adentro del handler esconde esa espera.** Por eso las latencias de verdad se miden también desde afuera (el cliente, el balanceador).

¿Cómo se resuelve? Depende del caso:
- Usar versiones async de las APIs (`fs.promises`, `bcrypt.hash` en vez de `hashSync`).
- Mover el trabajo de CPU a `worker_threads` o a otro proceso o cola de trabajos.
- Partir el trabajo en pedazos con `setImmediate` entre medio.
- Escalar a varios procesos (cluster, varias réplicas).

Cada una tiene su momento en el curso.

## Cómo probarlo

```bash
npm install
cp .env.example .env          # en este repo ya existe
npm run dev                   # se reinicia solo al guardar cambios

# en otra terminal
curl -i localhost:3000/health       # 200 {"status":"ok","uptime":...}
curl -i localhost:3000/no-existe    # 404 {"error":"Not found"}
curl -i -X POST localhost:3000/health  # 404: solo existe GET

node scripts/event-loop-demo.js

node scripts/blocking-demo.js
# en otra terminal (bash):
curl -w " %{time_total}s\n" localhost:3001/slow & sleep 0.2; curl -w " %{time_total}s\n" localhost:3001/fast; wait
```

## Preguntas de entrevista

**1. ¿Node es single-threaded?**
El JavaScript que escribís corre en un solo hilo, el del event loop. Pero Node en sí no: libuv tiene un pool de hilos (4 por defecto, configurable con `UV_THREADPOOL_SIZE`) para operaciones de archivos, DNS, `crypto` y `zlib`, y la red la maneja el sistema operativo de forma asíncrona. Por eso Node escala bien con mucho I/O concurrente y mal con trabajo pesado de CPU en el hilo principal.

**2. ¿Diferencia entre `process.nextTick`, `setImmediate` y `setTimeout(fn, 0)`?**
- `nextTick` no es una fase del loop: se ejecuta apenas termina la operación actual, antes que las promesas y antes de cualquier fase. Abusar de él puede dejar sin turno al I/O.
- `setImmediate` corre en la fase *check*, justo después de *poll*.
- `setTimeout(0)` (en realidad 1 ms) corre en la fase *timers* de la próxima vuelta en la que ya haya vencido.

Desde un callback de I/O, `setImmediate` siempre sale antes que `setTimeout(0)`. Desde el módulo principal, el orden entre esos dos no está garantizado.

**3. Si un endpoint hace un cálculo de 3 segundos, ¿qué les pasa a los demás requests? ¿Cómo lo resolverías?**
Quedan todos esperando, porque el hilo de JS está ocupado y el event loop no avanza. Opciones: delegar el cálculo a `worker_threads`, mandarlo a una cola de trabajos procesada por otro servicio, usar la versión async de la API si existe, o partir el cálculo en fragmentos. Además conviene escalar horizontalmente, aunque eso solo reparte el problema y no lo elimina.

**4. ¿Por qué separar `app.js` (sin listen) de `server.js`?**
Para que la app se pueda importar sin efectos secundarios. Los tests usan la app directamente (por ejemplo, con supertest) sin abrir un puerto real, sin conflictos entre tests en paralelo y sin servidores colgados. También permite montar la misma app en otro contexto (serverless, otro servidor HTTP).

**5. ¿Por qué el 404 va al final y el logger al principio? ¿Cómo sabe el logger el status code?**
Express ejecuta los middlewares en el orden en que se registran. El logger va primero para envolver todos los requests, incluidos los que terminan en 404. El catch-all va último porque matchea todo: si estuviera antes, taparía las rutas reales. El logger no puede saber el status al principio, porque todavía nadie respondió. Por eso se suscribe al evento `'finish'` de `res`, que se emite cuando la respuesta se terminó de enviar y ya tiene el status y la duración final.
