import app from './app.js';

// El valor por defecto permite correr `node src/server.js` aunque no haya .env.
const PORT = Number(process.env.PORT) || 3000;

app.listen(PORT, () => {
  console.log(`GymFlow API listening on http://localhost:${PORT}`);
});
