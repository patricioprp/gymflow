-- Escrita a mano: Prisma no tiene sintaxis para CHECK en schema.prisma, así que no las
-- genera solo. Se creó con `prisma migrate dev --create-only` y después se completó.
--
-- La ruta ya valida el rango, pero la base es la última barrera: un seed, un script, una
-- ruta futura que se olvide de validar o un UPDATE a mano no pasan por la API.

-- RPE real que registra el alumno en cada serie.
ALTER TABLE "exercise_logs"
  ADD CONSTRAINT "exercise_logs_rpe_check" CHECK ("rpe" BETWEEN 1 AND 10);

-- RPE objetivo que pone el profesor en la planilla. La tabla ya tiene datos: si alguna fila
-- estuviera fuera de rango, el ALTER falla y la migración no se aplica (mejor que ignorarlo).
ALTER TABLE "sheet_items"
  ADD CONSTRAINT "sheet_items_target_rpe_check" CHECK ("target_rpe" BETWEEN 1 AND 10);
