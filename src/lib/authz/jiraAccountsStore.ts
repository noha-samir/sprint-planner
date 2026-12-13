/**
 * Stored Jira accounts: account id and the encrypted Jira API token per signed-in email.
 * Tokens expire after JIRA_TOKEN_TTL_MS without use; reads refresh the "last used" time at most daily
 * and re-encrypt tokens still under an older key.
 */
import { logHandledError } from "@/lib/logging/logger";
import { prisma } from "@/lib/db/prisma";
import { decryptSecretWithRotation, encryptSecret } from "@/lib/crypto/secretBox";

/** A token unused this long is treated as gone (twice the 7-day session idle limit). */
export const JIRA_TOKEN_TTL_MS = 14 * 24 * 60 * 60 * 1000;
/** Refresh a token's "last used" time (JiraAccount.updatedAt) at most this often. */
const TOKEN_TOUCH_MS = 24 * 60 * 60 * 1000;

/**
 * Upsert Jira account id and optionally the encrypted API token (server-side only).
 */
export const upsertJiraAccount = async (
  email: string,
  accountId: string,
  apiToken?: string,
): Promise<void> => {
  const normalizedEmail = email.trim().toLowerCase();
  const normalizedAccountId = accountId.trim();
  if (!normalizedEmail || !normalizedAccountId) {
    return;
  }
  const apiTokenEnc = apiToken?.trim() ? encryptSecret(apiToken.trim()) : undefined;
  await prisma.jiraAccount.upsert({
    where: { email: normalizedEmail },
    create: {
      email: normalizedEmail,
      accountId: normalizedAccountId,
      apiTokenEnc: apiTokenEnc ?? null,
    },
    update: {
      accountId: normalizedAccountId,
      ...(apiTokenEnc ? { apiTokenEnc } : {}),
    },
  });
};

/**
 * Decrypt the stored Jira API token for a signed-in email.
 * @returns The token, or null when missing, unreadable, or unused for longer than JIRA_TOKEN_TTL_MS
 * (an expired token is cleared, so the person signs in to Jira again).
 */
export const getJiraApiToken = async (email: string): Promise<string | null> => {
  const normalizedEmail = email.trim().toLowerCase();
  const row = await prisma.jiraAccount.findUnique({ where: { email: normalizedEmail } });
  if (!row?.apiTokenEnc) return null;
  const now = Date.now();
  if (now - row.updatedAt.getTime() > JIRA_TOKEN_TTL_MS) {
    await clearJiraApiToken(normalizedEmail);
    return null;
  }
  let token: string;
  let stale: boolean;
  try {
    const result = decryptSecretWithRotation(row.apiTokenEnc);
    token = result.text.trim();
    stale = result.stale;
  } catch (error) {
    logHandledError("jira_token_decrypt_failed", error);
    return null;
  }
  if (!token) return null;
  if (stale || now - row.updatedAt.getTime() > TOKEN_TOUCH_MS) {
    // Re-encrypt under the current key when needed, and record that the token is still in use.
    await prisma.jiraAccount
      .update({
        where: { email: normalizedEmail },
        data: stale ? { apiTokenEnc: encryptSecret(token) } : { updatedAt: new Date(now) },
      })
      .catch(() => undefined);
  }
  return token;
};

/**
 * Clear every Jira token unused for longer than JIRA_TOKEN_TTL_MS. Run opportunistically at sign-in.
 * @returns How many tokens were cleared.
 */
export const clearExpiredJiraApiTokens = async (): Promise<number> => {
  const cutoff = new Date(Date.now() - JIRA_TOKEN_TTL_MS);
  const result = await prisma.jiraAccount.updateMany({
    where: { apiTokenEnc: { not: null }, updatedAt: { lt: cutoff } },
    data: { apiTokenEnc: null },
  });
  return result.count;
};

/** Remove the stored Jira token for an email (sign-out). */
export const clearJiraApiToken = async (email: string): Promise<void> => {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail) return;
  await prisma.jiraAccount.updateMany({
    where: { email: normalizedEmail },
    data: { apiTokenEnc: null },
  });
};
