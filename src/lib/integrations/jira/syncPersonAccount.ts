import { upsertJiraAccount } from "@/lib/authz/jiraAccountsStore";
import { requireJiraApiCredentials } from "@/lib/authz/sessionJiraCredentials";
import { prisma } from "@/lib/db/prisma";
import { invalidateAccessRegistryCache } from "@/lib/access/registry";
import { isPendingAccessEmail } from "@/lib/access/pendingAccessEmail";
import { sanitizeSquadKey } from "@/lib/authz/permissions";
import { applyAssigneeMappings } from "./autoAssigneeMap";
import { MISSING_JIRA_EMAIL } from "./missingJiraEmail";
import type { SquadJiraConfig } from "./types";
import { fetchJiraUserByAccountId, resolveJiraAccountForPlannerName } from "./userSearch";

export type PersonAccountSync = {
  accountId: string;
  displayName: string;
  email: string | null;
  accessLinked: boolean;
  /** True only when this lookup saved both a Jira display name and a real email. */
  jiraSynced: boolean;
  /** Set when the lookup finished without a full sync, so the card can show why. */
  error?: string;
  renames: Array<{ from: string; to: string }>;
  config: SquadJiraConfig;
};

const sameName = (left: string, right: string) => left.trim().toLowerCase() === right.trim().toLowerCase();

const fail = (message: string, status: number) => Object.assign(new Error(message), { status });

/**
 * Emails that can receive a sync flag for this account: stored Jira emails, plus the Access email when the click started there.
 * @param accountId - Jira account, when one is already known.
 * @param accessEmail - Access user email, when the sync started from Access.
 */
const emailsForSync = async (accountId: string, accessEmail: string) => {
  const stored = accountId
    ? await prisma.jiraAccount.findMany({ where: { accountId }, select: { email: true } })
    : [];
  return [...stored.map((row) => row.email), accessEmail];
};

/**
 * Access emails for a roster name, used when a failed lookup does not already know the email.
 * @param squadId - Squad that is open.
 * @param name - Name on the People card.
 * @param accountId - Jira account, when the lookup found one.
 * @param accessEmail - Access email, when the click started from Access.
 */
const emailsForPerson = async (squadId: string, name: string, accountId: string, accessEmail: string) => {
  const known = await emailsForSync(accountId, accessEmail);
  if (known.some((email) => email.trim())) return known;
  const [homes, borrows, maps] = await Promise.all([
    prisma.personHome.findMany({ where: { squadId }, select: { jiraAccountId: true, resourceName: true } }),
    prisma.personBorrow.findMany({
      where: { borrowingSquadId: squadId },
      select: { homeAccountId: true, resourceName: true },
    }),
    prisma.jiraAssigneeMap.findMany({
      where: { squadId },
      select: { jiraAccountId: true, resourceName: true },
    }),
  ]);
  const accountIds = new Set<string>();
  if (accountId) accountIds.add(accountId);
  for (const row of homes) {
    if (sameName(row.resourceName, name)) accountIds.add(row.jiraAccountId);
  }
  for (const row of borrows) {
    if (sameName(row.resourceName, name)) accountIds.add(row.homeAccountId);
  }
  for (const row of maps) {
    if (sameName(row.resourceName, name)) accountIds.add(row.jiraAccountId);
  }
  if (accountIds.size === 0) return known;
  const stored = await prisma.jiraAccount.findMany({
    where: { accountId: { in: [...accountIds] } },
    select: { email: true },
  });
  return stored.map((row) => row.email);
};

/**
 * Record a name-and-email lookup on the Access users for these emails.
 * Success requires a real email. Failure clears the synced time and stores the reason.
 * @param emails - Access emails to update.
 * @param synced - True when the Jira display name and email were saved.
 * @param error - Failure the card should show. Ignored on success.
 */
const markJiraSync = async (emails: string[], synced: boolean, error: string | null) => {
  const list = [...new Set(emails.map((email) => email.trim().toLowerCase()).filter((email) => email.includes("@")))];
  if (list.length === 0) return;
  await prisma.user.updateMany({
    where: { email: { in: list } },
    data: synced
      ? { jiraSyncedAt: new Date(), jiraSyncError: null }
      : { jiraSyncedAt: null, jiraSyncError: (error || "Could not sync this person from Jira.").slice(0, 300) },
  });
  invalidateAccessRegistryCache();
};

/**
 * Store the Jira name on the roster and the email on Access, then set synced or Needs sync.
 * @param squadId - Squad whose roster to update.
 * @param searchedName - Name that was searched or shown on the card.
 * @param accountId - Jira account id.
 * @param displayName - Jira display name.
 * @param jiraEmail - Email Jira returned. Empty when Jira hid it.
 * @param accessEmail - Access user to link when the sync started from Access.
 */
const completePersonSync = async (
  squadId: string,
  searchedName: string,
  accountId: string,
  displayName: string,
  jiraEmail: string,
  accessEmail: string,
): Promise<PersonAccountSync> => {
  const mapped = await applyAssigneeMappings(squadId, [
    { plannerName: searchedName, accountId, displayName },
  ]);
  await pointHomeAtAccount(squadId, searchedName, displayName, accountId);
  const linked = await linkAccessAccount(accountId, jiraEmail, accessEmail);
  // Prefer the email Jira returned. If Jira hid it, use a real Access email already stored for this account.
  let realEmail = jiraEmail && !isPendingAccessEmail(jiraEmail) ? jiraEmail : "";
  if (!realEmail) {
    const known = await emailsForSync(accountId, accessEmail || linked.linkedEmail || "");
    realEmail =
      known.map((email) => email.trim().toLowerCase()).find((email) => email.includes("@") && !isPendingAccessEmail(email)) ||
      "";
  }
  if (!realEmail) {
    await markJiraSync(
      await emailsForPerson(squadId, searchedName, accountId, accessEmail || linked.linkedEmail || ""),
      false,
      MISSING_JIRA_EMAIL,
    );
    return {
      accountId,
      displayName,
      email: linked.linkedEmail,
      accessLinked: linked.accessLinked,
      jiraSynced: false,
      error: MISSING_JIRA_EMAIL,
      renames: mapped.renames,
      config: mapped.config,
    };
  }
  await markJiraSync([realEmail], true, null);
  return {
    accountId,
    displayName,
    email: realEmail,
    accessLinked: linked.accessLinked || realEmail === (accessEmail || "").trim().toLowerCase(),
    jiraSynced: true,
    renames: mapped.renames,
    config: mapped.config,
  };
};

/**
 * Store the Jira account on the Access email Jira returned, and on a pending Access row for that account.
 * A real Access email is linked only when it is the Jira email, or when Jira returned no email.
 * @param accountId - Jira account id.
 * @param jiraEmail - Email Jira returned. Empty when Jira hid it.
 * @param accessEmail - Access user to link, when the sync started from Access.
 * @returns The email that now holds the account, and whether the requested Access user was linked.
 */
const linkAccessAccount = async (
  accountId: string,
  jiraEmail: string,
  accessEmail: string,
): Promise<{ linkedEmail: string | null; accessLinked: boolean }> => {
  const realJiraEmail = jiraEmail && !isPendingAccessEmail(jiraEmail) ? jiraEmail : "";
  const requested = accessEmail.trim().toLowerCase();
  let linkedEmail: string | null = null;

  if (realJiraEmail) {
    await upsertJiraAccount(realJiraEmail, accountId);
    linkedEmail = realJiraEmail;
  }

  const stored = await prisma.jiraAccount.findMany({
    where: { accountId },
    select: { email: true },
  });
  const pendingEmail =
    stored.find((row) => isPendingAccessEmail(row.email))?.email ??
    (requested && isPendingAccessEmail(requested) ? requested : "");
  if (pendingEmail && realJiraEmail && pendingEmail !== realJiraEmail) {
    const pendingUser = await prisma.user.findUnique({
      where: { email: pendingEmail },
      select: { email: true },
    });
    if (pendingUser) {
      const taken = await prisma.user.findUnique({
        where: { email: realJiraEmail },
        select: { email: true },
      });
      if (!taken) {
        await prisma.user.update({ where: { email: pendingEmail }, data: { email: realJiraEmail } });
      }
    }
    await prisma.jiraAccount.deleteMany({ where: { email: pendingEmail } });
  }

  if (requested && !isPendingAccessEmail(requested) && !realJiraEmail) {
    await upsertJiraAccount(requested, accountId);
    linkedEmail = requested;
  }

  const accessLinked = requested
    ? requested === realJiraEmail ||
      (isPendingAccessEmail(requested) && Boolean(realJiraEmail)) ||
      (!realJiraEmail && !isPendingAccessEmail(requested))
    : Boolean(realJiraEmail);

  return { linkedEmail, accessLinked };
};

/**
 * Point this squad's home row for the person at the Jira account, including days off and borrows.
 * Leaves the row alone when another person already owns that account.
 * @param squadId - Squad that is open.
 * @param name - Name that was searched.
 * @param displayName - Jira display name.
 * @param accountId - Jira account id.
 */
const pointHomeAtAccount = async (squadId: string, name: string, displayName: string, accountId: string) => {
  const homes = await prisma.personHome.findMany({
    where: { squadId },
    select: { jiraAccountId: true, resourceName: true },
  });
  const home =
    homes.find((row) => sameName(row.resourceName, name)) ??
    homes.find((row) => sameName(row.resourceName, displayName)) ??
    null;
  if (!home) return;
  const nextName = displayName.trim() || home.resourceName;
  if (home.jiraAccountId === accountId) {
    if (!sameName(home.resourceName, nextName)) {
      await prisma.personHome.update({
        where: { jiraAccountId: home.jiraAccountId },
        data: { resourceName: nextName },
      });
    }
    return;
  }
  if (homes.some((row) => row.jiraAccountId === accountId)) return;
  const current = await prisma.personHome.findUnique({
    where: { jiraAccountId: home.jiraAccountId },
    include: { vacations: { select: { id: true } }, borrows: { select: { id: true } } },
  });
  if (!current) return;
  await prisma.$transaction(async (tx) => {
    await tx.personHome.create({
      data: { jiraAccountId: accountId, squadId: current.squadId, resourceName: nextName },
    });
    if (current.vacations.length > 0) {
      await tx.personVacation.updateMany({
        where: { jiraAccountId: current.jiraAccountId },
        data: { jiraAccountId: accountId },
      });
    }
    if (current.borrows.length > 0) {
      await tx.personBorrow.updateMany({
        where: { homeAccountId: current.jiraAccountId },
        data: { homeAccountId: accountId },
      });
    }
    await tx.personHome.delete({ where: { jiraAccountId: current.jiraAccountId } });
  });
};

/**
 * Find one Jira account by the person's name and store it on People and Access.
 * Several Jira users with that name are refused. An Access email is linked when it matches the Jira email.
 * @param squadId - Squad whose Jira site and roster to update.
 * @param name - Person name to search in Jira.
 * @param accessEmail - Access user to link when the sync starts from Access. Empty from People.
 * @returns The Jira account, whether Access was linked, and any roster renames.
 */
export const syncPersonAccountByName = async (
  squadId: string,
  name: string,
  accessEmail?: string | null,
): Promise<PersonAccountSync> => {
  const safeSquad = sanitizeSquadKey(squadId);
  const safeName = name.trim();
  const requestedEmail = accessEmail?.trim().toLowerCase() ?? "";
  if (!safeSquad || !safeName) {
    throw fail("Choose a squad and a person.", 400);
  }
  let recorded = false;
  const failSync = async (message: string, status: number, accountId = ""): Promise<never> => {
    recorded = true;
    await markJiraSync(await emailsForPerson(safeSquad, safeName, accountId, requestedEmail), false, message);
    throw fail(message, status);
  };
  try {
    const credentials = await requireJiraApiCredentials(safeSquad);
    const resolved = await resolveJiraAccountForPlannerName(credentials, safeName);
    if (!resolved.accountId) {
      await failSync(
        resolved.candidates.length > 1
          ? `Several Jira users match "${safeName}".`
          : `Jira has no user named "${safeName}".`,
        resolved.candidates.length > 1 ? 409 : 404,
      );
    }
    const accountId = resolved.accountId ?? "";
    const jiraUser = (await fetchJiraUserByAccountId(credentials, accountId)) ?? {
      accountId,
      displayName: resolved.candidates.find((user) => user.accountId === accountId)?.displayName ?? safeName,
      email: null,
    };
    return await completePersonSync(
      safeSquad,
      safeName,
      jiraUser.accountId || accountId,
      jiraUser.displayName.trim() || safeName,
      jiraUser.email?.trim().toLowerCase() ?? "",
      requestedEmail,
    );
  } catch (error) {
    if (!recorded) {
      const message = error instanceof Error ? error.message : "Could not sync this person from Jira.";
      await markJiraSync(await emailsForPerson(safeSquad, safeName, "", requestedEmail), false, message);
    }
    throw error;
  }
};

/**
 * Save the Jira name and email for an account that was just added to the roster.
 * A failed lookup leaves the person in place and marks them Needs sync.
 * @param squadId - Squad the person was added to.
 * @param name - Display name chosen on add.
 * @param accountId - Jira account id from the add picker.
 * @param accessEmail - Email entered on add when Jira hides it.
 */
export const syncPersonFromAccount = async (
  squadId: string,
  name: string,
  accountId: string,
  accessEmail?: string | null,
): Promise<PersonAccountSync> => {
  const safeSquad = sanitizeSquadKey(squadId);
  const safeName = name.trim();
  const safeAccount = accountId.trim();
  const requestedEmail = accessEmail?.trim().toLowerCase() ?? "";
  if (!safeSquad || !safeName || !safeAccount) {
    throw fail("Choose a squad and a person.", 400);
  }
  let recorded = false;
  try {
    const credentials = await requireJiraApiCredentials(safeSquad);
    const jiraUser = await fetchJiraUserByAccountId(credentials, safeAccount);
    if (!jiraUser) {
      const message = `Jira has no account for ${safeName}.`;
      recorded = true;
      await markJiraSync(await emailsForPerson(safeSquad, safeName, safeAccount, requestedEmail), false, message);
      throw fail(message, 404);
    }
    return await completePersonSync(
      safeSquad,
      safeName,
      jiraUser.accountId || safeAccount,
      jiraUser.displayName.trim() || safeName,
      jiraUser.email?.trim().toLowerCase() ?? "",
      requestedEmail,
    );
  } catch (error) {
    if (!recorded) {
      const message = error instanceof Error ? error.message : "Could not sync this person from Jira.";
      await markJiraSync(await emailsForPerson(safeSquad, safeName, safeAccount, requestedEmail), false, message);
    }
    throw error;
  }
};
