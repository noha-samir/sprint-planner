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
  const record = recordFromBuilt(built);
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
    const own = byKey.get(record.key);
    return own ? { ...record, ...own, key: record.key } : record;
  });
  return { records: next, summary: summarizeDeliveryRecords(next) };
};
