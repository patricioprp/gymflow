// Muestra que el trabajo síncrono de CPU congela todo el servidor, no solo un request.
// Correr: node scripts/blocking-demo.js
// Después: curl localhost:3001/slow & curl localhost:3001/fast
import { createServer } from 'node:http';

const PORT = 3001;
const SLOW_MS = 3000;

const server = createServer((req, res) => {
  const start = Date.now();

  if (req.url === '/slow') {
    // Busy loop: mantiene ocupado el único hilo de JS, así que el event loop no puede
    // tomar ningún otro request hasta que termine. Usar el reloj en vez de una cantidad
    // fija de vueltas hace que tarde ~3 s en cualquier máquina.
    let iterations = 0;
    for (const end = start + SLOW_MS; Date.now() < end; ) {
      iterations++;
    }
    res.end(`slow done after ${Date.now() - start}ms (${iterations} iterations)\n`);
  } else if (req.url === '/fast') {
    res.end('fast done\n');
  } else {
    res.statusCode = 404;
    res.end('Not found\n');
  }

  console.log(`${new Date().toISOString()} ${req.url} handled in ${Date.now() - start}ms`);
});

server.listen(PORT, () => {
  console.log(`Blocking demo on http://localhost:${PORT} (/fast, /slow)`);
});
