-- CreateTable: BankDeposit
-- One row per bank a salesperson deposits to for a given CashRecord.
-- The legacy CashRecord.depositRef and bankDeposited columns are kept for
-- backward compatibility with existing rows; new deposits use this table.

CREATE TABLE "BankDeposit" (
    "id"           TEXT NOT NULL,
    "cashRecordId" TEXT NOT NULL,
    "bankName"     TEXT NOT NULL,
    "amount"       DOUBLE PRECISION NOT NULL,
    "depositRef"   TEXT NOT NULL,
    "depositDate"  TIMESTAMP(3),
    "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BankDeposit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BankDeposit_cashRecordId_idx" ON "BankDeposit"("cashRecordId");

-- AddForeignKey
ALTER TABLE "BankDeposit" ADD CONSTRAINT "BankDeposit_cashRecordId_fkey"
    FOREIGN KEY ("cashRecordId") REFERENCES "CashRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;
