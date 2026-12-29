/**
 * The statuses each issue type of a Jira project can have (read only), so Push knows whether a sub-task's workflow
 * has Done before it moves anything. Read at most once per 10 minutes per site and project.
 */
import { jiraFetch } from "./client";
import type { JiraApiCredentials } from "./credentials";

const TTL_MS = 10 * 60 * 1000;
const cache = new Map<string, { at: number; byType: Map<string, Set<string>> }>();

/**
 * Lower-case status names per lower-case issue type name.
 * @returns The map, or null when Jira could not be read (callers then fall back to their first choice).
 */
export const readIssueTypeStatuses = async (
  credentials: JiraApiCredentials,
  projectKey: string,
): Promise<Map<string, Set<string>> | null> => {
  const key = `${credentials.siteUrl}|${projectKey}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < TTL_MS) return cached.byType;
  const response = await jiraFetch(credentials, `/project/${encodeURIComponent(projectKey)}/statuses`);
  if (!response.ok) {
    await response.text().catch(() => "");
    return null;
  }
  const body = (await response.json().catch(() => null)) as Array<{
    name?: string;
    statuses?: Array<{ name?: string }>;
  }> | null;
  if (!Array.isArray(body)) return null;
  const byType = new Map<string, Set<string>>();
  for (const type of body) {
    const name = type.name?.trim().toLowerCase();
    if (!name) continue;
    byType.set(name, new Set((type.statuses ?? []).map((status) => status.name?.trim().toLowerCase() ?? "").filter(Boolean)));
  }
  cache.set(key, { at: Date.now(), byType });
  return byType;
};
