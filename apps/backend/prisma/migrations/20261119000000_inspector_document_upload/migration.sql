-- D-#27 inspector document upload (backend + shared, PR 1 of 3).
-- Expand-only: ONLY new objects (two platform-scoped tables + two enums), no
-- change to existing columns. The inspector's verified columns (insurance_*,
-- police_check_*) are untouched; approval promotes a submission into them.

-- CreateEnum
CREATE TYPE "InspectorDocumentType" AS ENUM ('INSURANCE', 'POLICE_CHECK');

-- CreateEnum
CREATE TYPE "InspectorDocumentSubmissionStatus" AS ENUM ('IN_REVIEW', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "inspector_document_submissions" (
    "id" TEXT NOT NULL,
    "inspector_id" TEXT NOT NULL,
    "document_type" "InspectorDocumentType" NOT NULL,
    "file_key" TEXT NOT NULL,
    "file_name" VARCHAR(255),
    "size_bytes" BIGINT,
    "declared_expires_at" DATE NOT NULL,
    "status" "InspectorDocumentSubmissionStatus" NOT NULL DEFAULT 'IN_REVIEW',
    "rejected_reason" TEXT,
    "submitted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_by_user_id" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "confirmed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inspector_document_submissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inspector_document_expiry_reminders" (
    "id" TEXT NOT NULL,
    "inspector_id" TEXT NOT NULL,
    "document_type" "InspectorDocumentType" NOT NULL,
    "expires_at" DATE NOT NULL,
    "reminded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inspector_document_expiry_reminders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "inspector_document_submissions_inspector_id_document_type_idx" ON "inspector_document_submissions"("inspector_id", "document_type");

-- CreateIndex
CREATE INDEX "inspector_document_submissions_status_idx" ON "inspector_document_submissions"("status");

-- CreateIndex
CREATE INDEX "inspector_document_submissions_confirmed_at_idx" ON "inspector_document_submissions"("confirmed_at");

-- CreateIndex
-- D7: at most ONE confirmed, in-review submission per (inspector, document_type).
-- Partial unique (Prisma cannot express a partial unique in the schema), so a
-- re-submission must replace the pending one in a transaction, and two confirms
-- can never race two live pending rows past this constraint.
CREATE UNIQUE INDEX "inspector_document_submissions_one_pending_per_type"
    ON "inspector_document_submissions"("inspector_id", "document_type")
    WHERE "status" = 'IN_REVIEW' AND "confirmed_at" IS NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "inspector_document_expiry_reminders_inspector_id_document_t_key" ON "inspector_document_expiry_reminders"("inspector_id", "document_type", "expires_at");

-- AddForeignKey
ALTER TABLE "inspector_document_submissions" ADD CONSTRAINT "inspector_document_submissions_inspector_id_fkey" FOREIGN KEY ("inspector_id") REFERENCES "inspectors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspector_document_submissions" ADD CONSTRAINT "inspector_document_submissions_reviewed_by_user_id_fkey" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspector_document_expiry_reminders" ADD CONSTRAINT "inspector_document_expiry_reminders_inspector_id_fkey" FOREIGN KEY ("inspector_id") REFERENCES "inspectors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
