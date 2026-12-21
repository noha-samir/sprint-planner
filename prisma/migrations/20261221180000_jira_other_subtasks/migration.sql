-- Jira sub-tasks without an [FE]/[BE]/[Android]/[IOS] tag, listed under the story (never counted or pushed).
ALTER TABLE "TaskJiraLink" ADD COLUMN IF NOT EXISTS "otherSubtasks" JSONB;
