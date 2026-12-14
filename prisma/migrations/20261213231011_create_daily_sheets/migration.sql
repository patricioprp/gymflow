-- CreateEnum
CREATE TYPE "SheetStatus" AS ENUM ('DRAFT', 'PENDING_REVIEW', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "SheetSource" AS ENUM ('AI', 'COACH');

-- CreateTable
CREATE TABLE "daily_sheets" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "status" "SheetStatus" NOT NULL DEFAULT 'DRAFT',
    "source" "SheetSource" NOT NULL,
    "approved_without_changes" BOOLEAN,
    "reviewed_by_id" UUID,
    "reviewed_at" TIMESTAMP(3),
    "rejection_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "daily_sheets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sheet_items" (
    "id" UUID NOT NULL,
    "sheet_id" UUID NOT NULL,
    "exercise_id" UUID NOT NULL,
    "order" INTEGER NOT NULL,
    "sets" INTEGER NOT NULL,
    "reps" INTEGER NOT NULL,
    "weight_kg" DECIMAL(6,2),
    "target_rpe" INTEGER NOT NULL,

    CONSTRAINT "sheet_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "daily_sheets_student_id_date_key" ON "daily_sheets"("student_id", "date");

-- CreateIndex
CREATE INDEX "sheet_items_sheet_id_idx" ON "sheet_items"("sheet_id");

-- AddForeignKey
ALTER TABLE "daily_sheets" ADD CONSTRAINT "daily_sheets_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_sheets" ADD CONSTRAINT "daily_sheets_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sheet_items" ADD CONSTRAINT "sheet_items_sheet_id_fkey" FOREIGN KEY ("sheet_id") REFERENCES "daily_sheets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sheet_items" ADD CONSTRAINT "sheet_items_exercise_id_fkey" FOREIGN KEY ("exercise_id") REFERENCES "exercises"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
