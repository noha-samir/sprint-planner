-- Soft delete + required Jira display name on Access users.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "jiraDisplayName" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "User_deletedAt_idx" ON "User"("deletedAt");

-- Optional custom sprint end date (null = normal length from sprintWorkingDays).
ALTER TABLE "SprintConfig" ADD COLUMN IF NOT EXISTS "sprintEndDate" TEXT;
