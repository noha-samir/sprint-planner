/**
 * Pure delivery-report rules. Jira I/O lives in deliveryReportFetch.ts.
 * Hours are Jira estimates and actuals (J-2). Missing hours stay null, never zero.
 * The rules live in ./delivery/, split by concern. This file is the public entry and re-exports them.
 */

export { classifyDeliveryIssue, scheduleMarkFor, activityFlagsForIssue, includeDeliveryActivity } from "./delivery/activity";
export { changelogInstant, statusEventsFromHistories, changelogsByIssueId } from "./delivery/changelog";
export { instantInRange, sprintWindowOverlaps, calendarDaysBetween, blockedCalendarDays, dayAfter } from "./delivery/dates";
export { detailPatchFromIssue, applyDeliveryDetails } from "./delivery/details";
export { DELIVERY_ACTUAL_NOTE, DELIVERY_ESTIMATE_NOTE, DELIVERY_DURATION_NOTE, sprintScheduleLabel, scheduleShareCounts, shareOfTotal, deliveryCardNumbers, formatDeliveryReleaseDate, expectedReviewHours, expectedTotalHours, actualTotalHours, hoursOverEstimate, hoursOverEstimateText, reviewPercentOf } from "./delivery/display";
export { isAutomationTaskTitle, isDesignDeliveryTicket, isExcludedDeliveryTicket } from "./delivery/exclusions";
export { matchReleasedInPeriod, PRODUCTION_ROLLOUT_LABEL, productionRolloutForIssue, statusAtPeriodEnd } from "./delivery/production";
export { sprintsOverlappingRange, resolveDeliveryRange } from "./delivery/range";
export { buildDeliveryRecords } from "./delivery/records";
export { assembleDeliveryReport, settleDeliveryRows } from "./delivery/report";
export { excludedDeliveryTypeJql, deliveryOutcomeJql, buildDeliverySearchJql } from "./delivery/searchJql";
export { deliveryTypeRank, compareDeliveryRecords, productionRolloutRank, compareDeliveryList, recordTypeForIssue } from "./delivery/sorting";
export { squadFieldTokens, squadFieldMatches, keepDeliverySquadIssue } from "./delivery/squad";
export { SQUAD_DELIVERY_HISTORY_STATUSES, isProductTeamStatus, normalizeStatus, isParentReleasedStatus, deliveryStatusForParent, isUntouchedProductBacklog, releaseStatusForParent, outcomeForStatus, isDoneProductionType, isDeliverySubtask } from "./delivery/statuses";
export { addHours, hoursFromChildren, summarizeDeliveryRecords } from "./delivery/summary";
export type { DeliveryMode, DeliveryOutcome, DeliveryScheduleMark, DeliveryPreset, DeliveryStatus, ReleaseStatus, ReleaseDateSource, DeliverySprintRef, DeliveryBoardSprint, DeliveryChangelogItem, DeliveryIssueInput, DeliveryParentSnapshot, DeliveryActivityFlags, DeliveryChildRecord, DeliveryRecord, DeliverySummary, DeliveryReport, ReleaseMatch, ProductionRollout, ProductionRolloutChild, ChildEstimate, RolledHours, DeliveryHoursFieldIds, DeliveryScheduleShares, DeliveryCardNumbers, DeliveryDetailPatch } from "./delivery/types";
