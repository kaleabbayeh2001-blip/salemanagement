-- Add sequence to Outlet
ALTER TABLE "Outlet" ADD COLUMN IF NOT EXISTS "sequence" INTEGER NOT NULL DEFAULT 0;
