-- Capacity page: cache of each squad's open-sprint Jira hours (read on demand). New table only.
-- CreateTable
CREATE TABLE "CapacityJiraHours" (
    "squadId" TEXT NOT NULL,
    "hoursByAccount" JSONB NOT NULL,
    "unassignedHours" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "subtaskCount" INTEGER NOT NULL DEFAULT 0,
    "truncated" BOOLEAN NOT NULL DEFAULT false,
    "fetchedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CapacityJiraHours_pkey" PRIMARY KEY ("squadId")
);

-- AddForeignKey
ALTER TABLE "CapacityJiraHours" ADD CONSTRAINT "CapacityJiraHours_squadId_fkey" FOREIGN KEY ("squadId") REFERENCES "Squad"("id") ON DELETE CASCADE ON UPDATE CASCADE;
