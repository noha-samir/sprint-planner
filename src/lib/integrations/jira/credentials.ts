export interface JiraApiCredentials {
  siteUrl: string;
  email: string;
  apiToken: string;
}

/**
 * Normalize Jira Cloud site URL (no trailing slash).
 */
/** Jira Cloud hosts only: user API tokens are never sent anywhere else. */
const JIRA_CLOUD_HOST = /^[a-z0-9][a-z0-9-]*\.atlassian\.net$/;

/**
 * Normalize a Jira site URL to `https://<site>.atlassian.net`.
 * Returns "" for anything that is not a plain Jira Cloud site (other hosts, http, ports,
 * credentials or paths), so callers treat it as "not configured".
 */
export const normalizeJiraSiteUrl = (raw: string): string => {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) {
    return "";
  }
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return "";
  }
  const host = url.hostname.toLowerCase();
  if (
    url.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    (url.pathname && url.pathname !== "/") ||
    url.search ||
    url.hash ||
    !JIRA_CLOUD_HOST.test(host)
  ) {
    return "";
  }
  return `https://${host}`;
};

/** True when at least one squad has a Jira site URL configured in the DB. */
export const isJiraSiteConfigured = async (): Promise<boolean> => {
  const { resolveJiraSiteUrl } = await import("./configStore");
  return Boolean(await resolveJiraSiteUrl());
};

/** Basic auth header value built from the user's email and API token. */
export const buildJiraBasicAuthHeader = (credentials: JiraApiCredentials): string => {
  const encoded = Buffer.from(`${credentials.email}:${credentials.apiToken}`).toString("base64");
  return `Basic ${encoded}`;
};

/** Base URL of the Jira REST v3 API for a site. */
export const jiraRestApiBase = (siteUrl: string): string => `${normalizeJiraSiteUrl(siteUrl)}/rest/api/3`;

/** Base URL of the Jira Software Agile API for a site. */
export const jiraAgileApiBase = (siteUrl: string): string => `${normalizeJiraSiteUrl(siteUrl)}/rest/agile/1.0`;
