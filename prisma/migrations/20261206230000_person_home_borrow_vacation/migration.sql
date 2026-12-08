-- One home squad per Jira account, borrows onto other squads, and full-day vacations.
CREATE TABLE "PersonHome" (
    "jiraAccountId" TEXT NOT NULL,
    "squadId" TEXT NOT NULL,
    "resourceName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PersonHome_pkey" PRIMARY KEY ("jiraAccountId")
);

CREATE TABLE "PersonBorrow" (
    "id" TEXT NOT NULL,
    "homeAccountId" TEXT NOT NULL,
    "borrowingSquadId" TEXT NOT NULL,
    "resourceName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PersonBorrow_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PersonVacation" (
    "id" TEXT NOT NULL,
    "jiraAccountId" TEXT NOT NULL,
    "startDate" TEXT NOT NULL,
    "endDate" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PersonVacation_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PersonHome_squadId_idx" ON "PersonHome"("squadId");
CREATE INDEX "PersonBorrow_borrowingSquadId_idx" ON "PersonBorrow"("borrowingSquadId");
CREATE UNIQUE INDEX "PersonBorrow_homeAccountId_borrowingSquadId_key" ON "PersonBorrow"("homeAccountId", "borrowingSquadId");
CREATE INDEX "PersonVacation_jiraAccountId_idx" ON "PersonVacation"("jiraAccountId");

ALTER TABLE "PersonHome" ADD CONSTRAINT "PersonHome_squadId_fkey" FOREIGN KEY ("squadId") REFERENCES "Squad"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PersonBorrow" ADD CONSTRAINT "PersonBorrow_homeAccountId_fkey" FOREIGN KEY ("homeAccountId") REFERENCES "PersonHome"("jiraAccountId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PersonBorrow" ADD CONSTRAINT "PersonBorrow_borrowingSquadId_fkey" FOREIGN KEY ("borrowingSquadId") REFERENCES "Squad"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PersonVacation" ADD CONSTRAINT "PersonVacation_jiraAccountId_fkey" FOREIGN KEY ("jiraAccountId") REFERENCES "PersonHome"("jiraAccountId") ON DELETE CASCADE ON UPDATE CASCADE;
