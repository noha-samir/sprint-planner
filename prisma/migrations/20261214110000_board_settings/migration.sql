-- Shared board settings (A-2): mobile apps a story can target. New table only; null columns mean the defaults in code.
-- CreateTable
CREATE TABLE "BoardSettings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "mobileApps" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BoardSettings_pkey" PRIMARY KEY ("id")
);

