-- Migration: Add SalespersonStock, StockAlert models and minimumBoxes on SkuConfig
-- Date: 2026-10-13

-- 1. Add minimumBoxes to SkuConfig (default 0 = no threshold set)
ALTER TABLE "SkuConfig" ADD COLUMN "minimumBoxes" INTEGER NOT NULL DEFAULT 0;

-- 2. Create SalespersonStock table
CREATE TABLE "SalespersonStock" (
    "id"            TEXT NOT NULL,
    "salespersonId" TEXT NOT NULL,
    "productId"     TEXT NOT NULL,
    "batchId"       TEXT NOT NULL,
    "qtyBoxes"      INTEGER NOT NULL DEFAULT 0,
    "updatedAt"     TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SalespersonStock_pkey" PRIMARY KEY ("id")
);

-- 3. Create StockAlert table
CREATE TABLE "StockAlert" (
    "id"            TEXT NOT NULL,
    "salespersonId" TEXT NOT NULL,
    "productId"     TEXT NOT NULL,
    "currentBoxes"  INTEGER NOT NULL,
    "minimumBoxes"  INTEGER NOT NULL,
    "isResolved"    BOOLEAN NOT NULL DEFAULT false,
    "resolvedAt"    TIMESTAMP(3),
    "resolvedById"  TEXT,
    "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"     TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StockAlert_pkey" PRIMARY KEY ("id")
);

-- 4. Add unique constraint on SalespersonStock (one row per salesperson+product+batch)
CREATE UNIQUE INDEX "SalespersonStock_salespersonId_productId_batchId_key"
    ON "SalespersonStock"("salespersonId", "productId", "batchId");

-- 5. Add indexes
CREATE INDEX "SalespersonStock_salespersonId_idx" ON "SalespersonStock"("salespersonId");
CREATE INDEX "SalespersonStock_productId_idx"     ON "SalespersonStock"("productId");
CREATE INDEX "StockAlert_salespersonId_idx"       ON "StockAlert"("salespersonId");
CREATE INDEX "StockAlert_productId_idx"           ON "StockAlert"("productId");
CREATE INDEX "StockAlert_isResolved_idx"          ON "StockAlert"("isResolved");

-- 6. Foreign keys for SalespersonStock
ALTER TABLE "SalespersonStock"
    ADD CONSTRAINT "SalespersonStock_salespersonId_fkey"
        FOREIGN KEY ("salespersonId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "SalespersonStock"
    ADD CONSTRAINT "SalespersonStock_productId_fkey"
        FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "SalespersonStock"
    ADD CONSTRAINT "SalespersonStock_batchId_fkey"
        FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 7. Foreign keys for StockAlert
ALTER TABLE "StockAlert"
    ADD CONSTRAINT "StockAlert_salespersonId_fkey"
        FOREIGN KEY ("salespersonId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "StockAlert"
    ADD CONSTRAINT "StockAlert_productId_fkey"
        FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
