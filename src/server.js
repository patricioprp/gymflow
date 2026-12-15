import app from './app.js';
import { startNightlyGeneration } from './jobs/nightlyGeneration.js';

// El valor por defecto permite correr `node src/server.js` aunque no haya .env.
const PORT = Number(process.env.PORT) || 3000;

app.listen(PORT, () => {
  console.log(`GymFlow API listening on http://localhost:${PORT}`);
});

// El cron se arranca acá y no en app.js: los tests importan app.js y no queremos que cada
// test programe tareas. Prendido por defecto; CRON_ENABLED=false lo apaga.
if (process.env.CRON_ENABLED !== 'false') {
  startNightlyGeneration();
}
