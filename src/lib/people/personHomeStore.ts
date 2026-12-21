import "server-only";

import type { Prisma } from "@prisma/client";
import type { prisma } from "@/lib/db/prisma";

/** The database client or an open transaction: people writes run in either. */
export type PeopleDb = Prisma.TransactionClient | typeof prisma;

/** A person's home: their tracker account, home squad (null: no home) and roster name. */
export type PersonHomeRow = { accountId: string; squadId: string | null; resourceName: string };

const homeData = (row: PersonHomeRow) => ({
  jiraAccountId: row.accountId,
  squadId: row.squadId,
  resourceName: row.resourceName,
});

/**
 * The only code that writes PersonHome rows (an ESLint rule keeps it that way). Each flow keeps
 * its own rules for when a home is created or moved; this file only does the write.
 */
export const createPersonHome = (db: PeopleDb, row: PersonHomeRow) => db.personHome.create({ data: homeData(row) });

/** Create the home, or move an existing one to `squadId` and rename it. */
export const upsertPersonHome = (db: PeopleDb, row: PersonHomeRow) =>
  db.personHome.upsert({
    where: { jiraAccountId: row.accountId },
    create: homeData(row),
    update: { squadId: row.squadId, resourceName: row.resourceName },
  });

/**
 * Set a home person's 1-1 day on their home squad (null = the default day).
 * @returns How many rows changed: 0 when the person has no home on that squad.
 */
export const setPersonHomeOneToOneDay = async (
  db: PeopleDb,
  accountId: string,
  squadId: string,
  oneToOneDay: number | null,
): Promise<number> =>
  (await db.personHome.updateMany({ where: { jiraAccountId: accountId, squadId }, data: { oneToOneDay } })).count;
