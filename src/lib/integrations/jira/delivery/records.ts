/** Building report rows from Jira issues: per-issue derivation, notes, and the row list for one squad. */

import type { DeliveryChildRecord, DeliveryIssueInput, DeliveryMode, DeliveryOutcome, DeliveryRecord, DeliverySprintRef, DeliveryStatus, ReleaseMatch, ReleaseStatus } from "./types";
import { CANCELLED_STATUSES, DEV_END, DEV_START, TEST_END, TEST_START, deliveryStatusForParent, isDeliverySubtask, isUntouchedProductBacklog, normalizeStatus, releaseStatusForParent } from "./statuses";
import { firstStatusAt } from "./changelog";
import { blockedCalendarDays, calendarDaysBetween } from "./dates";
import { matchReleasedInPeriod, productionDelivery, productionRolloutForIssue } from "./production";
import { activityFlagsForIssue, classifyDeliveryIssue, includeDeliveryActivity, scheduleMarkFor } from "./activity";
import { compareDeliveryRecords, recordTypeForIssue } from "./sorting";
import { isExcludedDeliveryTicket } from "./exclusions";

const uniqueSprints = (sprints: DeliverySprintRef[]): DeliverySprintRef[] => {
  const seen = new Set<string>();
  const unique: DeliverySprintRef[] = [];
  for (const sprint of sprints) {
    const key = sprint.id != null ? `id:${sprint.id}` : `name:${sprint.name.trim().toLowerCase()}`;
    if (!sprint.name.trim() || seen.has(key)) continue;
    seen.add(key);
    unique.push(sprint);
  }
  return unique;
};

const earliestIso = (values: Array<string | null | undefined>): string | null => {
  const stamps = values.filter((value): value is string => !!value && Number.isFinite(Date.parse(value)));
  stamps.sort((left, right) => Date.parse(left) - Date.parse(right));
  return stamps[0] ?? null;
};

const latestIso = (values: Array<string | null | undefined>): string | null => {
  const stamps = values.filter((value): value is string => !!value && Number.isFinite(Date.parse(value)));
  stamps.sort((left, right) => Date.parse(right) - Date.parse(left));
  return stamps[0] ?? null;
};

const sprintStartedName = (sprints: DeliverySprintRef[]): string | null => {
  const ordered = uniqueSprints(sprints).slice().sort((left, right) => {
    const leftMs = left.startDate ? Date.parse(left.startDate) : Number.POSITIVE_INFINITY;
    const rightMs = right.startDate ? Date.parse(right.startDate) : Number.POSITIVE_INFINITY;
    return leftMs - rightMs;
  });
  return ordered[0]?.name ?? null;
};

const sprintCompletedName = (sprints: DeliverySprintRef[], releaseDate: string | null): string | null => {
  if (!releaseDate) return null;
  const releaseMs = Date.parse(releaseDate);
  if (!Number.isFinite(releaseMs)) return null;
  const hit = uniqueSprints(sprints).find((sprint) => {
    const start = sprint.startDate ? Date.parse(sprint.startDate) : Number.NaN;
    const end = sprint.endDate ? Date.parse(sprint.endDate) : Number.NaN;
    if (!Number.isFinite(start) || !Number.isFinite(end)) return false;
    return releaseMs >= start && releaseMs <= end;
  });
  return hit?.name ?? null;
};

interface BuiltIssue {
  issue: DeliveryIssueInput;
  matched: boolean;
  workedInPeriod: boolean;
  releasedInPeriod: boolean;
  completedInPeriod: boolean;
  createdInPeriod: boolean;
  completedNotReleased: boolean;
  inProgressAtPeriodEnd: boolean;
  release: ReleaseMatch;
  deliveryStatus: DeliveryStatus;
  releaseStatus: ReleaseStatus;
  developmentStart: string | null;
  developmentEnd: string | null;
  testingStart: string | null;
  testingEnd: string | null;
  blockedDurationDays: number | null;
  cancellationDate: string | null;
  sprints: DeliverySprintRef[];
  outcome: DeliveryOutcome | null;
  outcomeAt: string | null;
  onProduction: boolean;
  productionReleaseDate: string | null;
}

/**
 * Derive one issue's hours, dates, and whether it belongs in this period.
 * @param issue - Parent issue gathered from Jira.
 * @param mode - Worked in the period, or released in the period.
 * @param from - Range start.
 * @param to - Range end.
 * @param overlappingSprintIds - Sprints that overlap the range.
 * @param nowIso - Clock for an issue that is still blocked.
 */
export const buildIssue = (
  issue: DeliveryIssueInput,
  _mode: DeliveryMode,
  from: string,
  to: string,
  overlappingSprintIds: ReadonlySet<number>,
  nowIso: string,
  trust = false,
): BuiltIssue => {
  const release = matchReleasedInPeriod(issue, from, to);
  const flags = activityFlagsForIssue(issue, from, to, overlappingSprintIds);
  const delivery = productionDelivery(issue, from, to);
  const workedInPeriod = flags.workedInPeriod;
  const releasedInPeriod = flags.releasedInPeriod;
  const matched = trust || includeDeliveryActivity(flags);
  const classified = classifyDeliveryIssue(issue, from, to, overlappingSprintIds);
  const developmentStart = firstStatusAt(issue.changelog, DEV_START);
  const developmentEnd = firstStatusAt(issue.changelog, DEV_END);
  const testingStart = firstStatusAt(issue.changelog, TEST_START);
  const testingEnd = firstStatusAt(issue.changelog, TEST_END);
  const cancellationDate = CANCELLED_STATUSES.has(normalizeStatus(issue.status))
    ? firstStatusAt(issue.changelog, CANCELLED_STATUSES)
    : null;
  return {
    issue,
    matched,
    workedInPeriod,
    releasedInPeriod,
    completedInPeriod: flags.completedInPeriod,
    createdInPeriod: flags.createdInPeriod,
    completedNotReleased: flags.completedNotReleased,
    inProgressAtPeriodEnd: flags.inProgressAtPeriodEnd,
    release,
    deliveryStatus: deliveryStatusForParent(issue.status),
    releaseStatus: releaseStatusForParent(issue.status),
    developmentStart,
    developmentEnd,
    testingStart,
    testingEnd,
    blockedDurationDays: blockedCalendarDays(issue.changelog, issue.status, nowIso),
    cancellationDate,
    sprints: uniqueSprints(issue.sprints),
    outcome: classified?.outcome ?? null,
    outcomeAt: classified?.outcomeAt ?? null,
    onProduction: delivery.onProduction,
    productionReleaseDate: delivery.releaseDate,
  };
};

const notesFor = (
  issue: DeliveryIssueInput,
  deliveryStatus: DeliveryStatus,
): { releaseNotes: string | null; blockerDetails: string | null; cancellationReason: string | null; notes: string | null } => {
  const comment = issue.comment?.trim() || null;
  if (!comment) {
    return { releaseNotes: null, blockerDetails: null, cancellationReason: null, notes: null };
  }
  if (deliveryStatus === "cancelled") {
    return { releaseNotes: null, blockerDetails: null, cancellationReason: comment, notes: null };
  }
  if (deliveryStatus === "blocked") {
    return { releaseNotes: null, blockerDetails: comment, cancellationReason: null, notes: null };
  }
  if (deliveryStatus === "fully-released") {
    return { releaseNotes: comment, blockerDetails: null, cancellationReason: null, notes: null };
  }
  return { releaseNotes: null, blockerDetails: null, cancellationReason: null, notes: comment };
};

export const recordFromBuilt = (built: BuiltIssue, children: DeliveryChildRecord[]): DeliveryRecord => {
  const notes = notesFor(built.issue, built.deliveryStatus);
  const releaseDate = built.release.releaseDate;
  return {
    key: built.issue.key,
    name: built.issue.summary || built.issue.key,
    recordType: recordTypeForIssue(built.issue.issueType),
    parentEpicKey: built.issue.parentType?.trim().toLowerCase() === "epic" ? built.issue.parentKey : null,
    parentEpicName: built.issue.parentType?.trim().toLowerCase() === "epic" ? built.issue.parentSummary : null,
    parentKey: built.issue.parentKey,
    deliveryStatus: built.deliveryStatus,
    releaseStatus: built.releaseStatus,
    workedInPeriod: built.workedInPeriod,
    releasedInPeriod: built.releasedInPeriod,
    completedInPeriod: built.completedInPeriod,
    createdInPeriod: built.createdInPeriod,
    completedNotReleased: built.completedNotReleased,
    inProgressAtPeriodEnd: built.inProgressAtPeriodEnd,
    jiraStatus: built.issue.status,
    productionRollout:
      (built.issue.issueType ?? "").trim().toLowerCase() === "epic"
        ? productionRolloutForIssue(built.issue.issueType, built.issue.status)
        : built.onProduction
          ? "fully"
          : "not-on-production",
    developmentStart: built.developmentStart,
    developmentEnd: built.developmentEnd,
    developmentDurationDays: calendarDaysBetween(built.developmentStart, built.developmentEnd),
    estimatedDevelopmentHours: built.issue.estimatedDevelopmentHours,
    testingStart: built.testingStart,
    testingEnd: built.testingEnd,
    testingDurationDays: calendarDaysBetween(built.testingStart, built.testingEnd),
    estimatedTestingHours: built.issue.estimatedTestingHours,
    actualDevelopmentHours: built.issue.actualDevelopmentHours ?? null,
    actualTestingHours: built.issue.actualTestingHours ?? null,
    actualReviewHours: built.issue.actualReviewHours ?? null,
    sprintCount: built.sprints.length,
    sprintNames: built.sprints.map((sprint) => sprint.name),
    sprintStarted: sprintStartedName(built.sprints),
    sprintCompleted: sprintCompletedName(built.sprints, releaseDate),
    carriedOver: built.sprints.length > 1,
    outcome: built.outcome,
    outcomeAt: built.outcomeAt,
    scheduleMark: scheduleMarkFor(built.outcome, built.sprints.length),
    productionReleaseDate: built.productionReleaseDate,
    productionReleaseCompletionDate: built.release.releaseCompletionDate,
    releaseDateSource: built.release.source,
    lifecycleDurationDays: calendarDaysBetween(
      earliestIso([built.developmentStart, built.testingStart, built.issue.changelog[0]?.created, built.sprints[0]?.startDate]),
      latestIso([built.release.releaseCompletionDate, releaseDate, built.testingEnd, built.developmentEnd]),
    ),
    blockedDurationDays: built.blockedDurationDays,
    releaseNotes: notes.releaseNotes,
    blockerDetails: notes.blockerDetails,
    cancellationReason: notes.cancellationReason,
    cancellationDate: built.cancellationDate,
    notes: notes.notes,
    children,
  };
};

/**
 * Group this squad's tickets into report rows.
 * An Epic is context only. Its stories, tasks, and bugs are the rows, each with its own status, dates, and hours.
 * A story whose Epic is another squad stays its own row.
 * A subtask is hidden when its parent is also a row in this squad. When the parent is another squad, the subtask stays and its release date is the parent's.
 * @param issues - Issues loaded for this squad, including Epics and their children.
 * @param mode - Which period concept to apply.
 * @param from - Range start, yyyy-MM-dd.
 * @param to - Range end, yyyy-MM-dd.
 * @param overlappingSprintIds - Sprint ids that overlap the range.
 * @param nowIso - Clock for open blocked intervals.
 */
export const buildDeliveryRecords = (
  issues: DeliveryIssueInput[],
  mode: DeliveryMode,
  from: string,
  to: string,
  overlappingSprintIds: ReadonlySet<number>,
  nowIso: string,
  trustKeys?: ReadonlySet<string>,
  excludedIssueTypes: readonly string[] = [],
): DeliveryRecord[] => {
  const byKey = new Map<string, DeliveryIssueInput>();
  for (const issue of issues) {
    if (!issue.key || isExcludedDeliveryTicket(issue.issueType, issue.summary, issue.status, excludedIssueTypes)) continue;
    if (isUntouchedProductBacklog(issue)) continue;
    byKey.set(issue.key, issue);
  }
  const byUpper = new Map([...byKey.values()].map((issue) => [issue.key.trim().toUpperCase(), issue]));
  for (const issue of byKey.values()) {
    if (!isDeliverySubtask(issue) || issue.parentSnapshot !== undefined || !issue.parentKey) continue;
    const parent = byUpper.get(issue.parentKey.trim().toUpperCase());
    if (!parent) continue;
    issue.parentSnapshot = { issueType: parent.issueType, status: parent.status, changelog: parent.changelog };
  }
  const built = new Map<string, BuiltIssue>();
  for (const issue of byKey.values()) {
    if ((issue.issueType ?? "").trim().toLowerCase() === "epic") continue;
    const trust = trustKeys?.has(issue.key) ?? false;
    const item = buildIssue(issue, mode, from, to, overlappingSprintIds, nowIso, trust);
    if (!trust && !includeDeliveryActivity(item)) continue;
    built.set(issue.key, item);
  }
  const parentKeys = new Set([...built.keys()].map((key) => key.toUpperCase()));
  const hiddenSubtasks = [...built.values()]
    .filter((item) => {
      const parentKey = item.issue.parentKey?.trim().toUpperCase() ?? "";
      return isDeliverySubtask(item.issue) && parentKey.length > 0 && parentKeys.has(parentKey);
    })
    .map((item) => item.issue.key);
  for (const key of hiddenSubtasks) built.delete(key);

  const records: DeliveryRecord[] = [];
  for (const item of built.values()) {
    records.push(recordFromBuilt(item, []));
  }
  records.sort(compareDeliveryRecords);
  return records;
};
