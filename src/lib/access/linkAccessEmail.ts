import { prisma } from "@/lib/db/prisma";
import { upsertJiraAccount } from "@/lib/authz/jiraAccountsStore";
import { requireJiraApiCredentials } from "@/lib/authz/sessionJiraCredentials";
import { fetchJiraUserByAccountId, searchJiraUsers, type JiraUserRef } from "@/lib/integrations/jira/userSearch";
import { invalidateAccessRegistryCache } from "./registry";
import { PlannerAccessCheckError } from "./verifyPlannerAccess";

const sameText = (left: string, right: string) => left.trim().toLowerCase() === right.trim().toLowerCase();

/**
 * Read a Jira account id from a people URL, a profile URL, or a raw account id.
 * @param value - Pasted link or account id.
 * @returns The account id, or null when the text is empty or an email.
 */
export const jiraAccountIdFromLink = (value: string): string | null => {
  const trimmed = value.trim();
  if (!trimmed || trimmed.includes("@")) return null;
  try {
    const url = new URL(trimmed);
    const fromQuery = url.searchParams.get("accountId")?.trim() ?? "";
    if (fromQuery) return decodeURIComponent(fromQuery);
    const parts = url.pathname.split("/").filter(Boolean);
    const peopleIndex = parts.findIndex((part) => part.toLowerCase() === "people");
    const fromPath = peopleIndex >= 0 ? parts[peopleIndex + 1] ?? "" : "";
    return fromPath ? decodeURIComponent(fromPath) : null;
  } catch {
    return /^[A-Za-z0-9:_-]{6,}$/.test(trimmed) ? trimmed : null;
  }
};

/**
 * Emails that already have a Jira account id stored.
 * @param emails - Access emails to check.
 * @returns Lower-cased emails that are linked.
 */
export const jiraLinkedEmailSet = async (emails: string[]): Promise<Set<string>> => {
  const normalized = [...new Set(emails.map((email) => email.trim().toLowerCase()).filter(Boolean))];
  if (normalized.length === 0) return new Set();
  const rows = await prisma.jiraAccount.findMany({
    where: { email: { in: normalized } },
    select: { email: true, accountId: true },
  });
  return new Set(
    rows.filter((row) => row.accountId.trim()).map((row) => row.email.trim().toLowerCase()),
  );
};

const rejectEmailMismatch = (email: string, jiraUser: JiraUserRef) => {
  if (jiraUser.email && !sameText(jiraUser.email, email)) {
    throw new PlannerAccessCheckError(`Jira email for this account is ${jiraUser.email}, not ${email}.`);
  }
};

/**
 * Store the Jira account for an Access email so Sprint Planner access can be turned on.
 * A pasted profile link wins. Otherwise Jira is searched by that email.
 * @param email - Access email to link.
 * @param squadId - Squad whose Jira site to use.
 * @param jiraLink - Optional profile link or account id.
 * @param sessionEmail - Signed-in super admin whose Jira token is used.
 */
export const linkAccessEmailToJira = async (
  email: string,
  squadId: string,
  jiraLink: string | null,
  sessionEmail: string,
): Promise<{ accountId: string; displayName: string }> => {
  const normalized = email.trim().toLowerCase();
  if (!normalized.includes("@")) {
    throw new PlannerAccessCheckError("Enter an email before linking Jira.");
  }
  const credentials = await requireJiraApiCredentials(squadId, sessionEmail);
  const pasted = jiraAccountIdFromLink(jiraLink ?? "");
  let chosen: JiraUserRef | null = null;
  if (pasted) {
    chosen = await fetchJiraUserByAccountId(credentials, pasted);
    if (!chosen) {
      throw new PlannerAccessCheckError("Jira has no active user for that link.");
    }
  } else {
    const found = (await searchJiraUsers(credentials, normalized)).slice(0, 8);
    for (const user of found) {
      const full = await fetchJiraUserByAccountId(credentials, user.accountId);
      if (!full) continue;
      if (full.email && sameText(full.email, normalized)) {
        chosen = full;
        break;
      }
      if (!chosen && found.length === 1) chosen = full;
    }
    if (!chosen) {
      throw new PlannerAccessCheckError(
        `Jira has no user for ${normalized}. Paste their Jira profile link and try again.`,
      );
    }
  }
  rejectEmailMismatch(normalized, chosen);
  await upsertJiraAccount(normalized, chosen.accountId);
  // You supplied the email and we saved the Jira account, so mark this Access user synced.
  await prisma.user.updateMany({
    where: { email: normalized },
    data: { jiraSyncedAt: new Date(), jiraSyncError: null },
  });
  invalidateAccessRegistryCache();
  return { accountId: chosen.accountId, displayName: chosen.displayName };
};
