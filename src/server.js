import app from './app.js';

// Fallback keeps `node src/server.js` working even without a .env file.
const PORT = Number(process.env.PORT) || 3000;

app.listen(PORT, () => {
  console.log(`GymFlow API listening on http://localhost:${PORT}`);
});
