/** Display helpers: report notes, schedule labels, card numbers, shares, and the release date format. */

import type { DeliveryCardNumbers, DeliveryRecord, DeliveryReport, DeliveryScheduleShares, DeliverySummary } from "./types";
import { DEFAULT_REVIEW_ESTIMATE_PERCENT } from "@/lib/settings/jiraHoursRules";
import { addHours } from "./summary";

export const DELIVERY_ESTIMATE_NOTE =
  "Estimated hours come from the Development and Testing estimate fields. Review is expected as a share of the development estimate (set by a super admin under Sprint settings → Jira hours fields), because Jira has no review estimate. Total is dev + test + review. An empty field is -, not zero.";

export const DELIVERY_ACTUAL_NOTE =
  "Actual hours come from the Development Actual, Testing Actual and Review Time fields (each squad sets their ids under Squad → Jira fields). Total is dev + test + review. Over or under compares the actual total with the estimated total; over is red. An empty field is -, not zero. Logged worklogs are not read.";

/**
 * The review share the report uses: the report's own value when it has one, else the default.
 * @param report - Report from the server (older reports have no percentage).
 */
export const reviewPercentOf = (report: Pick<DeliveryReport, "reviewEstimatePercent"> | null | undefined): number =>
  typeof report?.reviewEstimatePercent === "number" && Number.isFinite(report.reviewEstimatePercent)
    ? report.reviewEstimatePercent
    : DEFAULT_REVIEW_ESTIMATE_PERCENT;

/**
 * Expected review hours: the review percentage of the development estimate. Null when there is no estimate.
 * @param developmentEstimate - Development estimate hours.
 * @param percent - Review share, 0 to 100.
 */
export const expectedReviewHours = (developmentEstimate: number | null, percent: number): number | null =>
  developmentEstimate == null ? null : Math.round(developmentEstimate * percent) / 100;

/**
 * Estimated total: development + testing estimate + expected review.
 * @param record - Row hours.
 * @param percent - Review share, 0 to 100.
 */
export const expectedTotalHours = (
  record: Pick<DeliveryRecord, "estimatedDevelopmentHours" | "estimatedTestingHours">,
  percent: number,
): number | null =>
  addHours(
    addHours(record.estimatedDevelopmentHours, record.estimatedTestingHours),
    expectedReviewHours(record.estimatedDevelopmentHours, percent),
  );

/**
 * Actual total: development + testing + review actual.
 * @param record - Row hours (older rows may lack the actual fields).
 */
export const actualTotalHours = (
  record: Partial<Pick<DeliveryRecord, "actualDevelopmentHours" | "actualTestingHours" | "actualReviewHours">>,
): number | null =>
  addHours(addHours(record.actualDevelopmentHours ?? null, record.actualTestingHours ?? null), record.actualReviewHours ?? null);

/**
 * Actual minus estimated: positive is over the estimate, negative under. Null when either side is missing.
 * @param estimated - Estimated total.
 * @param actual - Actual total.
 */
export const hoursOverEstimate = (estimated: number | null, actual: number | null): number | null =>
  estimated == null || actual == null ? null : Math.round((actual - estimated) * 100) / 100;

/**
 * The difference as text: "+3 h over", "−2 h under", "On estimate", or "-" when it cannot be worked out.
 * @param difference - From hoursOverEstimate.
 */
export const hoursOverEstimateText = (difference: number | null): string => {
  if (difference == null) return "-";
  if (difference === 0) return "On estimate";
  const amount = Math.abs(difference).toLocaleString("en-US", { maximumFractionDigits: 2 });
  return difference > 0 ? `+${amount} h over` : `\u2212${amount} h under`;
};

export const DELIVERY_DURATION_NOTE = "Durations are calendar days, not engineering hours.";

/**
 * No sprint when Jira has none. Not on production when there is one sprint and the ticket is not fully on production.
 * On time when it has one sprint and is fully on production. Carried over when it has more than one sprint.
 * @param sprintCount - Sprints Jira has on the ticket.
 * @param onProduction - True when the On production column is Fully.
 */
export const sprintScheduleLabel = (
  sprintCount: number,
  onProduction: boolean,
): "On time" | "Carried over" | "No sprint" | "Not on production" => {
  if (sprintCount <= 0) return "No sprint";
  if (sprintCount > 1) return "Carried over";
  return onProduction ? "On time" : "Not on production";
};

/**
 * Count tickets in each schedule label. The four counts add up to the number of tickets.
 * @param records - Tickets already in the report.
 */
export const scheduleShareCounts = (
  records: Array<Pick<DeliveryRecord, "sprintCount" | "productionRollout">>,
): DeliveryScheduleShares => {
  const counts: DeliveryScheduleShares = { carriedOver: 0, onTime: 0, notOnProduction: 0, noSprint: 0 };
  for (const record of records) {
    const label = sprintScheduleLabel(record.sprintCount, record.productionRollout === "fully");
    if (label === "Carried over") counts.carriedOver += 1;
    else if (label === "On time") counts.onTime += 1;
    else if (label === "Not on production") counts.notOnProduction += 1;
    else counts.noSprint += 1;
  }
  return counts;
};

/**
 * Share of the ticket total, for example 42% or 33.3%. Zero when the total is empty.
 * @param count - Tickets in this card.
 * @param total - Tickets in the report.
 */
export const shareOfTotal = (count: number, total: number): string => {
  if (total <= 0) return "0%";
  const percent = Math.round((count / total) * 1000) / 10;
  return `${Number.isInteger(percent) ? percent : percent.toFixed(1)}%`;
};

/**
 * The numbers shown on the delivery cards, counted from these rows.
 * @param records - Tickets in the report.
 * @param summary - Hour and sprint totals for those tickets.
 * @param reviewPercent - Expected review as a share of the development estimate.
 */
export const deliveryCardNumbers = (
  records: DeliveryRecord[],
  summary: DeliverySummary,
  reviewPercent: number = DEFAULT_REVIEW_ESTIMATE_PERCENT,
): DeliveryCardNumbers => ({
  total: records.length,
  worked: records.filter((record) => record.workedInPeriod === true).length,
  released: records.filter((record) => record.releasedInPeriod === true).length,
  inProgress: records.filter((record) => record.inProgressAtPeriodEnd === true).length,
  blocked: records.filter((record) => record.deliveryStatus === "blocked").length,
  cancelled: records.filter((record) => record.deliveryStatus === "cancelled").length,
  ...scheduleShareCounts(records),
  sprints: summary.sprintCount,
  estimatedDevHours: summary.totalEstimatedDevelopmentHours,
  estimatedTestHours: summary.totalEstimatedTestingHours,
  estimatedReviewHours: expectedReviewHours(summary.totalEstimatedDevelopmentHours, reviewPercent),
  totalEstimatedHours: expectedTotalHours(
    { estimatedDevelopmentHours: summary.totalEstimatedDevelopmentHours, estimatedTestingHours: summary.totalEstimatedTestingHours },
    reviewPercent,
  ),
  actualDevHours: summary.totalActualDevelopmentHours ?? null,
  actualTestHours: summary.totalActualTestingHours ?? null,
  actualReviewHours: summary.totalActualReviewHours ?? null,
  totalActualHours: actualTotalHours({
    actualDevelopmentHours: summary.totalActualDevelopmentHours ?? null,
    actualTestingHours: summary.totalActualTestingHours ?? null,
    actualReviewHours: summary.totalActualReviewHours ?? null,
  }),
});

const RELEASE_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/**
 * Release day as shown in the table and the spreadsheet, for example 02 Dec 2026.
 * Uses the calendar day on the timestamp, so a timezone offset does not move it.
 * @param value - Release timestamp from the ticket, or null when there is none.
 */
export const formatDeliveryReleaseDate = (value: string | null | undefined): string => {
  const match = value?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return "-";
  const month = RELEASE_MONTHS[Number(match[2]) - 1];
  if (!month) return "-";
  return `${match[3]} ${month} ${match[1]}`;
};
