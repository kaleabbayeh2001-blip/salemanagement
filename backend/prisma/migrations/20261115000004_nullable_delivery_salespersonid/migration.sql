-- Make Delivery.salespersonId nullable so orders can be created unassigned
-- and assigned later by a manager or admin.

ALTER TABLE "Delivery" ALTER COLUMN "salespersonId" DROP NOT NULL;
