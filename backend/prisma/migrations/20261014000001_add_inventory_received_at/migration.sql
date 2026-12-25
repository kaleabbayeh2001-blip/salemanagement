-- Migration: Add receivedAt to Inventory for FIFO ordering
-- Date: 2026-10-14
--
-- receivedAt is the FIFO sort key. It is set once when the Inventory row is
-- first created (i.e., the first GRN for that product+batch+warehouse combination).
-- It is NEVER updated on subsequent receipts of the same batch — only qtyBoxes is
-- incremented. This gives us a stable, immutable "oldest receipt first" ordering.

-- Step 1: Add the column as nullable so we can backfill before constraining it.
ALTER TABLE "Inventory" ADD COLUMN "receivedAt" TIMESTAMP(3);

-- Step 2: Backfill existing rows.
-- Use Batch.createdAt as the proxy for when that batch first arrived in the warehouse.
-- Batch rows are created atomically with their first GRN, so createdAt is accurate.
UPDATE "Inventory" i
SET "receivedAt" = b."createdAt"
FROM "Batch" b
WHERE i."batchId" = b."id";

-- Step 3: Safety net — any rows still NULL (orphaned inventory with no matching batch)
-- get the current timestamp. This should never fire on a healthy database.
UPDATE "Inventory"
SET "receivedAt" = NOW()
WHERE "receivedAt" IS NULL;

-- Step 4: Make the column NOT NULL now that every row has a value.
ALTER TABLE "Inventory" ALTER COLUMN "receivedAt" SET NOT NULL;

-- Step 5: Set a default for future INSERT statements.
ALTER TABLE "Inventory" ALTER COLUMN "receivedAt" SET DEFAULT CURRENT_TIMESTAMP;

-- Step 6: Index for the FIFO sort query (productId + receivedAt is the hot path).
CREATE INDEX "Inventory_productId_receivedAt_idx" ON "Inventory"("productId", "receivedAt");
