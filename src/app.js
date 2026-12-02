import express from 'express';
import healthRouter from './routes/health.js';

const app = express();

// Request logger. Registered first so it sees every request, including 404s.
app.use((req, res, next) => {
  const start = process.hrtime.bigint();

  // The status code and total time are only known once the response is sent,
  // so we log on 'finish' instead of right here.
  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
    console.log(`${req.method} ${req.originalUrl} ${res.statusCode} ${durationMs.toFixed(1)}ms`);
  });

  next();
});

app.use(healthRouter);

// Catch-all must be last: Express runs handlers in registration order, so this
// only runs when no route above answered. A path-less app.use matches any
// method and URL (Express 5 no longer accepts '*' as a path).
app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// No listen() here: tests can import the app without opening a real port.
export default app;
