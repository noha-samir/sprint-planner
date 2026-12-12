import { auth } from "@/auth";
import { normalizeJiraSiteUrl, type JiraApiCredentials } from "@/lib/integrations/jira/credentials";
import { resolveJiraSiteUrl } from "@/lib/integrations/jira/configStore";
import { JiraApiError } from "@/lib/integrations/jira/jiraErrors";
import { getJiraApiToken } from "@/lib/authz/jiraAccountsStore";

/** Email of the signed-in (not revoked) session, lower-cased; "" when there is none. */
const readSessionEmail = async (): Promise<string> => {
  const session = await auth();
  if (session?.error === "SessionRevoked") {
    return "";
  }
  return session?.user?.email?.trim().toLowerCase() ?? "";
};

type SessionJiraLookup = { siteUrl: string; credentials: JiraApiCredentials | null };

/** Reuse site + token across a bulk pull so each story does not open the database again. */
const credentialCache = new Map<string, { at: number; value: Promise<SessionJiraLookup> }>();
const CREDENTIAL_CACHE_MS = 20_000;

/** Drop every cached site + token lookup so the next call reads them again. */
export const clearSessionJiraCredentialCache = (): void => {
  credentialCache.clear();
};

/** Drop one user's cached tokens (sign-out), so a decrypted token does not outlive the session in memory. */
export const forgetSessionJiraCredentials = (email: string): void => {
  const suffix = `|${email.trim().toLowerCase()}`;
  for (const key of credentialCache.keys()) {
    if (key.endsWith(suffix)) credentialCache.delete(key);
  }
};

/** Expired entries still hold a decrypted token: remove them instead of leaving them in memory. */
const pruneExpiredCredentials = (now: number): void => {
  for (const [key, entry] of credentialCache) {
    if (now - entry.at >= CREDENTIAL_CACHE_MS) credentialCache.delete(key);
  }
};

const loadFreshSessionJiraCredentials = async (
  squadId: string | null | undefined,
  email: string,
): Promise<SessionJiraLookup> => {
  const [siteUrl, apiToken] = await Promise.all([
    resolveJiraSiteUrl(squadId).then(normalizeJiraSiteUrl),
    email ? getJiraApiToken(email) : Promise.resolve(null),
  ]);
  return { siteUrl, credentials: siteUrl && email && apiToken ? { siteUrl, email, apiToken } : null };
};

/**
 * Site URL + signed-in user's Jira token, looked up in parallel (token from Postgres, encrypted; not from the JWT).
 * @param squadId - Squad whose Jira site to use (falls back to any configured site).
 * @param sessionEmail - Email of an already-verified session; skips loading the session again.
 * @returns Site URL ("" when no site is configured) and credentials (null when the user has no token).
 */
const loadSessionJiraCredentials = async (
  squadId?: string | null,
  sessionEmail?: string,
): Promise<SessionJiraLookup> => {
  const email = sessionEmail?.trim().toLowerCase() || (await readSessionEmail());
  const key = `${squadId ?? ""}|${email}`;
  const now = Date.now();
  pruneExpiredCredentials(now);
  const cached = credentialCache.get(key);
  if (cached) return cached.value;
  const value = loadFreshSessionJiraCredentials(squadId, email);
  credentialCache.set(key, { at: Date.now(), value });
  value.catch(() => {
    const current = credentialCache.get(key);
    if (current?.value === value) credentialCache.delete(key);
  });
  return value;
};

/**
 * Load Jira credentials for the signed-in user (null when no site is configured or the user has no token).
 * @param squadId - Squad whose Jira site to use.
 * @param sessionEmail - Email of an already-verified session (optional; avoids a second session lookup).
 */
export const getSessionJiraCredentials = async (
  squadId?: string | null,
  sessionEmail?: string,
): Promise<JiraApiCredentials | null> => (await loadSessionJiraCredentials(squadId, sessionEmail)).credentials;

/**
 * Jira credentials for the signed-in user, or a JiraApiError (503 no Jira site configured, 401 no Jira token).
 * @param squadId - Squad whose Jira site to use.
 * @param sessionEmail - Email of an already-verified session (pass `authResult.access.email` from route guards).
 */
export const requireJiraApiCredentials = async (
  squadId?: string | null,
  sessionEmail?: string,
): Promise<JiraApiCredentials> => {
  const { siteUrl, credentials } = await loadSessionJiraCredentials(squadId, sessionEmail);
  if (!siteUrl) {
    throw new JiraApiError(
      "Jira site is not configured. A super admin must set the site URL under Jira Integration.",
      503,
    );
  }
  if (!credentials) {
    throw new JiraApiError(
      "Sign in with your Jira email and API key to use Jira integration.",
      401,
    );
  }
  return credentials;
};
