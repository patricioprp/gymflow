import { defineConfig, env } from 'prisma/config';

// El CLI de Prisma 7 ya no lee el .env solo. Usamos el loader nativo de Node (como
// --env-file en J1) en vez de instalar dotenv. Si no hay .env (CI, producción),
// las variables ya vienen del entorno, así que no es un error.
try {
  process.loadEnvFile();
} catch {
  // Sin .env: seguimos con lo que haya en process.env.
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'node --env-file=.env prisma/seed.js',
  },
  datasource: {
    url: env('DATABASE_URL'),
  },
});
