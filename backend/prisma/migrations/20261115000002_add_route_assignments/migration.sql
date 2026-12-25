-- CreateEnum
CREATE TYPE "AssignmentRole" AS ENUM ('SALESPERSON', 'ORDER_BOOKER');

-- CreateEnum
CREATE TYPE "ScheduleType" AS ENUM ('WEEKLY_RECURRING', 'ONE_TIME');

-- CreateTable (final schema — no intermediate weekStartDate/weekEndDate columns)
CREATE TABLE "RouteAssignment" (
    "id"           TEXT NOT NULL,
    "routeId"      TEXT NOT NULL,
    "userId"       TEXT NOT NULL,
    "role"         "AssignmentRole" NOT NULL,
    "scheduleType" "ScheduleType"   NOT NULL DEFAULT 'WEEKLY_RECURRING',
    "daysOfWeek"   TEXT[]           NOT NULL DEFAULT '{}',
    "date"         TIMESTAMP(3),
    "isActive"     BOOLEAN          NOT NULL DEFAULT true,
    "createdAt"    TIMESTAMP(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"    TIMESTAMP(3)     NOT NULL,

    CONSTRAINT "RouteAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RouteAssignment_routeId_idx" ON "RouteAssignment"("routeId");
CREATE INDEX "RouteAssignment_userId_idx"  ON "RouteAssignment"("userId");

-- AddForeignKey
ALTER TABLE "RouteAssignment" ADD CONSTRAINT "RouteAssignment_routeId_fkey"
    FOREIGN KEY ("routeId") REFERENCES "Route"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "RouteAssignment" ADD CONSTRAINT "RouteAssignment_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- DropColumns: remove old single-FK columns from Route
ALTER TABLE "Route" DROP COLUMN "salespersonId";
ALTER TABLE "Route" DROP COLUMN "orderBookerId";
