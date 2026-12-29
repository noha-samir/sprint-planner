/**
 * J-1: hours fields Jira needs before a status change. `checkTransitionHours` lists what a Push would leave empty
 * (for the Push dialog); `applyTransitionHours` writes the typed values and each story's sums (a story's actual and
 * review hours are the sum of its sub-tasks) before the status changes. Which status needs which field comes from
 * the shared rules (src/lib/settings/jiraHoursRules.ts); each field's Jira id comes from the squad (Squad → Jira fields).
 */
import type { Task } from "@/lib/scheduler/types";
import {
  hasJiraHoursRules,
  isSummedJiraHoursField,
  JIRA_HOURS_FIELDS,
  jiraHoursFieldsNeededFor,
  type JiraHoursFieldKey,
  type JiraHoursRules,
  type TransitionHoursAsk,
  type TransitionHoursStory,
  type TransitionHoursValues,
} from "@/lib/settings/jiraHoursRules";
import { requireJiraApiCredentials } from "@/lib/authz/sessionJiraCredentials";
import { JiraApiError, jiraFetch } from "./client";
import type { JiraApiCredentials } from "./credentials";
import { parseJiraIssueKey } from "./issueKey";
import { jiraWriteErrorMessage } from "./jiraErrors";
import { quoteJql, searchJqlIssues } from "./jiraSearch";
import { jiraStatusForwardRank } from "./statusWalk";
import { statusToPushFor, subtaskFinalTargets } from "./pushCheck";
import { roleFromSubtaskSummary } from "./discoverSubtasks";
import { taskHasJiraDevWork } from "./syncEligibility";
import type { SquadJiraConfig } from "./types";

/**
 * Jira field id of each hours field for this squad ("" when not set), from its Jira settings (Squad → Jira fields).
 * An actual field the squad has not set falls back to the older shared id (saved before the ids moved to each squad).
 * @param rules - Shared rules; only their older shared ids are used here.
 * @param squadConfig - The squad's Jira settings.
 */
export const jiraHoursFieldIds = (
  rules: Pick<JiraHoursRules, "fieldIds">,
  squadConfig: SquadJiraConfig,
): Record<JiraHoursFieldKey, string> => {
  const own = squadConfig.parentStoryFields;
  const ownOr = (value: string | undefined, shared: string) => (value ?? "").trim() || shared.trim();
  return {
    developmentEstimate: own.developmentEstimateHours.trim(),
    testingEstimate: own.testingEstimateHours.trim(),
    developmentActual: ownOr(own.developmentActualHours, rules.fieldIds.developmentActual),
    testingActual: ownOr(own.testingActualHours, rules.fieldIds.testingActual),
    reviewTime: ownOr(own.reviewTimeHours, rules.fieldIds.reviewTime),
  };
};

const sameStatus = (left: string, right: string) => left.trim().toLowerCase() === right.trim().toLowerCase();

/**
 * Rule statuses a move from `from` to `to` enters: the target, and those Push walks through on the way (forward
 * path ranks after `from`, up to `to`). Nothing when the issue is already there.
 */
export const statusesEntered = (from: string, to: string, ruleStatuses: readonly string[]): string[] => {
  if (!to.trim() || sameStatus(from, to)) return [];
  const fromRank = jiraStatusForwardRank(from);
  const toRank = jiraStatusForwardRank(to);
  return ruleStatuses.filter((status) => {
    if (sameStatus(status, to)) return true;
    const rank = jiraStatusForwardRank(status);
    return fromRank !== null && toRank !== null && rank !== null && rank > fromRank && rank <= toRank;
  });
};

const ruleStatusesOf = (rules: JiraHoursRules): string[] => [...new Set(JIRA_HOURS_FIELDS.flatMap((field) => rules.neededFor[field.key]))];

/** A number of hours from a Jira field value, or null when empty. */
const hoursValue = (value: unknown): number | null => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
};

type IssueHours = {
  key: string;
  summary: string;
  status: string;
  /** Issue type name ("" when not read). */
  issueType: string;
  values: Partial<Record<JiraHoursFieldKey, number | null>>;
};

const readHours = (fields: Record<string, unknown> | undefined, ids: Record<JiraHoursFieldKey, string>) =>
  Object.fromEntries(
    JIRA_HOURS_FIELDS.filter((field) => ids[field.key]).map((field) => [field.key, hoursValue(fields?.[ids[field.key]])]),
  ) as IssueHours["values"];

const idList = (ids: Record<JiraHoursFieldKey, string>) => [...new Set(Object.values(ids).filter(Boolean))];

/** The story's status and hours fields. */
const readStoryHours = async (credentials: JiraApiCredentials, key: string, ids: Record<JiraHoursFieldKey, string>): Promise<IssueHours> => {
  const fields = ["summary", "status", ...idList(ids)].join(",");
  const response = await jiraFetch(credentials, `/issue/${encodeURIComponent(key)}?fields=${encodeURIComponent(fields)}`);
  if (!response.ok) {
    await response.text().catch(() => "");
    throw new JiraApiError(`Could not read ${key} from Jira (${response.status}).`, response.status);
  }
  const body = (await response.json()) as { fields?: Record<string, unknown> & { summary?: string; status?: { name?: string } } };
  return {
    key,
    summary: body.fields?.summary ?? "",
    status: body.fields?.status?.name ?? "",
    issueType: "",
    values: readHours(body.fields, ids),
  };
};

/** Every sub-task of the story with its status and hours fields, in key order. */
const readSubtaskHours = async (credentials: JiraApiCredentials, parentKey: string, ids: Record<JiraHoursFieldKey, string>): Promise<IssueHours[]> => {
  const issues = await searchJqlIssues(credentials, `parent = ${quoteJql(parentKey)} ORDER BY key ASC`, 100, {
    fields: ["summary", "status", "issuetype", ...idList(ids)],
  });
  if (!issues) throw new JiraApiError(`Could not read the sub-tasks of ${parentKey} from Jira.`, 502);
  return issues
    .filter((issue) => issue.key)
    .map((issue) => {
      const fields = issue.fields as
        | (Record<string, unknown> & { summary?: string; status?: { name?: string } | null; issuetype?: { name?: string } | null })
        | undefined;
      return {
        key: issue.key!,
        summary: fields?.summary ?? "",
        status: fields?.status?.name ?? "",
        issueType: fields?.issuetype?.name ?? "",
        values: readHours(fields, ids),
      };
    });
};

/**
 * What a Push of `task` would leave empty in Jira and Jira needs for the status change: the story's fields, and when
 * the story reaches a final status each sub-task that moves to its own (Done or Production; Closed). A story with sub-tasks takes its actual and review hours as their
 * sum, so those are asked per sub-task. Estimates Push writes itself (the story's, and Development Estimate on
 * [FE]/[BE]/[Android]/[IOS] sub-tasks) are not asked.
 * @returns The asks, or null when nothing is missing (or no rules are set).
 */
export const checkTransitionHours = async (
  task: Task,
  squadConfig: SquadJiraConfig,
  rules: JiraHoursRules,
  scope?: { squadId?: string | null; email?: string },
): Promise<TransitionHoursStory | null> => {
  if (!hasJiraHoursRules(rules)) return null;
  const parentKey = parseJiraIssueKey(task.storyLink);
  if (!parentKey) return null;
  const ids = jiraHoursFieldIds(rules, squadConfig);
  const credentials = await requireJiraApiCredentials(scope?.squadId, scope?.email);
  const ruleStatuses = ruleStatusesOf(rules);
  const story = await readStoryHours(credentials, parentKey, ids);
  const subtasks = await readSubtaskHours(credentials, parentKey, ids);

  const asks: TransitionHoursAsk[] = [];
  const asked = new Set<string>();
  const ask = (issue: IssueHours, field: JiraHoursFieldKey, label: string) => {
    const id = `${issue.key}|${field}`;
    if (asked.has(id) || issue.values[field] !== null) return;
    asked.add(id);
    asks.push({ issueKey: issue.key, issueLabel: label, field });
  };
  const summedOnStory: JiraHoursFieldKey[] = [];
  const configured = (field: JiraHoursFieldKey) => Boolean(ids[field]);

  const storyTarget = statusToPushFor(task, subtasks.map((subtask) => subtask.status));
  const storyNeeds = jiraHoursFieldsNeededFor(rules, statusesEntered(story.status, storyTarget, ruleStatuses)).filter(configured);
  for (const field of storyNeeds) {
    if (isSummedJiraHoursField(field) && subtasks.length > 0) {
      summedOnStory.push(field);
      subtasks.forEach((subtask) => ask(subtask, field, subtask.summary || subtask.key));
    } else if (field === "testingEstimate" || (field === "developmentEstimate" && taskHasJiraDevWork(task))) {
      continue; // Push writes these on the story itself.
    } else {
      ask(story, field, "Story");
    }
  }

  const finalTargets = await subtaskFinalTargets(credentials, parentKey, storyTarget, subtasks);
  if (finalTargets.size > 0) {
    for (const subtask of subtasks) {
      const goal = finalTargets.get(subtask.key);
      if (!goal) continue;
      const needs = jiraHoursFieldsNeededFor(rules, statusesEntered(subtask.status, goal, ruleStatuses)).filter(configured);
      for (const field of needs) {
        if (field === "developmentEstimate" && roleFromSubtaskSummary(subtask.summary)) continue; // Push writes it.
        ask(subtask, field, subtask.summary || subtask.key);
      }
    }
  }

  return asks.length > 0 ? { taskId: task.id, parentKey, asks, summedOnStory } : null;
};

/** Write one issue's fields; returns Jira's reason when refused (the field may only be on the status-change screen). */
const writeFields = async (credentials: JiraApiCredentials, key: string, fields: Record<string, number>): Promise<string | null> => {
  const response = await jiraFetch(credentials, `/issue/${encodeURIComponent(key)}`, {
    method: "PUT",
    body: JSON.stringify({ fields }),
  });
  if (response.ok) return null;
  return jiraWriteErrorMessage(response, `Could not save hours on ${key}`);
};

/** What `applyTransitionHours` did. */
export type AppliedTransitionHours = {
  /** Values Jira did not take as an edit, by issue key (Jira field id → hours): sent again with the status change. */
  pendingByIssue: Record<string, Record<string, number>>;
  warnings: string[];
};

/**
 * Write the hours typed in the Push dialog, then set the story's actual and review hours to the sum of its sub-tasks
 * (only when a sub-task has a value, and only when the sum differs from Jira). Runs before the status change.
 * @param values - Issue key → field → hours, from the dialog (may be empty: the sums are still kept up to date).
 */
export const applyTransitionHours = async (
  credentials: JiraApiCredentials,
  parentKey: string,
  values: TransitionHoursValues,
  rules: JiraHoursRules,
  squadConfig: SquadJiraConfig,
): Promise<AppliedTransitionHours> => {
  const ids = jiraHoursFieldIds(rules, squadConfig);
  const pendingByIssue: AppliedTransitionHours["pendingByIssue"] = {};
  const warnings: string[] = [];
  const summedIds = JIRA_HOURS_FIELDS.filter((field) => field.summed && ids[field.key]);
  if (summedIds.length === 0 && Object.keys(values).length === 0) return { pendingByIssue, warnings };

  for (const [issueKey, typed] of Object.entries(values)) {
    const fields: Record<string, number> = {};
    for (const field of JIRA_HOURS_FIELDS) {
      const hours = typed[field.key];
      if (hours !== undefined && ids[field.key]) fields[ids[field.key]] = hours;
    }
    if (Object.keys(fields).length === 0) continue;
    const refusal = await writeFields(credentials, issueKey, fields);
    if (refusal) pendingByIssue[issueKey] = fields;
  }

  if (summedIds.length === 0) return { pendingByIssue, warnings };
  let subtasks: IssueHours[];
  let story: IssueHours;
  try {
    [story, subtasks] = await Promise.all([
      readStoryHours(credentials, parentKey, ids),
      readSubtaskHours(credentials, parentKey, ids),
    ]);
  } catch (error) {
    warnings.push(error instanceof Error ? error.message : `Could not read the hours of ${parentKey}.`);
    return { pendingByIssue, warnings };
  }
  if (subtasks.length === 0) return { pendingByIssue, warnings };

  const sums: Record<string, number> = {};
  for (const field of summedIds) {
    const id = ids[field.key];
    let total = 0;
    let any = false;
    for (const subtask of subtasks) {
      const hours = pendingByIssue[subtask.key]?.[id] ?? subtask.values[field.key] ?? null;
      if (hours === null) continue;
      any = true;
      total += hours;
    }
    if (any && story.values[field.key] !== total) sums[id] = Math.round(total * 100) / 100;
  }
  if (Object.keys(sums).length > 0) {
    const refusal = await writeFields(credentials, parentKey, sums);
    if (refusal) pendingByIssue[parentKey] = { ...(pendingByIssue[parentKey] ?? {}), ...sums };
  }
  return { pendingByIssue, warnings };
};
