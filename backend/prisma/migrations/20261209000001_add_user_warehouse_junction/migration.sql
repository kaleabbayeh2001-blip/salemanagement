-- CreateTable: UserWarehouse junction (one storekeeper → many warehouses)
-- Fully additive — no existing tables or columns are modified.
-- Existing storekeeper assignments are backfilled from User.warehouseId.

CREATE TABLE IF NOT EXISTS "UserWarehouse" (
  "id"          TEXT        NOT NULL,
  "userId"      TEXT        NOT NULL,
  "warehouseId" TEXT        NOT NULL,
  "isPrimary"   BOOLEAN     NOT NULL DEFAULT false,
  "assignedAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UserWarehouse_pkey" PRIMARY KEY ("id")
);

-- Unique constraint: a user can only be assigned to a warehouse once
CREATE UNIQUE INDEX IF NOT EXISTS "UserWarehouse_userId_warehouseId_key"
  ON "UserWarehouse"("userId", "warehouseId");

-- Indexes for fast lookups
CREATE INDEX IF NOT EXISTS "UserWarehouse_userId_idx"      ON "UserWarehouse"("userId");
CREATE INDEX IF NOT EXISTS "UserWarehouse_warehouseId_idx" ON "UserWarehouse"("warehouseId");

-- Foreign keys
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'UserWarehouse_userId_fkey'
  ) THEN
    ALTER TABLE "UserWarehouse"
      ADD CONSTRAINT "UserWarehouse_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'UserWarehouse_warehouseId_fkey'
  ) THEN
    ALTER TABLE "UserWarehouse"
      ADD CONSTRAINT "UserWarehouse_warehouseId_fkey"
      FOREIGN KEY ("warehouseId") REFERENCES "Warehouse"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- Backfill: every storekeeper that already has a warehouseId gets a primary assignment row
INSERT INTO "UserWarehouse" ("id", "userId", "warehouseId", "isPrimary", "assignedAt")
SELECT
  gen_random_uuid()::text,
  u."id",
  u."warehouseId",
  true,
  NOW()
FROM "User" u
WHERE u."warehouseId" IS NOT NULL
  AND u."role" = 'STOREKEEPER'
ON CONFLICT ("userId", "warehouseId") DO NOTHING;
