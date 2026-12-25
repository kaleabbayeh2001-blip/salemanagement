-- Migration: Enhance DeliveryItem with full quantity tracking fields
-- Date: 2026-10-13

-- Add originalBoxes: snapshot of the ordered quantity at delivery time
ALTER TABLE "DeliveryItem" ADD COLUMN "originalBoxes"   INTEGER NOT NULL DEFAULT 0;

-- Add adjustedBoxes: how many boxes were reduced (partial order — customer wants less)
ALTER TABLE "DeliveryItem" ADD COLUMN "adjustedBoxes"   INTEGER NOT NULL DEFAULT 0;

-- Add additionalBoxes: extra boxes added at the door (customer wants more)
ALTER TABLE "DeliveryItem" ADD COLUMN "additionalBoxes" INTEGER NOT NULL DEFAULT 0;

-- Add adjustmentReason: mandatory text when adjustedBoxes > 0
ALTER TABLE "DeliveryItem" ADD COLUMN "adjustmentReason" TEXT;

-- Backfill: for all existing DeliveryItem rows set originalBoxes = deliveredBoxes
-- (historic data had no reduction or addition)
UPDATE "DeliveryItem" SET "originalBoxes" = "deliveredBoxes";
