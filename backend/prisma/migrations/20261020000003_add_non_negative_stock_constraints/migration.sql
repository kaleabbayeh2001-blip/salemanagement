-- Add CHECK constraints to prevent negative stock in Inventory and SalespersonStock.
-- These act as a database-level safety net: even if application code has a race
-- condition, the DB will reject any UPDATE that would push qtyBoxes below zero.
-- Both tables were verified to have no negative rows before this migration was applied.

ALTER TABLE "Inventory"
  ADD CONSTRAINT "Inventory_qtyBoxes_non_negative"
  CHECK ("qtyBoxes" >= 0);

ALTER TABLE "SalespersonStock"
  ADD CONSTRAINT "SalespersonStock_qtyBoxes_non_negative"
  CHECK ("qtyBoxes" >= 0);
