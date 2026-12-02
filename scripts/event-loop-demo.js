// Muestra en qué orden ejecuta Node cada tipo de callback.
// Correr: node scripts/event-loop-demo.js
import { readFile } from 'node:fs';

console.log('1. sync: start');

setTimeout(() => console.log('5/6. setTimeout 0 (timers phase)'), 0);

setImmediate(() => console.log('5/6. setImmediate (check phase)'));

Promise.resolve().then(() => console.log('3. Promise.then (microtask)'));

// En ESM esto se imprime DESPUÉS de la promesa: el cuerpo del módulo se evalúa
// dentro de un microtask, así que la cola de promesas se vacía antes de que Node
// llegue a la cola de nextTick. En CommonJS (o dentro de un callback, ver abajo) es al revés.
process.nextTick(() => console.log('4. process.nextTick'));

// Leemos este mismo archivo solo para tener un callback de I/O real desde donde programar.
readFile(import.meta.filename, () => {
  console.log('7. readFile callback (poll phase)');

  setTimeout(() => console.log('11. setTimeout 0 inside I/O'), 0);
  setImmediate(() => console.log('10. setImmediate inside I/O (always before the timeout)'));

  // Acá estamos en un callback común, así que vale la regla clásica: primero nextTick.
  Promise.resolve().then(() => console.log('9. Promise.then inside I/O'));
  process.nextTick(() => console.log('8. process.nextTick inside I/O'));
});

console.log('2. sync: end');
