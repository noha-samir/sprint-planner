-- Person key on Access User (stable identity shared with capacity / home / Jira).
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "jiraAccountId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "User_jiraAccountId_key" ON "User"("jiraAccountId");

-- Capacity row is membership of a person, not a second identity.
ALTER TABLE "Resource" ADD COLUMN IF NOT EXISTS "jiraAccountId" TEXT;
ALTER TABLE "Resource" ADD COLUMN IF NOT EXISTS "userId" TEXT;
CREATE INDEX IF NOT EXISTS "Resource_jiraAccountId_idx" ON "Resource"("jiraAccountId");
CREATE INDEX IF NOT EXISTS "Resource_userId_idx" ON "Resource"("userId");
CREATE INDEX IF NOT EXISTS "Resource_squadId_jiraAccountId_idx" ON "Resource"("squadId", "jiraAccountId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Resource_userId_fkey'
  ) THEN
    ALTER TABLE "Resource"
      ADD CONSTRAINT "Resource_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- Backfill User.jiraAccountId from JiraAccount by email.
UPDATE "User" AS u
SET "jiraAccountId" = j."accountId"
FROM "JiraAccount" AS j
WHERE lower(j.email) = lower(u.email)
  AND u."jiraAccountId" IS NULL
  AND j."accountId" IS NOT NULL
  AND j."accountId" <> ''
  AND NOT EXISTS (
    SELECT 1 FROM "User" AS other
    WHERE other."jiraAccountId" = j."accountId"
      AND other.email <> u.email
  );

-- Backfill Resource.jiraAccountId from JiraAssigneeMap by squad + name.
UPDATE "Resource" AS r
SET "jiraAccountId" = m."jiraAccountId"
FROM "JiraAssigneeMap" AS m
WHERE m."squadId" = r."squadId"
  AND lower(m."resourceName") = lower(r.name)
  AND r."jiraAccountId" IS NULL
  AND m."jiraAccountId" IS NOT NULL
  AND m."jiraAccountId" <> '';

-- Backfill Resource.jiraAccountId from PersonHome when map missed.
UPDATE "Resource" AS r
SET "jiraAccountId" = h."jiraAccountId"
FROM "PersonHome" AS h
WHERE h."squadId" = r."squadId"
  AND lower(h."resourceName") = lower(r.name)
  AND r."jiraAccountId" IS NULL;

-- Backfill Resource.jiraAccountId from PersonBorrow when map missed.
UPDATE "Resource" AS r
SET "jiraAccountId" = b."homeAccountId"
FROM "PersonBorrow" AS b
WHERE b."borrowingSquadId" = r."squadId"
  AND lower(b."resourceName") = lower(r.name)
  AND r."jiraAccountId" IS NULL;

-- Link Resource.userId from User.jiraAccountId.
UPDATE "Resource" AS r
SET "userId" = u.id
FROM "User" AS u
WHERE u."jiraAccountId" IS NOT NULL
  AND u."jiraAccountId" = r."jiraAccountId"
  AND r."userId" IS NULL;
