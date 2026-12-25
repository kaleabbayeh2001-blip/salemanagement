-- Migration: drop KpiTarget.effectiveUntil
-- KPI targets are now set per-day (effectiveFrom). The "active" target for a
-- given day is the latest target whose effectiveFrom <= today; a newer
-- effective date supersedes older ones. There is no end date anymore.
ALTER TABLE "KpiTarget" DROP COLUMN "effectiveUntil";
