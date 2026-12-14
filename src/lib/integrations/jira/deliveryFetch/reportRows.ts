/** Delivery report row helpers: epic children pulled into the search, and list rows with their period flags cleared. */
import type { JiraApiCredentials } from "../credentials";
import { excludedDeliveryTypeJql, type DeliveryRecord } from "../deliveryReport";
import { searchShells, type IssueShell } from "./shells";

/**
 * List rows do not know worked or released until the detail batches return.
 * @param record - Row built from the search hit.
 */
export const clearPeriodFlags = (record: DeliveryRecord): DeliveryRecord => ({
  ...record,
  workedInPeriod: null,
  releasedInPeriod: null,
  completedInPeriod: null,
  createdInPeriod: null,
  completedNotReleased: null,
  inProgressAtPeriodEnd: null,
  children: record.children.map((child) => ({
    ...child,
    workedInPeriod: null,
    releasedInPeriod: null,
  })),
});

/**
 * Direct children of epics already in this search. One batched parent query per chunk, not one call per epic.
 * Children keep their own status, dates, and hours. The epic itself is not a report row.
 * @param credentials - Signed-in Jira credentials.
 * @param known - Issues already found. Children are added here.
 * @param developmentFieldId - Development estimate field.
 * @param testingFieldId - Testing estimate field.
 * @param squadClause - Squad JQL, so another squad's children are not pulled in.
 * @param squadGate - Drops a child whose Squad field is empty or a different squad.
 */
export const expandEpicChildren = async (
  credentials: JiraApiCredentials,
  known: Map<string, IssueShell>,
  developmentFieldId: string,
  testingFieldId: string,
  squadClause: string,
  squadGate: { fieldId: string; optionId: string; source: "squad-search" | "parent-check" } | undefined,
  excludedIssueTypes: readonly string[],
): Promise<void> => {
  const expanded = new Set<string>();
  for (let depth = 0; depth < 3; depth += 1) {
    const epicKeys = [...known.values()]
      .filter((shell) => shell.issueType.trim().toLowerCase() === "epic" && !expanded.has(shell.key))
      .map((shell) => shell.key);
    if (epicKeys.length === 0) return;
    for (const key of epicKeys) expanded.add(key);
    for (let index = 0; index < epicKeys.length; index += 40) {
      const chunk = epicKeys.slice(index, index + 40);
      const found = await searchShells(
        credentials,
        `parent in (${chunk.join(", ")}) AND ${squadClause} AND issuetype not in subTaskIssueTypes() AND ${excludedDeliveryTypeJql(excludedIssueTypes)} ORDER BY key ASC`,
        developmentFieldId,
        testingFieldId,
        undefined,
        squadGate,
        false,
        false,
        excludedIssueTypes,
      );
      for (const shell of found.shells) {
        if (!known.has(shell.key)) known.set(shell.key, shell);
      }
    }
  }
};
