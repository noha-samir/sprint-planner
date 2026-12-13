-- Each of these is a leading prefix of a unique index on the same table, which Postgres already uses
-- for the same lookups. Dropping them makes writes cheaper; no data changes.
DROP INDEX IF EXISTS "Task_squadId_idx";
DROP INDEX IF EXISTS "TaskTag_taskId_idx";
DROP INDEX IF EXISTS "TaskAssignee_taskId_role_idx";
DROP INDEX IF EXISTS "SquadHoliday_squadId_idx";
DROP INDEX IF EXISTS "TaskEstimatedBaseline_squadId_idx";
