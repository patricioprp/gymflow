import prisma from '../../src/db.js';

// Red de seguridad: este helper borra TODO. Si por un error de configuración DATABASE_URL
// apuntara a la base de desarrollo, preferimos que el test explote antes que vaciarla.
if (!process.env.DATABASE_URL?.includes('gymflow_test')) {
  throw new Error('Tests must run against the gymflow_test database (check .env.test)');
}

// Vacía todas las tablas. TRUNCATE es mucho más rápido que DELETE y CASCADE resuelve el
// orden de las foreign keys por nosotros.
export async function resetDb() {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE exercise_logs, sheet_items, daily_sheets, student_profiles, users, exercises CASCADE',
  );
}

export { prisma };
