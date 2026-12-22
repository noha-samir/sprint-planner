/** Delivery report details: changelogs and sprints per issue shell, and the parent snapshot copied onto subtasks. */
import type { JiraApiCredentials } from "../credentials";
import {
  isDeliverySubtask,
  type DeliveryChangelogItem,
  type DeliveryIssueInput,
  type DeliverySprintRef,
} from "../deliveryReport";
import { CHANGELOG_BULK, readChangelog, readChangelogsBulk } from "./changelogs";
import { NO_DELIVERY_HOURS_FIELDS, searchShells, type IssueShell } from "./shells";
import { readSprints } from "./sprints";

const DETAIL_CONCURRENCY = 8;

/**
 * Run async work with a small concurrency cap so a long report does not open hundreds of Jira calls at once.
 * @param items - Work items.
 * @param limit - Maximum in flight.
 * @param worker - One item.
 */
const mapPool = async <T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> => {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const run = async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      const item = items[index];
      if (item === undefined) continue;
      results[index] = await worker(item);
    }
  };
  const workers = Math.min(Math.max(limit, 1), items.length);
  await Promise.all(Array.from({ length: workers }, () => run()));
  return results;
};

/**
 * Copy parent status history onto each subtask. Parents already in this batch are reused.
 * Parents missing from the batch are read once, in key chunks, not one request per subtask.
 * @param credentials - Signed-in Jira credentials.
 * @param issues - Issues whose changelogs have already been read.
 */
export const attachParentSnapshots = async (
  credentials: JiraApiCredentials,
  issues: DeliveryIssueInput[],
): Promise<void> => {
  const known = new Map(issues.map((issue) => [issue.key.trim().toUpperCase(), issue]));
  const missing = new Set<string>();
  for (const issue of issues) {
    if (!isDeliverySubtask(issue) || !issue.parentKey || issue.parentSnapshot !== undefined) continue;
    const parent = known.get(issue.parentKey.trim().toUpperCase());
    if (parent) {
      issue.parentSnapshot = { issueType: parent.issueType, status: parent.status, changelog: parent.changelog };
      continue;
    }
    missing.add(issue.parentKey.trim().toUpperCase());
  }
  if (missing.size === 0) return;
  const keys = [...missing];
  const shells: IssueShell[] = [];
  for (let index = 0; index < keys.length; index += 50) {
    const chunk = keys.slice(index, index + 50);
    const found = await searchShells(
      credentials,
      `key in (${chunk.join(", ")}) ORDER BY key ASC`,
      NO_DELIVERY_HOURS_FIELDS,
      chunk.length,
      undefined,
      true,
      true,
    );
    shells.push(...found.shells);
  }
  const loaded = shells.length > 0 ? await readIssueDetails(credentials, shells, false) : new Map<string, DeliveryIssueInput>();
  const byKey = new Map([...loaded.entries()].map(([key, issue]) => [key.trim().toUpperCase(), issue]));
  for (const issue of issues) {
    if (!isDeliverySubtask(issue) || !issue.parentKey || issue.parentSnapshot !== undefined) continue;
    const parent = byKey.get(issue.parentKey.trim().toUpperCase());
    issue.parentSnapshot = parent
      ? { issueType: parent.issueType, status: parent.status, changelog: parent.changelog }
      : null;
  }
};

const issueFromParts = (
  shell: IssueShell,
  history: { items: DeliveryChangelogItem[]; wasInSprint: boolean },
  sprints: DeliverySprintRef[],
): DeliveryIssueInput => ({
  ...shell,
  changelog: history.items,
  activityAt: history.items.map((item) => item.created),
  sprints,
  comment: null,
  squadCommitted: true,
  wasInSprint: history.wasInSprint || sprints.length > 0,
});

/**
 * Changelog in one bulk call when Jira allows it, then sprint lists in parallel.
 * Worklogs and comments stay unread: the page shows estimates, outcome, and sprints.
 * @param credentials - Signed-in Jira credentials.
 * @param shells - Issues already found by search.
 */
export const readIssueDetails = async (
  credentials: JiraApiCredentials,
  shells: IssueShell[],
  readSprintLists = true,
): Promise<Map<string, DeliveryIssueInput>> => {
  const byKey = new Map<string, DeliveryIssueInput>();
  if (shells.length === 0) return byKey;
  const ids = shells.flatMap((shell) => (shell.issueId ? [shell.issueId] : []));
  const historyByKey = new Map<string, { items: DeliveryChangelogItem[]; wasInSprint: boolean }>();
  let bulkOk = ids.length === shells.length && ids.length > 0;
  if (bulkOk) {
    const keyById = new Map(shells.flatMap((shell) => (shell.issueId ? [[shell.issueId, shell.key] as const] : [])));
    for (let index = 0; index < ids.length; index += CHANGELOG_BULK) {
      const bulk = await readChangelogsBulk(credentials, ids.slice(index, index + CHANGELOG_BULK));
      if (!bulk) {
        bulkOk = false;
        historyByKey.clear();
        break;
      }
      for (const [issueId, history] of bulk) {
        const key = keyById.get(issueId);
        if (!key) continue;
        const existing = historyByKey.get(key);
        if (!existing) {
          historyByKey.set(key, history);
          continue;
        }
        existing.items.push(...history.items);
        existing.wasInSprint = existing.wasInSprint || history.wasInSprint;
      }
    }
  }
  const missing = bulkOk ? shells.filter((shell) => !historyByKey.has(shell.key)) : shells;
  if (missing.length > 0) {
    const individual = await mapPool(missing, DETAIL_CONCURRENCY, async (shell) => ({
      key: shell.key,
      history: await readChangelog(credentials, shell.key),
    }));
    for (const row of individual) historyByKey.set(row.key, row.history);
  }
  const sprints = readSprintLists
    ? await mapPool(shells, DETAIL_CONCURRENCY, async (shell) => ({
        key: shell.key,
        sprints: await readSprints(credentials, shell.key),
      }))
    : [];
  const sprintByKey = new Map(sprints.map((row) => [row.key, row.sprints]));
  for (const shell of shells) {
    byKey.set(
      shell.key,
      issueFromParts(
        shell,
        historyByKey.get(shell.key) ?? { items: [], wasInSprint: false },
        sprintByKey.get(shell.key) ?? [],
      ),
    );
  }
  return byKey;
};
