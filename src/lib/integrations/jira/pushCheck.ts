/**
 * The check before Push (read only in Jira): for each story whose status will change, Jira must offer a way from the
 * story's current status toward the planner's, and, when the story reaches a final status, from each open sub-task's
 * status toward its final status (Done, or Production when its workflow has no Done; Closed for a Closed story).
 * Any problem blocks the whole Push. Jira only shows the steps from an issue's current status, so later steps of a
 * longer walk are not checked.
 */
import type { Task } from "@/lib/scheduler/types";
import { requireJiraApiCredentials } from "@/lib/authz/sessionJiraCredentials";
import { mapWithConcurrency } from "@/lib/async/mapWithConcurrency";
import { getJiraIssueStatusName, JiraApiError, listJiraIssueTransitions } from "./client";
import type { JiraApiCredentials } from "./credentials";
import { parseJiraIssueKey, projectKeyFromIssueKey } from "./issueKey";
import { quoteJql, searchJqlIssues } from "./jiraSearch";
import { resolveParentStatusFromChildren } from "./parentStatusFromChildren";
import { readIssueTypeStatuses } from "./projectStatuses";
import { isSameJiraStatus } from "./statusMap";
import { pickSubtaskFinalStatus, subtaskFinalCandidates, subtaskStatusLeftAlone } from "./subtaskDone";
import { listJiraPendingChanges } from "./syncedFields";
import { firstStatusStep } from "./syncIssueStatus";
import type { SquadJiraConfig } from "./types";

/** One reason a Push can't go ahead. */
export type PushProblem = {
  taskId: string;
  parentKey: string;
  issueKey: string;
  /** "Story", or the sub-task's summary. */
  issueLabel: string;
  fromStatus: string;
  toStatus: string;
  /** Statuses Jira offers from `fromStatus`. */
  available: string[];
  /** Plain-English reason shown in the Push dialog. */
  reason: string;
};

/** A sub-task as the check reads it. */
export type SubtaskForCheck = { key: string; summary: string; status: string; issueType: string };

/**
 * The status Push sends for the story: the planner's, or the sub-tasks' when they are further along and nobody edited
 * the planner status since the last sync (the same rule Push uses).
 */
export const statusToPushFor = (task: Task, childStatuses: ReadonlyArray<string | undefined>): string => {
  const statusEditedInPlanner = listJiraPendingChanges(task).some((change) => change.field === "status");
  if (statusEditedInPlanner) return task.status;
  return resolveParentStatusFromChildren(task.status, [...childStatuses]).status ?? task.status;
};

/** Every sub-task of the story with its status and issue type, in key order. */
export const readSubtasksForCheck = async (
  credentials: JiraApiCredentials,
  parentKey: string,
): Promise<SubtaskForCheck[]> => {
  const issues = await searchJqlIssues(credentials, `parent = ${quoteJql(parentKey)} ORDER BY key ASC`, 100, {
    fields: ["summary", "status", "issuetype"],
  });
  if (!issues) throw new JiraApiError(`Could not read the sub-tasks of ${parentKey} from Jira.`, 502);
  return issues
    .filter((issue) => issue.key)
    .map((issue) => {
      const fields = issue.fields as
        | { summary?: string; status?: { name?: string } | null; issuetype?: { name?: string } | null }
        | undefined;
      return {
        key: issue.key!,
        summary: fields?.summary ?? "",
        status: fields?.status?.name ?? "",
        issueType: fields?.issuetype?.name ?? "",
      };
    });
};

/**
 * Each open sub-task's final status for a story pushed with `storyStatus` (empty when sub-tasks are not moved).
 * @returns Sub-task key → final status (only sub-tasks that still have to move).
 */
export const subtaskFinalTargets = async (
  credentials: JiraApiCredentials,
  parentKey: string,
  storyStatus: string,
  subtasks: readonly SubtaskForCheck[],
): Promise<Map<string, string>> => {
  const targets = new Map<string, string>();
  const candidates = subtaskFinalCandidates(storyStatus);
  if (!candidates) return targets;
  const open = subtasks.filter((subtask) => !subtaskStatusLeftAlone(subtask.status));
  if (open.length === 0) return targets;
  const projectKey = projectKeyFromIssueKey(parentKey);
  const byType = projectKey ? await readIssueTypeStatuses(credentials, projectKey).catch(() => null) : null;
  for (const subtask of open) {
    const goal = pickSubtaskFinalStatus(candidates, byType?.get(subtask.issueType.trim().toLowerCase()));
    if (!isSameJiraStatus(subtask.status, goal)) targets.set(subtask.key, goal);
  }
  return targets;
};

const noWayReason = (from: string, to: string, available: string[]) =>
  `Jira offers no way from "${from}" to "${to}". From "${from}" Jira offers: ${available.join(", ") || "nothing"}.`;

/**
 * What would stop this story's Push (read only).
 * @returns The problems; [] when the Push can go ahead (or the story has no Jira link).
 */
export const checkPushProblems = async (
  task: Task,
  _squadConfig: SquadJiraConfig,
  scope?: { squadId?: string | null; email?: string },
): Promise<PushProblem[]> => {
  const parentKey = parseJiraIssueKey(task.storyLink);
  if (!parentKey) return [];
  const credentials = await requireJiraApiCredentials(scope?.squadId, scope?.email);
  const [storyStatus, subtasks] = await Promise.all([
    getJiraIssueStatusName(credentials, parentKey),
    readSubtasksForCheck(credentials, parentKey),
  ]);
  const target = statusToPushFor(task, subtasks.map((subtask) => subtask.status));
  const problems: PushProblem[] = [];
  const base = { taskId: task.id, parentKey };

  if (target.trim() && !isSameJiraStatus(storyStatus, target)) {
    const transitions = await listJiraIssueTransitions(credentials, parentKey);
    if (!firstStatusStep(transitions, storyStatus, target)) {
      const available = transitions.map((transition) => transition.toStatusName);
      problems.push({
        ...base,
        issueKey: parentKey,
        issueLabel: "Story",
        fromStatus: storyStatus,
        toStatus: target,
        available,
        reason: noWayReason(storyStatus, target, available),
      });
    }
  }

  const targets = await subtaskFinalTargets(credentials, parentKey, target, subtasks);
  const toMove = subtasks.filter((subtask) => targets.has(subtask.key));
  const subtaskProblems = await mapWithConcurrency(toMove, 4, async (subtask): Promise<PushProblem | null> => {
    const goal = targets.get(subtask.key)!;
    const transitions = await listJiraIssueTransitions(credentials, subtask.key);
    if (firstStatusStep(transitions, subtask.status, goal)) return null;
    const available = transitions.map((transition) => transition.toStatusName);
    const blocked = subtask.status.trim().toLowerCase() === "blocked";
    return {
      ...base,
      issueKey: subtask.key,
      issueLabel: subtask.summary || subtask.key,
      fromStatus: subtask.status,
      toStatus: goal,
      available,
      reason: `${blocked ? "This sub-task is Blocked. " : ""}${noWayReason(subtask.status, goal, available)}`,
    };
  });
  problems.push(...subtaskProblems.filter((problem): problem is PushProblem => problem !== null));
  return problems;
};
