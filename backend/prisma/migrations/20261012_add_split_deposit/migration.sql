-- Add split deposit support: bankDeposited, cashHandedOver, and SPLIT enum value
-- bankDeposited = amount sent to bank
-- cashHandedOver = amount physically handed to finance person
-- cashDeposited remains the total (bankDeposited + cashHandedOver)
-- variance = cashCollected - cashDeposited (the remaining not yet deposited)

-- Add SPLIT to DepositMethod enum (PostgreSQL requires recreating enum type)
ALTER TYPE "DepositMethod" ADD VALUE IF NOT EXISTS 'SPLIT';

-- Add new columns to CashRecord
ALTER TABLE "CashRecord"
  ADD COLUMN IF NOT EXISTS "bankDeposited"  DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "cashHandedOver" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- Back-fill: for existing BANK records, set bankDeposited = cashDeposited
UPDATE "CashRecord"
SET "bankDeposited" = "cashDeposited"
WHERE "depositMethod" = 'BANK';

-- Back-fill: for existing CASH records, set cashHandedOver = cashDeposited
UPDATE "CashRecord"
SET "cashHandedOver" = "cashDeposited"
WHERE "depositMethod" = 'CASH';
