-- Migration: Add per-person KPI targets
-- The original unique was created as an INDEX (not a named constraint) by Prisma,
-- so we drop it with DROP INDEX, not DROP CONSTRAINT.

-- 1. Add nullable userId column
ALTER TABLE "KpiTarget" ADD COLUMN "userId" TEXT;

-- 2. Add foreign key to User
ALTER TABLE "KpiTarget" ADD CONSTRAINT "KpiTarget_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 3. Drop old unique index (was created as CREATE UNIQUE INDEX by Prisma, not a named constraint)
DROP INDEX "KpiTarget_userRole_effectiveFrom_key";

-- 4. New unique index for personal targets: one per person per effectiveFrom date
CREATE UNIQUE INDEX "KpiTarget_userId_effectiveFrom_key"
  ON "KpiTarget"("userId", "effectiveFrom")
  WHERE "userId" IS NOT NULL;

-- 5. New unique index for role defaults: one per role per effectiveFrom date (when no user set)
CREATE UNIQUE INDEX "KpiTarget_role_effectiveFrom_default_key"
  ON "KpiTarget"("userRole", "effectiveFrom")
  WHERE "userId" IS NULL;

-- 6. Index for fast per-person lookups
CREATE INDEX "KpiTarget_userId_idx" ON "KpiTarget"("userId");
