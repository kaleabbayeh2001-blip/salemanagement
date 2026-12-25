/*
  Warnings:

  - You are about to drop the column `classification` on the `Outlet` table. All the data in the column will be lost.
  - You are about to drop the column `location` on the `Outlet` table. All the data in the column will be lost.
  - Made the column `phone` on table `Outlet` required. This step will fail if there are existing NULL values in that column.

*/
-- AlterEnum
ALTER TYPE "OutletType" ADD VALUE 'RETAIL';

-- AlterTable
ALTER TABLE "Outlet" DROP COLUMN "classification",
DROP COLUMN "location",
ADD COLUMN     "landmark" TEXT,
ADD COLUMN     "shelfCount" INTEGER,
ALTER COLUMN "phone" SET NOT NULL,
ALTER COLUMN "status" SET DEFAULT 'NEW';

-- DropEnum
DROP TYPE "OutletClassification";

-- CreateTable
CREATE TABLE "OutletShelfItem" (
    "id" TEXT NOT NULL,
    "outletId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "qtyBoxes" INTEGER NOT NULL DEFAULT 0,
    "expiryDate" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OutletShelfItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VanStock" (
    "id" TEXT NOT NULL,
    "salespersonId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "qtyBoxes" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VanStock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VanSale" (
    "id" TEXT NOT NULL,
    "saleNumber" TEXT NOT NULL,
    "salespersonId" TEXT NOT NULL,
    "outletId" TEXT NOT NULL,
    "saleDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "totalBoxes" INTEGER NOT NULL DEFAULT 0,
    "totalValue" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VanSale_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VanSaleItem" (
    "id" TEXT NOT NULL,
    "vanSaleId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "qtyBoxes" INTEGER NOT NULL,
    "unitPrice" DOUBLE PRECISION NOT NULL,
    "totalPrice" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "VanSaleItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OutletShelfItem_outletId_idx" ON "OutletShelfItem"("outletId");

-- CreateIndex
CREATE UNIQUE INDEX "OutletShelfItem_outletId_productId_key" ON "OutletShelfItem"("outletId", "productId");

-- CreateIndex
CREATE INDEX "VanStock_salespersonId_idx" ON "VanStock"("salespersonId");

-- CreateIndex
CREATE UNIQUE INDEX "VanStock_salespersonId_productId_batchId_key" ON "VanStock"("salespersonId", "productId", "batchId");

-- CreateIndex
CREATE UNIQUE INDEX "VanSale_saleNumber_key" ON "VanSale"("saleNumber");

-- CreateIndex
CREATE INDEX "VanSale_salespersonId_idx" ON "VanSale"("salespersonId");

-- CreateIndex
CREATE INDEX "VanSale_saleDate_idx" ON "VanSale"("saleDate");

-- AddForeignKey
ALTER TABLE "OutletShelfItem" ADD CONSTRAINT "OutletShelfItem_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutletShelfItem" ADD CONSTRAINT "OutletShelfItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VanStock" ADD CONSTRAINT "VanStock_salespersonId_fkey" FOREIGN KEY ("salespersonId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VanStock" ADD CONSTRAINT "VanStock_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VanStock" ADD CONSTRAINT "VanStock_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VanSale" ADD CONSTRAINT "VanSale_salespersonId_fkey" FOREIGN KEY ("salespersonId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VanSale" ADD CONSTRAINT "VanSale_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VanSaleItem" ADD CONSTRAINT "VanSaleItem_vanSaleId_fkey" FOREIGN KEY ("vanSaleId") REFERENCES "VanSale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VanSaleItem" ADD CONSTRAINT "VanSaleItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VanSaleItem" ADD CONSTRAINT "VanSaleItem_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
