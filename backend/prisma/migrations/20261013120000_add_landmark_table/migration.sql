-- CreateTable: Landmark
-- Stores named landmarks (e.g. Kality, Bole) with a per-landmark atomic sequence counter
-- used to generate unique outlet codes like KA-0001, BO-0002.

CREATE TABLE "Landmark" (
    "id"        TEXT NOT NULL,
    "name"      TEXT NOT NULL,
    "code"      TEXT NOT NULL,
    "nextSeq"   INTEGER NOT NULL DEFAULT 1,
    "isActive"  BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Landmark_pkey" PRIMARY KEY ("id")
);

-- UniqueIndex
CREATE UNIQUE INDEX "Landmark_name_key" ON "Landmark"("name");
CREATE UNIQUE INDEX "Landmark_code_key" ON "Landmark"("code");

-- Index for name lookups
CREATE INDEX "Landmark_name_idx" ON "Landmark"("name");

-- Seed default landmarks
INSERT INTO "Landmark" ("id", "name", "code", "nextSeq", "isActive", "createdAt") VALUES
    (gen_random_uuid(), 'Kality',    'KA', 1, true, NOW()),
    (gen_random_uuid(), 'Bole',      'BO', 1, true, NOW()),
    (gen_random_uuid(), 'Mekanisa',  'ME', 1, true, NOW()),
    (gen_random_uuid(), 'Sarbet',    'SA', 1, true, NOW()),
    (gen_random_uuid(), 'Akaki',     'AK', 1, true, NOW()),
    (gen_random_uuid(), 'Merkato',   'MK', 1, true, NOW()),
    (gen_random_uuid(), 'Piassa',    'PI', 1, true, NOW()),
    (gen_random_uuid(), 'Kazanchis', 'KZ', 1, true, NOW()),
    (gen_random_uuid(), 'Gerji',     'GE', 1, true, NOW()),
    (gen_random_uuid(), 'Ayat',      'AY', 1, true, NOW());
