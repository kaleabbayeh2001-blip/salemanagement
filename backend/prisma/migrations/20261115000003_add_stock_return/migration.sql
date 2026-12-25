-- CreateEnum (idempotent: skip if already exists)
DO $$ BEGIN
    CREATE TYPE "StockReturnStatus" AS ENUM ('PENDING', 'CONFIRMED', 'REJECTED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- CreateTable StockReturn
CREATE TABLE IF NOT EXISTS "StockReturn" (
    "id"              TEXT NOT NULL,
    "returnNumber"    TEXT NOT NULL,
    "salespersonId"   TEXT NOT NULL,
    "status"          "StockReturnStatus" NOT NULL DEFAULT 'PENDING',
    "spNote"          TEXT,
    "storekeeperNote" TEXT,
    "reviewedById"    TEXT,
    "reviewedAt"      TIMESTAMP(3),
    "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockReturn_pkey" PRIMARY KEY ("id")
);

-- CreateTable StockReturnItem
CREATE TABLE IF NOT EXISTS "StockReturnItem" (
    "id"            TEXT NOT NULL,
    "stockReturnId" TEXT NOT NULL,
    "productId"     TEXT NOT NULL,
    "requestedQty"  INTEGER NOT NULL,
    "confirmedQty"  INTEGER,
    "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockReturnItem_pkey" PRIMARY KEY ("id")
);

-- Unique & indexes
CREATE UNIQUE INDEX IF NOT EXISTS "StockReturn_returnNumber_key" ON "StockReturn"("returnNumber");
CREATE INDEX IF NOT EXISTS "StockReturn_salespersonId_idx"   ON "StockReturn"("salespersonId");
CREATE INDEX IF NOT EXISTS "StockReturn_status_idx"          ON "StockReturn"("status");
CREATE INDEX IF NOT EXISTS "StockReturnItem_stockReturnId_idx" ON "StockReturnItem"("stockReturnId");
CREATE INDEX IF NOT EXISTS "StockReturnItem_productId_idx"     ON "StockReturnItem"("productId");

-- Foreign keys (use DO blocks to skip if already exist)
DO $$ BEGIN
    ALTER TABLE "StockReturn" ADD CONSTRAINT "StockReturn_salespersonId_fkey"
        FOREIGN KEY ("salespersonId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "StockReturn" ADD CONSTRAINT "StockReturn_reviewedById_fkey"
        FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "StockReturnItem" ADD CONSTRAINT "StockReturnItem_stockReturnId_fkey"
        FOREIGN KEY ("stockReturnId") REFERENCES "StockReturn"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "StockReturnItem" ADD CONSTRAINT "StockReturnItem_productId_fkey"
        FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;
