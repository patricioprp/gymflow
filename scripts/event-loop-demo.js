// Shows the order in which Node runs each kind of callback.
// Run: node scripts/event-loop-demo.js
import { readFile } from 'node:fs';

console.log('1. sync: start');

setTimeout(() => console.log('5/6. setTimeout 0 (timers phase)'), 0);

setImmediate(() => console.log('5/6. setImmediate (check phase)'));

Promise.resolve().then(() => console.log('3. Promise.then (microtask)'));

// In ESM this prints AFTER the promise: the module body is itself evaluated
// inside a microtask, so the promise queue is drained before Node gets to the
// nextTick queue. In CommonJS (or inside any callback, see below) it's the reverse.
process.nextTick(() => console.log('4. process.nextTick'));

// Reading this same file just gives us a real I/O callback to schedule from.
readFile(import.meta.filename, () => {
  console.log('7. readFile callback (poll phase)');

  setTimeout(() => console.log('11. setTimeout 0 inside I/O'), 0);
  setImmediate(() => console.log('10. setImmediate inside I/O (always before the timeout)'));

  // Here we're in a plain callback, so the classic rule applies: nextTick first.
  Promise.resolve().then(() => console.log('9. Promise.then inside I/O'));
  process.nextTick(() => console.log('8. process.nextTick inside I/O'));
});

console.log('2. sync: end');
