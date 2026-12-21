-- Each home person's 1-1 day: the working day of the sprint (1 = first) their 1-1 falls on, set by the squad's EM or a
-- super admin on the Capacity page. Null = the default, the last working day of the sprint's first week.
ALTER TABLE "PersonHome" ADD COLUMN IF NOT EXISTS "oneToOneDay" INTEGER;
