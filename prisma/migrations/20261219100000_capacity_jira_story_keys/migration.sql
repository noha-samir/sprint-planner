-- Stories whose hours Jira counted on the last read ({ "development": [keys], "testing": [keys] }), so the Capacity
-- page can count planner estimates only for stories Jira does not cover. Null for reads saved before this column.
ALTER TABLE "CapacityJiraHours" ADD COLUMN IF NOT EXISTS "storyKeys" JSONB;
