/*
  Warnings:

  - You are about to drop the column `shelfCount` on the `Outlet` table. All the data in the column will be lost.
  - You are about to drop the column `qtyBoxes` on the `OutletShelfItem` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "Outlet" DROP COLUMN "shelfCount";

-- AlterTable
ALTER TABLE "OutletShelfItem" DROP COLUMN "qtyBoxes",
ADD COLUMN     "shelfCount" INTEGER NOT NULL DEFAULT 0;
