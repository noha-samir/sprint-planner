import { prisma } from "@/lib/db/prisma";
import { requireJiraApiCredentials } from "@/lib/authz/sessionJiraCredentials";
import { applyResourceJiraIdentities } from "@/lib/integrations/jira/resourceJiraIdentity";
import {
  fetchJiraUserByAccountId,
  resolveJiraAccountForPlannerName,
} from "@/lib/integrations/jira/userSearch";

export type JiraNameSync = {
  accountId: string;
  displayName: string;
  renames: Array<{ squadId: string; from: string; to: string }>;
};

const sameName = (left: string, right: string) => left.trim().toLowerCase() === right.trim().toLowerCase();

/**
 * Find the Jira user for this roster person and rename stored names to the Jira display name.
 * The known account is used first. The roster name is searched only when that account is missing in Jira.
 * @param accountId - Jira account already stored for the person.
 * @param rosterName - Name on the People page.
 * @param squadId - Squad whose Jira site to use.
 */
export const syncRosterNameToJira = async (
  accountId: string,
  rosterName: string,
  squadId: string,
): Promise<JiraNameSync> => {
  const account = accountId.trim();
  const name = rosterName.trim();
  const credentials = await requireJiraApiCredentials(squadId);
  let jiraUser = await fetchJiraUserByAccountId(credentials, account);
  let resolvedAccount = account;
  if (!jiraUser) {
    const resolved = await resolveJiraAccountForPlannerName(credentials, name);
    const picked = resolved.candidates.find((user) => user.accountId === resolved.accountId) ?? null;
    if (!picked) {
      throw Object.assign(
        new Error(
          resolved.candidates.length > 1
            ? `Several Jira users match "${name}".`
            : `Jira has no user named "${name}".`,
        ),
        { status: 400 },
      );
    }
    jiraUser = (await fetchJiraUserByAccountId(credentials, picked.accountId)) ?? picked;
    resolvedAccount = jiraUser.accountId;
  }
  const displayName = jiraUser.displayName.trim();
  if (!displayName) {
    throw Object.assign(new Error(`Jira has no name for "${name}".`), { status: 400 });
  }

  if (resolvedAccount !== account) {
    const homeTaken = await prisma.personHome.findUnique({
      where: { jiraAccountId: resolvedAccount },
      select: { jiraAccountId: true },
    });
    if (!homeTaken) {
      await prisma.personHome.updateMany({
        where: { jiraAccountId: account },
        data: { jiraAccountId: resolvedAccount },
      });
      await prisma.personBorrow.updateMany({
        where: { homeAccountId: account },
        data: { homeAccountId: resolvedAccount },
      });
    }
    await prisma.jiraAssigneeMap.updateMany({
      where: { jiraAccountId: account },
      data: { jiraAccountId: resolvedAccount },
    });
  }

  const maps = await prisma.jiraAssigneeMap.findMany({
    where: { jiraAccountId: resolvedAccount },
    select: { squadId: true, resourceName: true },
  });
  const renames: JiraNameSync["renames"] = [];
  const seen = new Set<string>();
  for (const row of maps) {
    const from = row.resourceName.trim();
    const key = `${row.squadId}\0${from.toLowerCase()}`;
    if (!from || seen.has(key) || sameName(from, displayName)) continue;
    seen.add(key);
    const result = await applyResourceJiraIdentities(row.squadId, [
      { currentName: from, accountId: resolvedAccount, displayName },
    ]);
    for (const rename of result.renames) {
      renames.push({ squadId: row.squadId, from: rename.from, to: rename.to });
    }
  }
  if (maps.length === 0 && !sameName(name, displayName)) {
    await prisma.personHome.updateMany({
      where: { jiraAccountId: resolvedAccount, resourceName: name },
      data: { resourceName: displayName },
    });
    renames.push({ squadId, from: name, to: displayName });
  }
  return { accountId: resolvedAccount, displayName, renames };
};

export type JiraRosterLink = { name: string | null; homeSquadId: string | null };

/**
 * One Jira-account read for Access: whether the email is linked, and the roster name when one is stored.
 * @param emails - Access emails to look up.
 * @returns Lower-cased emails that have a Jira account. The name is null when the account has no roster row.
 */
export const jiraRosterByEmail = async (emails: string[]): Promise<Map<string, JiraRosterLink>> => {
  const normalized = [...new Set(emails.map((email) => email.trim().toLowerCase()).filter(Boolean))];
  if (normalized.length === 0) return new Map();
  const accounts = await prisma.jiraAccount.findMany({
    where: { email: { in: normalized } },
    select: { email: true, accountId: true },
  });
  const accountIds = [...new Set(accounts.map((row) => row.accountId.trim()).filter(Boolean))];
  const [homes, borrows, maps] = accountIds.length === 0
    ? [[], [], []]
    : await Promise.all([
        prisma.personHome.findMany({
          where: { jiraAccountId: { in: accountIds } },
          select: { jiraAccountId: true, resourceName: true, squadId: true },
        }),
        prisma.personBorrow.findMany({
          where: { homeAccountId: { in: accountIds } },
          select: { homeAccountId: true, resourceName: true },
        }),
        prisma.jiraAssigneeMap.findMany({
          where: { jiraAccountId: { in: accountIds } },
          select: { jiraAccountId: true, resourceName: true },
        }),
      ]);
  const nameByAccount = new Map<string, string>();
  const homeSquadByAccount = new Map<string, string>();
  const remember = (accountId: string, resourceName: string) => {
    const next = resourceName.trim();
    if (next && !nameByAccount.has(accountId)) nameByAccount.set(accountId, next);
  };
  for (const row of homes) {
    remember(row.jiraAccountId, row.resourceName);
    if (row.squadId) homeSquadByAccount.set(row.jiraAccountId, row.squadId);
  }
  for (const row of borrows) remember(row.homeAccountId, row.resourceName);
  for (const row of maps) remember(row.jiraAccountId, row.resourceName);
  const byEmail = new Map<string, JiraRosterLink>();
  for (const account of accounts) {
    const email = account.email.trim().toLowerCase();
    const accountId = account.accountId.trim();
    if (!email || !accountId) continue;
    byEmail.set(email, {
      name: nameByAccount.get(accountId) ?? null,
      homeSquadId: homeSquadByAccount.get(accountId) ?? null,
    });
  }
  return byEmail;
};

/** Jira display name stored on the roster for each Access email. */
export const jiraDisplayNamesByEmail = async (emails: string[]): Promise<Map<string, string>> => {
  const normalized = [...new Set(emails.map((email) => email.trim().toLowerCase()).filter(Boolean))];
  if (normalized.length === 0) return new Map();
  const accounts = await prisma.jiraAccount.findMany({
    where: { email: { in: normalized } },
    select: { email: true, accountId: true },
  });
  const accountIds = [...new Set(accounts.map((row) => row.accountId.trim()).filter(Boolean))];
  if (accountIds.length === 0) return new Map();
  const [homes, borrows, maps] = await Promise.all([
    prisma.personHome.findMany({
      where: { jiraAccountId: { in: accountIds } },
      select: { jiraAccountId: true, resourceName: true },
    }),
    prisma.personBorrow.findMany({
      where: { homeAccountId: { in: accountIds } },
      select: { homeAccountId: true, resourceName: true },
    }),
    prisma.jiraAssigneeMap.findMany({
      where: { jiraAccountId: { in: accountIds } },
      select: { jiraAccountId: true, resourceName: true },
    }),
  ]);
  const nameByAccount = new Map<string, string>();
  const remember = (accountId: string, resourceName: string) => {
    const next = resourceName.trim();
    if (next && !nameByAccount.has(accountId)) nameByAccount.set(accountId, next);
  };
  for (const row of homes) remember(row.jiraAccountId, row.resourceName);
  for (const row of borrows) remember(row.homeAccountId, row.resourceName);
  for (const row of maps) remember(row.jiraAccountId, row.resourceName);
  const byEmail = new Map<string, string>();
  for (const account of accounts) {
    const displayName = nameByAccount.get(account.accountId.trim());
    if (displayName) byEmail.set(account.email.trim().toLowerCase(), displayName);
  }
  return byEmail;
};
