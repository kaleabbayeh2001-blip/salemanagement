-- CreateTable
CREATE TABLE "KpiTarget" (
    "id" TEXT NOT NULL,
    "userRole" "UserRole" NOT NULL,
    "visitTarget" INTEGER NOT NULL DEFAULT 0,
    "productiveTarget" INTEGER NOT NULL DEFAULT 0,
    "avgOrderTarget" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effectiveUntil" TIMESTAMP(3),
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KpiTarget_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "KpiTarget_userRole_idx" ON "KpiTarget"("userRole");

-- CreateIndex
CREATE INDEX "KpiTarget_effectiveFrom_idx" ON "KpiTarget"("effectiveFrom");

-- CreateIndex
CREATE UNIQUE INDEX "KpiTarget_userRole_effectiveFrom_key" ON "KpiTarget"("userRole", "effectiveFrom");

-- AddForeignKey
ALTER TABLE "KpiTarget" ADD CONSTRAINT "KpiTarget_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
