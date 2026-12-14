-- Shared story statuses (A-2). New nullable column; null means the built-in list.
-- AlterTable
ALTER TABLE "BoardSettings" ADD COLUMN     "storyStatuses" JSONB;

