-- CreateEnum
CREATE TYPE "DepositMethod" AS ENUM ('BANK', 'CASH');

-- AlterTable
ALTER TABLE "CashRecord" ADD COLUMN     "depositMethod" "DepositMethod",
ADD COLUMN     "receivedBy" TEXT;
