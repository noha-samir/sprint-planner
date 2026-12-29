-- Updates log (each story's last touch point; soft delete) and the EM's answer to "Make story Blocked?" when a
-- sub-task is blocked. New tables only; no existing data is changed.
CREATE TABLE IF NOT EXISTS "StoryUpdate" (
    "id" TEXT NOT NULL,
    "squadId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "authorEmail" TEXT NOT NULL,
    "authorName" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" TEXT,

    CONSTRAINT "StoryUpdate_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "StoryUpdate_squadId_taskId_createdAt_idx" ON "StoryUpdate"("squadId", "taskId", "createdAt");

CREATE TABLE IF NOT EXISTS "StoryBlockedAck" (
    "squadId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "subtaskKeys" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "ackBy" TEXT NOT NULL,
    "ackAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StoryBlockedAck_pkey" PRIMARY KEY ("squadId", "taskId")
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StoryUpdate_squadId_fkey') THEN
    ALTER TABLE "StoryUpdate" ADD CONSTRAINT "StoryUpdate_squadId_fkey" FOREIGN KEY ("squadId") REFERENCES "Squad"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StoryBlockedAck_squadId_fkey') THEN
    ALTER TABLE "StoryBlockedAck" ADD CONSTRAINT "StoryBlockedAck_squadId_fkey" FOREIGN KEY ("squadId") REFERENCES "Squad"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
