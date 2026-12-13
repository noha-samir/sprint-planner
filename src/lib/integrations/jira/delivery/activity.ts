/** Per-period classification of one ticket: outcome, schedule mark, and the worked/released activity flags. */

import type { DeliveryActivityFlags, DeliveryIssueInput, DeliveryOutcome, DeliveryScheduleMark } from "./types";
import { DONE_STATUSES, KNOWN_IN_PROGRESS, WAITING_RELEASE_STATUSES, isProductTeamStatus, isShippedStatus, isUntouchedProductBacklog, normalizeStatus, outcomeForStatus } from "./statuses";
import { instantInRange, sprintWindowOverlaps } from "./dates";
import { productionDelivery, statusAtPeriodEnd } from "./production";

const sprintOverlapsPeriod = (
  issue: Pick<DeliveryIssueInput, "sprints">,
  from: string,
  to: string,
  overlappingSprintIds: ReadonlySet<number>,
): boolean =>
  issue.sprints.some(
    (sprint) =>
      (sprint.id != null && overlappingSprintIds.has(sprint.id)) ||
      sprintWindowOverlaps(sprint.startDate, sprint.endDate, from, to),
  );

/**
 * The ticket's place in this date range.
 * The last status change inside the dates decides a final state.
 * A later move back to in-progress is still working, not dropped.
 * With no status change in the dates, still working needs a sprint that overlaps the dates.
 * @param issue - Ticket, with changelog and sprints when Jira has been read.
 * @param from - Range start.
 * @param to - Range end.
 * @param overlappingSprintIds - Sprint ids that overlap the range.
 */
export const classifyDeliveryIssue = (
  issue: DeliveryIssueInput,
  from: string,
  to: string,
  overlappingSprintIds: ReadonlySet<number>,
): { outcome: DeliveryOutcome; outcomeAt: string | null } | null => {
  if (outcomeForStatus(issue.status) === "shipped" && instantInRange(issue.statusCategoryChangeDate, from, to)) {
    return { outcome: "shipped", outcomeAt: issue.statusCategoryChangeDate };
  }
  const events = issue.changelog
    .filter((item) => item.toStatus && item.created && instantInRange(item.created, from, to))
    .slice()
    .sort((left, right) => Date.parse(left.created) - Date.parse(right.created));
  const last = events[events.length - 1];
  if (last?.toStatus) {
    const outcome = outcomeForStatus(last.toStatus);
    if (outcome === "returned-to-backlog" && isUntouchedProductBacklog(issue)) return null;
    if (outcome) return { outcome, outcomeAt: last.created };
    if (!isProductTeamStatus(last.toStatus) && !isProductTeamStatus(issue.status)) {
      return { outcome: "still-working", outcomeAt: null };
    }
    return null;
  }
  const currentOutcome = outcomeForStatus(issue.status);
  if (currentOutcome && instantInRange(issue.statusCategoryChangeDate, from, to)) {
    if (currentOutcome === "returned-to-backlog" && isUntouchedProductBacklog(issue)) return null;
    return { outcome: currentOutcome, outcomeAt: issue.statusCategoryChangeDate };
  }
  if (sprintOverlapsPeriod(issue, from, to, overlappingSprintIds) && outcomeForStatus(issue.status) == null && !isProductTeamStatus(issue.status)) {
    return { outcome: "still-working", outcomeAt: null };
  }
  return null;
};

/**
 * On time when a shipped ticket used one sprint. Carried over when it used more.
 * @param outcome - Classified state.
 * @param sprintCount - Sprints Jira has on the ticket.
 */
export const scheduleMarkFor = (outcome: DeliveryOutcome | null, sprintCount: number): DeliveryScheduleMark | null => {
  if (outcome !== "shipped") return null;
  if (sprintCount === 1) return "on-time";
  if (sprintCount > 1) return "carried-over";
  return null;
};

/**
 * Independent activity flags for one issue. A release during the period does not by itself count as work.
 * Done is completed. Production and Released are shipped. Bug, Task, and Technical Task end at Done, so Done is their release.
 * A subtask that is listed on its own uses its parent's release date. The cutoff is the end of the period, not today.
 * @param issue - Ticket with changelog and sprints when those have been read.
 * @param from - Range start.
 * @param to - Range end.
 * @param overlappingSprintIds - Sprint ids that overlap the range.
 */
export const activityFlagsForIssue = (
  issue: DeliveryIssueInput,
  from: string,
  to: string,
  overlappingSprintIds: ReadonlySet<number>,
): DeliveryActivityFlags => {
  const events = issue.changelog.filter((item) => item.toStatus && instantInRange(item.created, from, to));
  const ignoredStamps = new Set(
    events
      .filter((event) => {
        const status = normalizeStatus(event.toStatus);
        return isShippedStatus(status) || isProductTeamStatus(status);
      })
      .map((event) => event.created),
  );
  const workedByStatus = events.some((event) => {
    const status = normalizeStatus(event.toStatus);
    return status.length > 0 && !isProductTeamStatus(status) && !isShippedStatus(status);
  });
  const workedBySprint = issue.sprints.some(
    (sprint) =>
      (sprint.id != null && overlappingSprintIds.has(sprint.id)) ||
      sprintWindowOverlaps(sprint.startDate, sprint.endDate, from, to),
  );
  const workedByLog = issue.activityAt.some((stamp) => instantInRange(stamp, from, to) && !ignoredStamps.has(stamp));
  const quietCategory = events.length === 0 && instantInRange(issue.statusCategoryChangeDate, from, to);
  const current = normalizeStatus(issue.status);
  const atEnd = normalizeStatus(statusAtPeriodEnd(issue.changelog, to) ?? (quietCategory ? issue.status : null));
  const delivery = productionDelivery(issue, from, to);
  return {
    workedInPeriod: workedByStatus || workedBySprint || workedByLog,
    completedInPeriod:
      events.some((event) => DONE_STATUSES.has(normalizeStatus(event.toStatus))) ||
      (quietCategory && DONE_STATUSES.has(current)),
    releasedInPeriod: delivery.releasedInPeriod,
    createdInPeriod: instantInRange(issue.created, from, to),
    completedNotReleased: WAITING_RELEASE_STATUSES.has(atEnd) || (DONE_STATUSES.has(atEnd) && !delivery.onProduction),
    inProgressAtPeriodEnd: KNOWN_IN_PROGRESS.has(atEnd),
  };
};

/**
 * A ticket belongs in the report when the squad worked it or released it in the period.
 * Completed and waiting for release do not add a ticket. Created-in-period alone does not qualify.
 * @param flags - Flags for one issue.
 */
export const includeDeliveryActivity = (
  flags: Pick<DeliveryActivityFlags, "workedInPeriod" | "releasedInPeriod">,
): boolean => flags.workedInPeriod || flags.releasedInPeriod;
