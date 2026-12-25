-- CreateTable
CREATE TABLE "GoodsIssueOrder" (
    "id" TEXT NOT NULL,
    "ginId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,

    CONSTRAINT "GoodsIssueOrder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "GoodsIssueOrder_ginId_idx" ON "GoodsIssueOrder"("ginId");

-- CreateIndex
CREATE INDEX "GoodsIssueOrder_orderId_idx" ON "GoodsIssueOrder"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "GoodsIssueOrder_ginId_orderId_key" ON "GoodsIssueOrder"("ginId", "orderId");

-- AddForeignKey
ALTER TABLE "GoodsIssueOrder" ADD CONSTRAINT "GoodsIssueOrder_ginId_fkey" FOREIGN KEY ("ginId") REFERENCES "GoodsIssue"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GoodsIssueOrder" ADD CONSTRAINT "GoodsIssueOrder_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
