/** Release and on-production rules: release dates, production rollout, and status at the end of the period. */

import type { DeliveryChangelogItem, DeliveryIssueInput, DeliveryParentSnapshot, ProductionRollout, ProductionRolloutChild, ReleaseMatch } from "./types";
import { CLOSED_STATUS, DONE_STATUSES, PRODUCTION_STATUSES, RELEASED_STATUSES, isDeliverySubtask, isDoneProductionType, isParentReleasedStatus, isShippedStatus, normalizeStatus } from "./statuses";
import { dayBoundMs, instantInRange } from "./dates";
import { firstStatusAt } from "./changelog";

const releaseEvents = (changelog: DeliveryChangelogItem[]): DeliveryChangelogItem[] =>
  changelog
    .filter((item) => item.toStatus && RELEASED_STATUSES.has(normalizeStatus(item.toStatus)) && item.created)
    .slice()
    .sort((left, right) => Date.parse(left.created) - Date.parse(right.created));

/**
 * Release dates for a parent story, and whether the release fell in the selected period.
 * Changelog wins. The status-category date is used only when Jira is already released and no release transition was returned.
 * @param issue - Parent issue.
 * @param from - Range start.
 * @param to - Range end.
 */
export const matchReleasedInPeriod = (issue: DeliveryIssueInput, from: string, to: string): ReleaseMatch => {
  const events = releaseEvents(issue.changelog);
  if (events.length > 0) {
    const inPeriod = events.filter((event) => instantInRange(event.created, from, to));
    const first = events[0]?.created ?? null;
    const last = events[events.length - 1]?.created ?? null;
    return {
      matched: inPeriod.length > 0,
      releaseDate: first,
      releaseCompletionDate: last && last !== first ? last : null,
      source: "changelog",
    };
  }
  if (isParentReleasedStatus(issue.status) && instantInRange(issue.statusCategoryChangeDate, from, to)) {
    return {
      matched: true,
      releaseDate: issue.statusCategoryChangeDate,
      releaseCompletionDate: null,
      source: "status-category",
    };
  }
  if (isParentReleasedStatus(issue.status) && issue.statusCategoryChangeDate) {
    return {
      matched: false,
      releaseDate: issue.statusCategoryChangeDate,
      releaseCompletionDate: null,
      source: "status-category",
    };
  }
  return { matched: false, releaseDate: null, releaseCompletionDate: null, source: null };
};

export const PRODUCTION_ROLLOUT_LABEL: Record<ProductionRollout, string> = {
  fully: "Fully",
  partially: "Partially",
  "not-on-production": "Not on production",
};

/**
 * Whether one epic child is on production.
 * A status string counts Production, Released, and Closed. A child object also counts Done for Bug, Task, and Technical Task.
 * @param child - Status name, or status plus issue type.
 */
const rolloutChildOnProduction = (child: ProductionRolloutChild): boolean => {
  const status = normalizeStatus(typeof child === "string" ? child : child.status);
  const issueType = typeof child === "string" ? null : child.issueType;
  if (isShippedStatus(status)) return true;
  return isDoneProductionType(issueType) && DONE_STATUSES.has(status);
};

/**
 * Whether the ticket is on production from the status it has now.
 * Bug, Task, and Technical Task are fully on production when that status is Done.
 * Every other non-epic type is fully on production when its status is Production, Released, or Closed.
 * An epic is fully on production when every child is, partially when some children are, and not on production when none are.
 * An epic with no children uses its own status.
 * @param issueType - Jira issue type.
 * @param status - Current status of this ticket.
 * @param childStatuses - Statuses of the epic's children. Ignored for other types.
 */
export const productionRolloutForIssue = (
  issueType: string | null | undefined,
  status: string | null | undefined,
  childStatuses: ProductionRolloutChild[] = [],
): ProductionRollout => {
  const onProduction = (value: string | null | undefined, type?: string | null) =>
    isShippedStatus(normalizeStatus(value)) || (isDoneProductionType(type) && DONE_STATUSES.has(normalizeStatus(value)));
  if ((issueType ?? "").trim().toLowerCase() !== "epic") return onProduction(status, issueType) ? "fully" : "not-on-production";
  if (childStatuses.length === 0) return onProduction(status, issueType) ? "fully" : "not-on-production";
  const released = childStatuses.filter((child) => rolloutChildOnProduction(child)).length;
  if (released === childStatuses.length) return "fully";
  if (released > 0) return "partially";
  return "not-on-production";
};

/**
 * Status at the end of the reporting period, replayed from the changelog.
 * Returns null when the history does not say. The current status is not used as a guess.
 * @param changelog - Status changes, oldest or newest.
 * @param to - Inclusive range end, yyyy-MM-dd.
 */
export const statusAtPeriodEnd = (changelog: DeliveryChangelogItem[], to: string): string | null => {
  const end = dayBoundMs(to, "end");
  const events = changelog
    .filter((item) => item.created && Number.isFinite(Date.parse(item.created)))
    .slice()
    .sort((left, right) => Date.parse(left.created) - Date.parse(right.created));
  let status: string | null = null;
  for (const event of events) {
    if (Date.parse(event.created) > end) {
      if (!status && event.fromStatus) return event.fromStatus;
      break;
    }
    if (event.toStatus) status = event.toStatus;
  }
  return status;
};

interface ProductionDelivery {
  onProduction: boolean;
  releaseDate: string | null;
  releasedInPeriod: boolean;
}

/**
 * Latest changelog transition into one of the statuses at or before the cutoff.
 * @param changelog - Status changes.
 * @param statuses - Normalized status names that count.
 * @param endMs - Inclusive cutoff in milliseconds.
 */
const lastTransitionAt = (changelog: DeliveryChangelogItem[], statuses: Set<string>, endMs: number): string | null => {
  let latest: string | null = null;
  let latestMs = Number.NEGATIVE_INFINITY;
  for (const item of changelog) {
    if (!item.toStatus || !item.created || !statuses.has(normalizeStatus(item.toStatus))) continue;
    const at = Date.parse(item.created);
    if (!Number.isFinite(at) || at > endMs || at < latestMs) continue;
    latest = item.created;
    latestMs = at;
  }
  return latest;
};

/**
 * Status in effect at an instant, from the changelog only.
 * Returns null when the history does not reach that instant.
 * @param changelog - Status changes.
 * @param atMs - Instant in milliseconds.
 */
const statusAtMs = (changelog: DeliveryChangelogItem[], atMs: number): string | null => {
  const events = changelog
    .filter((item) => item.created && Number.isFinite(Date.parse(item.created)))
    .slice()
    .sort((left, right) => Date.parse(left.created) - Date.parse(right.created));
  let status: string | null = null;
  for (const event of events) {
    if (Date.parse(event.created) > atMs) {
      if (!status && event.fromStatus) return event.fromStatus;
      break;
    }
    if (event.toStatus) status = event.toStatus;
  }
  return status;
};

/**
 * Whether the parent was on production at an instant.
 * Bug, Task, and Technical Task parents use their Done transition. Other parents use Production or Released.
 * A missing changelog does not fall back to the parent's current status.
 * @param parent - Parent history. Null when the parent was not loaded.
 * @param atMs - Instant in milliseconds.
 */
const parentOnProductionAt = (parent: DeliveryParentSnapshot | null | undefined, atMs: number): boolean => {
  if (!parent || !Number.isFinite(atMs)) return false;
  const status = normalizeStatus(statusAtMs(parent.changelog, atMs));
  if (PRODUCTION_STATUSES.has(status)) return true;
  if (status === CLOSED_STATUS) return true;
  return isDoneProductionType(parent.issueType) && DONE_STATUSES.has(status);
};

/**
 * The parent's release instant at or before the cutoff. Null when the parent is not on production by then.
 * Bug, Task, and Technical Task parents use Done. Other parents use Production or Released.
 * @param parent - Parent history.
 * @param endMs - Inclusive cutoff in milliseconds.
 */
const parentReleaseAt = (parent: DeliveryParentSnapshot | null | undefined, endMs: number): string | null => {
  if (!parent || !parentOnProductionAt(parent, endMs)) return null;
  const status = normalizeStatus(statusAtMs(parent.changelog, endMs));
  const changelog = parent.changelog ?? [];
  if (PRODUCTION_STATUSES.has(status)) return lastTransitionAt(changelog, PRODUCTION_STATUSES, endMs);
  if (status === CLOSED_STATUS) {
    return (
      lastTransitionAt(changelog, PRODUCTION_STATUSES, endMs) ??
      (isDoneProductionType(parent.issueType) ? lastTransitionAt(changelog, DONE_STATUSES, endMs) : null) ??
      lastTransitionAt(changelog, new Set([CLOSED_STATUS]), endMs)
    );
  }
  if (isDoneProductionType(parent.issueType) && DONE_STATUSES.has(status)) return lastTransitionAt(changelog, DONE_STATUSES, endMs);
  return lastTransitionAt(changelog, PRODUCTION_STATUSES, endMs) ?? lastTransitionAt(changelog, DONE_STATUSES, endMs);
};

/**
 * On-production state and the release date for one issue inside one period.
 * Bug, Task, and Technical Task use Done, and also Production or Released when that is the status. A subtask that stays on its own uses its parent's
 * release date, not its own Done day. Other types use Production or Released.
 * No release date is invented from created, updated, sprint, or the current clock.
 * @param issue - Ticket, including a parent snapshot when this row is a subtask.
 * @param from - Range start, yyyy-MM-dd.
 * @param to - Range end, yyyy-MM-dd.
 */
export const productionDelivery = (issue: DeliveryIssueInput, from: string, to: string): ProductionDelivery => {
  const endMs = dayBoundMs(to, "end");
  const atEnd = normalizeStatus(statusAtPeriodEnd(issue.changelog, to));
  if (isDeliverySubtask(issue)) {
    const parentDate = parentReleaseAt(issue.parentSnapshot, endMs);
    return {
      onProduction: parentDate != null,
      releaseDate: parentDate,
      releasedInPeriod: parentDate != null && instantInRange(parentDate, from, to),
    };
  }
  if (isDoneProductionType(issue.issueType)) {
    const shippedAt = lastTransitionAt(issue.changelog, PRODUCTION_STATUSES, endMs);
    if (PRODUCTION_STATUSES.has(atEnd) && shippedAt != null) {
      return {
        onProduction: true,
        releaseDate: shippedAt,
        releasedInPeriod: instantInRange(shippedAt, from, to),
      };
    }
    const doneAt = lastTransitionAt(issue.changelog, DONE_STATUSES, endMs);
    if (atEnd === CLOSED_STATUS) {
      const closedAt = lastTransitionAt(issue.changelog, new Set([CLOSED_STATUS]), endMs);
      const releaseDate = shippedAt ?? doneAt ?? closedAt;
      return {
        onProduction: releaseDate != null,
        releaseDate,
        releasedInPeriod: releaseDate != null && instantInRange(releaseDate, from, to),
      };
    }
    const onProduction = DONE_STATUSES.has(atEnd) && doneAt != null;
    return {
      onProduction,
      releaseDate: onProduction ? doneAt : null,
      releasedInPeriod: onProduction && doneAt != null && instantInRange(doneAt, from, to),
    };
  }
  const inRange = issue.changelog.filter((item) => item.toStatus && instantInRange(item.created, from, to));
  const currentStatus = normalizeStatus(issue.status);
  const quietProduction =
    inRange.length === 0 &&
    instantInRange(issue.statusCategoryChangeDate, from, to) &&
    (PRODUCTION_STATUSES.has(currentStatus) || currentStatus === CLOSED_STATUS);
  const shippedAt = lastTransitionAt(issue.changelog, PRODUCTION_STATUSES, endMs);
  const closedAt = lastTransitionAt(issue.changelog, new Set([CLOSED_STATUS]), endMs);
  const closedOnly = firstStatusAt(issue.changelog, PRODUCTION_STATUSES) == null;
  return {
    onProduction: (PRODUCTION_STATUSES.has(atEnd) && shippedAt != null) || (atEnd === CLOSED_STATUS && (shippedAt != null || closedAt != null)) || quietProduction,
    releaseDate:
      firstStatusAt(issue.changelog, PRODUCTION_STATUSES) ??
      firstStatusAt(issue.changelog, new Set([CLOSED_STATUS])) ??
      (isShippedStatus(currentStatus) ? issue.statusCategoryChangeDate : null),
    releasedInPeriod:
      issue.changelog.some(
        (event) => PRODUCTION_STATUSES.has(normalizeStatus(event.toStatus)) && instantInRange(event.created, from, to),
      ) ||
      (closedOnly &&
        issue.changelog.some(
          (event) => normalizeStatus(event.toStatus) === CLOSED_STATUS && instantInRange(event.created, from, to),
        )) ||
      quietProduction,
  };
};
