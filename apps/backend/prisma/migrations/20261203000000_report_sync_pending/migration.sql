-- External report "awaiting sync" tracked state (#8 Onda D).
-- Expand-only: five nullable columns on inspection_executions (no tenant_id — the
-- marker rides the execution, scoped via the appointment). "Currently awaiting sync"
-- is report_sync_pending_at IS NOT NULL AND report_sync_cleared_at IS NULL.

-- AlterTable
ALTER TABLE "inspection_executions"
    ADD COLUMN "report_sync_pending_at" TIMESTAMP(3),
    ADD COLUMN "report_sync_pending_by" TEXT,
    ADD COLUMN "report_sync_cleared_at" TIMESTAMP(3),
    ADD COLUMN "report_sync_cleared_by" TEXT,
    ADD COLUMN "report_sync_alerted_at" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "inspection_executions_report_sync_pending_at_idx" ON "inspection_executions"("report_sync_pending_at");
