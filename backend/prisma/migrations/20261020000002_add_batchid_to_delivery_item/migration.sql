-- Add batchId to DeliveryItem
-- Stores which batch was deducted from SP stock during FEFO delivery confirmation.
-- Nullable so all existing rows remain valid (legacy rows will have NULL).
-- Enables the reconciliation report to subtract delivery debits per batch accurately.

ALTER TABLE "DeliveryItem" ADD COLUMN IF NOT EXISTS "batchId" TEXT;

ALTER TABLE "DeliveryItem"
  ADD CONSTRAINT "DeliveryItem_batchId_fkey"
  FOREIGN KEY ("batchId")
  REFERENCES "Batch"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
