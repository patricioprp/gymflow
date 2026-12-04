import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client.ts';

// Desde Prisma 7 el cliente no trae driver propio: habla con Postgres a través de
// un "driver adapter". PrismaPg usa por dentro el paquete `pg` y su pool de conexiones.
const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });

// Una sola instancia para toda la app: cada PrismaClient abre su propio pool de
// conexiones, y crear uno por request agotaría las conexiones de Postgres.
// Los módulos ESM se evalúan una sola vez, así que todos los imports comparten esta.
const prisma = new PrismaClient({
  adapter,
  // En desarrollo queremos ver el SQL que genera Prisma; en producción sería ruido.
  log: process.env.NODE_ENV === 'development' ? ['query', 'warn', 'error'] : ['warn', 'error'],
});

export default prisma;
