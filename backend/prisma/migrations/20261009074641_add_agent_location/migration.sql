-- CreateTable
CREATE TABLE "AgentLocation" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "deliveryId" TEXT,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "accuracy" DOUBLE PRECISION,
    "heading" DOUBLE PRECISION,
    "speed" DOUBLE PRECISION,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentLocation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AgentLocation_userId_idx" ON "AgentLocation"("userId");

-- CreateIndex
CREATE INDEX "AgentLocation_deliveryId_idx" ON "AgentLocation"("deliveryId");

-- CreateIndex
CREATE INDEX "AgentLocation_recordedAt_idx" ON "AgentLocation"("recordedAt");

-- AddForeignKey
ALTER TABLE "AgentLocation" ADD CONSTRAINT "AgentLocation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
