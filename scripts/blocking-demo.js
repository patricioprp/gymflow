// Shows that synchronous CPU work freezes the whole server, not just one request.
// Run: node scripts/blocking-demo.js
// Then: curl localhost:3001/slow & curl localhost:3001/fast
import { createServer } from 'node:http';

const PORT = 3001;
const SLOW_MS = 3000;

const server = createServer((req, res) => {
  const start = Date.now();

  if (req.url === '/slow') {
    // Busy loop: keeps the single JS thread occupied, so the event loop can't
    // pick up any other request until this finishes. Using the clock instead of
    // a fixed iteration count makes it take ~3s on any machine.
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
