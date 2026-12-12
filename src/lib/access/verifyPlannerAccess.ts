import { PublicError } from "@/lib/http/publicError";
import { prisma } from "@/lib/db/prisma";
import { upsertJiraAccount } from "@/lib/authz/jiraAccountsStore";
import { requireJiraApiCredentials } from "@/lib/authz/sessionJiraCredentials";
import { fetchJiraUserByAccountId } from "@/lib/integrations/jira/userSearch";
import { isPendingAccessEmail } from "./pendingAccessEmail";

export class PlannerAccessCheckError extends PublicError {
  constructor(message: string, status = 400) {
    super(message, status);
  }
}

type AccessRow = {
  email: string;
  squadId?: string | null;
  plannerAccess?: boolean;
};

const sameText = (left: string, right: string) => left.trim().toLowerCase() === right.trim().toLowerCase();

/** Replace a stand-in Access email with the email Jira returns before sign-in is allowed. */
const promotePendingAccessEmails = async (users: AccessRow[], squadIds: string[]) => {
  for (const user of users) {
    const current = user.email.trim().toLowerCase();
    if (!isPendingAccessEmail(current)) continue;
    const link = await prisma.jiraAccount.findUnique({
      where: { email: current },
      select: { accountId: true },
    });
    const accountId = link?.accountId.trim() ?? "";
    const squadId = user.squadId?.trim() || squadIds.find(Boolean) || "";
    if (!accountId || !squadId) continue;
    const credentials = await requireJiraApiCredentials(squadId);
    const jiraUser = await fetchJiraUserByAccountId(credentials, accountId);
    const realEmail = jiraUser?.email?.trim().toLowerCase() ?? "";
    if (!realEmail || isPendingAccessEmail(realEmail) || realEmail === current) continue;
    await upsertJiraAccount(realEmail, accountId);
    await prisma.user.updateMany({ where: { email: current }, data: { email: realEmail } });
    await prisma.jiraAccount.deleteMany({ where: { email: current } });
    user.email = realEmail;
  }
};

const enablingUsers = (previousUsers: AccessRow[], nextUsers: AccessRow[]): AccessRow[] => {
  const previousByEmail = new Map(previousUsers.map((user) => [user.email.trim().toLowerCase(), user]));
  return nextUsers.filter((user) => {
    if (user.plannerAccess === false) return false;
    const previous = previousByEmail.get(user.email.trim().toLowerCase());
    return !previous || previous.plannerAccess === false;
  });
};

/**
 * Before Sprint Planner access turns on, the email and roster name must match Jira.
 * @param previousUsers - Access users before this save.
 * @param nextUsers - Access users about to be saved.
 * @param squadIds - Squads that can supply Jira credentials.
 */
export const assertPlannerAccessMatchesJira = async (
  previousUsers: AccessRow[],
  nextUsers: AccessRow[],
  squadIds: string[],
): Promise<void> => {
  const enabling = enablingUsers(previousUsers, nextUsers);
  if (enabling.length === 0) return;
  await promotePendingAccessEmails(enabling, squadIds);

  const emails = [...new Set(enabling.map((user) => user.email.trim().toLowerCase()).filter(Boolean))];
  const accounts = await prisma.jiraAccount.findMany({
    where: { email: { in: emails } },
    select: { email: true, accountId: true },
  });
  const accountByEmail = new Map(accounts.map((row) => [row.email.trim().toLowerCase(), row.accountId.trim()]));
  const accountIds = [...new Set([...accountByEmail.values()].filter(Boolean))];
  const [homes, borrows, maps] = await Promise.all([
    accountIds.length === 0
      ? Promise.resolve([])
      : prisma.personHome.findMany({
          where: { jiraAccountId: { in: accountIds } },
          select: { jiraAccountId: true, resourceName: true },
        }),
    accountIds.length === 0
      ? Promise.resolve([])
      : prisma.personBorrow.findMany({
          where: { homeAccountId: { in: accountIds } },
          select: { homeAccountId: true, resourceName: true },
        }),
    accountIds.length === 0
      ? Promise.resolve([])
      : prisma.jiraAssigneeMap.findMany({
          where: { jiraAccountId: { in: accountIds } },
          select: { jiraAccountId: true, resourceName: true },
        }),
  ]);
  const namesByAccount = new Map<string, string[]>();
  const addName = (accountId: string, name: string) => {
    const list = namesByAccount.get(accountId) ?? [];
    list.push(name);
    namesByAccount.set(accountId, list);
  };
  for (const row of homes) addName(row.jiraAccountId, row.resourceName);
  for (const row of borrows) addName(row.homeAccountId, row.resourceName);
  for (const row of maps) addName(row.jiraAccountId, row.resourceName);

  const credentialSquad = new Map<string, Awaited<ReturnType<typeof requireJiraApiCredentials>>>();
  for (const user of enabling) {
    const email = user.email.trim().toLowerCase();
    const accountId = accountByEmail.get(email) ?? "";
    if (!accountId) {
      throw new PlannerAccessCheckError(
        `${email} is not linked to a Jira account, so Sprint Planner access cannot be turned on.`,
      );
    }
    const squadId = user.squadId?.trim() || squadIds.find(Boolean) || "";
    if (!squadId) {
      throw new PlannerAccessCheckError("Choose a squad before turning on Sprint Planner access.");
    }
    let credentials = credentialSquad.get(squadId);
    if (!credentials) {
      credentials = await requireJiraApiCredentials(squadId);
      credentialSquad.set(squadId, credentials);
    }
    const jiraUser = await fetchJiraUserByAccountId(credentials, accountId);
    if (!jiraUser) {
      throw new PlannerAccessCheckError(`Jira has no active user for ${email}.`);
    }
    if (isPendingAccessEmail(email) || (jiraUser.email && !sameText(jiraUser.email, email))) {
      throw new PlannerAccessCheckError(
        jiraUser.email
          ? `Jira email for this account is ${jiraUser.email}, not ${email}.`
          : `Jira did not return an email for this account, so Sprint Planner access cannot be turned on.`,
      );
    }
    const names = namesByAccount.get(accountId) ?? [];
    const jiraName = jiraUser.displayName.trim();
    if (!names.some((name) => sameText(name, jiraName))) {
      throw new PlannerAccessCheckError(
        names.length === 0
          ? `${email} is not on a squad roster, so the Jira name cannot be checked.`
          : `Jira name is "${jiraName}", but the roster name is "${names[0]}". They must match before Sprint Planner access is turned on.`,
      );
    }
  }
};
