-- Add warehouseId and storekeperId to StockReturn
-- Both nullable so existing rows are unaffected

ALTER TABLE "StockReturn"
  ADD COLUMN IF NOT EXISTS "warehouseId"  TEXT,
  ADD COLUMN IF NOT EXISTS "storekeperId" TEXT;

-- Foreign keys
ALTER TABLE "StockReturn"
  ADD CONSTRAINT "StockReturn_warehouseId_fkey"
    FOREIGN KEY ("warehouseId") REFERENCES "Warehouse"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "StockReturn"
  ADD CONSTRAINT "StockReturn_storekeperId_fkey"
    FOREIGN KEY ("storekeperId") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

-- Indexes
CREATE INDEX IF NOT EXISTS "StockReturn_warehouseId_idx"  ON "StockReturn"("warehouseId");
CREATE INDEX IF NOT EXISTS "StockReturn_storekeperId_idx" ON "StockReturn"("storekeperId");
