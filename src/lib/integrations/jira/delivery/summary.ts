/** Hour totals, estimate and actual roll-ups from children, and the report summary counts. */

import type { ChildEstimate, DeliveryRecord, DeliverySummary, RolledHours } from "./types";

/**
 * Add two hour figures. Both missing stays missing. A missing side is not treated as zero unless the other side exists.
 * @param left - Hours, or null when unknown.
 * @param right - Hours, or null when unknown.
 */
export const addHours = (left: number | null, right: number | null): number | null => {
  if (left == null && right == null) return null;
  return Math.round(((left ?? 0) + (right ?? 0)) * 100) / 100;
};

const ROLLED_FIELDS = ["development", "testing", "developmentActual", "testingActual", "review"] as const;

/**
 * Estimate and actual hours for one ticket. A filled field on the ticket wins.
 * An empty field uses the same field on its children, and those children do the same with their own children.
 * The caller passes only children that belong to this squad.
 * @param issues - The ticket and the squad's descendants that have already been read.
 * @param key - Ticket to total.
 */
export const hoursFromChildren = (issues: ChildEstimate[], key: string): RolledHours => {
  const byKey = new Map(issues.map((issue) => [issue.key.trim().toUpperCase(), issue]));
  const childrenOf = new Map<string, string[]>();
  for (const issue of issues) {
    const parentKey = issue.parentKey?.trim().toUpperCase() ?? "";
    if (!parentKey) continue;
    const children = childrenOf.get(parentKey) ?? [];
    children.push(issue.key.trim().toUpperCase());
    childrenOf.set(parentKey, children);
  }
  const memo = new Map<string, RolledHours>();
  const visit = (current: string): RolledHours => {
    const saved = memo.get(current);
    if (saved) return saved;
    const issue = byKey.get(current);
    const own: RolledHours = {
      development: issue?.development ?? null,
      testing: issue?.testing ?? null,
      developmentActual: issue?.developmentActual ?? null,
      testingActual: issue?.testingActual ?? null,
      review: issue?.review ?? null,
    };
    memo.set(current, own);
    const children = childrenOf.get(current) ?? [];
    if (children.length === 0) return own;
    const rolled = { ...own };
    for (const field of ROLLED_FIELDS) {
      rolled[field] = own[field] ?? sumField(children.map((child) => visit(child)[field]));
    }
    memo.set(current, rolled);
    return rolled;
  };
  return visit(key.trim().toUpperCase());
};

const sumField = (values: Array<number | null>): number | null =>
  values.reduce<number | null>((total, value) => addHours(total, value), null);

const averageDays = (values: Array<number | null>): number | null => {
  const present = values.filter((value): value is number => value != null);
  if (present.length === 0) return null;
  const total = present.reduce((sum, value) => sum + value, 0);
  return Math.round((total / present.length) * 10) / 10;
};

/**
 * Summary counted from main rows only, so Epic children are not counted again.
 * @param records - Report rows.
 */
const recordsForHourTotals = (records: DeliveryRecord[]): DeliveryRecord[] => {
  const keys = new Set(records.map((record) => record.key.trim().toUpperCase()));
  return records.filter((record) => {
    const parentKey = (record.parentKey ?? record.parentEpicKey)?.trim().toUpperCase() ?? "";
    return !parentKey || !keys.has(parentKey);
  });
};

/**
 * Count report rows by status, outcome and schedule, and total their hours and average durations.
 * Hour totals skip child rows whose parent is also in the list.
 * @param stillWorking - Passed through as the "still working" count.
 */
export const summarizeDeliveryRecords = (records: DeliveryRecord[], stillWorking = 0): DeliverySummary => {
  const hourRecords = recordsForHourTotals(records);
  const sprintKeys = new Set<string>();
  for (const record of records) {
    for (const name of record.sprintNames) {
      sprintKeys.add(name.trim().toLowerCase());
    }
  }
  return {
    recordCount: records.length,
    fullyReleased: records.filter((record) => record.deliveryStatus === "fully-released").length,
    partiallyReleased: records.filter((record) => record.deliveryStatus === "partially-released").length,
    completedNotReleased: records.filter((record) => record.completedNotReleased === true).length,
    inProgress: records.filter((record) => record.deliveryStatus === "in-progress").length,
    backlog: records.filter((record) => record.deliveryStatus === "backlog").length,
    noStatus: records.filter((record) => record.deliveryStatus === "no-status").length,
    otherStatus: records.filter((record) => record.deliveryStatus === "other").length,
    blocked: records.filter((record) => record.outcome === "blocked").length,
    cancelled: records.filter((record) => record.outcome === "cancelled").length,
    notReleased: records.filter((record) => record.releaseStatus === "not-released").length,
    workedInPeriod: records.filter((record) => record.workedInPeriod === true).length,
    releasedInPeriod: records.filter((record) => record.releasedInPeriod === true).length,
    completedInPeriod: records.filter((record) => record.completedInPeriod === true).length,
    inProgressAtPeriodEnd: records.filter((record) => record.inProgressAtPeriodEnd === true).length,
    shipped: records.filter((record) => record.outcome === "shipped").length,
    onTime: records.filter((record) => record.scheduleMark === "on-time").length,
    carriedOverCount: records.filter((record) => record.scheduleMark === "carried-over").length,
    returnedToBacklog: records.filter((record) => record.outcome === "returned-to-backlog").length,
    stillWorking,
    totalEstimatedDevelopmentHours: sumField(hourRecords.map((record) => record.estimatedDevelopmentHours)),
    totalEstimatedTestingHours: sumField(hourRecords.map((record) => record.estimatedTestingHours)),
    totalActualDevelopmentHours: sumField(hourRecords.map((record) => record.actualDevelopmentHours ?? null)),
    totalActualTestingHours: sumField(hourRecords.map((record) => record.actualTestingHours ?? null)),
    totalActualReviewHours: sumField(hourRecords.map((record) => record.actualReviewHours ?? null)),
    averageDevelopmentDurationDays: averageDays(records.map((record) => record.developmentDurationDays)),
    averageTestingDurationDays: averageDays(records.map((record) => record.testingDurationDays)),
    averageLifecycleDurationDays: averageDays(records.map((record) => record.lifecycleDurationDays)),
    sprintCount: sprintKeys.size,
  };
};
