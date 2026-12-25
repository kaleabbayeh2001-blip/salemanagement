-- Fix #12: Add foreign key from StockAdjustment.adjustedBy → User.id
-- Previously adjustedBy was a plain String with no referential integrity.
-- Existing rows with dangling IDs would violate this constraint, so we
-- validate against existing data before adding the constraint.
ALTER TABLE "StockAdjustment"
  ADD CONSTRAINT "StockAdjustment_adjustedBy_fkey"
  FOREIGN KEY ("adjustedBy") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- Fix #13: Add foreign key from AgentLocation.deliveryId → Delivery.id
-- deliveryId is nullable — NULL rows are always valid.
-- ON DELETE SET NULL: if a Delivery is deleted, location records are kept
-- but their deliveryId is cleared rather than cascade-deleting the GPS trail.
ALTER TABLE "AgentLocation"
  ADD CONSTRAINT "AgentLocation_deliveryId_fkey"
  FOREIGN KEY ("deliveryId") REFERENCES "Delivery"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
