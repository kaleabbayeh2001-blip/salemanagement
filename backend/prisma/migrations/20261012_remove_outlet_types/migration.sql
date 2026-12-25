-- Remove unwanted outlet types and migrate existing data

-- First, update any existing outlets with removed types to RETAIL (default)
UPDATE "Outlet" SET "outletType" = 'RETAIL' 
WHERE "outletType" IN ('KIOSK', 'RESTAURANT', 'CAFE', 'OTHER');

-- Create new enum without removed types
CREATE TYPE "OutletType_new" AS ENUM ('SUPERMARKET', 'MINIMARKET', 'WHOLESALE', 'RETAIL');

-- Alter the column to use the new enum
ALTER TABLE "Outlet" ALTER COLUMN "outletType" DROP DEFAULT;
ALTER TABLE "Outlet" ALTER COLUMN "outletType" TYPE "OutletType_new" USING ("outletType"::text::"OutletType_new");
ALTER TABLE "Outlet" ALTER COLUMN "outletType" SET DEFAULT 'RETAIL';

-- Drop the old enum
DROP TYPE "OutletType";

-- Rename the new enum to the original name
ALTER TYPE "OutletType_new" RENAME TO "OutletType";
