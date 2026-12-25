-- CreateEnum
CREATE TYPE "FollowUpStatus" AS ENUM ('PENDING', 'IN_PROGRESS', 'COMPLETED', 'ABANDONED');

-- AlterTable
ALTER TABLE "Delivery" ADD COLUMN     "followUpStatus" "FollowUpStatus" NOT NULL DEFAULT 'PENDING',
ADD COLUMN     "retryAttempts" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "salespersonId" TEXT;

-- CreateIndex
CREATE INDEX "Delivery_followUpStatus_idx" ON "Delivery"("followUpStatus");

-- CreateIndex
CREATE INDEX "Order_salespersonId_idx" ON "Order"("salespersonId");

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_salespersonId_fkey" FOREIGN KEY ("salespersonId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
