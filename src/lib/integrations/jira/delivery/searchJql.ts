/** JQL builders for the delivery report search. */

import { quoteJql } from "../jql";
import { dayAfter } from "./dates";

const quoteDeliveryType = (name: string): string => quoteJql(name);

/**
 * JQL piece that drops automation and design titles, and the saved issue types the delivery report does not show.
 * @param excludedIssueTypes - Issue type names saved on the squad Jira config.
 */
export const excludedDeliveryTypeJql = (excludedIssueTypes: readonly string[] = []): string => {
  const names: string[] = [];
  const seen = new Set<string>();
  for (const item of excludedIssueTypes) {
    const name = item.trim();
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    names.push(name);
  }
  const typeClause =
    names.length > 0 ? `issuetype not in (${names.map((name) => quoteDeliveryType(name)).join(", ")}) AND ` : "";
  return `${typeClause}summary !~ "automation" AND summary !~ "design"`;
};

/**
 * Candidate JQL for the period. Jira search on this site returns nothing for `status CHANGED`,
 * so this finds tickets updated in the dates or sitting in a sprint that overlaps them.
 * The changelog then sets worked and released.
 * @param from - Range start, yyyy-MM-dd.
 * @param to - Range end, yyyy-MM-dd.
 * @param sprintIds - Sprint ids that overlap the range.
 */
export const deliveryOutcomeJql = (from: string, to: string, sprintIds: number[] = []): string => {
  const until = dayAfter(to);
  const terms = [`(updated >= "${from}" AND updated < "${until}")`];
  const ids = [...new Set(sprintIds.filter((id) => Number.isInteger(id) && id > 0))];
  if (ids.length > 0) terms.push(`sprint in (${ids.join(", ")})`);
  return `(${terms.join(" OR ")})`;
};

/**
 * JQL for this squad's issues that may have been worked or released inside the dates.
 * Epics, stories, bugs, tasks, and technical tasks are each their own row. The changelog decides the flags.
 * @param input - Project, squad clause, dates, overlapping sprints, and whether to read parents or subtasks.
 */
export const buildDeliverySearchJql = (input: {
  projectKey: string;
  squadClause: string;
  scope: "parent" | "subtask";
  from: string;
  to: string;
  sprintIds?: number[];
  excludedIssueTypes?: readonly string[];
}): string | null => {
  const projectKey = input.projectKey.trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9]+$/.test(projectKey)) return null;
  const squadClause = input.squadClause.trim();
  if (!squadClause || !/^\d{4}-\d{2}-\d{2}$/.test(input.from) || !/^\d{4}-\d{2}-\d{2}$/.test(input.to)) return null;
  const typeClause = input.scope === "subtask" ? "issuetype in subTaskIssueTypes()" : "issuetype not in subTaskIssueTypes()";
  return `project = "${projectKey}" AND ${typeClause} AND ${excludedDeliveryTypeJql(input.excludedIssueTypes)} AND ${squadClause} AND ${deliveryOutcomeJql(input.from, input.to, input.sprintIds ?? [])} ORDER BY updated DESC`;
};
