-- Migration: Make StockAdjustment.warehouseId nullable
-- Date: 2026-10-14
--
-- SP direct sales deduct from SalespersonStock (van stock), not from warehouse Inventory.
-- For those adjustments, there is no warehouseId to reference, so the column must be nullable.
-- Existing rows all have a warehouseId — this change does not affect them.

ALTER TABLE "StockAdjustment" ALTER COLUMN "warehouseId" DROP NOT NULL;
