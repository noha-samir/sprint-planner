-- Weekend days and production release times (A-2). Additive: existing rows get today's values (Friday-Saturday, 16:00, 10:00).
-- AlterTable
ALTER TABLE "SprintSettings" ADD COLUMN     "nextDayReleaseHour" INTEGER NOT NULL DEFAULT 10,
ADD COLUMN     "releaseCutoffHour" INTEGER NOT NULL DEFAULT 16,
ADD COLUMN     "weekendDays" INTEGER[] DEFAULT ARRAY[5, 6]::INTEGER[];

-- AlterTable
ALTER TABLE "SprintConfig" ADD COLUMN     "nextDayReleaseHour" INTEGER NOT NULL DEFAULT 10,
ADD COLUMN     "releaseCutoffHour" INTEGER NOT NULL DEFAULT 16,
ADD COLUMN     "weekendDays" INTEGER[] DEFAULT ARRAY[5, 6]::INTEGER[];

