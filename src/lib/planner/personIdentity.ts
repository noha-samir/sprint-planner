import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";

/**
 * Mirror jiraAccountId onto User and link capacity rows (Resource) to that person.
 * Resource remains per-squad capacity; identity is the User / jiraAccountId.
 */
export const linkPersonKeys = async (input: {
  accountId: string;
  email?: string | null;
  /** When set, stamp these capacity rows (by id). */
  resourceIds?: string[];
  /** When set with squadId, stamp capacity rows by display name (case-insensitive). */
  resourceName?: string | null;
  squadId?: string | null;
}, db: Prisma.TransactionClient | typeof prisma = prisma): Promise<{ userId: string | null }> => {
  const accountId = input.accountId.trim();
  if (!accountId) return { userId: null };

  const email = input.email?.trim().toLowerCase() || null;
  let userId: string | null = null;

  if (email) {
    const updated = await db.user.updateMany({
      where: { email },
      data: { jiraAccountId: accountId },
    });
    if (updated.count > 0) {
      const user = await db.user.findUnique({
        where: { email },
        select: { id: true },
      });
      userId = user?.id ?? null;
    }
  }

  if (!userId) {
    const byAccount = await db.user.findFirst({
      where: { jiraAccountId: accountId },
      select: { id: true },
    });
    userId = byAccount?.id ?? null;
  }

  const resourceData = {
    jiraAccountId: accountId,
    ...(userId ? { userId } : {}),
  };

  if (input.resourceIds?.length) {
    await db.resource.updateMany({
      where: { id: { in: input.resourceIds } },
      data: resourceData,
    });
  }

  const squadId = input.squadId?.trim() || null;
  const resourceName = input.resourceName?.trim() || null;
  if (squadId && resourceName) {
    const rows = await db.resource.findMany({
      where: { squadId, name: { equals: resourceName, mode: "insensitive" } },
      select: { id: true },
    });
    if (rows.length > 0) {
      await db.resource.updateMany({
        where: { id: { in: rows.map((row) => row.id) } },
        data: resourceData,
      });
    }
  }

  if (userId) {
    await db.resource.updateMany({
      where: { jiraAccountId: accountId, userId: null },
      data: { userId },
    });
  }

  return { userId };
};

/**
 * Resolve person account id for a capacity display name on a squad.
 * Prefers Resource.jiraAccountId, then JiraAssigneeMap, then PersonHome/Borrow.
 */
export const resolveAccountIdForResourceName = async (
  squadId: string,
  resourceName: string,
): Promise<string | null> => {
  const name = resourceName.trim();
  if (!squadId || !name) return null;

  const resource = await prisma.resource.findFirst({
    where: { squadId, name: { equals: name, mode: "insensitive" } },
    select: { jiraAccountId: true },
  });
  if (resource?.jiraAccountId) return resource.jiraAccountId;

  const map = await prisma.jiraAssigneeMap.findFirst({
    where: { squadId, resourceName: { equals: name, mode: "insensitive" } },
    select: { jiraAccountId: true },
  });
  if (map?.jiraAccountId) return map.jiraAccountId;

  const home = await prisma.personHome.findFirst({
    where: { squadId, resourceName: { equals: name, mode: "insensitive" } },
    select: { jiraAccountId: true },
  });
  if (home?.jiraAccountId) return home.jiraAccountId;

  const borrow = await prisma.personBorrow.findFirst({
    where: { borrowingSquadId: squadId, resourceName: { equals: name, mode: "insensitive" } },
    select: { homeAccountId: true },
  });
  return borrow?.homeAccountId ?? null;
};
