-- J-2: each squad's Jira field ids for the actual hours (Development Actual, Testing Actual, Review Time in Hours),
-- set under Squad → Jira fields next to the estimate fields. New nullable columns only; no data is changed.
ALTER TABLE "SquadJiraConfig" ADD COLUMN IF NOT EXISTS "developmentActualFieldId" TEXT;
ALTER TABLE "SquadJiraConfig" ADD COLUMN IF NOT EXISTS "testingActualFieldId" TEXT;
ALTER TABLE "SquadJiraConfig" ADD COLUMN IF NOT EXISTS "reviewTimeFieldId" TEXT;
