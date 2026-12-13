-- Development hours inside each working day, shared by every squad (was fixed at 6 in code).
ALTER TABLE "SprintSettings" ADD COLUMN "devHoursPerDay" INTEGER NOT NULL DEFAULT 6;
