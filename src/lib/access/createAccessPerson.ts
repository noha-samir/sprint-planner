import { PublicError } from "@/lib/http/publicError";
import { upsertJiraAccount } from "@/lib/authz/jiraAccountsStore";
import { requireJiraApiCredentials } from "@/lib/authz/sessionJiraCredentials";
import { sanitizeSquadKey } from "@/lib/authz/permissions";
import { prisma } from "@/lib/db/prisma";
import { createMappedResource } from "@/lib/integrations/jira/createMappedResource";
import { searchJiraUsers, type JiraUserRef } from "@/lib/integrations/jira/userSearch";
import { totalWorkingHoursForSprint } from "@/lib/scheduler/calendar";
import type { Config } from "@/lib/scheduler/types";
import { setPersonHomeSquad } from "@/lib/planner/setPersonHomeSquad";
import {
  personTitleOrNull,
  resourceTypeFromPersonTitle,
  titleHasNoHomeSquad,
  type PersonTitle,
} from "./personTitle";
import { invalidateAccessRegistryCache } from "./registry";

export class AccessPersonError extends PublicError {
  candidates?: JiraUserRef[];

  constructor(message: string, status: number, candidates?: JiraUserRef[]) {
    super(message, status);
    this.name = "AccessPersonError";
    this.candidates = candidates;
  }
}

export type CreateAccessPersonInput = {
  email: string;
  /** When editing, the email currently stored in Access (allows renaming). */
  previousEmail?: string | null;
  jiraDisplayName: string;
  title: PersonTitle;
  /** Home squad for everyone except SEM / borrow-only. */
  homeSquadId?: string | null;
  /** Follow-up squads for SEM (and optional extras). */
  followSquadIds?: string[];
  /** Borrow-only: no home squad (any title). */
  noHome?: boolean;
  /** Super admin checkbox — stored as role super_admin; otherwise em for managers, editor for others. */
  superAdmin?: boolean;
  plannerAccess?: boolean;
  /** When multiple Jira matches, the chosen account id. */
  accountId?: string | null;
  /** Squad used to look up Jira credentials (open squad or home). */
  credentialSquadId: string;
};

/**
 * Move Access + Jira account rows from one email to another when the admin edits email.
 */
const renameAccessEmail = async (fromEmail: string, toEmail: string) => {
  if (fromEmail === toEmail) return;
  const taken = await prisma.user.findUnique({ where: { email: toEmail }, select: { email: true } });
  if (taken) {
    throw new AccessPersonError(`"${toEmail}" is already used by another Access person.`, 409);
  }
  await prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { email: fromEmail } });
    if (!user) throw new AccessPersonError("That person is not in Access.", 404);
    // Leftover Jira link after a permanent Access delete — no User owns toEmail.
    await tx.jiraAccount.deleteMany({ where: { email: toEmail } });
    await tx.user.create({
      data: {
        email: toEmail,
        role: user.role,
        squadId: user.squadId,
        jiraAccountId: user.jiraAccountId,
        title: user.title,
        jiraDisplayName: user.jiraDisplayName,
        plannerAccess: user.plannerAccess,
        deletedAt: user.deletedAt,
        noHome: user.noHome,
        jiraSyncedAt: user.jiraSyncedAt,
        jiraSyncError: user.jiraSyncError,
      },
    });
    await tx.squadAccount.updateMany({ where: { email: fromEmail }, data: { email: toEmail } });
    const jira = await tx.jiraAccount.findUnique({ where: { email: fromEmail } });
    if (jira) {
      await tx.jiraAccount.create({
        data: {
          email: toEmail,
          accountId: jira.accountId,
          apiTokenEnc: jira.apiTokenEnc,
        },
      });
      await tx.jiraAccount.delete({ where: { email: fromEmail } });
    }
    await tx.user.delete({ where: { email: fromEmail } });
  });
};

const defaultRole = (title: PersonTitle, superAdmin: boolean) => {
  if (superAdmin) return "super_admin" as const;
  if (title === "Engineering Manager" || title === "Senior Engineering Manager") return "em" as const;
  if (title === "Product Manager") return "reviewer" as const;
  return "editor" as const;
};

/**
 * Add or update a person from Access Control after verifying the Jira display name.
 * Creates PersonHome + roster resource when the title has a home squad.
 */
export const createOrUpdateAccessPerson = async (input: CreateAccessPersonInput) => {
  const email = input.email.trim().toLowerCase();
  const previousEmail = (input.previousEmail ?? "").trim().toLowerCase();
  const jiraDisplayName = input.jiraDisplayName.trim();
  const title = personTitleOrNull(input.title);
  if (!email.includes("@")) throw new AccessPersonError("Enter a real email.", 400);
  if (!jiraDisplayName) throw new AccessPersonError("Enter the Jira name.", 400);
  if (!title) throw new AccessPersonError("Choose a title.", 400);

  const semNoHome = titleHasNoHomeSquad(title);
  const borrowOnly = Boolean(input.noHome) || semNoHome;
  const homeSquadId = borrowOnly ? null : sanitizeSquadKey(input.homeSquadId ?? "");
  if (!borrowOnly && !homeSquadId) {
    throw new AccessPersonError("Choose a home squad.", 400);
  }
  const followSquadIds = [
    ...new Set(
      (input.followSquadIds ?? [])
        .map((id) => sanitizeSquadKey(id))
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  if (semNoHome && followSquadIds.length === 0) {
    throw new AccessPersonError("Choose at least one follow-up squad for Senior EM.", 400);
  }

  const credentialSquad = sanitizeSquadKey(input.credentialSquadId) || homeSquadId || followSquadIds[0];
  if (!credentialSquad) throw new AccessPersonError("Open a squad before adding people.", 400);

  const credentials = await requireJiraApiCredentials(credentialSquad);
  const matches = await searchJiraUsers(credentials, jiraDisplayName);
  const pickedId = input.accountId?.trim() || "";
  let chosen: JiraUserRef | undefined = pickedId
    ? matches.find((row) => row.accountId === pickedId)
    : undefined;
  if (!chosen && matches.length === 1) chosen = matches[0];
  if (!chosen && matches.length === 0) {
    throw new AccessPersonError(`No Jira account found for "${jiraDisplayName}".`, 404);
  }
  if (!chosen) {
    throw new AccessPersonError(
      `Several Jira accounts match "${jiraDisplayName}". Pick one.`,
      409,
      matches,
    );
  }

  const accountId = chosen.accountId;
  const displayName = chosen.displayName.trim() || jiraDisplayName;
  const role = defaultRole(title, Boolean(input.superAdmin));
  const plannerAccess = input.plannerAccess !== false;

  // Rename only after Jira matched, so a candidate pick does not leave a half-renamed user.
  if (previousEmail && previousEmail !== email) {
    await renameAccessEmail(previousEmail, email);
  }

  await upsertJiraAccount(email, accountId);

  const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  await prisma.user.upsert({
    where: { email },
    create: {
      email,
      role,
      squadId: homeSquadId,
      jiraAccountId: accountId,
      title,
      jiraDisplayName: displayName,
      plannerAccess,
      deletedAt: null,
      noHome: borrowOnly && !semNoHome,
      jiraSyncedAt: new Date(),
      jiraSyncError: null,
    },
    update: {
      role,
      squadId: homeSquadId,
      jiraAccountId: accountId,
      title,
      jiraDisplayName: displayName,
      plannerAccess,
      deletedAt: null,
      noHome: borrowOnly && !semNoHome,
      jiraSyncedAt: new Date(),
      jiraSyncError: null,
    },
  });

  await prisma.squadAccount.deleteMany({ where: { email } });
  if (followSquadIds.length > 0) {
    await prisma.squadAccount.createMany({
      data: followSquadIds.map((squadId) => ({
        email,
        role: role === "super_admin" ? "em" : role,
        squadId,
      })),
      skipDuplicates: true,
    });
  }

  let resource: Awaited<ReturnType<typeof createMappedResource>>["resource"] | null = null;
  let savedHomeSquadId = homeSquadId;

  // Borrow-only (non-SEM): PersonHome with null squad + Access mirror.
  if (borrowOnly && !semNoHome) {
    await setPersonHomeSquad({
      accountId,
      email,
      squadId: null,
      resourceName: displayName,
      mode: "clear",
      ensureResource: false,
    });
    await prisma.user.update({
      where: { email },
      data: { title, jiraDisplayName: displayName, squadId: null, noHome: true },
    });
  } else if (homeSquadId) {
    const home = await prisma.personHome.findUnique({ where: { jiraAccountId: accountId } });
    const hours = totalWorkingHoursForSprint({
      sprintStartDate: new Date().toISOString().slice(0, 10),
      planningSunday: new Date().toISOString().slice(0, 10),
      extraHolidays: [],
      hoursPerDay: 6,
      sprintWorkingDays: 10,
      theme: "ocean",
    } satisfies Config);
    const type = resourceTypeFromPersonTitle(title);

    if (!home) {
      resource = (
        await createMappedResource(homeSquadId, {
          type,
          accountId,
          displayName,
          capacityHours: hours,
          intent: "home",
          email,
        })
      ).resource;
      await prisma.user.update({
        where: { email },
        data: { title, jiraDisplayName: displayName, squadId: homeSquadId, noHome: false },
      });
      savedHomeSquadId = homeSquadId;
    } else if (home.squadId === homeSquadId) {
      // Same home: keep the existing capacity row and its hours. Create one only when the board lost it.
      const boardRow = await prisma.resource.findFirst({
        where: {
          squadId: homeSquadId,
          OR: [{ jiraAccountId: accountId }, { name: { equals: displayName, mode: "insensitive" } }],
        },
        select: { id: true },
      });
      const placed = await setPersonHomeSquad({
        accountId,
        email,
        squadId: homeSquadId,
        resourceName: displayName,
        mode: "assign",
        resourceType: type,
        ensureResource: !boardRow,
      });
      resource = placed.resource;
      savedHomeSquadId = placed.homeSquadId;
      await prisma.user.update({
        where: { email },
        data: { title, jiraDisplayName: displayName, squadId: homeSquadId, noHome: false },
      });
    } else if (!home.squadId) {
      const placed = await setPersonHomeSquad({
        accountId,
        email,
        squadId: homeSquadId,
        resourceName: displayName,
        mode: "assign",
        resourceType: type,
      });
      resource = placed.resource;
      savedHomeSquadId = placed.homeSquadId;
      await prisma.user.update({
        where: { email },
        data: { title, jiraDisplayName: displayName, squadId: homeSquadId, noHome: false },
      });
    } else if (!existing) {
      throw new AccessPersonError(
        `"${displayName}" already has home squad ${home.squadId}. Change home only after cleanup.`,
        409,
      );
    } else {
      const placed = await setPersonHomeSquad({
        accountId,
        email,
        squadId: homeSquadId,
        resourceName: displayName,
        mode: "move",
        resourceType: type,
      });
      resource = placed.resource;
      savedHomeSquadId = placed.homeSquadId;
      await prisma.user.update({
        where: { email },
        data: { title, jiraDisplayName: displayName, squadId: homeSquadId, noHome: false },
      });
    }
  }

  invalidateAccessRegistryCache();
  return {
    email,
    accountId,
    displayName,
    title,
    homeSquadId: savedHomeSquadId,
    followSquadIds,
    created: !existing,
    resource,
  };
};
