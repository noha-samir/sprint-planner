-- J-1: shared Jira hours fields that status changes need ({ fieldIds, neededFor }); edited by the super admin.
ALTER TABLE "BoardSettings" ADD COLUMN IF NOT EXISTS "jiraHoursRules" JSONB;
