-- CreateTable
CREATE TABLE "exercise_logs" (
    "id" UUID NOT NULL,
    "sheet_item_id" UUID NOT NULL,
    "set_number" INTEGER NOT NULL,
    "reps" INTEGER NOT NULL,
    "weight_kg" DECIMAL(6,2),
    "rpe" INTEGER NOT NULL,
    "notes" TEXT,
    "logged_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "exercise_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "exercise_logs_sheet_item_id_idx" ON "exercise_logs"("sheet_item_id");

-- AddForeignKey
ALTER TABLE "exercise_logs" ADD CONSTRAINT "exercise_logs_sheet_item_id_fkey" FOREIGN KEY ("sheet_item_id") REFERENCES "sheet_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;
