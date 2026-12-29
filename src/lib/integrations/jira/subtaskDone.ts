/**
 * Where a story's sub-tasks end when the story reaches a final status: Production or Done → Done (Production when the
 * sub-task's workflow has no Done), Closed → Closed. Finished sub-tasks keep their status.
 */
import type { Task } from "@/lib/scheduler/types";
import { isReleasedTaskStatus } from "@/lib/scheduler/taskStatus";

/** Jira status written onto a subtask when its story moves to Production. */
export const SUBTASK_DONE_STATUS = "Done";

const LEFT_ALONE = new Set(["done", "cancelled", "canceled", "discoped", "closed"]);

/**
 * Statuses that already finished the subtask, so Production does not move them again.
 * @param status - Current subtask status. Empty means the status is not known yet.
 * @returns True when the subtask should keep its status.
 */
export const subtaskStatusLeftAlone = (status: string | undefined): boolean =>
  LEFT_ALONE.has(status?.trim().toLowerCase() ?? "");

/**
 * The final statuses a story's open sub-tasks move to when the story is pushed with `storyStatus`, best first.
 * @returns ["Done", "Production"] for Production or Done, ["Closed"] for Closed, or null (sub-tasks are not moved).
 */
export const subtaskFinalCandidates = (storyStatus: string): string[] | null => {
  if (isReleasedTaskStatus(storyStatus)) return [SUBTASK_DONE_STATUS, "Production"];
  if (storyStatus.trim().toLowerCase() === "closed") return ["Closed"];
  return null;
};

/**
 * The first candidate the sub-task's workflow has.
 * @param workflowStatuses - Lower-case status names of the sub-task's issue type; unknown = the first candidate.
 */
export const pickSubtaskFinalStatus = (
  candidates: readonly string[],
  workflowStatuses: ReadonlySet<string> | null | undefined,
): string => {
  if (!workflowStatuses || workflowStatuses.size === 0) return candidates[0];
  return candidates.find((name) => workflowStatuses.has(name.toLowerCase())) ?? candidates[0];
};

/**
 * Set every open subtask to Done. Cancelled, Discoped, Closed, and Done stay as they are.
 * @param task - Story whose status is already Production.
 * @returns The same task when nothing changes.
 */
export const markSubtasksDone = (task: Task): Task => {
  const jira = task.jira;
  if (!jira?.subtasks.length) return task;
  let changed = false;
  const subtasks = jira.subtasks.map((row) => {
    if (subtaskStatusLeftAlone(row.status)) return row;
    changed = true;
    return { ...row, status: SUBTASK_DONE_STATUS };
  });
  if (!changed) return task;
  return { ...task, jira: { ...jira, subtasks } };
};
