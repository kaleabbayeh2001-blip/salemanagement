-- Add salespersonId to StockAdjustment
-- Allows filtering adjustments by salesperson (for GM/Admin visibility)
-- Nullable: NULL for warehouse adjustments, populated for SP stock adjustments

ALTER TABLE "StockAdjustment" ADD COLUMN IF NOT EXISTS "salespersonId" TEXT;

ALTER TABLE "StockAdjustment"
  ADD CONSTRAINT "StockAdjustment_salespersonId_fkey"
  FOREIGN KEY ("salespersonId")
  REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
