-- Add warehouseId to GoodsIssue (the warehouse the stock was issued FROM)
ALTER TABLE "GoodsIssue"
  ADD COLUMN IF NOT EXISTS "warehouseId" TEXT;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'GoodsIssue_warehouseId_fkey'
  ) THEN
    ALTER TABLE "GoodsIssue"
      ADD CONSTRAINT "GoodsIssue_warehouseId_fkey"
      FOREIGN KEY ("warehouseId") REFERENCES "Warehouse"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "GoodsIssue_warehouseId_idx" ON "GoodsIssue"("warehouseId");

-- Backfill: legacy GINs get the approver's primary warehouse as best guess
UPDATE "GoodsIssue" gi
SET "warehouseId" = u."warehouseId"
FROM "User" u
WHERE gi."approvedById" = u."id"
  AND gi."warehouseId" IS NULL
  AND u."warehouseId" IS NOT NULL;
