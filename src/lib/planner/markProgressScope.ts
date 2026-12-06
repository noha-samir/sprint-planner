import { isTechnicalTaskIssueType } from "@/lib/planner/taskIssueFilters";
import type { ScheduleResult, Task } from "@/lib/scheduler/types";

/** EM stories only, or EM stories plus technical tasks. */
export type MarkProgressScope = "em" | "em-and-technical";

/**
 * Whether this story's Cur dates refresh on Mark Progress for the chosen scope.
 * EM stories are always included. A technical task is included only with EM and technical.
 * @param task - Board story.
 * @param scope - EM only, or EM and technical tasks.
 * @returns True when this mark should replan the story.
 */
export const taskIncludedInMarkProgress = (
  task: Pick<Task, "isEmStory" | "issueType">,
  scope: MarkProgressScope,
): boolean => {
  if (task.isEmStory) return true;
  return scope === "em-and-technical" && isTechnicalTaskIssueType(task.issueType);
};

/**
 * Stories whose Cur dates this mark will refresh.
 * @param tasks - Stories on the current sprint board.
 * @param scope - EM only, or EM and technical tasks.
 * @returns Task ids included in the mark.
 */
export const markProgressTaskIds = (
  tasks: readonly Pick<Task, "id" | "isEmStory" | "issueType">[],
  scope: MarkProgressScope,
): string[] => tasks.filter((task) => taskIncludedInMarkProgress(task, scope)).map((task) => task.id);

/**
 * Fresh Cur dates for the chosen stories. Every other story keeps the dates it already shows.
 * A story with no previous row keeps the new date, because there is nothing older to keep.
 * @param previous - Schedule on screen before this mark.
 * @param fresh - Schedule recomputed from the current time.
 * @param markedTaskIds - Stories included in this mark.
 * @returns The schedule to freeze as the new Cur snapshot.
 */
export const mergeMarkProgressSchedule = (
  previous: ScheduleResult,
  fresh: ScheduleResult,
  markedTaskIds: ReadonlySet<string>,
): ScheduleResult => {
  const previousById = new Map(previous.tasks.map((task) => [task.id, task]));
  return {
    sprintEndDate: fresh.sprintEndDate,
    tasks: fresh.tasks.map((freshTask) => {
      if (markedTaskIds.has(freshTask.id)) return freshTask;
      return previousById.get(freshTask.id) ?? freshTask;
    }),
  };
};
