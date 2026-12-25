-- Add outlet verification fields
ALTER TABLE "Outlet" ADD COLUMN IF NOT EXISTS "isVerified" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Outlet" ADD COLUMN IF NOT EXISTS "verifiedAt" TIMESTAMP(3);
