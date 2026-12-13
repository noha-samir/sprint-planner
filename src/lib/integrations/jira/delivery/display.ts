/** Display helpers: report notes, schedule labels, card numbers, shares, and the release date format. */

import type { DeliveryCardNumbers, DeliveryRecord, DeliveryScheduleShares, DeliverySummary } from "./types";
import { addHours } from "./summary";

export const DELIVERY_ESTIMATE_NOTE =
  "Estimated hours are the Development and Testing estimate fields. Dev is the development estimate. Test is the testing estimate. Total is those two added. An empty field is -, not zero. Logged worklogs stay hidden.";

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
 */
export const deliveryCardNumbers = (records: DeliveryRecord[], summary: DeliverySummary): DeliveryCardNumbers => ({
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
  totalEstimatedHours: addHours(summary.totalEstimatedDevelopmentHours, summary.totalEstimatedTestingHours),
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
