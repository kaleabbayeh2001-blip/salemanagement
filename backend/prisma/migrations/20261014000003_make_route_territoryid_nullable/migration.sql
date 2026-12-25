-- AlterTable: make Route.territoryId nullable
ALTER TABLE "Route" ALTER COLUMN "territoryId" DROP NOT NULL;
