/** Assembling the full delivery report and settling which rows stay in it. */

import type { DeliveryIssueInput, DeliveryMode, DeliveryRecord, DeliveryReport } from "./types";
import { buildDeliveryRecords } from "./records";
import { compareDeliveryRecords } from "./sorting";
import { summarizeDeliveryRecords } from "./summary";

/**
 * Build the report rows and the summary from issues already read from Jira.
 * @param input - Period, issues, and flags from the fetch.
 */
export const assembleDeliveryReport = (input: {
  mode: DeliveryMode;
  from: string;
  to: string;
  issues: DeliveryIssueInput[];
  stillWorkingIssues?: DeliveryIssueInput[];
  overlappingSprintIds: number[];
  truncated: boolean;
  warnings: string[];
  nowIso: string;
  trustSearchKeys?: string[];
  trustStillWorkingKeys?: string[];
  excludedIssueTypes?: readonly string[];
}): DeliveryReport => {
  const sprintIds = new Set(input.overlappingSprintIds);
  const excludedIssueTypes = input.excludedIssueTypes ?? [];
  const records = buildDeliveryRecords(
    input.issues,
    input.mode,
    input.from,
    input.to,
    sprintIds,
    input.nowIso,
    input.trustSearchKeys ? new Set(input.trustSearchKeys) : undefined,
    excludedIssueTypes,
  );
  const stillWorking = buildDeliveryRecords(
    input.stillWorkingIssues ?? [],
    input.mode,
    input.from,
    input.to,
    sprintIds,
    input.nowIso,
    input.trustStillWorkingKeys ? new Set(input.trustStillWorkingKeys) : undefined,
    excludedIssueTypes,
  );
  const settled = input.trustSearchKeys || input.trustStillWorkingKeys
    ? { records, stillWorking }
    : settleDeliveryRows([...records, ...stillWorking]);
  return {
    mode: input.mode,
    from: input.from,
    to: input.to,
    truncated: input.truncated,
    warnings: input.warnings,
    records: settled.records,
    overlappingSprintIds: input.overlappingSprintIds,
    stillWorking: settled.stillWorking,
    summary: summarizeDeliveryRecords(settled.records, settled.stillWorking.length),
  };
};

/**
 * Keep each qualifying issue once. In-progress rows stay in the main list and are also returned for that count.
 * A row whose flags are still null has not been read yet and stays.
 * Rows that were not worked or released in the period are dropped.
 * @param rows - Candidates after details.
 */
export const settleDeliveryRows = (
  rows: DeliveryRecord[],
  _stillKeys?: ReadonlySet<string>,
): { records: DeliveryRecord[]; stillWorking: DeliveryRecord[] } => {
  const seen = new Set<string>();
  const records: DeliveryRecord[] = [];
  for (const row of rows) {
    if (seen.has(row.key)) continue;
    const undecided = row.workedInPeriod == null && row.releasedInPeriod == null;
    const include = undecided || row.workedInPeriod === true || row.releasedInPeriod === true;
    if (!include) continue;
    seen.add(row.key);
    records.push(row);
  }
  records.sort(compareDeliveryRecords);
  const stillWorking = records.filter((row) => row.inProgressAtPeriodEnd === true);
  return { records, stillWorking };
};
