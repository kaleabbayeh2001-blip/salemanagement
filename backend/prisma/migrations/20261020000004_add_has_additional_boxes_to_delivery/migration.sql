-- Add hasAdditionalBoxes flag to Delivery
-- Set to true when SP delivers more boxes than originally ordered (additionalBoxes > 0).
-- Allows reporting to distinguish clean deliveries from over-deliveries.
-- Nullable existing rows default to false safely.

ALTER TABLE "Delivery" ADD COLUMN IF NOT EXISTS "hasAdditionalBoxes" BOOLEAN NOT NULL DEFAULT false;
