/** Parsing Jira changelog histories into status events, and reading the first transition into a status. */

import type { DeliveryChangelogItem } from "./types";
import { normalizeStatus } from "./statuses";

type ChangelogHistory = {
  created?: string | number;
  items?: Array<{ field?: string; fromString?: string | null; toString?: string | null }>;
};

/**
 * Jira sends a changelog time as an ISO string or as unix seconds. Both become an ISO string.
 * @param value - `created` from a changelog history.
 */
export const changelogInstant = (value: unknown): string | null => {
  if (typeof value === "number" && Number.isFinite(value)) {
    const ms = value < 1_000_000_000_000 ? value * 1000 : value;
    const date = new Date(ms);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^\d+$/.test(trimmed)) return changelogInstant(Number(trimmed));
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
};

/**
 * Status changes and sprint touches from one issue's changelog histories.
 * @param histories - Jira changelog history rows.
 */
export const statusEventsFromHistories = (
  histories: ChangelogHistory[],
): { items: DeliveryChangelogItem[]; wasInSprint: boolean } => {
  const items: DeliveryChangelogItem[] = [];
  let wasInSprint = false;
  for (const history of histories) {
    const created = changelogInstant(history.created);
    if (!created) continue;
    for (const change of history.items ?? []) {
      const field = change.field?.trim().toLowerCase();
      if (field === "sprint" && (change.fromString?.trim() || change.toString?.trim())) wasInSprint = true;
      if (field !== "status") continue;
      items.push({ created, toStatus: change.toString ?? null, fromStatus: change.fromString ?? null });
    }
  }
  return { items, wasInSprint };
};

/**
 * Group a bulk changelog response by Jira issue id.
 * Returns null when the body is not a bulk changelog payload.
 * @param body - JSON from POST /changelog/bulkfetch.
 */
export const changelogsByIssueId = (
  body: unknown,
): Map<string, { items: DeliveryChangelogItem[]; wasInSprint: boolean }> | null => {
  if (!body || typeof body !== "object" || !Array.isArray((body as { issueChangeLogs?: unknown }).issueChangeLogs)) {
    return null;
  }
  const grouped = new Map<string, { items: DeliveryChangelogItem[]; wasInSprint: boolean }>();
  for (const row of (body as { issueChangeLogs: Array<{ issueId?: unknown; changeHistories?: ChangelogHistory[] }> }).issueChangeLogs) {
    const issueId = typeof row.issueId === "string" || typeof row.issueId === "number" ? String(row.issueId) : "";
    if (!issueId) continue;
    const parsed = statusEventsFromHistories(row.changeHistories ?? []);
    const existing = grouped.get(issueId);
    if (!existing) {
      grouped.set(issueId, parsed);
      continue;
    }
    existing.items.push(...parsed.items);
    existing.wasInSprint = existing.wasInSprint || parsed.wasInSprint;
  }
  return grouped;
};

export const firstStatusAt = (changelog: DeliveryChangelogItem[], statuses: Set<string>): string | null => {
  const hits = changelog
    .filter((item) => item.toStatus && statuses.has(normalizeStatus(item.toStatus)) && item.created)
    .sort((left, right) => Date.parse(left.created) - Date.parse(right.created));
  return hits[0]?.created ?? null;
};
