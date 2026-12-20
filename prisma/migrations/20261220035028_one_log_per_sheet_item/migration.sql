-- Pasamos de un registro por serie a un registro por ítem (un RPE por bloque de ejercicio + peso).
-- Prisma generó solo los DROP COLUMN y el índice único; los dos pasos de datos de abajo están
-- escritos a mano. Sin ellos, en una base con datos el CREATE UNIQUE INDEX fallaría, porque hay
-- varias filas (una por serie) para el mismo sheet_item_id.

-- 1) Cada fila toma el RPE promedio de todas las series de su ítem (redondeado: rpe es entero).
UPDATE "exercise_logs" AS l
SET "rpe" = s.avg_rpe
FROM (
  SELECT "sheet_item_id", ROUND(AVG("rpe"))::INTEGER AS avg_rpe
  FROM "exercise_logs"
  GROUP BY "sheet_item_id"
) AS s
WHERE l."sheet_item_id" = s."sheet_item_id";

-- 2) Nos quedamos con una sola fila por ítem: la última registrada (la de la última serie, que
-- es la que suele tener la nota "no llegué..."). El id desempata si dos tienen la misma hora.
DELETE FROM "exercise_logs" AS l
USING "exercise_logs" AS newer
WHERE l."sheet_item_id" = newer."sheet_item_id"
  AND (l."logged_at", l."id") < (newer."logged_at", newer."id");

-- DropIndex
DROP INDEX "exercise_logs_sheet_item_id_idx";

-- AlterTable
ALTER TABLE "exercise_logs" DROP COLUMN "reps",
DROP COLUMN "set_number",
DROP COLUMN "weight_kg";

-- CreateIndex
CREATE UNIQUE INDEX "exercise_logs_sheet_item_id_key" ON "exercise_logs"("sheet_item_id");
