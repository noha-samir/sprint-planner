import { PublicError } from "@/lib/http/publicError";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { sanitizeSquadKey } from "@/lib/authz/permissions";
import { linkPersonKeys } from "@/lib/planner/personIdentity";
import { bumpBoardVersion } from "@/lib/planner/boardVersion";
import { squadSprintCapacityHours } from "@/lib/planner/sprintSettingsStore";
import type { ResourceType } from "@/lib/scheduler/types";

/** The Prisma client or an open transaction, so callers can run these steps inside their own transaction. */
export type PeopleDb = Prisma.TransactionClient | typeof prisma;

export class SetPersonHomeError extends PublicError {
  constructor(message: string, status = 400) {
    super(message, status);
    this.name = "SetPersonHomeError";
  }
}

export type SetPersonHomeMode = "assign" | "move" | "clear";

export type SetPersonHomeInput = {
  accountId: string;
  /** Access email when known; otherwise resolved via JiraAccount. */
  email?: string | null;
  /** Home squad, or null to clear / borrow-only. */
  squadId: string | null;
  resourceName: string;
  mode: SetPersonHomeMode;
  /** Roster resource type when ensuring the home row. */
  resourceType?: ResourceType;
  /** When false, only PersonHome + User are updated (roster already has the row). */
  ensureResource?: boolean;
};

export type SetPersonHomeResult = {
  homeSquadId: string | null;
  resource: {
    name: string;
    type: ResourceType;
    ownershipMode: "fullyMine";
    ourSquadHours: number;
    capacityHours: number;
    /** Same person key as PersonHome / User.jiraAccountId. */
    jiraAccountId: string;
  } | null;
};

/**
 * Resolve Access email for a Jira account.
 * @param accountId - Jira account id.
 * @param emailHint - Optional email when the caller already knows it.
 */
export const resolveAccessEmailForAccount = async (
  accountId: string,
  emailHint?: string | null,
  db: PeopleDb = prisma,
): Promise<string | null> => {
  const hint = (emailHint ?? "").trim().toLowerCase();
  if (hint.includes("@")) return hint;
  const linked = await db.jiraAccount.findFirst({
    where: { accountId: accountId.trim() },
    select: { email: true },
  });
  const email = linked?.email?.trim().toLowerCase() ?? "";
  return email.includes("@") ? email : null;
};

/**
 * Sync User.squadId / noHome from PersonHome for one Jira account.
 * PersonHome is the source of truth; Access mirrors it.
 * @param accountId - Jira account id.
 * @param emailHint - Optional Access email.
 * @returns The mirrored home squad id (null when borrow-only or missing home).
 */
export const mirrorAccessUserHome = async (
  accountId: string,
  emailHint?: string | null,
  db: PeopleDb = prisma,
): Promise<string | null> => {
  const account = accountId.trim();
  if (!account) return null;
  const home = await db.personHome.findUnique({
    where: { jiraAccountId: account },
    select: { squadId: true },
  });
  const email = await resolveAccessEmailForAccount(account, emailHint, db);
  const squadId = home?.squadId ?? null;
  const noHome = Boolean(home && !home.squadId);
  if (email) {
    await db.user.updateMany({
      where: { email },
      data: { squadId, noHome, jiraAccountId: account },
    });
  } else {
    await db.user.updateMany({
      where: { jiraAccountId: account },
      data: { squadId, noHome },
    });
  }
  return squadId;
};

/**
 * Sync many Access users from PersonHome in one pass (registry realign / backfill).
 * Squad EM / PM leads without PersonHome keep their sit squad (or get the lead squad).
 * @param emails - Access emails to realign; empty means all linked users.
 * @returns Count of users updated.
 */
export const realignAccessUsersFromPersonHomes = async (emails?: string[]): Promise<number> => {
  const filterEmails = (emails ?? []).map((e) => e.trim().toLowerCase()).filter(Boolean);
  const [links, squads] = await Promise.all([
    prisma.jiraAccount.findMany({
      where: filterEmails.length > 0 ? { email: { in: filterEmails } } : undefined,
      select: { email: true, accountId: true },
    }),
    prisma.squad.findMany({
      select: { id: true, emEmail: true, pmEmails: true },
    }),
  ]);
  if (links.length === 0) return 0;

  const leadSquadByEmail = new Map<string, string>();
  for (const squad of squads) {
    const em = squad.emEmail.trim().toLowerCase();
    if (em.includes("@") && !leadSquadByEmail.has(em)) {
      leadSquadByEmail.set(em, squad.id);
    }
    for (const raw of squad.pmEmails ?? []) {
      const pm = raw.trim().toLowerCase();
      if (pm.includes("@") && !leadSquadByEmail.has(pm)) {
        leadSquadByEmail.set(pm, squad.id);
      }
    }
  }

  const homes = await prisma.personHome.findMany({
    where: { jiraAccountId: { in: links.map((row) => row.accountId) } },
    select: { jiraAccountId: true, squadId: true },
  });
  const homeByAccount = new Map(homes.map((row) => [row.jiraAccountId, row.squadId]));
  const users = await prisma.user.findMany({
    where: { email: { in: links.map((row) => row.email.trim().toLowerCase()) } },
    select: { email: true, squadId: true },
  });
  const userSquadByEmail = new Map(users.map((row) => [row.email.trim().toLowerCase(), row.squadId]));

  let updated = 0;
  for (const link of links) {
    const email = link.email.trim().toLowerCase();
    const hasHome = homeByAccount.has(link.accountId);
    let squadId = hasHome ? (homeByAccount.get(link.accountId) ?? null) : null;
    let noHome = hasHome && squadId == null;

    if (!hasHome) {
      const leadSquad = leadSquadByEmail.get(email) ?? null;
      const current = userSquadByEmail.get(email) ?? null;
      // Keep existing sit squad, or fall back to the squad they lead.
      squadId = current ?? leadSquad;
      noHome = false;
    }

    const result = await prisma.user.updateMany({
      where: { email },
      data: { squadId, noHome },
    });
    updated += result.count;
  }
  return updated;
};

const ensureHomeResource = async (
  squadId: string,
  accountId: string,
  resourceName: string,
  resourceType: ResourceType,
  email: string | null | undefined,
  hours: number,
  db: PeopleDb,
): Promise<SetPersonHomeResult["resource"]> => {
  const byAccount = await db.resource.findFirst({
    where: { squadId, jiraAccountId: accountId },
    select: { id: true, name: true },
  });
  const existingOnTarget =
    byAccount ??
    (await db.resource.findFirst({
      where: { squadId, name: { equals: resourceName, mode: "insensitive" } },
      select: { id: true, name: true },
    }));
  if (existingOnTarget) {
    await db.resource.update({
      where: { id: existingOnTarget.id },
      data: {
        name: resourceName,
        type: resourceType,
        ownershipMode: "fullyMine",
        ourSquadHours: hours,
        capacityHours: hours,
        jiraAccountId: accountId,
      },
    });
  } else {
    await db.resource.create({
      data: {
        squadId,
        name: resourceName,
        type: resourceType,
        ownershipMode: "fullyMine",
        ourSquadHours: hours,
        capacityHours: hours,
        nickname: null,
        jiraAccountId: accountId,
      },
    });
  }
  await db.jiraAssigneeMap.upsert({
    where: { squadId_resourceName: { squadId, resourceName } },
    create: { squadId, resourceName, jiraAccountId: accountId },
    update: { jiraAccountId: accountId },
  });
  await linkPersonKeys({ accountId, email, squadId, resourceName }, db);
  return {
    name: resourceName,
    type: resourceType,
    ownershipMode: "fullyMine",
    ourSquadHours: hours,
    capacityHours: hours,
    jiraAccountId: accountId,
  };
};

/**
 * Atomically set PersonHome and mirror Access User.squadId / noHome.
 * On move, the previous home squad becomes a borrow and its resource is marked shared.
 * @param input - Account, optional email, target squad (null to clear), and mode.
 */
export const setPersonHomeSquad = async (input: SetPersonHomeInput): Promise<SetPersonHomeResult> => {
  const accountId = input.accountId.trim();
  const resourceName = input.resourceName.trim();
  if (!accountId || !resourceName) {
    throw new SetPersonHomeError("Missing account or resource name.", 400);
  }

  const email = await resolveAccessEmailForAccount(accountId, input.email);
  const ensureResource = input.ensureResource !== false;
  const resourceType = input.resourceType ?? "BE";

  if (input.mode === "clear" || !input.squadId) {
    await prisma.personHome.upsert({
      where: { jiraAccountId: accountId },
      create: { jiraAccountId: accountId, squadId: null, resourceName },
      update: { squadId: null, resourceName },
    });
    if (email) {
      await prisma.user.updateMany({
        where: { email },
        data: { squadId: null, noHome: true },
      });
    }
    return { homeSquadId: null, resource: null };
  }

  const squadId = sanitizeSquadKey(input.squadId);
  if (!squadId) throw new SetPersonHomeError("Choose a home squad.", 400);

  const existing = await prisma.personHome.findUnique({ where: { jiraAccountId: accountId } });
  const fromSquad = existing?.squadId ?? null;
  const oldName = existing?.resourceName ?? resourceName;
  const isMove = Boolean(fromSquad && fromSquad !== squadId);

  if (isMove && input.mode === "assign") {
    throw new SetPersonHomeError(
      `"${resourceName}" already has home squad ${fromSquad}. Use move to change home.`,
      409,
    );
  }

  // Read outside the transaction (it only reads settings), then make every change together or not at all.
  const hours = ensureResource ? await squadSprintCapacityHours(squadId) : 0;
  const resource = await prisma.$transaction(async (tx) => {
    await tx.personBorrow.deleteMany({
      where: { homeAccountId: accountId, borrowingSquadId: squadId },
    });

    if (isMove && fromSquad) {
      await tx.personBorrow.upsert({
        where: {
          homeAccountId_borrowingSquadId: {
            homeAccountId: accountId,
            borrowingSquadId: fromSquad,
          },
        },
        create: {
          homeAccountId: accountId,
          borrowingSquadId: fromSquad,
          resourceName,
        },
        update: { resourceName },
      });
      if (oldName !== resourceName) {
        await tx.resource.updateMany({
          where: { squadId: fromSquad, name: oldName },
          data: { name: resourceName, ownershipMode: "shared", ourSquadHours: 0, capacityHours: 0 },
        });
        await tx.jiraAssigneeMap.updateMany({
          where: { squadId: fromSquad, resourceName: oldName },
          data: { resourceName },
        });
      } else {
        await tx.resource.updateMany({
          where: { squadId: fromSquad, name: resourceName },
          data: { ownershipMode: "shared", ourSquadHours: 0, capacityHours: 0 },
        });
      }
    } else if (existing && fromSquad === squadId && oldName !== resourceName) {
      await tx.resource.updateMany({
        where: { squadId, name: oldName },
        data: { name: resourceName },
      });
      await tx.jiraAssigneeMap.updateMany({
        where: { squadId, resourceName: oldName },
        data: { resourceName },
      });
    }

    await tx.personHome.upsert({
      where: { jiraAccountId: accountId },
      create: { jiraAccountId: accountId, squadId, resourceName },
      update: { squadId, resourceName },
    });

    let resource: SetPersonHomeResult["resource"] = null;
    if (ensureResource) {
      resource = await ensureHomeResource(squadId, accountId, resourceName, resourceType, email, hours, tx);
    }

    if (email) {
      await tx.user.updateMany({
        where: { email },
        data: { squadId, noHome: false },
      });
    }
    return resource;
  });

  // Resource rows changed outside a board save: stale tabs must reload instead of overwriting.
  if (isMove && fromSquad) await bumpBoardVersion(fromSquad);
  if (ensureResource || (existing && fromSquad === squadId && oldName !== resourceName)) {
    await bumpBoardVersion(squadId);
  }

  return { homeSquadId: squadId, resource };
};
