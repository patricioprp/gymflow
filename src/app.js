import express from 'express';
import healthRouter from './routes/health.js';
import exercisesRouter from './routes/exercises.js';
import authRouter from './routes/auth.js';
import studentsRouter from './routes/students.js';
import adminRouter from './routes/admin.js';
import sheetsRouter from './routes/sheets.js';
import logsRouter from './routes/logs.js';

const app = express();

// Logger de requests. Va primero para ver todos los requests, incluidos los 404.
app.use((req, res, next) => {
  const start = process.hrtime.bigint();

  // El status y el tiempo total recién se conocen cuando la respuesta se envió,
  // por eso logueamos en 'finish' y no acá mismo.
  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
    console.log(`${req.method} ${req.originalUrl} ${res.statusCode} ${durationMs.toFixed(1)}ms`);
  });

  next();
});

// Parsea los bodies JSON y los deja en req.body. Sin esto, req.body es undefined.
app.use(express.json());

app.use(healthRouter);
app.use('/auth', authRouter);
app.use('/exercises', exercisesRouter);
app.use('/admin', adminRouter);
// Sin prefijo: este router define rutas de /students y de /coaches.
app.use(studentsRouter);
// También sin prefijo: tiene rutas de /sheets y de /students/:id/sheets.
app.use(sheetsRouter);
// Sin prefijo: rutas de /sheet-items/:id/logs y de /students/:id/logs.
app.use(logsRouter);

// El comodín tiene que ir último: Express ejecuta los handlers en el orden en que
// se registran, así que esto solo corre si ninguna ruta de arriba respondió. Un
// app.use sin path matchea cualquier método y URL (Express 5 ya no acepta '*').
app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Sin listen() acá: así los tests pueden importar la app sin abrir un puerto real.
export default app;
