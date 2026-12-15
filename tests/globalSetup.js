import { execSync } from 'node:child_process';

// Aplica las migraciones a la base de test antes de correr nada. `migrate deploy` (y no
// `migrate dev`) porque solo aplica las que existen: nunca crea migraciones nuevas ni
// pregunta nada. Si la base gymflow_test no existe, Prisma la crea.
export default function setup() {
  execSync('npx prisma migrate deploy', {
    // DATABASE_URL ya viene de .env.test (lo cargó vitest.config.js). prisma.config.js lee
    // también el .env, pero loadEnvFile no pisa variables que ya están definidas.
    env: process.env,
    stdio: 'inherit',
  });
}
