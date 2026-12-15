/**
 * Capacity page: Jira hours of a squad's open sprint. One search finds the squad's sub-tasks in the open
 * sprint whose parent is a story or technical story, and adds up each assignee's estimates.
 */
import type { JiraApiCredentials } from "./credentials";
import { JiraApiError } from "./client";
import { hoursFromJiraNumberField } from "./hours";
import { publicJiraErrorMessage } from "./jiraErrors";
import { jqlFieldRef, quoteJql, searchJqlIssues, type SearchJqlIssue } from "./jiraSearch";
import type { SquadJiraConfig } from "./types";

/** Parent issue types whose sub-tasks count (compared without case). */
export const CAPACITY_PARENT_ISSUE_TYPES = ["Story", "Technical Story"] as const;

/** Most sub-tasks read for one squad; more than this marks the result as cut short. */
export const CAPACITY_SUBTASK_LIMIT = 2000;

const SEARCH_PAGE = 100;

/** A squad's open-sprint hours from Jira. */
export type OpenSprintHours = {
  /** Estimate hours per Jira account id (assigned sub-tasks only). */
  hoursByAccount: Record<string, number>;
  /** Hours on sub-tasks with no assignee. */
  unassignedHours: number;
  /** Sub-tasks counted. */
  subtaskCount: number;
  /** True when the squad had more sub-tasks than were read. */
  truncated: boolean;
};

/**
 * JQL for the squad's sub-tasks in an open sprint (the Squad field on the sub-task, as Delivery uses it).
 * @returns The JQL, or null when the project or Squad field is not set up.
 */
export const buildCapacitySubtaskJql = (config: Pick<SquadJiraConfig, "projectKey" | "subtaskSquadFieldId" | "subtaskSquadOptionId">): string | null => {
  const projectKey = config.projectKey.trim().toUpperCase();
  const squadField = jqlFieldRef(config.subtaskSquadFieldId);
  const squadOptionId = config.subtaskSquadOptionId.trim();
  if (!/^[A-Z][A-Z0-9]+$/.test(projectKey) || !squadField || !squadOptionId) return null;
  return [
    `project = ${quoteJql(projectKey)}`,
    "issuetype in subTaskIssueTypes()",
    "sprint in openSprints()",
    "status != Discoped",
    `${squadField} = ${quoteJql(squadOptionId)}`,
  ].join(" AND ");
};

/** Hours of one sub-task: the development estimate field, else the original estimate. */
const subtaskHours = (fields: NonNullable<SearchJqlIssue["fields"]>, developmentFieldId: string): number => {
  const development = developmentFieldId ? hoursFromJiraNumberField(fields[developmentFieldId]) : null;
  if (development !== null) return development;
  const seconds = fields.timeoriginalestimate;
  return typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0 ? seconds / 3600 : 0;
};

const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * Add up the searched sub-tasks per assignee, keeping only those under a story or technical story.
 * @param issues - Search hits (sub-tasks with parent, assignee and estimate fields).
 * @param developmentFieldId - Development estimate field id (may be empty).
 */
export const sumOpenSprintHours = (issues: readonly SearchJqlIssue[], developmentFieldId: string): Omit<OpenSprintHours, "truncated"> => {
  const parentTypes = new Set(CAPACITY_PARENT_ISSUE_TYPES.map((type) => type.toLowerCase()));
  const hoursByAccount: Record<string, number> = {};
  let unassignedHours = 0;
  let subtaskCount = 0;
  const seen = new Set<string>();
  for (const issue of issues) {
    const key = issue.key?.trim().toUpperCase();
    const fields = issue.fields;
    if (!key || !fields || seen.has(key)) continue;
    const parent = fields.parent as { fields?: { issuetype?: { name?: string } } } | null | undefined;
    const parentType = parent?.fields?.issuetype?.name?.trim().toLowerCase() ?? "";
    if (!parentTypes.has(parentType)) continue;
    seen.add(key);
    subtaskCount += 1;
    const hours = subtaskHours(fields, developmentFieldId);
    const accountId = fields.assignee?.accountId?.trim();
    if (accountId) hoursByAccount[accountId] = (hoursByAccount[accountId] ?? 0) + hours;
    else unassignedHours += hours;
  }
  for (const accountId of Object.keys(hoursByAccount)) hoursByAccount[accountId] = round2(hoursByAccount[accountId]);
  return { hoursByAccount, unassignedHours: round2(unassignedHours), subtaskCount };
};

/**
 * Read the squad's open-sprint sub-task hours from Jira (one paged search, read only).
 * @throws JiraApiError 400 when the squad's Jira project or Squad field is not set up, 502 when the search fails.
 */
export const loadOpenSprintSubtaskHours = async (
  credentials: JiraApiCredentials,
  config: SquadJiraConfig,
): Promise<OpenSprintHours> => {
  const jql = buildCapacitySubtaskJql(config);
  if (!jql) {
    throw new JiraApiError("Set the Jira project, Squad field and Squad option under People & Jira first.", 400);
  }
  const developmentFieldId = config.parentStoryFields.developmentEstimateHours.trim();
  const fields = ["parent", "assignee", "timeoriginalestimate"];
  if (developmentFieldId) fields.push(developmentFieldId);
  const issues = await searchJqlIssues(credentials, jql, SEARCH_PAGE, { fields, maxIssues: CAPACITY_SUBTASK_LIMIT + 1 });
  if (!issues) {
    throw new JiraApiError(publicJiraErrorMessage(502, "Could not read the open sprint from Jira."), 502);
  }
  const truncated = issues.length > CAPACITY_SUBTASK_LIMIT;
  return { ...sumOpenSprintHours(issues.slice(0, CAPACITY_SUBTASK_LIMIT), developmentFieldId), truncated };
};
