/**
 * Capacity page: Jira hours of a squad's open sprint. One search finds every issue of the squad in the open sprint
 * (sub-tasks, stories, technical tasks, spikes and any other type except epics) and adds up, per person:
 * - development hours (Development Estimate, else Original Estimate) for the issue's assignee;
 * - testing hours (Testing Estimate) for the issue's QC engineer.
 * A parent's own hours are skipped when its sub-tasks in the sprint carry that kind of hours, so work is not counted
 * twice. Only issues in a counted status are read.
 */
import type { JiraApiCredentials } from "./credentials";
import { JiraApiError } from "./client";
import { hoursFromJiraNumberField } from "./hours";
import { publicJiraErrorMessage } from "./jiraErrors";
import { jqlFieldRef, quoteJql, searchJqlIssues, type SearchJqlIssue } from "./jiraSearch";
import type { SquadJiraConfig } from "./types";
import { isCountedCapacityStatus, type JiraStoryKeys } from "./capacityStatuses";

export { CAPACITY_COUNTED_STATUSES, isCountedCapacityStatus } from "./capacityStatuses";
export type { JiraStoryKeys } from "./capacityStatuses";

/** Most issues read for one squad; more than this marks the result as cut short. */
export const CAPACITY_ISSUE_LIMIT = 2000;

const SEARCH_PAGE = 100;

/** A squad's open-sprint hours from Jira. */
export type OpenSprintHours = {
  /** Development and testing hours per Jira account id. */
  hoursByAccount: Record<string, number>;
  /** Hours with nobody to count them for (no assignee, or no QC engineer for testing hours). */
  unassignedHours: number;
  /** Issues counted (the stored column keeps its first name, subtaskCount). */
  subtaskCount: number;
  /** True when the squad had more issues than were read. */
  truncated: boolean;
  /** Stories (top-level issue keys) whose hours Jira counted, per kind, so the planner does not count them again. */
  storyKeys: JiraStoryKeys;
};

/** The fields the hours are read from. */
export type CapacityFieldIds = {
  /** Development Estimate (hours); empty when not set up. */
  development: string;
  /** Testing Estimate (hours); empty when not set up. */
  testing: string;
  /** QC Engineer; empty when not set up. */
  qcEngineer: string;
  /** True when QC Engineer is a user field (account id); a text name cannot be matched to a person. */
  qcEngineerIsUser: boolean;
};

/**
 * JQL for the squad's issues in its sprint (the Squad field, as Delivery uses it), epics left out.
 * Statuses are filtered after the search, so a status name the site does not use cannot break the query.
 * @param sprintId - The squad's current Jira sprint (the one most of its board's stories are in); without it, every
 *   open sprint is read.
 * @returns The JQL, or null when the project or Squad field is not set up.
 */
export const buildCapacityIssueJql = (
  config: Pick<SquadJiraConfig, "projectKey" | "subtaskSquadFieldId" | "subtaskSquadOptionId">,
  sprintId?: number | null,
): string | null => {
  const projectKey = config.projectKey.trim().toUpperCase();
  const squadField = jqlFieldRef(config.subtaskSquadFieldId);
  const squadOptionId = config.subtaskSquadOptionId.trim();
  if (!/^[A-Z][A-Z0-9]+$/.test(projectKey) || !squadField || !squadOptionId) return null;
  return [
    `project = ${quoteJql(projectKey)}`,
    typeof sprintId === "number" && Number.isInteger(sprintId) && sprintId > 0 ? `sprint = ${sprintId}` : "sprint in openSprints()",
    "issuetype != Epic",
    `${squadField} = ${quoteJql(squadOptionId)}`,
  ].join(" AND ");
};

type Fields = NonNullable<SearchJqlIssue["fields"]>;

const developmentHours = (fields: Fields, ids: CapacityFieldIds): number => {
  const development = ids.development ? hoursFromJiraNumberField(fields[ids.development]) : null;
  if (development !== null) return development;
  const seconds = fields.timeoriginalestimate;
  return typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0 ? seconds / 3600 : 0;
};

const testingHours = (fields: Fields, ids: CapacityFieldIds): number =>
  (ids.testing ? hoursFromJiraNumberField(fields[ids.testing]) : null) ?? 0;

const qcEngineerAccount = (fields: Fields, ids: CapacityFieldIds): string | null => {
  if (!ids.qcEngineer || !ids.qcEngineerIsUser) return null;
  const value = fields[ids.qcEngineer] as { accountId?: unknown } | Array<{ accountId?: unknown }> | null | undefined;
  const first = Array.isArray(value) ? value[0] : value;
  return typeof first?.accountId === "string" && first.accountId.trim() ? first.accountId.trim() : null;
};

const round2 = (value: number) => Math.round(value * 100) / 100;

type Counted = {
  key: string;
  parentKey: string | null;
  isSubtask: boolean;
  assignee: string | null;
  qcEngineer: string | null;
  development: number;
  testing: number;
};

/**
 * Add up the searched issues per person.
 * @param issues - Search hits (issue type, status, parent, assignee and the estimate fields).
 * @param ids - Estimate and QC engineer field ids.
 */
export const sumOpenSprintHours = (
  issues: readonly SearchJqlIssue[],
  ids: CapacityFieldIds,
): Omit<OpenSprintHours, "truncated"> => {
  const counted: Counted[] = [];
  const seen = new Set<string>();
  for (const issue of issues) {
    const key = issue.key?.trim().toUpperCase();
    const fields = issue.fields;
    if (!key || !fields || seen.has(key)) continue;
    seen.add(key);
    const status = (fields.status as { name?: string } | undefined)?.name;
    if (!isCountedCapacityStatus(status)) continue;
    const issueType = fields.issuetype as { subtask?: boolean; name?: string } | undefined;
    if (issueType?.name?.trim().toLowerCase() === "epic") continue;
    const parent = fields.parent as { key?: string } | null | undefined;
    counted.push({
      key,
      parentKey: parent?.key?.trim().toUpperCase() || null,
      isSubtask: Boolean(issueType?.subtask),
      assignee: fields.assignee?.accountId?.trim() || null,
      qcEngineer: qcEngineerAccount(fields, ids),
      development: developmentHours(fields, ids),
      testing: testingHours(fields, ids),
    });
  }

  // A parent whose sub-tasks carry hours of a kind is counted through them, not again on itself.
  const parentsWithDevelopment = new Set<string>();
  const parentsWithTesting = new Set<string>();
  for (const row of counted) {
    if (!row.isSubtask || !row.parentKey) continue;
    if (row.development > 0) parentsWithDevelopment.add(row.parentKey);
    if (row.testing > 0) parentsWithTesting.add(row.parentKey);
  }

  const hoursByAccount: Record<string, number> = {};
  let unassignedHours = 0;
  const developmentStories = new Set<string>();
  const testingStories = new Set<string>();
  const storyOf = (row: Counted) => (row.isSubtask && row.parentKey ? row.parentKey : row.key);
  const add = (accountId: string | null, hours: number) => {
    if (hours <= 0) return;
    if (accountId) hoursByAccount[accountId] = (hoursByAccount[accountId] ?? 0) + hours;
    else unassignedHours += hours;
  };
  for (const row of counted) {
    if (row.development > 0) developmentStories.add(storyOf(row));
    if (row.testing > 0) testingStories.add(storyOf(row));
    if (row.isSubtask || !parentsWithDevelopment.has(row.key)) add(row.assignee, row.development);
    if (row.isSubtask || !parentsWithTesting.has(row.key)) add(row.qcEngineer, row.testing);
  }
  for (const accountId of Object.keys(hoursByAccount)) hoursByAccount[accountId] = round2(hoursByAccount[accountId]);
  return {
    hoursByAccount,
    unassignedHours: round2(unassignedHours),
    subtaskCount: counted.length,
    storyKeys: { development: [...developmentStories].sort(), testing: [...testingStories].sort() },
  };
};

/**
 * Read the squad's open-sprint hours from Jira (one paged search, read only).
 * @throws JiraApiError 400 when the squad's Jira project or Squad field is not set up, 502 when the search fails.
 */
export const loadOpenSprintHours = async (
  credentials: JiraApiCredentials,
  config: SquadJiraConfig,
  /** The squad's current Jira sprint; null reads every open sprint. */
  sprintId: number | null = null,
): Promise<OpenSprintHours> => {
  const jql = buildCapacityIssueJql(config, sprintId);
  if (!jql) {
    throw new JiraApiError("Set the Jira project, Squad field and Squad option under People & Jira first.", 400);
  }
  const ids: CapacityFieldIds = {
    development: config.parentStoryFields.developmentEstimateHours.trim(),
    testing: config.parentStoryFields.testingEstimateHours.trim(),
    qcEngineer: config.parentStoryFields.qcEngineer.trim(),
    qcEngineerIsUser: config.qcEngineerFieldIsUser,
  };
  const fields = ["issuetype", "status", "parent", "assignee", "timeoriginalestimate"];
  for (const id of [ids.development, ids.testing, ids.qcEngineer]) if (id) fields.push(id);
  const issues = await searchJqlIssues(credentials, jql, SEARCH_PAGE, { fields, maxIssues: CAPACITY_ISSUE_LIMIT + 1 });
  if (!issues) {
    throw new JiraApiError(publicJiraErrorMessage(502, "Could not read the open sprint from Jira."), 502);
  }
  const truncated = issues.length > CAPACITY_ISSUE_LIMIT;
  return { ...sumOpenSprintHours(issues.slice(0, CAPACITY_ISSUE_LIMIT), ids), truncated };
};
