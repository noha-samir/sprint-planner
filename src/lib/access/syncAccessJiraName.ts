import { prisma } from "@/lib/db/prisma";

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
