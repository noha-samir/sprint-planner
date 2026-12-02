import type { Task } from "@/lib/scheduler/types";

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
