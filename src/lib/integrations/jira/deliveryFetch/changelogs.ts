/** Jira changelog reads for the delivery report: one issue at a time, or many in one bulk call. */
import type { JiraApiCredentials } from "../credentials";
import { jiraFetch } from "../client";
import {
  changelogsByIssueId,
  statusEventsFromHistories,
  type DeliveryChangelogItem,
} from "../deliveryReport";

/** Most issue ids sent in one bulk changelog call. */
export const CHANGELOG_BULK = 100;

/** Reads one issue's changelog page by page and returns its status events and whether it was ever in a sprint. */
export const readChangelog = async (
  credentials: JiraApiCredentials,
  issueKey: string,
): Promise<{ items: DeliveryChangelogItem[]; wasInSprint: boolean }> => {
  const histories: Array<{
    created?: string;
    items?: Array<{ field?: string; fromString?: string | null; toString?: string | null }>;
  }> = [];
  let startAt = 0;
  for (let page = 0; page < 8; page += 1) {
    const response = await jiraFetch(
      credentials,
      `/issue/${encodeURIComponent(issueKey)}/changelog?startAt=${startAt}&maxResults=100`,
    );
    if (!response.ok) {
      await response.text().catch(() => "");
      return statusEventsFromHistories(histories);
    }
    const body = (await response.json()) as {
      isLast?: boolean;
      values?: Array<{
        created?: string;
        items?: Array<{ field?: string; fromString?: string | null; toString?: string | null }>;
      }>;
    };
    const values = body.values ?? [];
    histories.push(...values);
    const total = typeof (body as { total?: unknown }).total === "number" ? (body as { total: number }).total : null;
    startAt += values.length;
    if (values.length === 0 || body.isLast === true || (total != null && startAt >= total)) break;
    if (values.length < 100) break;
  }
  return statusEventsFromHistories(histories);
};

/**
 * One changelog read for many issues. Returns null when this Jira site has no bulk endpoint.
 * @param credentials - Signed-in Jira credentials.
 * @param issueIds - Jira issue ids, at most {@link CHANGELOG_BULK}.
 */
export const readChangelogsBulk = async (
  credentials: JiraApiCredentials,
  issueIds: string[],
): Promise<Map<string, { items: DeliveryChangelogItem[]; wasInSprint: boolean }> | null> => {
  if (issueIds.length === 0) return new Map();
  const merged = new Map<string, { items: DeliveryChangelogItem[]; wasInSprint: boolean }>();
  let nextPageToken: string | undefined;
  for (let page = 0; page < 10; page += 1) {
    const response = await jiraFetch(credentials, "/changelog/bulkfetch", {
      method: "POST",
      body: JSON.stringify({
        issueIdsOrKeys: issueIds,
        fieldIds: ["status"],
        maxResults: 1000,
        ...(nextPageToken ? { nextPageToken } : {}),
      }),
    });
    if (!response.ok) {
      await response.text().catch(() => "");
      return page === 0 ? null : merged;
    }
    const body = (await response.json()) as { nextPageToken?: string };
    const parsed = changelogsByIssueId(body);
    if (!parsed || (parsed.size === 0 && issueIds.length > 0)) return page === 0 ? null : merged;
    for (const [issueId, history] of parsed) {
      const existing = merged.get(issueId);
      if (!existing) {
        merged.set(issueId, history);
        continue;
      }
      existing.items.push(...history.items);
      existing.wasInSprint = existing.wasInSprint || history.wasInSprint;
    }
    nextPageToken = typeof body.nextPageToken === "string" && body.nextPageToken ? body.nextPageToken : undefined;
    if (!nextPageToken) break;
  }
  return merged;
};
