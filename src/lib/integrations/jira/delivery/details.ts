/** Detail patches read after the list loads, and merging them into the rows on screen. */

import type { ChildEstimate, DeliveryDetailPatch, DeliveryIssueInput, DeliveryRecord, DeliverySummary, ProductionRolloutChild } from "./types";
import { buildIssue, recordFromBuilt } from "./records";
import { productionRolloutForIssue } from "./production";
import { hoursFromChildren, summarizeDeliveryRecords } from "./summary";

/**
 * Hours and dates for one issue after its changelog has been read.
 * @param issue - Enriched parent issue.
 * @param from - Range start.
 * @param to - Range end.
 * @param nowIso - Clock for an open blocked interval.
 */
export const detailPatchFromIssue = (
  issue: DeliveryIssueInput,
  from: string,
  to: string,
  nowIso: string,
  overlappingSprintIds: ReadonlySet<number> = new Set(),
  childStatuses: ProductionRolloutChild[] = [],
  family: ChildEstimate[] = [],
): DeliveryDetailPatch => {
  const built = buildIssue(issue, "worked", from, to, overlappingSprintIds, nowIso, true);
  const record = recordFromBuilt(built, []);
  if ((issue.issueType ?? "").trim().toLowerCase() === "epic") {
    record.productionRollout = productionRolloutForIssue(issue.issueType, issue.status, childStatuses);
  }
  if (family.length > 0) {
    const rolled = hoursFromChildren(family, issue.key);
    record.estimatedDevelopmentHours = rolled.development;
    record.estimatedTestingHours = rolled.testing;
    record.actualDevelopmentHours = rolled.developmentActual;
    record.actualTestingHours = rolled.testingActual;
    record.actualReviewHours = rolled.review;
  }
  return {
    key: record.key,
    deliveryStatus: record.deliveryStatus,
    releaseStatus: record.releaseStatus,
    jiraStatus: record.jiraStatus,
    workedInPeriod: record.workedInPeriod === true,
    releasedInPeriod: record.releasedInPeriod === true,
    completedInPeriod: record.completedInPeriod === true,
    createdInPeriod: record.createdInPeriod === true,
    completedNotReleased: record.completedNotReleased === true,
    inProgressAtPeriodEnd: record.inProgressAtPeriodEnd === true,
    developmentStart: record.developmentStart,
    developmentEnd: record.developmentEnd,
    developmentDurationDays: record.developmentDurationDays,
    testingStart: record.testingStart,
    testingEnd: record.testingEnd,
    testingDurationDays: record.testingDurationDays,
    sprintCount: record.sprintCount,
    sprintNames: record.sprintNames,
    estimatedDevelopmentHours: record.estimatedDevelopmentHours,
    estimatedTestingHours: record.estimatedTestingHours,
    actualDevelopmentHours: record.actualDevelopmentHours,
    actualTestingHours: record.actualTestingHours,
    actualReviewHours: record.actualReviewHours,
    sprintStarted: record.sprintStarted,
    sprintCompleted: record.sprintCompleted,
    carriedOver: record.carriedOver,
    outcome: record.outcome,
    outcomeAt: record.outcomeAt,
    scheduleMark: record.scheduleMark,
    productionRollout: record.productionRollout ?? "not-on-production",
    productionReleaseDate: record.productionReleaseDate,
    productionReleaseCompletionDate: record.productionReleaseCompletionDate,
    releaseDateSource: record.releaseDateSource,
    lifecycleDurationDays: record.lifecycleDurationDays,
    blockedDurationDays: record.blockedDurationDays,
    releaseNotes: record.releaseNotes,
    blockerDetails: record.blockerDetails,
    cancellationReason: record.cancellationReason,
    cancellationDate: record.cancellationDate,
    notes: record.notes,
  };
};

/**
 * Yes if any known flag is yes. Null while any contributing row is still loading.
 * @param values - Flags from the row and its children.
 */
const rollPeriodFlag = (values: Array<boolean | null | undefined>): boolean | null => {
  if (values.some((value) => value === true)) return true;
  if (values.some((value) => value == null)) return null;
  return false;
};

const patchOnto = <T extends { key: string }>(row: T, patch: DeliveryDetailPatch | undefined): T => {
  if (!patch) return row;
  return { ...row, ...patch, key: row.key };
};

/**
 * Merge a batch of Jira detail into the list rows and rebuild the summary.
 * @param records - Rows already on screen.
 * @param patches - One batch of issue details.
 */
export const applyDeliveryDetails = (
  records: DeliveryRecord[],
  patches: DeliveryDetailPatch[],
): { records: DeliveryRecord[]; summary: DeliverySummary } => {
  const byKey = new Map(patches.map((patch) => [patch.key, patch]));
  const next = records.map((record) => {
    const children = record.children.map((child) => patchOnto(child, byKey.get(child.key)));
    const own = byKey.get(record.key);
    if (children.length === 0) {
      return own ? { ...record, ...own, children } : record;
    }
    const timeline = own
      ? {
          developmentStart: own.developmentStart,
          developmentEnd: own.developmentEnd,
          developmentDurationDays: own.developmentDurationDays,
          testingStart: own.testingStart,
          testingEnd: own.testingEnd,
          testingDurationDays: own.testingDurationDays,
          sprintCount: Math.max(record.sprintCount, own.sprintCount),
          sprintNames: own.sprintNames.length > 0 ? own.sprintNames : record.sprintNames,
          sprintStarted: own.sprintStarted ?? record.sprintStarted,
          sprintCompleted: own.sprintCompleted ?? record.sprintCompleted,
          carriedOver: own.carriedOver || record.carriedOver,
          productionReleaseDate: own.productionReleaseDate ?? record.productionReleaseDate,
          productionReleaseCompletionDate: own.productionReleaseCompletionDate ?? record.productionReleaseCompletionDate,
          releaseDateSource: own.releaseDateSource ?? record.releaseDateSource,
          lifecycleDurationDays: own.lifecycleDurationDays ?? record.lifecycleDurationDays,
          blockedDurationDays: own.blockedDurationDays ?? record.blockedDurationDays,
          releaseNotes: own.releaseNotes ?? record.releaseNotes,
          blockerDetails: own.blockerDetails ?? record.blockerDetails,
          cancellationReason: own.cancellationReason ?? record.cancellationReason,
          cancellationDate: own.cancellationDate ?? record.cancellationDate,
          notes: own.notes ?? record.notes,
          jiraStatus: own.jiraStatus || record.jiraStatus,
        }
      : {};
    return {
      ...record,
      ...timeline,
      children,
      workedInPeriod: rollPeriodFlag([own?.workedInPeriod, ...children.map((child) => child.workedInPeriod)]),
      releasedInPeriod: rollPeriodFlag([own?.releasedInPeriod, ...children.map((child) => child.releasedInPeriod)]),
    };
  });
  return { records: next, summary: summarizeDeliveryRecords(next) };
};
