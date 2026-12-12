-- Sprint settings shared by every squad (one row). Each squad keeps its own copy in
-- "SprintConfig" until its next sprint starts, so existing boards do not change here.
CREATE TABLE "SprintSettings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "hoursPerDay" INTEGER NOT NULL DEFAULT 8,
    "workdayStartHour" INTEGER NOT NULL DEFAULT 10,
    "sprintWorkingDays" INTEGER NOT NULL DEFAULT 10,
    "defaultReleaseStrategy" "ReleaseStrategy" NOT NULL DEFAULT 'earliestStoriesFirst',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SprintSettings_pkey" PRIMARY KEY ("id")
);

-- Public holidays for every squad (yyyy-MM-dd).
CREATE TABLE "PublicHoliday" (
    "date" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PublicHoliday_pkey" PRIMARY KEY ("date")
);

-- The shared row: 8 hours a day (6 development + 2 breaks and meetings), 10:00 start, 10-day sprint.
INSERT INTO "SprintSettings" ("id", "updatedAt") VALUES (1, CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

-- Holidays already entered on any squad join the shared calendar.
INSERT INTO "PublicHoliday" ("date")
SELECT DISTINCT "date" FROM "SquadHoliday"
ON CONFLICT ("date") DO NOTHING;
