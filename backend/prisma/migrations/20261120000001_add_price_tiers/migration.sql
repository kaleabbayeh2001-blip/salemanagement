-- CreateEnum
CREATE TYPE "PriceTier" AS ENUM ('WHOLESALE', 'RETAIL');

-- CreateTable
CREATE TABLE "ProductPriceTier" (
    "id"        TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "tier"      "PriceTier" NOT NULL,
    "price"     DOUBLE PRECISION NOT NULL,

    CONSTRAINT "ProductPriceTier_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProductPriceTier_productId_idx" ON "ProductPriceTier"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductPriceTier_productId_tier_key" ON "ProductPriceTier"("productId", "tier");

-- AddForeignKey
ALTER TABLE "ProductPriceTier" ADD CONSTRAINT "ProductPriceTier_productId_fkey"
    FOREIGN KEY ("productId") REFERENCES "SkuConfig"("productId")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- RemoveColumn
ALTER TABLE "SkuConfig" DROP COLUMN IF EXISTS "sellingPrice";
