import { defineConfig } from 'vitest/config';

// Se carga acá, antes que cualquier test: src/db.js lee DATABASE_URL apenas se importa, así
// que tiene que apuntar a la base de test desde el principio. Los procesos que lanza Vitest
// para correr los tests heredan estas variables.
process.loadEnvFile('.env.test');

export default defineConfig({
  test: {
    // Corre una sola vez antes de todos los tests: crea la base y aplica las migraciones.
    globalSetup: './tests/globalSetup.js',
    // Todos los archivos comparten la misma base y la vacían entre tests: si corrieran en
    // paralelo, uno borraría los datos que otro está usando.
    fileParallelism: false,
    include: ['tests/**/*.test.js'],
  },
});
